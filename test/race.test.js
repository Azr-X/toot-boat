// The river, the level files and the race rules (server simulation).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Track, START_S } from '../shared/levels/track.js';
import { LEVEL_LIST } from '../shared/levels/index.js';
import { validateLevel } from '../shared/levels/validate.js';
import { crusherState } from '../shared/levels/obstacles.js';
import { Simulation, COUNTDOWN } from '../shared/sim/Simulation.js';
import { SIM_TUNING_DEFAULTS } from '../shared/sim/tuning.js';

for (const level of LEVEL_LIST) {
  test(`level "${level.id}" passes the level check`, () => {
    const { errors } = validateLevel(level);
    assert.deepEqual(errors, []);
  });
}

test('track: a right curve turns right, and projection finds s and lateral', () => {
  const track = new Track({ width: 16, track: [{ type: 'straight', length: 20 }, { type: 'curve', angle: 90, radius: 30 }] });
  const end = track.pts.at(-1);
  // Starts flowing toward -z; after a 90° right turn it flows toward +x.
  assert.ok(Math.abs(end.h - 0) < 1e-9);
  assert.ok(end.x > 25 && end.z < -40);
  const p = track.point(10, 3);
  const pr = track.project(p.x, p.z);
  assert.ok(Math.abs(pr.s - 10) < 0.05 && Math.abs(pr.lateral - 3) < 0.05);
});

test('crusher: warns, slams (crushing), holds solid, rises', () => {
  const o = { period: 4.5, hold: 1, phase: 0 };
  const states = new Set();
  let crushed = false;
  for (let t = 0; t < 4.5; t += 0.01) {
    const c = crusherState(o, t);
    states.add(c.state);
    crushed ||= c.crushing;
  }
  assert.deepEqual([...states].sort(), ['down', 'rise', 'slam', 'up', 'warn']);
  assert.ok(crushed);
});

// A small fixed level so these tests don't depend on the real maps.
const FIXTURE = {
  id: 'fixture',
  name: 'Fixture',
  width: 18,
  current: 0.5,
  track: [{ type: 'straight', length: 60 }, { type: 'curve', angle: 30, radius: 40 }, { type: 'straight', length: 80 }],
  checkpoints: [60],
  obstacles: [{ type: 'mine', s: 90, x: 3 }, { type: 'rock', s: 40, x: -4 }],
};

const roster = (levelId, rafts) => ({
  mode: rafts > 1 ? 'race' : 'coop',
  levelId,
  rafts: Array.from({ length: rafts }, (_, i) => ({ index: i, team: rafts > 1 ? i : null, seatCount: 1, players: [{ id: `p${i}`, seat: 0 }] })),
});
const idle = { isDown: () => false, moveDir: () => 0, stick: () => null };
const run = (sim, input, seconds) => {
  const events = [];
  for (let i = 0; i < seconds * 60; i++) {
    sim.step(input);
    events.push(...sim.drainEvents());
  }
  return events;
};

test('race: countdown, no tooting before GO, current carries the raft', () => {
  const sim = new Simulation({ roster: roster('fixture', 1), tuning: { ...SIM_TUNING_DEFAULTS }, level: FIXTURE });
  const holding = { ...idle, isDown: () => true };
  const early = run(sim, holding, COUNTDOWN - 0.1);
  assert.deepEqual(early.filter((e) => e[0] === 'c').map((e) => e[1]), [4, 3, 2, 1]);
  assert.equal(early.filter((e) => e[0] === 't').length, 0, 'no toots during the countdown');
  const later = run(sim, holding, 0.5);
  assert.ok(later.some((e) => e[0] === 'c' && e[1] === 0), 'GO');
  assert.ok(later.some((e) => e[0] === 't'), 'tooting after GO');
  const s0 = sim.rafts[0].s;
  run(sim, idle, 5);
  assert.ok(sim.rafts[0].s > s0, 'the current moves the raft downstream');
});

test('race: checkpoints, hazard reset to the last checkpoint, finish and results', () => {
  const sim = new Simulation({ roster: roster('fixture', 2), tuning: { ...SIM_TUNING_DEFAULTS }, level: FIXTURE });
  run(sim, idle, COUNTDOWN + 0.1);
  const [a, b] = sim.rafts;
  const cp = sim.track.checkpoints[0];
  // Drop raft 0 just past the first checkpoint.
  sim.place(a, sim.spot(cp + 2, 0, 2));
  const ev = run(sim, idle, 0.2);
  assert.ok(ev.some((e) => e[0] === 'k' && e[1] === 0 && e[2] === 0));
  // Onto a mine: back to that checkpoint.
  const mine = sim.level.obstacles.find((o) => o.type === 'mine' && !o.orbit && o.s > cp);
  const p = sim.track.point(mine.s, mine.x);
  sim.place(a, { x: p.x, z: p.z, yaw: 0 });
  const hit = run(sim, idle, 0.1);
  assert.ok(hit.some((e) => e[0] === 'r' && e[1] === 0 && e[2] === 'spike'));
  assert.equal(sim.timeScale, 1, 'no slow-mo in a race: the other team plays on');
  assert.equal(a.resets, 0, 'sinks on the spot first');
  run(sim, idle, 3);
  assert.ok(Math.abs(a.s - (cp + 1)) < 1.5, `respawned at s=${a.s}`);
  assert.equal(a.resets, 1);
  assert.equal(sim.timeScale, 1, 'back to normal speed');
  // Raft 1 crosses the finish: wins; results come after the grace period.
  sim.place(b, sim.spot(sim.track.finish + 0.5, 1, 2));
  const fin = run(sim, idle, 1);
  assert.ok(fin.some((e) => e[0] === 'f' && e[1] === 1 && e[3] === 1));
  assert.equal(sim.takeResults(), null, 'others still get time to finish');
  sim.place(a, sim.spot(sim.track.finish + 0.5, 0, 2));
  run(sim, idle, 4);
  const results = sim.takeResults();
  assert.equal(results.winner, 1);
  assert.deepEqual(results.rafts.map((r) => r.place), [2, 1]);
  assert.ok(results.rafts.every((r) => r.timeMs > 0));
  assert.equal(sim.takeResults(), null, 'results only once');
});

test('awards: the toot right before a hazard hit is the worst fart', () => {
  const sim = new Simulation({ roster: roster('fixture', 1), tuning: { ...SIM_TUNING_DEFAULTS }, level: FIXTURE });
  run(sim, idle, COUNTDOWN + 0.1);
  const [a] = sim.rafts;
  let down = false;
  const input = { ...idle, isDown: () => down };
  down = true;
  run(sim, input, 0.5);
  down = false;
  run(sim, input, 0.3);
  const mine = FIXTURE.obstacles.find((o) => o.type === 'mine');
  const p = sim.track.point(mine.s, mine.x);
  sim.place(a, { x: p.x, z: p.z, yaw: 0 });
  run(sim, input, 3);
  sim.place(a, sim.spot(sim.track.finish + 0.5, 0, 1));
  run(sim, input, 3);
  const { awards } = sim.takeResults();
  assert.equal(awards.worstFart.id, 'p0');
  assert.equal(awards.worstFart.why, 'spike');
  assert.ok(awards.worstFart.to > awards.worstFart.from && awards.worstFart.to - awards.worstFart.from <= 6.5);
  assert.equal(awards.gassiest.id, 'p0');
  assert.ok(awards.gassiest.seconds > 0.3);
});

test('practice pond: free play, no countdown or finish', () => {
  const sim = new Simulation({ roster: roster('practice', 1), tuning: { ...SIM_TUNING_DEFAULTS } });
  const ev = run(sim, { ...idle, isDown: () => true }, 0.2);
  assert.ok(ev.some((e) => e[0] === 't'));
  assert.equal(sim.snapshot().k, undefined);
  assert.equal(START_S, 7);
});
