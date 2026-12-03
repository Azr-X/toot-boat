// A river built from a level's track segments: straights and curves, each
// with an optional width and current. Sampled every meter into a centerline
// that the server uses for banks, current, checkpoints and progress, and the
// clients use for scenery and the camera direction.
//
// Coordinates: meters on the water plane. The river starts at (0, 0) flowing
// toward -z. "s" = distance along the river from the start; "x" (lateral) =
// meters to the right of the centerline, looking downstream. Headings are
// angles in x/z, atan2(z, x). A curve with a positive angle turns right.

export const START_S = 7; // where rafts start, meters from the top of the river
const STEP = 1;
const DEG = Math.PI / 180;

const smooth = (u) => u * u * (3 - 2 * u);

export class Track {
  constructor(level) {
    const pts = [];
    let x = 0;
    let z = 0;
    let h = -Math.PI / 2;
    let w = level.width ?? 16;
    let s = 0;
    const defCurrent = level.current ?? 0.5;
    pts.push({ x, z, h, w, s, current: level.track[0]?.current ?? defCurrent });
    for (const seg of level.track) {
      const turn = seg.type === 'curve' ? seg.angle * DEG : 0;
      const len = seg.type === 'curve' ? Math.abs(turn) * seg.radius : seg.length;
      const w0 = w;
      const w1 = seg.width ?? w;
      const n = Math.max(1, Math.ceil(len / STEP));
      const ds = len / n;
      const dh = turn / n;
      const current = seg.current ?? defCurrent;
      for (let i = 1; i <= n; i++) {
        const hm = h + dh / 2;
        x += Math.cos(hm) * ds;
        z += Math.sin(hm) * ds;
        h += dh;
        s += ds;
        w = w0 + (w1 - w0) * smooth(i / n);
        pts.push({ x, z, h, w, s, current });
      }
    }
    this.pts = pts;
    this.length = s;
    // Camera / "up on screen" direction: the heading averaged over a stretch
    // a little behind to well ahead, so the view turns before a bend.
    for (let i = 0; i < pts.length; i++) {
      let sum = 0;
      let k = 0;
      for (let j = Math.max(0, i - 4); j <= Math.min(pts.length - 1, i + 12); j++, k++) sum += pts[j].h;
      pts[i].vh = sum / k;
      // Ease current changes over a few meters.
      let c = 0;
      let kc = 0;
      for (let j = Math.max(0, i - 3); j <= Math.min(pts.length - 1, i + 3); j++, kc++) c += pts[j].current;
      pts[i].flow = c / kc;
    }
    this.finish = level.freeplay ? null : level.finish ?? this.length - 12;
    this.checkpoints = level.freeplay ? [] : [...(level.checkpoints || [])].sort((a, b) => a - b);
  }

  /** Index of the last sample at or before s. */
  indexAt(s) {
    const P = this.pts;
    if (s <= 0) return 0;
    if (s >= this.length) return P.length - 1;
    let lo = 0;
    let hi = P.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (P[mid].s <= s) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  /** Centerline point at s, plus `lateral` meters to the right. */
  point(s, lateral = 0, out = {}) {
    const P = this.pts;
    const i = this.indexAt(s);
    const a = P[i];
    const b = P[Math.min(P.length - 1, i + 1)];
    const u = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
    const h = a.h + (b.h - a.h) * u;
    const extra = s < 0 ? s : s > this.length ? s - this.length : 0; // past either end: keep going straight
    out.h = h;
    out.w = a.w + (b.w - a.w) * u;
    out.vh = a.vh + (b.vh - a.vh) * u;
    out.x = a.x + (b.x - a.x) * u + Math.cos(h) * extra - Math.sin(h) * lateral;
    out.z = a.z + (b.z - a.z) * u + Math.sin(h) * extra + Math.cos(h) * lateral;
    return out;
  }

  /**
   * Where a world point is relative to the river. `hint` = sample index from
   * the last call for the same body (searches nearby only), or -1.
   * @returns out { i, s, lateral, h, vh, w, flow, rx, rz }  (rx, rz) = unit vector to the right
   */
  project(x, z, hint = -1, out = {}) {
    const P = this.pts;
    let lo = 0;
    let hi = P.length - 1;
    if (hint >= 0) {
      lo = Math.max(0, hint - 10);
      hi = Math.min(P.length - 1, hint + 10);
    }
    let best = lo;
    let bd = Infinity;
    for (let i = lo; i <= hi; i++) {
      const d = (P[i].x - x) ** 2 + (P[i].z - z) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    // Hit the edge of the window: something moved far (teleport); look everywhere.
    if (hint >= 0 && ((best === lo && lo > 0) || (best === hi && hi < P.length - 1))) return this.project(x, z, -1, out);
    const p = P[best];
    const fx = Math.cos(p.h);
    const fz = Math.sin(p.h);
    const dx = x - p.x;
    const dz = z - p.z;
    out.i = best;
    out.s = p.s + dx * fx + dz * fz;
    out.lateral = dx * -fz + dz * fx;
    out.h = p.h;
    out.vh = p.vh;
    out.w = p.w;
    out.flow = p.flow;
    out.rx = -fz;
    out.rz = fx;
    return out;
  }
}

const cache = new WeakMap();
/** The (cached) Track for a level. */
export function trackOf(level) {
  if (!cache.has(level)) cache.set(level, new Track(level));
  return cache.get(level);
}
