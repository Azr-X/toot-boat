// Smooth motion from ~30 Hz server snapshots: keeps the last few, and
// renders a little in the past (`delay`) so there are always two snapshots
// to blend between. If the next one is late, it extrapolates briefly from
// the last known velocities instead of freezing.

import { decodeSnapshot } from '../../shared/sim/snapshot.js';

const KEEP = 30;
const MAX_EXTRAPOLATE = 0.15; // seconds

export class SnapshotBuffer {
  /** @param {{ order: string[][], delay?: number, keep?: number }} o order = player ids per raft, by seat */
  constructor({ order, delay = 0.05, keep = KEEP }) {
    this.keep = keep;
    this.order = order;
    this.delay = Number(new URLSearchParams(location.search).get('interp')) / 1000 || delay;
    this.snaps = [];
    this.offset = null; // server clock - local clock, from the fastest arrivals
    this.match = null;
  }

  get ready() {
    return this.snaps.length > 0;
  }

  /** @returns {object} the decoded snapshot (its events are handled by the caller) */
  push(raw, now) {
    const snap = decodeSnapshot(raw, this.order);
    if (this.match !== null && snap.g !== this.match) this.snaps.length = 0; // new match
    this.match = snap.g;
    const sample = snap.t - now;
    // Track the earliest-arriving packets; drift slowly so clock skew can't build up.
    if (this.offset === null || sample > this.offset || this.snaps.length === 0) this.offset = sample;
    else this.offset += (sample - this.offset) * 0.002;
    const last = this.snaps[this.snaps.length - 1];
    if (!last || snap.t > last.t) this.snaps.push(snap);
    if (this.snaps.length > this.keep) this.snaps.shift();
    return snap;
  }

  /**
   * Snapshots around the render time.
   * @returns {{ a: object, b: object, u: number, extra: number } | null}
   *   blend a -> b by u, then push forward by `extra` seconds using velocities
   */
  sample(now) {
    return this.sampleAt(now + this.offset - this.delay);
  }

  /** Snapshots around server time rt (replays drive this with their own clock). */
  sampleAt(rt) {
    const s = this.snaps;
    if (!s.length) return null;
    const last = s[s.length - 1];
    if (rt >= last.t) return { a: last, b: last, u: 0, extra: Math.min(MAX_EXTRAPOLATE, rt - last.t) };
    if (rt <= s[0].t) return { a: s[0], b: s[0], u: 0, extra: 0 };
    let i = s.length - 2;
    while (i > 0 && s[i].t > rt) i--;
    const a = s[i];
    const b = s[i + 1];
    return { a, b, u: (rt - a.t) / (b.t - a.t), extra: 0 };
  }
}
