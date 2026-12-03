// Runs the simulation for one room while a game is on: fixed 60 Hz steps,
// ~30 Hz snapshots to whoever is watching, and phone feedback (gas level,
// seat sketch, vibration). The server is the single source of truth.

import { performance } from 'node:perf_hooks';
import { Simulation } from '../shared/sim/Simulation.js';
import { FIXED_STEP } from '../shared/sim/physics.js';

const SNAPSHOT_EVERY = 2; // steps -> 30 Hz
const PHONE_EVERY = 6; // steps -> 10 Hz
const MAX_STEPS_PER_TICK = 8; // after a stall, catch up at most this much

let nextMatchId = 1;

/** What each phone is holding right now. */
export class InputState {
  constructor() {
    this.down = new Set();
    this.moves = new Map();
    this.sticks = new Map();
  }
  setDown(id, d) {
    if (d) this.down.add(id);
    else this.down.delete(id);
  }
  setMove(id, m) {
    if (m) this.moves.set(id, m);
    else this.moves.delete(id);
  }
  setStick(id, x, y) {
    if (Math.hypot(x, y) > 0.1) this.sticks.set(id, { x, y });
    else this.sticks.delete(id);
  }
  release(id) {
    this.down.delete(id);
    this.moves.delete(id);
    this.sticks.delete(id);
  }
  isDown(id) {
    return this.down.has(id);
  }
  moveDir(id) {
    return this.moves.get(id) || 0;
  }
  stick(id) {
    return this.sticks.get(id) || null;
  }
}

export class Match {
  /**
   * @param {{ roster: object, tuning: object, send: {
   *   snapshot: (snap: object) => void,
   *   toPlayer: (id: string, type: string, data: any) => void,
   *   toPhones: (type: string, data: any) => void,
   *   end: (results: object) => void } }} o
   */
  constructor({ roster, tuning, send }) {
    this.id = nextMatchId++;
    this.sim = new Simulation({ roster, tuning });
    this.input = new InputState();
    this.send = send;
    this.steps = 0;
    this.timer = null;
    this.sentGas = new Map(); // id -> "level|empty"
    this.sentRotation = new Map(); // raft -> viewRotation last sent to phones
  }

  start() {
    this.last = performance.now();
    this.acc = 0;
    const loop = () => {
      const now = performance.now();
      this.acc += Math.min(0.25, (now - this.last) / 1000);
      this.last = now;
      let n = 0;
      while (this.acc >= FIXED_STEP && n < MAX_STEPS_PER_TICK) {
        this.acc -= FIXED_STEP;
        n++;
        this.step();
      }
      if (n === MAX_STEPS_PER_TICK) this.acc = 0;
      this.timer = setTimeout(loop, Math.max(1, (FIXED_STEP - this.acc) * 1000));
    };
    loop();
  }

  stop() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  step() {
    this.sim.step(this.input);
    this.steps++;
    const results = this.sim.takeResults();
    if (results) this.send.end(results);
    if (this.steps % SNAPSHOT_EVERY === 0) this.broadcast();
    if (this.steps % PHONE_EVERY === 0) this.updatePhones();
  }

  /** A snapshot for viewers, plus phone buzzes for this batch of events. */
  broadcast() {
    const snap = this.sim.snapshot();
    snap.g = this.id;
    const events = this.sim.drainEvents();
    if (events.length) snap.e = events;
    this.send.snapshot(snap);
    const crew = (raft, pattern) => {
      for (const p of this.sim.rafts[raft]?.players || []) this.send.toPlayer(p.id, 'vibrate', pattern);
    };
    for (const ev of events) {
      if (ev[0] === 'c') this.send.toPhones('vibrate', ev[1] ? [40] : [160]);
      else if (ev[0] === 'r') crew(ev[1], [220, 60, 90]);
      else if (ev[0] === 'f') crew(ev[1], [70, 50, 70, 50, 240]);
      else if (ev[0] === 'k') crew(ev[1], [30, 40, 30]);
      else if (ev[0] === 'x') this.send.toPlayer(ev[1], 'vibrate', [60, 40, 60]);
      else if (ev[0] === 'b') this.send.toPlayer(ev[1], 'vibrate', [25]);
      else if (ev[0] === 'h' && !ev[5]) {
        const buzz = Math.round(Math.min(120, 30 + ev[4] * 15));
        for (const p of this.sim.rafts[ev[1]].players) this.send.toPlayer(p.id, 'vibrate', [buzz]);
      }
    }
  }

  /** Gas meters and the seat sketch on each phone. */
  updatePhones() {
    for (const raft of this.sim.rafts) {
      for (const [id, tank] of raft.tanks) {
        const level = Math.round(tank.level * 50) / 50;
        const key = `${level}|${tank.empty}`;
        if (this.sentGas.get(id) === key) continue;
        this.sentGas.set(id, key);
        this.send.toPlayer(id, 'gas', { level, empty: tank.empty });
      }
    }
    // Seat sketch, turned to match the screen view (so "up" agrees with the TV).
    let turned = false;
    for (const raft of this.sim.rafts) {
      if (Math.abs((this.sentRotation.get(raft) ?? 99) - raft.viewRotation) > 0.05) turned = true;
    }
    if (!this.sim.crewMoved && !turned) return;
    this.sim.crewMoved = false;
    const angles = {};
    for (const raft of this.sim.rafts) {
      this.sentRotation.set(raft, raft.viewRotation);
      for (const m of raft.crew.members) angles[m.id] = Math.round((m.angle + raft.viewRotation) * 1000) / 1000;
    }
    this.send.toPhones('crew', { angles });
  }
}
