// Draws a running game from the server's snapshots: river, obstacles,
// rafts, crew, effects and cameras. It runs no physics. Motion is
// interpolated between snapshots; moving obstacles are posed from the match
// clock; effects (smoke, splashes, sounds, squash) come from the state and
// from server events. Used by the TV (all rafts, split when far apart) and
// by phones in Phone Only mode (camera on their own raft, light preset).
// Race events (countdown, checkpoint, finish, reset) also go to `onEvent`
// so the screen can show them in its HUD.
//
// Juice: crews look scared near mines and active crushers and cheer at
// checkpoints and the finish (confetti + crowd); a spiked/squashed raft
// sinks in slow-mo (the server slows the game; effects here slow with it);
// the camera drops low near the finish and crushers and backs off in
// rapids. The last ~100 s of snapshots are kept so the results can replay
// the worst fart (playReplay).

import * as THREE from 'three';
import { MODES } from '../../shared/protocol.js';
import { PLAYER_COLORS, TEAMS, colorById } from '../../shared/palette.js';
import { levelById } from '../../shared/levels/index.js';
import { trackOf, START_S } from '../../shared/levels/track.js';
import { placeObstacle, crusherState, spikeGap, isHazard, bankSpikes, SPIKE_BANK } from '../../shared/levels/obstacles.js';
import { RAFT_RADIUS } from '../../shared/sim/physics.js';
import { bySeat, wrapAngle, angleDiff } from '../../shared/sim/Crew.js';
import { seatAngle } from '../../shared/seats.js';
import { SnapshotBuffer } from './SnapshotBuffer.js';
import { RaftView, SEAT_RADIUS, DECK_Y } from './view/RaftView.js';
import { Water, MAX_FOAM } from './view/Water.js';
import { Particles } from './view/Particles.js';
import { CameraRig } from './view/CameraRig.js';
import { buildRiver } from './view/River.js';
import { buildObstacles } from './view/Obstacles.js';
import { themeOf } from './view/themes.js';
import { disposeTree } from './view/toon.js';

const COOP_RAFT_COLOR = '#ff9a2e';
const RAFT_SPACING = 6.5; // matches the server's start line
const HISTORY_S = 100; // seconds of snapshots kept for the worst-fart replay
const REPLAY_SPEED = 0.75; // the crash itself was recorded in slow-mo already
const CONFETTI = ['#ff4f6d', '#ffd23f', '#3ec1ff', '#7cff6b', '#b06cff', '#ff9a2e', '#ffffff'];

// Graphics presets: phones draw less so they hold 60 fps.
const PRESETS = {
  tv: { low: false, smoke: 800, splash: 600, confetti: 400, puffEvery: 0.045, fogNear: 50, fogFar: 125 },
  phone: { low: true, smoke: 320, splash: 260, confetti: 180, puffEvery: 0.075, fogNear: 42, fogFar: 105 },
};

const lerp = (a, b, u) => a + (b - a) * u;
const lerpAngle = (a, b, u) => a + angleDiff(a, b) * u;

export class GameView {
  /**
   * @param {{ roster: object, sound: import('./Sound.js').Sound, follow?: number | null, preset?: 'tv' | 'phone',
   *   onEvent?: (ev: any[]) => void }} o
   *   follow = raft index the camera stays on (phones), or null for all rafts
   */
  constructor({ roster, sound, follow = null, preset = 'tv', onEvent = () => {} }) {
    this.sound = sound;
    this.follow = follow;
    this.onEvent = onEvent;
    const P = (this.preset = PRESETS[preset] || PRESETS.tv);
    this.t = 0;
    this.level = levelById(roster.levelId);
    this.track = trackOf(this.level);
    this.theme = themeOf(this.level);
    this.freeplay = Boolean(this.level.freeplay);

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(this.theme.sky);
    scene.fog = new THREE.Fog(this.theme.sky, P.fogNear, P.fogFar);
    scene.add(new THREE.HemisphereLight('#fff6e8', '#7fb8d6', 1.6));
    const sun = new THREE.DirectionalLight('#ffe3b8', 2.3);
    sun.position.set(-12, 22, 10);
    scene.add(sun);

    this.river = buildRiver(this.level, this.track, this.theme, { low: P.low });
    scene.add(this.river.group);
    this.water = new Water({ geometry: this.river.waterGeometry, deep: this.theme.waterDeep, shallow: this.theme.waterShallow });
    this.water.setFog(scene.fog);
    scene.add(this.water.mesh);
    this.obstacles = buildObstacles(this.level, this.track, this.theme);
    scene.add(this.obstacles.group);

    this.smoke = new Particles({ capacity: P.smoke, soft: 0.12, shade: 0.35, nearFade: 7 });
    this.splash = new Particles({ capacity: P.splash, soft: 0.7, shade: 0.12, nearFade: 3 });
    this.confetti = new Particles({ capacity: P.confetti, shade: 0, nearFade: 1.5, square: true });
    scene.add(this.smoke.points, this.splash.points, this.confetti.points);
    this.confettiColors = CONFETTI.map((c) => new THREE.Color(c));
    // Things that scare the crew, and the cameras' points of drama.
    const placed = (this.level.obstacles || []).map((o) => placeObstacle(o, this.track));
    this.hazards = placed.filter(isHazard);
    this.spikes = this.level.spikes || [];
    this.crushers = placed.filter((o) => o.type === 'crusher');
    this.history = []; // raw snapshots (newest last), for replays
    this.replay = null;
    this.scale = 1; // game speed (slow-mo < 1)

    // One view per roster raft. Nothing here assumes one or two.
    const multi = MODES[roster.mode]?.rafts > 1;
    const n = roster.rafts.length;
    this.players = new Map(); // id -> { raft, view, color, slot, puffClock }
    this.rafts = roster.rafts.map((raft, i) => {
      const color = multi ? TEAMS[raft.team]?.hex || COOP_RAFT_COLOR : COOP_RAFT_COLOR;
      const view = new RaftView({ raft, color });
      scene.add(view.group);
      for (const p of raft.players) {
        const c = colorById(p.color);
        this.players.set(p.id, {
          raft: i,
          view,
          color: new THREE.Color(c.hex).lerp(new THREE.Color('#ffffff'), 0.18),
          slot: Math.max(0, PLAYER_COLORS.indexOf(c)),
          puffClock: 0,
        });
      }
      return { raft, view, color, order: bySeat(raft.players).map((p) => p.id), wakeClock: 0, hint: -1, proj: {} };
    });

    this.buffer = new SnapshotBuffer({ order: this.rafts.map((r) => r.order) });
    this.latest = null; // newest decoded snapshot (for sound bookkeeping)
    // Until the first snapshot arrives: rafts at the start line.
    this.state = {
      t: 0,
      o: 0,
      scale: 1,
      race: this.freeplay ? null : -4,
      rafts: roster.rafts.map((raft, i) => {
        const w = this.track.point(START_S).w;
        const lateral = Math.max(-w / 2 + RAFT_RADIUS + 0.5, Math.min(w / 2 - RAFT_RADIUS - 0.5, (i - (n - 1) / 2) * RAFT_SPACING));
        const s = this.track.point(START_S, lateral);
        const members = bySeat(raft.players).map((p) => ({ id: p.id, angle: wrapAngle(seatAngle(p.seat, raft.seatCount)), tooting: false, walking: false, empty: false, gas: 1 }));
        return { x: s.x, z: s.z, yaw: -(s.vh + Math.PI / 2), vx: 0, vz: 0, spin: 0, tx: 0, tz: 0, members, progress: 0, cp: -1, finishMs: -1, resets: 0, ghost: false, sinking: false };
      }),
      dyn: (this.level.balls || []).map((b) => {
        const p = this.track.point(b.s, b.x);
        return { x: p.x, z: p.z, vx: 0, vz: 0 };
      }),
    };

    const proj = {};
    let hint = -1;
    const headingAt = (x, z) => {
      const pr = this.track.project(x, z, hint, proj);
      hint = pr.i;
      return pr.vh;
    };
    this.rig = new CameraRig(follow === null ? n : 1, headingAt);
    this.targets = this.rafts.map(() => new THREE.Vector3());
    this.updateTargets();
    this.rig.startIntro(this.camTargets());
    this.white = new THREE.Color('#ffffff');
  }

  /** Player zoom: 1 = default, bigger = further out (fog pushed back to match). */
  setZoom(z) {
    this.rig.setUserZoom(z);
    const k = Math.pow(Math.max(1, z), 0.7);
    this.scene.fog.near = this.preset.fogNear * k;
    this.scene.fog.far = this.preset.fogFar * k;
  }

  get isSplit() {
    return this.rig.k > 0;
  }

  /** 0..1 how far into split screen the TV is (eased), for overlays. */
  get splitAmount() {
    return this.rig.amount;
  }

  /** Tell the particles how big a pixel is. */
  /** Compile every shader now (at game start) instead of mid-race on first sight. */
  warm(renderer) {
    try {
      renderer.compile(this.scene, this.rig.merged.camera);
    } catch {}
  }

  setViewport(bufferHeight, maxPointSize) {
    const fov = this.rig.merged.camera.fov;
    this.smoke.setViewport(bufferHeight, fov, maxPointSize);
    this.splash.setViewport(bufferHeight, fov, maxPointSize);
    this.confetti.setViewport(bufferHeight, fov, maxPointSize);
  }

  /** A snapshot from the server. Events fire right away (lowest lag). */
  onSnapshot(raw) {
    const snap = this.buffer.push(raw, performance.now() / 1000);
    if (!this.latest || snap.t >= this.latest.t || snap.g !== this.latest.g) this.latest = snap;
    // Keep the raw snapshots for replays (one match only).
    const hist = this.history;
    if (hist.length && hist[hist.length - 1].g !== raw.g) hist.length = 0;
    if (!hist.length || raw.t > hist[hist.length - 1].t) hist.push(raw);
    while (hist.length && hist[0].t < raw.t - HISTORY_S * 1000) hist.shift();
    if (this.replay) return; // live sounds/effects wait until the replay ends
    for (const ev of snap.events) this.handleEvent(ev);
  }

  /** @param {boolean} [replaying] from a replay: no HUD messages, deeper farts */
  handleEvent(ev, replaying = false) {
    const [type] = ev;
    if (type === 't' || type === 's' || type === 'x') {
      const p = this.players.get(ev[1]);
      if (!p) return;
      if (type === 't') {
        p.view.kick(ev[1]);
        p.puffClock = 0;
        this.sound.start(ev[1], p.slot, replaying ? 0.72 : 1);
        if (this.follow === null || p.raft === this.follow) this.rig.shake(0.06, this.follow === null ? p.raft : null);
      } else if (type === 's') {
        this.sound.stop(ev[1]);
      } else {
        this.sound.sputter(p.slot);
      }
    } else if (type === 'c') {
      if (replaying) return;
      this.sound.countdown(ev[1]);
      this.onEvent(ev);
    } else if (type === 'k') {
      if (replaying) return;
      const raft = this.rafts[ev[1]];
      this.river.reachCheckpoint(ev[2], this.rafts.length > 1 ? raft?.color : undefined);
      raft?.view.cheer(1.6);
      if (this.follow === null || ev[1] === this.follow) this.sound.checkpoint();
      this.onEvent(ev);
    } else if (type === 'f') {
      if (replaying) return;
      const mine = this.follow === null || ev[1] === this.follow;
      if (mine || ev[3] === 1) {
        this.sound.finish();
        this.sound.crowd();
      }
      const r = this.rafts[ev[1]];
      if (r) {
        r.view.cheer(60); // keep partying
        for (const id of r.order) r.view.critters.get(id)?.poke(3);
        const rs = this.state.rafts[ev[1]];
        if (rs && mine) this.confettiBurst(rs.x, rs.z);
      }
      this.onEvent(ev);
    } else if (type === 'r') {
      const [, raft, kind, x, z] = ev;
      this.resetBurst(x, z, kind, this.rafts[raft]?.color);
      const r = this.rafts[raft];
      if (r) for (const id of r.order) r.view.critters.get(id)?.scare(2);
      if (this.follow === null || raft === this.follow) {
        if (kind === 'crush') this.sound.crushed();
        else this.sound.spiked();
        if (this.rafts.length === 1) this.sound.slowmo();
        this.rig.shake(0.5, this.follow === null ? raft : null);
      }
      if (!replaying) this.onEvent(ev);
    } else if (type === 'h') {
      const [, raft, x, z, speed, ball] = ev;
      const n = Math.min(26, 6 + speed * 3);
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const v = 1 + Math.random() * speed * 0.6;
        this.splash.spawn({ x, y: 0.2, z, vx: Math.cos(a) * v, vy: 3 + Math.random() * speed, vz: Math.sin(a) * v, color: this.white, size: 0.32 + Math.random() * 0.25, grow: 0.6, life: 0.7 + Math.random() * 0.3, alpha: 0.95, gravity: -14 });
      }
      if (ball) {
        this.sound.bump(speed, true);
        return;
      }
      this.rafts[raft]?.view.bump(speed);
      if (this.follow === null || raft === this.follow) this.rig.shake(Math.min(0.45, speed * 0.07), this.follow === null ? raft : null);
      this.sound.bump(speed);
    }
  }

  /** Blend the two snapshots around the render time (or the replay clock). */
  sampleState() {
    const s = this.replay ? this.replay.buffer.sampleAt(this.replay.time) : this.buffer.sample(performance.now() / 1000);
    if (!s) return this.state;
    const { a, b, u: ub, extra } = s;
    const rafts = b.rafts.map((rb, i) => {
      // Sent back to a checkpoint between these two snapshots: jump, don't glide.
      const ra = a.rafts[i] && a.rafts[i].resets === rb.resets ? a.rafts[i] : rb;
      const u = ra === rb ? 1 : ub;
      const members = rb.members.map((mb, k) => {
        const ma = ra.members[k] || mb;
        return { id: mb.id, angle: lerpAngle(ma.angle, mb.angle, u), tooting: mb.tooting, walking: mb.walking, empty: mb.empty, gas: mb.gas };
      });
      return {
        x: lerp(ra.x, rb.x, u) + rb.vx * extra,
        z: lerp(ra.z, rb.z, u) + rb.vz * extra,
        yaw: lerpAngle(ra.yaw, rb.yaw, u) + rb.spin * extra,
        vx: lerp(ra.vx, rb.vx, u),
        vz: lerp(ra.vz, rb.vz, u),
        spin: rb.spin,
        tx: rb.tx,
        tz: rb.tz,
        members,
        progress: rb.progress,
        cp: rb.cp,
        finishMs: rb.finishMs,
        resets: rb.resets,
        ghost: rb.ghost,
        sinking: rb.sinking,
      };
    });
    const u = ub;
    const dyn = b.dyn.map((db, i) => {
      const da = a.dyn[i] || db;
      return { x: lerp(da.x, db.x, u) + db.vx * extra, z: lerp(da.z, db.z, u) + db.vz * extra, vx: db.vx, vz: db.vz };
    });
    const scale = lerp(a.scale, b.scale, u);
    const lerpT = (x, y) => (x == null || y == null ? (y ?? null) : lerp(x, y, u) + extra * scale);
    return { t: lerpT(a.t, b.t), o: lerpT(a.o, b.o), race: lerpT(a.race, b.race), scale, rafts, dyn };
  }

  // ---- replays -------------------------------------------------------------

  /** Are the snapshots for this stretch of the match still here? w = { from, to } in match seconds. */
  canReplay(w) {
    const h = this.history;
    return Boolean(w && h.length > 10 && h[0].t <= w.from * 1000 + 300 && h[h.length - 1].t >= w.to * 1000 - 300);
  }

  /**
   * Play a stretch of the match again in slow motion, camera on one raft.
   * @param {{ from: number, to: number, raft: number }} w
   * @returns {Promise<void>} when it ends (or stopReplay / dispose)
   */
  playReplay(w) {
    this.stopReplay();
    const buffer = new SnapshotBuffer({ order: this.rafts.map((r) => r.order), keep: 100000 });
    const snaps = [];
    for (const raw of this.history) if (raw.t >= w.from * 1000 - 400 && raw.t <= w.to * 1000 + 400) snaps.push(buffer.push(raw, 0));
    if (snaps.length < 2) return Promise.resolve();
    this.sound.stopAll();
    this.sound.rewind();
    this.smoke.clear();
    this.splash.clear();
    return new Promise((resolve) => {
      this.replay = { buffer, snaps, next: 0, time: w.from, to: w.to, raft: w.raft ?? 0, done: resolve, last: snaps[0] };
      while (this.replay.next < snaps.length && snaps[this.replay.next].t <= w.from) this.replay.last = snaps[this.replay.next++];
      this.state = this.sampleState();
      this.updateTargets();
      this.rig.cut(this.targets, this.replay.raft);
    });
  }

  stopReplay() {
    const r = this.replay;
    if (!r) return;
    this.replay = null;
    this.sound.stopAll();
    this.smoke.clear();
    this.splash.clear();
    this.state = this.sampleState();
    this.updateTargets();
    this.rig.cut(this.targets, this.follow);
    r.done();
  }

  /** Slow-mo or a replay: screens show letterbox bars. */
  get cinematic() {
    return Boolean(this.replay) || this.scale < 0.9;
  }

  get replaying() {
    return Boolean(this.replay);
  }

  advanceReplay(dt) {
    const r = this.replay;
    r.time += dt * REPLAY_SPEED;
    while (r.next < r.snaps.length && r.snaps[r.next].t <= r.time) {
      r.last = r.snaps[r.next++];
      for (const ev of r.last.events) this.handleEvent(ev, true);
    }
    if (r.time >= r.to) this.stopReplay();
  }

  /** Confetti from the finish arch's posts and over the raft. */
  confettiBurst(x, z) {
    const f = this.track.finish;
    const spots = [{ x, z, n: 70, up: 9 }];
    if (f != null) {
      const w = this.track.point(f).w / 2;
      for (const side of [-1, 1]) {
        const p = this.track.point(f, side * w);
        spots.push({ x: p.x, z: p.z, n: 55, up: 13, toward: { x: x - p.x, z: z - p.z } });
      }
    }
    for (const s of spots) {
      for (let i = 0; i < s.n; i++) {
        const a = Math.random() * Math.PI * 2;
        let vx = Math.cos(a) * (1 + Math.random() * 3.5);
        let vz = Math.sin(a) * (1 + Math.random() * 3.5);
        if (s.toward) {
          const d = Math.hypot(s.toward.x, s.toward.z) || 1;
          vx += (s.toward.x / d) * 4;
          vz += (s.toward.z / d) * 4;
        }
        this.confetti.spawn({
          x: s.x, y: s.toward ? 6 : 1.5, z: s.z, vx, vy: s.up * (0.6 + Math.random() * 0.6), vz,
          color: this.confettiColors[i % this.confettiColors.length],
          size: 0.32 + Math.random() * 0.18, grow: 1, life: 3 + Math.random() * 1.5, alpha: 1, drag: 1.4, gravity: -4.5,
        });
      }
    }
  }

  /** 0..1: how close the raft is to spikes (mines, logs, maces, spiked banks...) or a crusher coming down. */
  fearFor(rs, t, r) {
    let fear = 0;
    for (const o of this.hazards) {
      let d;
      if (o.type === 'crusher') {
        const st = crusherState(o, t).state;
        if (st === 'up' || st === 'rise') continue;
        d = Math.hypot(rs.x - o.wx, rs.z - o.wz) - o.size * 0.6 - RAFT_RADIUS;
      } else {
        // Skip far ones cheaply before the exact distance.
        if (Math.abs(rs.x - o.wx) > 20 || Math.abs(rs.z - o.wz) > 20) continue;
        d = spikeGap(o, rs.x, rs.z, t, RAFT_RADIUS) + 0.4;
      }
      fear = Math.max(fear, 1 - Math.max(0, d - 0.5) / 4.5);
    }
    if (this.spikes.length && r) {
      const pr = this.track.project(rs.x, rs.z, r.hint, r.proj);
      r.hint = pr.i;
      const sides = bankSpikes(this.spikes, pr.s);
      if (pr.lateral > 0 ? sides.right : sides.left) {
        const d = pr.w / 2 - Math.abs(pr.lateral) - RAFT_RADIUS - SPIKE_BANK.reach;
        fear = Math.max(fear, 1 - Math.max(0, d - 0.3) / 3);
      }
    }
    return fear;
  }

  /** Camera mood: low near the finish and crushers, in slow-mo and replays; back off in rapids. */
  updateMood() {
    const focus = this.replay ? [this.replay.raft] : this.follow === null ? this.rafts.map((_, i) => i) : [this.follow];
    let drama = 0;
    let pull = 0;
    for (const i of focus) {
      const rs = this.state.rafts[i];
      const r = this.rafts[i];
      if (!rs || !r) continue;
      const pr = this.track.project(rs.x, rs.z, r.hint, r.proj);
      r.hint = pr.i;
      pull = Math.max(pull, Math.min(1, Math.max(0, (pr.flow - 1.1) / 0.9)));
      if (this.track.finish != null) {
        const toGo = this.track.finish - pr.s;
        if (toGo < 22 && toGo > -20) drama = Math.max(drama, 0.7);
      }
      if (rs.finishMs >= 0) drama = Math.max(drama, 0.6);
      for (const c of this.crushers) if (Math.hypot(rs.x - c.wx, rs.z - c.wz) < c.size + 9) drama = Math.max(drama, 0.55);
    }
    if (this.scale < 0.9) drama = 1;
    if (this.replay) drama = Math.max(drama, 0.8);
    this.rig.mood(drama, this.state.race != null && this.state.race < 0 ? 0 : pull);
  }

  /** Race clock in seconds (negative during the countdown), or null in free play. */
  raceTime() {
    return this.state.race;
  }

  /** Per raft: { progress 0..1, cp, finishMs, color }. */
  raceInfo() {
    return this.state.rafts.map((r, i) => ({ progress: r.progress, cp: r.cp, finishMs: r.finishMs, color: this.rafts[i].color, resets: r.resets }));
  }

  /** Puff + splash where a raft got spiked or squashed. */
  resetBurst(x, z, kind, color) {
    const c = new THREE.Color(kind === 'spike' ? '#b06cff' : color || '#ffffff');
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = 2 + Math.random() * 5;
      this.splash.spawn({ x, y: 0.4, z, vx: Math.cos(a) * v, vy: 4 + Math.random() * 6, vz: Math.sin(a) * v, color: i % 3 ? this.white : c, size: 0.4 + Math.random() * 0.4, grow: 0.8, life: 0.9 + Math.random() * 0.4, alpha: 1, gravity: -14 });
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      this.smoke.spawn({ x, y: 0.8, z, vx: Math.cos(a) * 2, vy: 1 + Math.random(), vz: Math.sin(a) * 2, color: c, size: 1.2, grow: 3, life: 1.2, alpha: 0.8, drag: 2 });
    }
  }

  updateTargets() {
    this.state.rafts.forEach((r, i) => this.targets[i].set(r.x, 0, r.z));
  }

  /** What the camera(s) frame: every raft, or just the followed one. */
  camTargets() {
    return this.follow === null ? this.targets : [this.targets[this.follow] || this.targets[0]];
  }

  /** Advance one frame. dt = real seconds; effects run at game speed (slow in slow-mo and replays). */
  update(real) {
    if (this.replay) this.advanceReplay(real);
    this.state = this.sampleState();
    this.scale = this.state.scale ?? 1;
    const dt = real * this.scale * (this.replay ? REPLAY_SPEED : 1);
    this.t += dt;
    const t = this.t;
    const clock = this.state.o ?? this.state.t ?? 0;
    this.state.rafts.forEach((rs, i) => {
      const view = this.rafts[i].view;
      view.setFear(rs.sinking ? 0 : this.fearFor(rs, clock, this.rafts[i]));
      view.sync(dt, t, rs);
      // Blink while immune after a reset.
      view.group.visible = !rs.ghost || Math.floor(t * 10) % 2 === 0;
    });
    const center = this.rig.merged.center;
    this.river.update(dt, t, this.state.dyn, center);
    for (const slam of this.obstacles.update(dt, clock)) this.onSlam(slam);

    // A stream the server says has ended must not keep sounding.
    const latest = this.replay ? this.replay.last : this.latest;
    if (latest) {
      for (const r of latest.rafts) for (const m of r.members) if (!m.tooting && this.sound.isPlaying(m.id)) this.sound.stop(m.id);
    }

    this.emitSmoke(dt);
    this.emitWake(dt);
    this.smoke.update(dt);
    this.splash.update(dt);
    this.confetti.update(dt);
    this.updateTargets();
    this.updateMood();
    if (this.replay) this.rig.update(real, this.follow === null ? this.targets : [this.targets[this.replay.raft]], this.follow === null ? this.replay.raft : null);
    else this.rig.update(real, this.camTargets());
  }

  /** A crusher hit the water: splash ring, thud (louder nearby), shake if close. */
  onSlam({ x, z, size }) {
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = size * 0.6;
      this.splash.spawn({ x: x + Math.cos(a) * r, y: 0.2, z: z + Math.sin(a) * r, vx: Math.cos(a) * 4, vy: 3 + Math.random() * 3, vz: Math.sin(a) * 4, color: this.white, size: 0.45, grow: 0.6, life: 0.7, alpha: 0.95, gravity: -14 });
    }
    const d = Math.hypot(x - this.rig.merged.center.x, z - this.rig.merged.center.z);
    if (d < 45) {
      this.sound.slam(1 - d / 45);
      if (d < 18) this.rig.shake(0.25 * (1 - d / 18));
    }
  }

  emitSmoke(dt) {
    this.state.rafts.forEach((rs, ri) => {
      const view = this.rafts[ri].view;
      for (const m of rs.members) {
        if (!m.tooting) continue;
        const p = this.players.get(m.id);
        p.puffClock -= dt;
        if (p.puffClock > 0) continue;
        p.puffClock = this.preset.puffEvery;
        const a = m.angle - rs.yaw; // seat angle in world x/z
        const ox = Math.cos(a);
        const oz = Math.sin(a);
        const r = SEAT_RADIUS + 0.4;
        const side = (Math.random() - 0.5) * 1.4;
        const speed = 2.4 + Math.random() * 1.4;
        this.smoke.spawn({
          x: rs.x + ox * r,
          y: view.group.position.y + DECK_Y + 0.45,
          z: rs.z + oz * r,
          vx: ox * speed - oz * side + rs.vx * 0.4,
          vy: 0.3 + Math.random() * 0.5,
          vz: oz * speed + ox * side + rs.vz * 0.4,
          color: p.color,
          size: 0.75 + Math.random() * 0.3,
          grow: 3.2,
          life: 1.3 + Math.random() * 0.4,
          alpha: 0.85,
          drag: 1.8,
          gravity: 0.35,
        });
      }
    });
  }

  emitWake(dt) {
    this.state.rafts.forEach((rs, ri) => {
      const r = this.rafts[ri];
      const speed = Math.hypot(rs.vx, rs.vz);
      r.wakeClock -= dt;
      if (speed < 0.7 || r.wakeClock > 0) return;
      r.wakeClock = 0.05;
      const bx = -rs.vx / speed;
      const bz = -rs.vz / speed;
      for (const side of [-1, 1]) {
        const lat = side * (RAFT_RADIUS * 0.7 + Math.random() * 0.5);
        this.splash.spawn({
          x: rs.x + bx * (RAFT_RADIUS * 0.75) - bz * lat,
          y: 0.08,
          z: rs.z + bz * (RAFT_RADIUS * 0.75) + bx * lat,
          vx: -bz * side * 0.6,
          vz: bx * side * 0.6,
          color: this.white,
          size: 0.45 + Math.random() * 0.2,
          grow: 2.4,
          life: 1.5,
          alpha: Math.min(0.75, speed / 5),
          drag: 1.2,
        });
      }
    });
  }

  /** Foam rings nearest to what this camera is looking at. */
  updateFoam(c) {
    const circles = this.state.rafts.map((r) => ({ x: r.x, z: r.z, r: RAFT_RADIUS * 0.97 }));
    const rest = this.river.foam().concat(this.obstacles.foam());
    rest.sort((a, b) => (a.x - c.x) ** 2 + (a.z - c.z) ** 2 - ((b.x - c.x) ** 2 + (b.z - c.z) ** 2));
    this.water.setFoam(circles.concat(rest).slice(0, MAX_FOAM));
  }

  /** Draw every viewport (one, or side by side when split). */
  render(renderer, width, height) {
    const views = this.rig.views();
    renderer.setScissorTest(views.length > 1);
    for (const v of views) {
      const x = Math.round(v.x * width);
      const w = Math.round((v.x + v.w) * width) - x;
      const camera = v.camera;
      const own = v.cam.camera; // its chase cam frames for this shape (tall halves = portrait framing)
      if (own.aspect !== w / height) {
        own.aspect = w / height;
        own.updateProjectionMatrix();
      }
      if (v.e != null) {
        // A half: crop of a wider frame that shrinks to the half as it glides (e: 0 -> 1).
        const full = width + (w - width) * v.e;
        camera.aspect = full / height;
        camera.setViewOffset(full, height, x * (1 - v.e), 0, w, height);
      }
      this.water.update(this.t, v.cam.center);
      this.updateFoam(v.cam.center);
      this.river.unblock(camera.position, v.cam.center);
      this.obstacles.unblock(camera.position);
      renderer.setViewport(x, 0, w, height);
      renderer.setScissor(x, 0, w, height);
      renderer.render(this.scene, camera);
    }
    renderer.setScissorTest(false);
    this.views = views;
  }

  /** The viewport a player shows up in (for name tags). */
  viewOf(id) {
    const views = this.views || this.rig.views();
    if (views.length === 1) return { camera: views[0].camera, x: 0, w: 1 };
    const v = views[this.players.get(id)?.raft ?? 0] || views[0];
    return { camera: v.camera, x: v.x, w: v.w };
  }

  /** World position of a player's head, for name tags (after render). */
  headOf(id, out) {
    const p = this.players.get(id);
    return p ? p.view.headPosition(id, out) : out.set(0, -999, 0);
  }

  /** Gas level of each player, for the HUD. */
  gasOf(id) {
    for (const r of this.state.rafts) {
      const m = r.members.find((x) => x.id === id);
      if (m) return { level: m.gas, empty: m.empty, tooting: m.tooting };
    }
    return null;
  }

  dispose() {
    const r = this.replay;
    this.replay = null;
    r?.done();
    this.confetti.dispose();
    this.sound.stopAll();
    for (const r of this.rafts) r.view.dispose();
    this.water.dispose();
    this.smoke.dispose();
    this.splash.dispose();
    disposeTree(this.scene);
  }
}
