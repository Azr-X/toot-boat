import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Crew, wrapAngle, CREW_DEFAULTS } from '../shared/sim/Crew.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, seat: i }));
const run = (crew, seconds, step = 1 / 60) => {
  for (let t = 0; t < seconds; t += step) crew.update(step);
};
/** Smallest angular distance between two members, either way round. */
const apart = (crew, a, b) => {
  const d = wrapAngle(crew.angleOf(a) - crew.angleOf(b));
  return Math.min(d, Math.PI * 2 - d);
};

test('starts evenly spaced from the seat layout', () => {
  const crew = new Crew(players(4), 4);
  assert.ok(Math.abs(apart(crew, 'p0', 'p1') - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(apart(crew, 'p0', 'p2') - Math.PI) < 1e-9);
});

test('a lone player can walk all the way round', () => {
  const crew = new Crew(players(1), 1);
  const start = crew.angleOf('p0');
  crew.setDir('p0', 1);
  run(crew, 1);
  assert.ok(Math.abs(wrapAngle(crew.angleOf('p0') - start) - CREW_DEFAULTS.speed) < 0.05);
  run(crew, 10);
  assert.equal(crew.update(1 / 60).bumped.length, 0, 'nobody to bump into');
});

test('walking stops at the neighbour, keeping the minimum gap', () => {
  const crew = new Crew(players(4), 4);
  crew.setDir('p0', 1); // clockwise toward p1
  const bumpedAt = [];
  for (let i = 0; i < 300; i++) bumpedAt.push(...crew.update(1 / 60).bumped);
  assert.ok(Math.abs(apart(crew, 'p0', 'p1') - CREW_DEFAULTS.minGap) < 1e-6);
  assert.deepEqual(bumpedAt, ['p0'], 'bump reported once, on contact');
});

test('two players can never pass each other, from either side', () => {
  const crew = new Crew(players(2), 2);
  crew.setDir('p0', 1);
  crew.setDir('p1', -1); // walk toward each other the short way...
  run(crew, 5);
  assert.ok(apart(crew, 'p0', 'p1') >= CREW_DEFAULTS.minGap - 1e-6);
  crew.setDir('p0', -1);
  crew.setDir('p1', 1); // ...and the long way round
  run(crew, 5);
  assert.ok(apart(crew, 'p0', 'p1') >= CREW_DEFAULTS.minGap - 1e-6);
});

test('seating order never changes, even with everyone scooting', () => {
  const crew = new Crew(players(4), 4);
  const order = () => crew.members.map((m) => m.id).join();
  const before = order();
  ['p0', 'p1', 'p2', 'p3'].forEach((id, i) => crew.setDir(id, i % 2 ? -1 : 1));
  run(crew, 3);
  ['p0', 'p1', 'p2', 'p3'].forEach((id) => crew.setDir(id, 1));
  run(crew, 3);
  assert.equal(order(), before);
  for (let i = 0; i < 4; i++) {
    const a = crew.members[i];
    const b = crew.members[(i + 1) % 4];
    assert.ok(wrapAngle(b.angle - a.angle) >= CREW_DEFAULTS.minGap - 1e-6, `${a.id} and ${b.id} overlap`);
  }
});

test('2 players can push in any direction by moving', () => {
  const crew = new Crew(players(2), 2);
  // p0 starts on the left and pushes right. Walk it to the top: push points down.
  crew.setDir('p0', 1);
  run(crew, (Math.PI / 2) / CREW_DEFAULTS.speed);
  crew.setDir('p0', 0);
  const push = crew.pushDir('p0');
  assert.ok(Math.abs(push.x) < 0.05 && push.y > 0.99, `push was ${JSON.stringify(push)}`);
});

test('push is a unit vector pointing from the seat through the center', () => {
  const crew = new Crew(players(3), 3);
  for (const m of crew.members) {
    const p = crew.pushDir(m.id);
    assert.ok(Math.abs(Math.hypot(p.x, p.y) - 1) < 1e-9);
    assert.ok(Math.abs(p.x + Math.cos(m.angle)) < 1e-9);
  }
});

// Slide-to-steer: walk to the spot on the rim the thumb points at.
const steer = (crew, id, stick, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    crew.setDir(id, crew.stickDir(id, stick));
    crew.update(1 / 60);
  }
};
const deg = (rad) => Math.round((wrapAngle(rad) * 180) / Math.PI);

test('slide right from the bottom seat walks to the right edge and stops', () => {
  const crew = new Crew(players(4), 4); // p3 sits at the bottom (90°)
  assert.equal(deg(crew.angleOf('p3')), 90);
  assert.equal(crew.stickDir('p3', { x: 1, y: 0 }), -1, 'right of bottom = counter-clockwise');
  // Move p2 (right edge) out of the way first so p3 can reach it.
  steer(crew, 'p2', { x: 0, y: -1 }, 2);
  steer(crew, 'p3', { x: 1, y: 0 }, 3);
  assert.ok(deg(crew.angleOf('p3')) <= 12 || deg(crew.angleOf('p3')) >= 348, `ended at ${deg(crew.angleOf('p3'))}°`);
  assert.equal(crew.stickDir('p3', { x: 1, y: 0 }), 0, 'arrived: stops');
});

test('pointing straight across the raft still walks (never stuck)', () => {
  const crew = new Crew(players(1), 1); // alone on the left (180°)
  assert.notEqual(crew.stickDir('p0', { x: 1, y: 0 }), 0);
  steer(crew, 'p0', { x: 1, y: 0 }, 3);
  assert.ok(deg(crew.angleOf('p0')) <= 12 || deg(crew.angleOf('p0')) >= 348);
});

test('slide direction respects how the raft is turned on screen', () => {
  const crew = new Crew(players(1), 1); // raft-relative 180°
  // Raft turned 90° clockwise on screen: the seat now shows at the top (270°),
  // so pointing up means "stay".
  assert.equal(crew.stickDir('p0', { x: 0, y: -1 }, Math.PI / 2), 0);
});
