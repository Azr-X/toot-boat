// The whole game simulation for one match: physics world, river, obstacles,
// rafts and the race (countdown, checkpoints, finish, results). Runs on the
// server at a fixed 60 Hz. Pure game logic, no networking: the server's
// Match feeds it input and ships its snapshots, events and results.

import { createPhysics, FIXED_STEP, RAFT_RADIUS, RAFT_MASS } from './physics.js';
import { RaftSim } from './RaftSim.js';
import { buildLevelPhysics, BALL_R } from './level.js';
import { encodeSnapshot } from './snapshot.js';
import { levelById } from '../levels/index.js';
import { trackOf, START_S } from '../levels/track.js';
import { bankSpikes, SPIKE_BANK } from '../levels/obstacles.js';

const HIT_MIN_SPEED = 0.8; // m/s along the contact normal
const HIT_COOLDOWN = 0.2; // seconds between hit events per raft
export const COUNTDOWN = 4; // seconds before GO: 1 s to get ready (screens load), then 3, 2, 1
const GHOST_TIME = 2; // seconds of hazard immunity after a reset
const SINK_TIME = 0.7; // game seconds a spiked/squashed raft sinks before it respawns
const SLOWMO = { scale: 0.3, hold: 0.9 }; // co-op: a hazard hit slows the whole game for `hold` real seconds (never in a race: it would slow the other team too)
const DOOM_WINDOW = 3; // a toot this many seconds before a hazard hit gets the blame
const HISTORY = 95; // only replay toots from this many real seconds before the end (clients keep 100 s)
const AFTER_FINISH = 2.5; // seconds of celebration before the results
const RACE_GRACE = 15; // seconds the others get once the first raft finishes
const TIME_LIMIT = 12 * 60; // a round ends after this no matter what (Doom Gorge takes a good crew ~5 min)
const RAFT_SPACING = 6.5; // meters between rafts side by side

// While counting down, crews can walk but nobody can toot.
const frozen = (input) => ({ isDown: () => false, moveDir: (id) => input.moveDir(id), stick: (id) => input.stick(id) });

export class Simulation {
  /**
   * @param {{ roster: object, tuning: object, level?: object }} o roster from Room.start();
   *   level = level data to use instead of roster.levelId (tests)
   */
  constructor({ roster, tuning, level }) {
    this.tuning = tuning;
    this.roster = roster;
    this.level = level || levelById(roster.levelId);
    this.track = trackOf(this.level);
    this.freeplay = Boolean(this.level.freeplay);
    this.physics = createPhysics(tuning);
    const built = buildLevelPhysics(this.physics, this.level, this.track);
    this.obstacles = built.obstacles;
    this.spikes = this.level.spikes || [];
    this.dynamic = built.dynamic;
    this.dynamicState = this.dynamic.map(() => ({ hint: -1, s: 0 }));
    const n = roster.rafts.length;
    this.rafts = roster.rafts.map((raft, i) => {
      const spot = this.spot(START_S, i, n);
      const sim = new RaftSim({ raft, physics: this.physics, tuning, ...spot });
      Object.assign(sim, { hint: -1, s: START_S, cp: -1, finishT: null, place: null, ghost: 0, resets: 0, sinking: 0, sinkAt: null });
      return sim;
    });
    this.t = 0; // game clock (s): obstacles move by this; runs slow during slow-mo
    this.wall = 0; // real clock (s) since the match began: snapshots are timed by this
    this.timeScale = 1;
    this.slowLeft = 0;
    // For the awards: who tooted when.
    this.tootStart = new Map(); // id -> wall time the current toot began
    this.recentToots = this.rafts.map(() => []); // per raft [{ id, start }]
    this.longest = null; // { id, raft, start, end, dur }
    this.dooms = []; // toots that got a raft spiked/squashed: { id, raft, start, hit, kind }
    this.gas = new Map(); // id -> { toots, seconds }
    this.raceT = this.freeplay ? 0 : -COUNTDOWN; // race clock: negative while counting down
    this.lastCount = this.freeplay ? 0 : COUNTDOWN + 1;
    this.endsAt = null; // raceT when the results come out
    this.results = null;
    this.resultsTaken = false;
    this.events = [];
    this.crewMoved = true;
    this.hitCooldown = new Map();
    this.proj = {};
    for (const sim of this.rafts) sim.body.addEventListener('collide', (e) => this.onCollide(sim, e));
    this.physics.world.addEventListener('preStep', () => {
      for (const s of this.rafts) s.applyForces();
      this.dynamic.forEach((b, i) => {
        const f = this.dynamicState[i].flow;
        if (f) b.applyForce(f);
      });
    });
    this.applyCurrent();
  }

  /** Start / respawn position for raft i of n at distance s, facing downstream. */
  spot(s, i, n) {
    const w = this.track.point(s).w;
    const edge = w / 2 - RAFT_RADIUS - 0.8; // rim stays clear of bank spikes (and they are kept away from spawns)
    const lateral = Math.max(-edge, Math.min(edge, (i - (n - 1) / 2) * RAFT_SPACING));
    const p = this.track.point(s, lateral);
    // Yaw so the seat layout shows the right way up on screen.
    return { x: p.x, z: p.z, yaw: -(p.vh + Math.PI / 2) };
  }

  get racing() {
    return this.raceT >= 0;
  }

  /** One fixed step (always 1/60 s of real time). input: { isDown(id), moveDir(id), stick(id) } */
  step(input) {
    const real = FIXED_STEP;
    // Slow-mo: drop to SLOWMO.scale at once, ease back afterwards.
    if (this.slowLeft > 0) {
      this.slowLeft -= real;
      this.timeScale = SLOWMO.scale;
    } else this.timeScale = Math.min(1, this.timeScale + real * 1.6);
    const dt = real * this.timeScale;
    this.physics.syncTuning();
    this.countdown();
    const live = this.racing ? input : frozen(input);
    for (const sim of this.rafts) {
      // Cameras look down the river, so that's "up" on every screen.
      sim.viewRotation = -sim.yaw - (this.track.project(sim.body.position.x, sim.body.position.z, sim.hint, this.proj).vh + Math.PI / 2);
      const ev = sim.update(dt, sim.sinking > 0 ? frozen(input) : live);
      if (ev.moved) this.crewMoved = true;
      for (const id of ev.started) {
        this.events.push(['t', id]);
        this.tootStart.set(id, this.wall);
        const recent = this.recentToots[sim.index];
        recent.push({ id, start: this.wall });
        while (recent.length && recent[0].start < this.wall - DOOM_WINDOW) recent.shift();
      }
      for (const id of ev.stopped) {
        this.events.push(['s', id]);
        this.endToot(sim, id);
      }
      for (const id of ev.emptied) this.events.push(['x', id]);
      for (const id of ev.bumped) this.events.push(['b', id]);
    }
    for (const o of this.obstacles) o.update(this.t);
    this.checkHazards(dt);
    for (const [sim, left] of this.hitCooldown) this.hitCooldown.set(sim, left - dt);
    this.physics.world.step(dt);
    this.t += dt;
    this.raceT += dt;
    this.wall += real;
    this.holdSinking();
    this.keepInRiver();
    this.applyCurrent();
    this.race();
  }

  countdown() {
    if (this.freeplay || this.raceT > 0) return;
    const n = Math.ceil(-this.raceT - 1e-9); // 3, 2, 1, 0 = GO
    if (n < this.lastCount) {
      this.lastCount = n;
      this.events.push(['c', n]);
    }
  }

  /** A toot ended: count it for the awards. */
  endToot(sim, id) {
    const start = this.tootStart.get(id);
    if (start == null) return;
    this.tootStart.delete(id);
    const dur = this.wall - start;
    const g = this.gas.get(id) || { toots: 0, seconds: 0 };
    g.toots++;
    g.seconds += dur;
    this.gas.set(id, g);
    if (!this.longest || dur > this.longest.dur) this.longest = { id, raft: sim.index, start, end: this.wall, dur };
  }

  checkHazards(dt) {
    for (const sim of this.rafts) {
      if (sim.sinking > 0) {
        sim.sinking -= dt;
        if (sim.sinking <= 0) this.respawnRaft(sim);
        continue;
      }
      if (sim.ghost > 0) {
        sim.ghost -= dt;
        continue;
      }
      if (sim.finishT != null) continue;
      const { x, z } = sim.body.position;
      let kind = null;
      for (const o of this.obstacles) {
        kind = o.hazard(x, z, this.t);
        if (kind) break;
      }
      if (!kind && this.spikes.length) kind = this.spikedBank(sim, x, z);
      if (kind) this.resetRaft(sim, kind);
    }
  }

  /** 'spike' if the raft's rim is touching a spiked stretch of bank. */
  spikedBank(sim, x, z) {
    const pr = this.track.project(x, z, sim.hint, this.proj);
    if (Math.abs(pr.lateral) < pr.w / 2 - RAFT_RADIUS - SPIKE_BANK.reach) return null;
    const sides = bankSpikes(this.spikes, pr.s);
    return (pr.lateral > 0 ? sides.right : sides.left) ? 'spike' : null;
  }

  /** Spiked or crushed: sink on the spot (in slow-mo), then back to the last checkpoint. */
  resetRaft(sim, kind) {
    const { x, z } = sim.body.position;
    this.events.push(['r', sim.index, kind, Math.round(x * 100) / 100, Math.round(z * 100) / 100]);
    sim.sinking = SINK_TIME;
    sim.sinkAt = { x, z };
    sim.body.velocity.set(0, 0, 0);
    sim.body.collisionResponse = false; // others drift through the wreck
    if (this.rafts.length === 1) this.slowLeft = SLOWMO.hold;
    // Blame the crew's latest toot.
    const recent = this.recentToots[sim.index].filter((r) => r.start >= this.wall - DOOM_WINDOW);
    const culprit = recent[recent.length - 1];
    if (culprit) this.dooms.push({ id: culprit.id, raft: sim.index, start: culprit.start, hit: this.wall, kind });
  }

  holdSinking() {
    for (const sim of this.rafts) {
      if (!(sim.sinking > 0)) continue;
      sim.body.position.set(sim.sinkAt.x, 0, sim.sinkAt.z);
      sim.body.velocity.set(0, 0, 0);
    }
  }

  respawnRaft(sim) {
    sim.sinking = 0;
    sim.body.collisionResponse = true;
    const s = sim.cp >= 0 ? this.track.checkpoints[sim.cp] : START_S;
    this.place(sim, this.spot(s + 1, sim.index, this.rafts.length));
    sim.ghost = GHOST_TIME;
    sim.resets++;
  }

  place(sim, spot) {
    const b = sim.body;
    b.position.set(spot.x, 0, spot.z);
    b.velocity.set(0, 0, 0);
    b.angularVelocity.set(0, 0, 0);
    b.quaternion.setFromAxisAngle({ x: 0, y: 1, z: 0 }, spot.yaw);
    sim.hint = -1;
  }

  /** The banks: push anything that left the river back in, with a bounce. */
  keepInRiver() {
    for (const sim of this.rafts) {
      const pr = this.bank(sim.body, RAFT_RADIUS, sim, this.tuning.bounce);
      sim.s = pr.s;
      if (pr.speed > HIT_MIN_SPEED && (this.hitCooldown.get(sim) || 0) <= 0) {
        this.hitCooldown.set(sim, HIT_COOLDOWN);
        this.events.push(['h', sim.index, Math.round(pr.cx * 100) / 100, Math.round(pr.cz * 100) / 100, Math.round(pr.speed * 100) / 100, 0]);
      }
    }
    this.dynamic.forEach((b, i) => this.bank(b, BALL_R, this.dynamicState[i], 0.8));
  }

  bank(body, radius, state, bounce) {
    const p = body.position;
    const v = body.velocity;
    const pr = this.track.project(p.x, p.z, state.hint, this.proj);
    state.hint = pr.i;
    const out = { s: pr.s, speed: 0, cx: 0, cz: 0 };
    const limit = pr.w / 2 - radius;
    const fx = pr.rz;
    const fz = -pr.rx;
    const push = (nx, nz, depth) => {
      p.x += nx * depth;
      p.z += nz * depth;
      const vn = v.x * nx + v.z * nz;
      if (vn < 0) {
        v.x -= (1 + bounce) * vn * nx;
        v.z -= (1 + bounce) * vn * nz;
        if (-vn > out.speed) {
          out.speed = -vn;
          out.cx = p.x - nx * radius;
          out.cz = p.z - nz * radius;
        }
      }
    };
    if (pr.lateral > limit) push(-pr.rx, -pr.rz, pr.lateral - limit);
    else if (pr.lateral < -limit) push(pr.rx, pr.rz, -limit - pr.lateral);
    if (pr.s < radius) push(fx, fz, radius - pr.s);
    else if (pr.s > this.track.length - radius) push(-fx, -fz, pr.s - (this.track.length - radius));
    return out;
  }

  /** The river's current pushes everything downstream (stronger in rapids). */
  applyCurrent() {
    for (const sim of this.rafts) {
      const pr = this.track.project(sim.body.position.x, sim.body.position.z, sim.hint, this.proj);
      const a = pr.flow * RAFT_MASS;
      sim.flow.set(pr.rz * a, 0, -pr.rx * a);
    }
    this.dynamic.forEach((b, i) => {
      const st = this.dynamicState[i];
      const pr = this.track.project(b.position.x, b.position.z, st.hint, this.proj);
      const a = pr.flow * b.mass;
      st.flow = st.flow || b.position.clone();
      st.flow.set(pr.rz * a, 0, -pr.rx * a);
    });
  }

  race() {
    if (this.freeplay || !this.racing) return;
    const cps = this.track.checkpoints;
    for (const sim of this.rafts) {
      while (sim.cp + 1 < cps.length && sim.s >= cps[sim.cp + 1]) {
        sim.cp++;
        this.events.push(['k', sim.index, sim.cp]);
      }
      if (sim.finishT == null && !(sim.sinking > 0) && sim.s >= this.track.finish) {
        sim.finishT = this.raceT;
        sim.place = this.rafts.filter((r) => r.finishT != null).length;
        this.events.push(['f', sim.index, Math.round(sim.finishT * 1000), sim.place]);
        const allDone = this.rafts.every((r) => r.finishT != null);
        const end = this.raceT + (allDone ? AFTER_FINISH : RACE_GRACE);
        this.endsAt = this.endsAt == null ? end : Math.min(this.endsAt, end);
      }
    }
    if (this.endsAt == null && this.raceT >= TIME_LIMIT) this.endsAt = this.raceT;
    if (this.endsAt != null && this.raceT >= this.endsAt && !this.results) this.results = this.makeResults();
  }

  /** Race progress 0..1 for a raft. */
  progress(sim) {
    if (this.freeplay) return 0;
    return Math.max(0, Math.min(1, (sim.s - START_S) / (this.track.finish - START_S)));
  }

  makeResults() {
    const rafts = this.rafts.map((sim) => ({
      index: sim.index,
      team: sim.team,
      players: sim.players.map((p) => p.id),
      timeMs: sim.finishT == null ? null : Math.round(sim.finishT * 1000),
      progress: Math.round(this.progress(sim) * 1000) / 1000,
      resets: sim.resets,
    }));
    // Finishers by time, then everyone else by how far they got.
    const order = [...rafts].sort((a, b) => (a.timeMs ?? Infinity) - (b.timeMs ?? Infinity) || b.progress - a.progress);
    order.forEach((r, i) => (r.place = i + 1));
    return {
      levelId: this.level.id,
      mode: this.roster.mode,
      rafts,
      winner: rafts.length > 1 && order[0].timeMs != null ? order[0].index : null,
      awards: this.makeAwards(),
    };
  }

  /**
   * Fun awards: the worst fart (the toot that got a raft spiked/squashed, or
   * else the longest one) with a replay window in real-clock seconds, and the
   * gassiest player.
   */
  makeAwards() {
    for (const [id, start] of this.tootStart) {
      const sim = this.rafts.find((r) => r.players.some((p) => p.id === id));
      if (sim && start != null) this.endToot(sim, id);
    }
    const recentEnough = (w) => w >= this.wall - HISTORY;
    const doom = [...this.dooms].reverse().find((d) => recentEnough(d.start));
    let worst = null;
    if (doom) {
      worst = { id: doom.id, raft: doom.raft, why: doom.kind, from: Math.max(0, doom.start - 0.8, doom.hit - 3.2), to: doom.hit + 1.8 };
    } else if (this.longest && this.longest.dur >= 1 && recentEnough(this.longest.start)) {
      const l = this.longest;
      worst = { id: l.id, raft: l.raft, why: 'long', seconds: Math.round(l.dur * 10) / 10, from: Math.max(0, l.start - 0.8), to: Math.min(l.end + 1, l.start + 4.5) };
    }
    if (worst) {
      worst.from = Math.round(worst.from * 1000) / 1000;
      worst.to = Math.round(Math.min(worst.to, worst.from + 5.5) * 1000) / 1000;
    }
    let gassiest = null;
    for (const [id, g] of this.gas) if (!gassiest || g.seconds > gassiest.seconds) gassiest = { id, toots: g.toots, seconds: Math.round(g.seconds * 10) / 10 };
    return { worstFart: worst, gassiest };
  }

  /** The results, once, when the round is over (else null). */
  takeResults() {
    if (!this.results || this.resultsTaken) return null;
    this.resultsTaken = true;
    return this.results;
  }

  onCollide(sim, e) {
    if (e.body.collisionResponse === false) return;
    const c = e.contact;
    const speed = Math.abs(c.getImpactVelocityAlongNormal());
    if (speed < HIT_MIN_SPEED || (this.hitCooldown.get(sim) || 0) > 0) return;
    this.hitCooldown.set(sim, HIT_COOLDOWN);
    const mine = c.bi === sim.body;
    const base = mine ? c.bi.position : c.bj.position;
    const r = mine ? c.ri : c.rj;
    const x = Math.round((base.x + r.x) * 100) / 100;
    const z = Math.round((base.z + r.z) * 100) / 100;
    this.events.push(['h', sim.index, x, z, Math.round(speed * 100) / 100, e.body.isBall ? 1 : 0]);
  }

  /** Debug (R on the TV): every raft back to the start, stopped. */
  respawn() {
    this.rafts.forEach((sim, i) => {
      sim.sinking = 0;
      sim.body.collisionResponse = true;
      this.place(sim, this.spot(START_S, i, this.rafts.length));
      sim.cp = -1;
      sim.ghost = GHOST_TIME;
    });
  }

  snapshot() {
    return encodeSnapshot(this);
  }

  /** Events since the last call. */
  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }
}
