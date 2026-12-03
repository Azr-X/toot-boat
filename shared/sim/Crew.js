// The players sitting on one raft, as angles around its rim.
//
// Players scoot around the rim with their phone's ↺ / ↻ buttons. They can
// never pass a neighbour: each one moves only within the gap to the players
// on either side, keeping at least `minGap` radians apart. So the seating
// order never changes, but the spacing does, which lets any crew size aim a
// push in any direction.
//
// Angles follow shared/seats.js: radians, clockwise on screen (y down).
// A fart pushes the raft straight away from the seat, through the center,
// so it moves the raft without spinning it.
//
// Pure logic, no DOM or physics, so it is unit-tested directly.
// Runs on the server as part of the simulation.

import { seatAngle } from '../seats.js';

export const CREW_DEFAULTS = {
  minGap: 0.6, // radians between neighbours (~34°): characters can't overlap
  speed: 1.9, // radians per second while holding a scoot button (~110°/s)
  // Slide-to-steer: you walk to the spot on the rim your thumb points at,
  // and stop once within this many radians of it (~11°).
  stickStop: 0.2,
};

const TAU = Math.PI * 2;
/** Wrap an angle into [0, 2π). */
export const wrapAngle = (a) => ((a % TAU) + TAU) % TAU;
/** Signed shortest turn from angle a to angle b, in [-π, π). */
export const angleDiff = (a, b) => wrapAngle(b - a + Math.PI) - Math.PI;

/** Players in crew order (by seat, clockwise). Clients use it to read snapshots. */
export const bySeat = (players) => [...players].sort((a, b) => a.seat - b.seat);

export class Crew {
  /**
   * @param {{ id: string, seat: number }[]} players
   * @param {number} seatCount
   */
  constructor(players, seatCount, opts = {}) {
    this.opts = { ...CREW_DEFAULTS, ...opts };
    // Seat order is clockwise, and it stays that way forever (no passing).
    this.members = bySeat(players).map((p) => ({ id: p.id, angle: wrapAngle(seatAngle(p.seat, seatCount)), dir: 0, blocked: false }));
    this.byId = new Map(this.members.map((m) => [m.id, m]));
  }

  has(id) {
    return this.byId.has(id);
  }

  /** -1 = scoot counter-clockwise (↺), 1 = clockwise (↻), 0 = stay. */
  setDir(id, dir) {
    const m = this.byId.get(id);
    if (m) m.dir = Math.sign(dir) || 0;
  }

  /**
   * Slide-to-steer: which way round the rim takes this player to the spot
   * the thumb points at (shorter way; counter-clockwise if dead opposite).
   * The slide is in screen axes (y down). viewRotation = how far the raft is
   * turned on screen (0 for the top-down toot test; the raft's yaw relative
   * to the camera in the 3D game). Returns -1, 0 or 1, ready for setDir.
   */
  stickDir(id, stick, viewRotation = 0) {
    const a = this.angleOf(id);
    if (a === undefined || !stick) return 0;
    const target = Math.atan2(stick.y, stick.x) - viewRotation; // raft-relative
    const turn = angleDiff(a, target);
    if (Math.abs(turn) < this.opts.stickStop) return 0;
    return turn >= 0 ? 1 : -1;
  }

  angleOf(id) {
    return this.byId.get(id)?.angle;
  }

  /** Unit vector of the push a fart from this seat gives the raft (seat → center). */
  pushDir(id) {
    const a = this.angleOf(id);
    if (a === undefined) return { x: 0, y: 0 };
    return { x: -Math.cos(a), y: -Math.sin(a) };
  }

  /** Free space (radians) between member i and its neighbour in direction dir. */
  gap(i, dir) {
    const n = this.members.length;
    if (n < 2) return Infinity;
    const me = this.members[i];
    const other = this.members[(i + (dir > 0 ? 1 : -1) + n) % n];
    return dir > 0 ? wrapAngle(other.angle - me.angle) : wrapAngle(me.angle - other.angle);
  }

  /**
   * Advance by dt seconds.
   * @returns {{ moved: boolean, bumped: string[] }} bumped = players who just
   *   walked into a neighbour (for a little vibration on their phone).
   */
  update(dt) {
    const { speed, minGap } = this.opts;
    let moved = false;
    const bumped = [];
    this.members.forEach((m, i) => {
      if (!m.dir) {
        m.blocked = false;
        return;
      }
      const want = speed * dt;
      const room = Math.max(0, this.gap(i, m.dir) - minGap);
      const step = Math.min(want, room);
      const blocked = room < want;
      if (blocked && !m.blocked) bumped.push(m.id);
      m.blocked = blocked;
      if (step > 1e-6) {
        m.angle = wrapAngle(m.angle + m.dir * step);
        moved = true;
      }
    });
    return { moved, bumped };
  }

  /** { playerId: angle } rounded for sending to phones. */
  snapshot() {
    const out = {};
    for (const m of this.members) out[m.id] = Math.round(m.angle * 1000) / 1000;
    return out;
  }
}
