// Compact game-state snapshots, sent by the server ~30 times a second.
// Numbers are rounded and packed into arrays to keep messages small.
//
// { g: match id, t: real ms since the match began (interpolation clock),
//   o: game ms (obstacle clock; runs slow during slow-mo), z: time scale if < 1,
//   e: events since last snapshot,
//   r: per raft [x, z, yaw, vx, vz, spin, thrustX, thrustZ,
//                then per crew member (by seat): angle, flags, gas%],
//   d: per dynamic body (beach ball) [x, z, vx, vz] flattened,
//   k: race clock in ms (negative during the countdown; absent in free play),
//   p: per raft [progress 0..1000, last checkpoint (-1 = start), finish ms (-1),
//                resets, state 0 normal | 1 ghost (blinking) | 2 sinking] flattened }
//
// Events: ['t', id] toot started, ['s', id] stopped, ['x', id] ran dry,
// ['b', id] walked into a neighbour, ['h', raft, x, z, speed, ball 0|1] hit,
// ['c', n] countdown (4 = get ready, 3, 2, 1, 0 = GO), ['k', raft, checkpoint] checkpoint,
// ['f', raft, ms, place] finished, ['r', raft, 'crush'|'spike', x, z] sent
// back to the checkpoint from x, z.

export const FLAG = { TOOT: 1, WALK: 2, EMPTY: 4 };
const RAFT_FIELDS = 8;
const MEMBER_FIELDS = 3;

const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

export function encodeSnapshot(sim) {
  return {
    t: Math.round(sim.wall * 1000),
    o: Math.round(sim.t * 1000),
    z: sim.timeScale < 0.999 ? Math.round(sim.timeScale * 100) / 100 : undefined,
    r: sim.rafts.map((s) => {
      const b = s.body;
      const out = [r2(b.position.x), r2(b.position.z), r3(s.yaw), r2(b.velocity.x), r2(b.velocity.z), r3(b.angularVelocity.y), Math.round(s.thrust.x), Math.round(s.thrust.z)];
      for (const m of s.crew.members) {
        const tank = s.tanks.get(m.id);
        const flags = (tank.flowing ? FLAG.TOOT : 0) | (m.dir && !m.blocked ? FLAG.WALK : 0) | (tank.empty ? FLAG.EMPTY : 0);
        out.push(r3(m.angle), flags, Math.round(tank.level * 100));
      }
      return out;
    }),
    d: sim.dynamic.flatMap((b) => [r2(b.position.x), r2(b.position.z), r2(b.velocity.x), r2(b.velocity.z)]),
    k: sim.freeplay ? undefined : Math.round(sim.raceT * 1000),
    p: sim.rafts.flatMap((s) => [Math.round(sim.progress(s) * 1000), s.cp, s.finishT == null ? -1 : Math.round(s.finishT * 1000), s.resets, s.sinking > 0 ? 2 : s.ghost > 0 ? 1 : 0]),
  };
}

/**
 * Unpack a snapshot. `order` = player ids per raft, by seat (see bySeat).
 * @returns {{ g, t: number (s), rafts: object[], dyn: object[], events: any[] }}
 */
export function decodeSnapshot(snap, order) {
  const rafts = snap.r.map((a, i) => {
    const members = [];
    const ids = order[i] || [];
    for (let k = 0; k < ids.length; k++) {
      const o = RAFT_FIELDS + k * MEMBER_FIELDS;
      const flags = a[o + 1] | 0;
      members.push({ id: ids[k], angle: a[o], tooting: Boolean(flags & FLAG.TOOT), walking: Boolean(flags & FLAG.WALK), empty: Boolean(flags & FLAG.EMPTY), gas: a[o + 2] / 100 });
    }
    const q = (snap.p || []).slice(i * 5, i * 5 + 5);
    return {
      x: a[0], z: a[1], yaw: a[2], vx: a[3], vz: a[4], spin: a[5], tx: a[6], tz: a[7], members,
      progress: (q[0] || 0) / 1000, cp: q[1] ?? -1, finishMs: q[2] ?? -1, resets: q[3] || 0, ghost: q[4] === 1, sinking: q[4] === 2,
    };
  });
  const dyn = [];
  for (let k = 0; k + 3 < snap.d.length; k += 4) dyn.push({ x: snap.d[k], z: snap.d[k + 1], vx: snap.d[k + 2], vz: snap.d[k + 3] });
  return { g: snap.g, t: snap.t / 1000, o: (snap.o ?? snap.t) / 1000, scale: snap.z ?? 1, race: snap.k == null ? null : snap.k / 1000, rafts, dyn, events: snap.e || [] };
}
