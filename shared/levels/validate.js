// Checks a level's JSON for mistakes that would make it broken or unfair:
// impossible curves, a river that loops back onto itself, obstacles poking
// into the banks, gaps too narrow for a raft, hazards right on a checkpoint.
// Used by `npm test` and `node scripts/level-map.mjs`.

import { Track, START_S } from './track.js';
import { OBSTACLE_TYPES, placeObstacle, lateralReach, gapPieces, isHazard, bankSpikes, BUOY_R, SPIKE_BANK } from './obstacles.js';

export const RAFT_DIAMETER = 5.1; // 2 x RAFT_RADIUS (shared/sim/physics.js)
const PASS = RAFT_DIAMETER + 1.2; // narrowest opening a raft can be steered through
const LAND = 28; // flat scenery strip beside each bank (meters)
const MAX_TURN = 120; // degrees the river may turn away from its starting direction

export function validateLevel(level) {
  const errors = [];
  const warnings = [];
  const err = (m) => errors.push(m);
  if (!level.id || !level.name) err('needs "id" and "name"');
  if (!Array.isArray(level.track) || !level.track.length) {
    err('needs a non-empty "track"');
    return { errors, warnings, stats: {} };
  }

  // ---- segments --------------------------------------------------------
  let w = level.width ?? 16;
  level.track.forEach((seg, i) => {
    const at = `track[${i}]`;
    const w1 = seg.width ?? w;
    if (w1 < 12 || w1 > 36) err(`${at}: width ${w1} must be 12..36`);
    if (seg.type === 'straight') {
      if (!(seg.length > 0)) err(`${at}: straight needs a positive length`);
    } else if (seg.type === 'curve') {
      if (!seg.angle || Math.abs(seg.angle) > 120) err(`${at}: curve angle must be non-zero and at most ±120`);
      const minR = Math.max(22, 1.4 * Math.max(w, w1));
      if (!(seg.radius >= minR)) err(`${at}: curve radius ${seg.radius} too tight (min ${minR.toFixed(0)} for this width)`);
    } else err(`${at}: type must be "straight" or "curve"`);
    if (seg.current != null && (seg.current < -0.5 || seg.current > 3)) err(`${at}: current must be -0.5..3`);
    w = w1;
  });
  if (errors.length) return { errors, warnings, stats: {} };

  const track = new Track(level);
  const P = track.pts;

  // ---- shape: no U-turns, never touches itself ---------------------------
  const h0 = P[0].h;
  const worst = Math.max(...P.map((p) => Math.abs(p.h - h0))) * (180 / Math.PI);
  if (worst > MAX_TURN) err(`river turns ${worst.toFixed(0)}° away from its start direction (max ${MAX_TURN}°): no U-turns`);
  // Two stretches of river far apart along it must stay far apart in space,
  // or one bank's land would cover the other stretch's water.
  for (let i = 0; i < P.length; i += 2) {
    for (let j = i + 2; j < P.length; j += 2) {
      const need = (P[i].w + P[j].w) / 2 + LAND;
      if (P[j].s - P[i].s < need + 25) continue;
      const d = Math.hypot(P[i].x - P[j].x, P[i].z - P[j].z);
      if (d < need) {
        err(`river passes too close to itself around s=${P[i].s.toFixed(0)} and s=${P[j].s.toFixed(0)} (${d.toFixed(0)} m apart, need ${need.toFixed(0)})`);
        i = P.length;
        break;
      }
    }
  }

  // ---- finish & checkpoints --------------------------------------------
  const finish = track.finish;
  if (!level.freeplay) {
    if (!(finish > START_S + 40) || finish > track.length - 6) err(`finish ${finish} must be between ${START_S + 40} and ${(track.length - 6).toFixed(0)}`);
    let prev = START_S;
    for (const c of track.checkpoints) {
      if (c - prev < 30) err(`checkpoint at s=${c} is less than 30 m after the previous one / the start`);
      if (c > finish - 15) err(`checkpoint at s=${c} too close to the finish`);
      prev = c;
    }
  }

  // ---- spiked banks ----------------------------------------------------
  const spikes = level.spikes || [];
  if (!Array.isArray(spikes)) err('"spikes" must be a list of { from, to, side }');
  else
    spikes.forEach((k, i) => {
      const at = `spikes[${i}] (s=${k.from}..${k.to})`;
      if (!['left', 'right', 'both'].includes(k.side)) err(`${at}: side must be "left", "right" or "both"`);
      if (!(k.to > k.from)) err(`${at}: "to" must be after "from"`);
      if (k.from < START_S + 18) err(`${at}: starts too close to the start (from ≥ ${START_S + 18})`);
      if (k.to > track.length) err(`${at}: runs past the end of the river`);
      for (const c of level.freeplay ? [] : track.checkpoints) {
        if (k.from < c + 14 && k.to > c - 2) err(`${at}: covers checkpoint s=${c} (keep s=${c - 2}..${c + 14} clear: rafts respawn there)`);
      }
    });

  // ---- obstacles -------------------------------------------------------
  const placed = [];
  (level.obstacles || []).forEach((raw, i) => {
    const at = `obstacles[${i}] (${raw.type} at s=${raw.s})`;
    if (!OBSTACLE_TYPES.includes(raw.type)) return err(`${at}: unknown type (use ${OBSTACLE_TYPES.join(', ')})`);
    if (!(raw.s >= 0) || raw.s > track.length) return err(`${at}: s must be 0..${track.length.toFixed(0)}`);
    const o = placeObstacle(raw, track);
    placed.push(o);
    const half = o.rw / 2;
    if (o.type === 'gap') {
      if (o.gap < PASS) err(`${at}: gap ${o.gap} too narrow (min ${PASS.toFixed(1)})`);
      if (Math.abs(o.x) + o.gap / 2 > half - 0.5) err(`${at}: opening runs into the bank`);
    } else if (o.type === 'spikelog') {
      const ext = lateralReach(o) - 1; // log half-span across the river
      if (Math.abs(o.angle) > 50) err(`${at}: angle must be within ±50°`);
      if (!(o.length >= 2)) err(`${at}: length must be at least 2`);
      if (Math.abs(o.x) - ext > half - 1) err(`${at}: lies in the bank, not the river`);
      if (Math.abs(o.x) + ext > half + 3) err(`${at}: pokes more than 3 m into the bank (shorten it or move x)`);
    } else if (o.type === 'wall') {
      if (o.rw - o.length < PASS + 0.5) err(`${at}: wall too long for the river width (leave ${(PASS + 0.5).toFixed(1)} m)`);
      if (Math.abs(o.x) + lateralReach(o) > half + 0.01) err(`${at}: slides into the bank (x ± travel/2 ± length/2 must stay within ±${half.toFixed(1)})`);
      if (o.period < 2) err(`${at}: period must be at least 2 s`);
    } else if (Math.abs(o.x) + lateralReach(o) > half - 0.3) {
      err(`${at}: reaches into the bank (|x| + size must stay under ${(half - 0.3).toFixed(1)}; river is ${o.rw.toFixed(1)} m wide here)`);
    }
    if (o.type === 'crusher') {
      if (o.period - o.hold < 2.5) err(`${at}: needs period - hold ≥ 2.5 s so rafts get a chance`);
      if (o.size > o.rw - PASS) warnings.push(`${at}: blocks the whole river; rafts must time it`);
    }
    if (o.type === 'spinner' && Math.abs(o.speed) > 2.5) err(`${at}: speed max 2.5 rad/s`);
    if (o.type === 'spinner' && ![1, 2].includes(o.arms)) err(`${at}: arms must be 1 or 2`);
    if (o.type === 'mace' && o.period < 2) err(`${at}: period must be at least 2 s`);
    if (isHazard(o) && !level.freeplay) {
      if (o.s < START_S + 18) err(`${at}: hazard too close to the start`);
      for (const c of track.checkpoints) if (o.s - lateralReach(o) > c - 4 && o.s < c + 14) err(`${at}: hazard within 14 m after checkpoint s=${c} (rafts respawn there)`);
    }
  });

  // ---- is there always a way through? (static things only) --------------
  const blockers = (o) => {
    if (o.type === 'rock') return [[o.x - o.r, o.x + o.r]];
    if (o.type === 'gate') return [[o.x - o.w / 2 - BUOY_R, o.x - o.w / 2 + BUOY_R], [o.x + o.w / 2 - BUOY_R, o.x + o.w / 2 + BUOY_R]];
    if (o.type === 'gap') return [[-99, o.x - o.gap / 2], [o.x + o.gap / 2, 99]];
    if (o.type === 'spinner') return [[o.x - 0.7, o.x + 0.7]];
    if (o.type === 'mine') return [[o.x - o.r - o.orbit, o.x + o.r + o.orbit]];
    if (o.type === 'spikelog') return [[o.x - lateralReach(o), o.x + lateralReach(o)]];
    return [];
  };
  for (const o of placed) {
    const near = placed.filter((q) => Math.abs(q.s - o.s) < 3.5);
    const spans = near.flatMap(blockers).sort((a, b) => a[0] - b[0]);
    const sides = bankSpikes(spikes, o.s); // spiked banks take some width away
    let edge = -o.rw / 2 + (sides.left ? SPIKE_BANK.reach : 0);
    const end = o.rw / 2 - (sides.right ? SPIKE_BANK.reach : 0);
    let best = 0;
    for (const [a, b] of spans) {
      best = Math.max(best, Math.min(a, end) - edge);
      edge = Math.max(edge, b);
    }
    best = Math.max(best, end - edge);
    if (best < PASS) err(`no way through around s=${o.s} (widest opening ${best.toFixed(1)} m, rafts need ${PASS.toFixed(1)})`);
  }
  void gapPieces;

  const count = {};
  for (const o of placed) count[o.type] = (count[o.type] || 0) + 1;
  const stats = {
    length: Math.round(track.length),
    finish: finish == null ? null : Math.round(finish),
    checkpoints: track.checkpoints.length,
    obstacles: count,
    spikedBank: Array.isArray(spikes) ? Math.round(spikes.reduce((a, k) => a + (k.to - k.from) * (k.side === 'both' ? 2 : 1), 0)) : 0,
    estimatedSeconds: finish == null ? null : Math.round(finish / 3),
  };
  return { errors, warnings, stats };
}
