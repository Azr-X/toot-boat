// Spiked banks, spiked logs, spiky spinners and maces: the server catches a
// raft that touches them (and only then), and the level check keeps them fair.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateLevel } from '../shared/levels/validate.js';
import { placeObstacle, spikeGap, macePosition, bankSpikes } from '../shared/levels/obstacles.js';
import { Track } from '../shared/levels/track.js';
import { Simulation, COUNTDOWN } from '../shared/sim/Simulation.js';
import { SIM_TUNING_DEFAULTS } from '../shared/sim/tuning.js';
import { RAFT_RADIUS } from '../shared/sim/physics.js';

const LEVEL = {
  id: 'spiky',
  name: 'Spiky',
  width: 18,
  current: 0,
  track: [{ type: 'straight', length: 60 }, { type: 'curve', angle: 30, radius: 40 }, { type: 'straight', length: 100 }],
  checkpoints: [60],
  spikes: [{ from: 30, to: 55, side: 'left' }],
  obstacles: [
    { type: 'spikelog', s: 100, x: 6, length: 8 },
    { type: 'spinner', s: 120, x: -3, length: 6, speed: 1, arms: 2, spikes: true },
    { type: 'mace', s: 140, x: 0, travel: 8, period: 3 },
  ],
};

const roster = { mode: 'coop', levelId: 'spiky', rafts: [{ index: 0, team: null, seatCount: 1, players: [{ id: 'p0', seat: 0 }] }] };
const idle = { isDown: () => false, moveDir: () => 0, stick: () => null };

function sim() {
  const s = new Simulation({ roster, tuning: { ...SIM_TUNING_DEFAULTS }, level: LEVEL });
  for (let i = 0; i < (COUNTDOWN + 0.1) * 60; i++) s.step(idle);
  s.drainEvents();
  return s;
}

/** Put the raft at (s, lateral), run a few steps, return the reset event if any. */
function dropAt(s, lateral, seconds = 0.1) {
  const game = sim();
  const p = game.track.point(s, lateral);
  game.place(game.rafts[0], { x: p.x, z: p.z, yaw: 0 });
  const events = [];
  for (let i = 0; i < seconds * 60; i++) {
    game.step(idle);
    events.push(...game.drainEvents());
  }
  return events.find((e) => e[0] === 'r') || null;
}

test('the spiky test level passes the level check', () => {
  assert.deepEqual(validateLevel(LEVEL).errors, []);
});

test('spiked bank: touching it resets the raft, the plain bank opposite only bounces', () => {
  const edge = LEVEL.width / 2 - RAFT_RADIUS - 0.3;
  assert.equal(dropAt(42, -edge)?.[2], 'spike');
  assert.equal(dropAt(42, edge), null, 'right bank has no spikes');
  assert.equal(dropAt(42, -edge + 2), null, 'clear of the spikes');
  assert.equal(dropAt(80, -edge), null, 'past the spiked stretch');
  assert.deepEqual(bankSpikes(LEVEL.spikes, 42), { left: true, right: false });
});

test('spiked log: touching it resets the raft, passing by does not', () => {
  assert.equal(dropAt(100, 4)?.[2], 'spike');
  assert.equal(dropAt(100, -5), null, 'the opening on the left is safe');
});

test('spiky spinner cross and mace: deadly where the spikes are', () => {
  const track = new Track(LEVEL);
  const spinner = placeObstacle(LEVEL.obstacles[1], track);
  // An arm end sweeps through every spot at its radius; the post area is always an arm.
  assert.ok(spikeGap(spinner, spinner.wx, spinner.wz, 0, RAFT_RADIUS) < 0);
  const mace = placeObstacle(LEVEL.obstacles[2], track);
  const mid = macePosition(mace, 0); // phase 0: swinging through the middle, at the bottom
  assert.ok(Math.abs(mid.x - mace.wx) < 1e-6 && mid.y < 1.2);
  assert.ok(spikeGap(mace, mid.x, mid.z, 0, RAFT_RADIUS) < 0);
  const side = macePosition(mace, 0.75); // a quarter period later: far to one side
  assert.ok(Math.hypot(side.x - mace.wx, side.z - mace.wz) > 3.5);
  assert.ok(spikeGap(mace, mace.wx, mace.wz, 0.75, RAFT_RADIUS) > 0, 'the middle is safe while it is out to the side');
});

test('level check: spikes off the checkpoints, and spiked banks count against openings', () => {
  const over = { ...LEVEL, spikes: [{ from: 50, to: 70, side: 'right' }] };
  assert.ok(validateLevel(over).errors.some((e) => /covers checkpoint/.test(e)));
  // This log (plus its 1 m of spikes) leaves 7 m: enough, but not once the bank is spiked too.
  const log = [{ type: 'spikelog', s: 100, x: 4.5, length: 11 }];
  assert.deepEqual(validateLevel({ ...LEVEL, spikes: [], obstacles: log }).errors, []);
  const tight = { ...LEVEL, spikes: [{ from: 90, to: 110, side: 'both' }], obstacles: log };
  assert.ok(validateLevel(tight).errors.some((e) => /no way through/.test(e)));
});
