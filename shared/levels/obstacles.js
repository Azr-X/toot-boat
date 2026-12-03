// The obstacle library: what each obstacle type is, where it sits and how
// it moves. Pure math with no physics or drawing, so the server (physics,
// hazards) and the clients (3D models) agree exactly. Moving obstacles are a
// function of the match clock t (seconds), so nothing about them needs to be
// sent over the network.
//
// Every obstacle in a level's JSON has { type, s, x }: s = meters down the
// river, x = meters right of the centerline (negative = left). Types:
//
//   rock     { r }                        bump. Static boulder.
//   gate     { w }                        bump. Two buoys w apart (a gate to steer through).
//   gap      { gap, thickness }           bump. Walls from both banks, opening `gap` wide centered on x.
//   spinner  { length, speed, phase, arms, spikes }  bump. A paddle arm turning around a post (speed rad/s,
//            sign = direction). arms: 2 = a cross. spikes: true = HAZARD (touch an arm = back to checkpoint).
//   wall     { length, travel, period, phase, thickness }  bump. A floating barrier sliding across the river.
//   crusher  { size, period, phase, hold }  HAZARD. A press that slams down; caught under it = back to checkpoint.
//   mine     { r, orbit, speed, phase }   HAZARD. Spiky float, optionally circling; touch = back to checkpoint.
//   spikelog { length, angle }            HAZARD. A spiked log lying across the river, centered on x (angle in
//            degrees: 0 = straight across, + = its right end further downstream). May poke into a bank.
//   mace     { r, travel, period, phase } HAZARD. A spiked ball swinging across the river from an overhead beam,
//            `travel` meters end to end.
//
// Spiked banks are not obstacles: a level's `spikes` list ({ from, to, side })
// makes stretches of bank deadly to touch (bankSpikes below, Simulation.js).
//
// Phases are fractions of a cycle (0..1) for wall/crusher, radians for spinner/mine.

export const OBSTACLE_DEFAULTS = {
  rock: { r: 1.5 },
  gate: { w: 7 },
  gap: { gap: 8, thickness: 1.5 },
  spinner: { length: 8, speed: 1, phase: 0, arms: 1, spikes: false },
  wall: { length: 6, travel: 6, period: 4, phase: 0, thickness: 1 },
  crusher: { size: 5, period: 4.5, phase: 0, hold: 1 },
  mine: { r: 0.9, orbit: 0, speed: 1, phase: 0 },
  spikelog: { length: 6, angle: 0 },
  mace: { r: 1.1, travel: 9, period: 3.2, phase: 0 },
};
export const OBSTACLE_TYPES = Object.keys(OBSTACLE_DEFAULTS);
export const HAZARDS = { crusher: 'crush', mine: 'spike', spikelog: 'spike', mace: 'spike' };
/** Does touching this (placed) obstacle send a raft back? */
export const isHazard = (o) => Boolean(HAZARDS[o.type] || (o.type === 'spinner' && o.spikes));

export const BUOY_R = 0.55;
export const LOG_R = 0.45; // spiked log radius; its spikes reach SPIKE_TIP from the log's axis
export const SPIKE_TIP = 1.0;
// Spiked banks: spike tips stick this far into the water; a raft whose rim
// comes within SPIKE_BANK.reach of the bank is caught (a little forgiving).
export const SPIKE_BANK = { tip: 1.0, reach: 0.75 };
// Mace: the ball hangs MACE_ARM below a pivot on a beam MACE_PIVOT_Y up.
export const MACE_ARM = 9.5;
export const MACE_PIVOT_Y = MACE_ARM + 0.9;
export const SPINNER_POST_R = 0.7;
export const SPINNER_ARM_HALF_THICK = 0.4;
// Crusher timing (seconds): warning before the slam, the slam, the rise.
export const CRUSH = { warn: 1.2, slam: 0.18, rise: 0.9 };

/**
 * Fill in defaults and world placement: { ...o, wx, wz, h (river heading), rw (river width) }.
 * @param {object} o obstacle from the level JSON
 * @param {import('./track.js').Track} track
 */
export function placeObstacle(o, track) {
  const d = { ...OBSTACLE_DEFAULTS[o.type], ...o };
  const p = track.point(d.s, d.x || 0);
  return { ...d, x: d.x || 0, wx: p.x, wz: p.z, h: p.h, rw: p.w };
}

/** Unit vectors along (f) and across to the right (r) of the river at an obstacle. */
export const axes = (o) => ({ fx: Math.cos(o.h), fz: Math.sin(o.h), rx: -Math.sin(o.h), rz: Math.cos(o.h) });

/** Spinner arm angle (x/z heading of the arm) at time t. */
export const spinnerAngle = (o, t) => o.h + o.phase + o.speed * t;

/** Moving wall: lateral offset from its center at time t, and its speed. */
export function wallOffset(o, t) {
  const k = (2 * Math.PI) / o.period;
  const a = k * t + o.phase * 2 * Math.PI;
  return { offset: Math.sin(a) * (o.travel / 2), speed: Math.cos(a) * (o.travel / 2) * k };
}

/** World position of a moving wall's center at time t. */
export function wallPosition(o, t) {
  const { offset, speed } = wallOffset(o, t);
  const { rx, rz } = axes(o);
  return { x: o.wx + rx * offset, z: o.wz + rz * offset, vx: rx * speed, vz: rz * speed };
}

/**
 * Crusher state at time t.
 * @returns {{ lift: number (0 = down on the water, 1 = fully up), state: 'up'|'warn'|'slam'|'down'|'rise',
 *   warn: number (0..1 as the slam nears), crushing: boolean, solid: boolean }}
 */
export function crusherState(o, t) {
  const P = o.period;
  const u = (((t / P + o.phase) % 1) + 1) % 1 * P;
  const up = Math.max(0.5, P - o.hold - CRUSH.slam - CRUSH.rise);
  if (u < up) {
    const warn = Math.max(0, 1 - (up - u) / CRUSH.warn);
    return { lift: 1, state: warn > 0 ? 'warn' : 'up', warn, crushing: false, solid: false };
  }
  if (u < up + CRUSH.slam) {
    const k = (u - up) / CRUSH.slam;
    return { lift: 1 - k * k, state: 'slam', warn: 1, crushing: k > 0.7, solid: false };
  }
  if (u < up + CRUSH.slam + o.hold) {
    const since = u - up - CRUSH.slam;
    return { lift: 0, state: 'down', warn: 0, crushing: since < 0.08, solid: true };
  }
  const k = (u - up - CRUSH.slam - o.hold) / CRUSH.rise;
  return { lift: k * k * (3 - 2 * k), state: 'rise', warn: 0, crushing: false, solid: k < 0.25 };
}

/** Spiked log end points (world x/z). */
export function logEnds(o) {
  const { fx, fz, rx, rz } = axes(o);
  const a = ((o.angle || 0) * Math.PI) / 180;
  const ux = rx * Math.cos(a) + fx * Math.sin(a);
  const uz = rz * Math.cos(a) + fz * Math.sin(a);
  const h = o.length / 2;
  return { ax: o.wx - ux * h, az: o.wz - uz * h, bx: o.wx + ux * h, bz: o.wz + uz * h, ux, uz };
}

/** Swinging mace at time t: ball center (world x/z, height y) and swing angle (radians, + = to the right). */
export function macePosition(o, t) {
  const swing = Math.asin(Math.min(0.95, o.travel / 2 / MACE_ARM));
  const a = swing * Math.sin(2 * Math.PI * (t / o.period + o.phase));
  const off = MACE_ARM * Math.sin(a);
  const { rx, rz } = axes(o);
  return { x: o.wx + rx * off, z: o.wz + rz * off, y: MACE_PIVOT_Y - MACE_ARM * Math.cos(a), angle: a };
}

/** Distance from point (x, z) to segment a-b. */
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(x - ax - dx * k, z - az - dz * k);
}

/**
 * How far a raft's rim (raft centered at x, z with radius R) is from the
 * deadly part of a spiky obstacle at time t: < 0 = caught. Includes a little
 * forgiveness, and fires before the raft bumps the solid part. Infinity for
 * obstacles that aren't spiky (crushers have their own rule).
 */
export function spikeGap(o, x, z, t, R) {
  switch (o.type) {
    case 'mine': {
      const p = minePosition(o, t);
      return Math.hypot(x - p.x, z - p.z) - o.r - R * 0.85;
    }
    case 'mace': {
      const p = macePosition(o, t);
      return Math.hypot(x - p.x, z - p.z) - o.r - R * 0.8;
    }
    case 'spikelog': {
      const e = logEnds(o);
      return segDist(x, z, e.ax, e.az, e.bx, e.bz) - R - (SPIKE_TIP - 0.3);
    }
    case 'spinner': {
      if (!o.spikes) return Infinity;
      let d = Infinity;
      for (let i = 0; i < (o.arms === 2 ? 2 : 1); i++) {
        const a = spinnerAngle(o, t) + (i * Math.PI) / 2;
        const ux = (Math.cos(a) * o.length) / 2;
        const uz = (Math.sin(a) * o.length) / 2;
        d = Math.min(d, segDist(x, z, o.wx - ux, o.wz - uz, o.wx + ux, o.wz + uz));
      }
      return d - R - 0.7;
    }
    default:
      return Infinity;
  }
}

/**
 * Spiked banks at distance s: { left, right } booleans.
 * @param {Array<{ from: number, to: number, side: 'left'|'right'|'both' }>} spikes level.spikes
 */
export function bankSpikes(spikes, s) {
  let left = false;
  let right = false;
  for (const k of spikes || []) {
    if (s < k.from || s > k.to) continue;
    if (k.side !== 'right') left = true;
    if (k.side !== 'left') right = true;
  }
  return { left, right };
}

/** Mine center at time t. */
export function minePosition(o, t) {
  if (!o.orbit) return { x: o.wx, z: o.wz };
  const a = o.phase + o.speed * t;
  return { x: o.wx + Math.cos(a) * o.orbit, z: o.wz + Math.sin(a) * o.orbit };
}

/** The two wall pieces of a gap, as boxes { cx, cz (world), halfAcross, halfAlong }. */
export function gapPieces(o) {
  const { rx, rz } = axes(o);
  const half = o.rw / 2 + 1.5; // reach into the bank
  const left = { a: -half, b: o.x - o.gap / 2 };
  const right = { a: o.x + o.gap / 2, b: half };
  return [left, right]
    .filter((p) => p.b - p.a > 0.2)
    .map((p) => {
      const mid = (p.a + p.b) / 2 - o.x;
      return { cx: o.wx + rx * mid, cz: o.wz + rz * mid, halfAcross: (p.b - p.a) / 2, halfAlong: o.thickness / 2 };
    });
}

/** How far across (meters from its x) an obstacle can reach, for level checks. */
export function lateralReach(o) {
  switch (o.type) {
    case 'rock':
      return o.r;
    case 'gate':
      return o.w / 2 + BUOY_R;
    case 'spinner':
      return o.length / 2;
    case 'wall':
      return o.travel / 2 + o.length / 2;
    case 'crusher':
      return o.size / 2;
    case 'mine':
      return o.r + o.orbit;
    case 'spikelog':
      return (o.length / 2) * Math.abs(Math.cos(((o.angle || 0) * Math.PI) / 180)) + SPIKE_TIP;
    case 'mace':
      return o.travel / 2 + o.r;
    default:
      return 0;
  }
}
