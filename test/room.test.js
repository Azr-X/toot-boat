import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, LOBBY_GRACE_MS, sanitizeName } from '../server/Room.js';
import { RoomManager } from '../server/RoomManager.js';
import { PHASE, LIMITS } from '../shared/protocol.js';

function roomWith(names, opts = {}) {
  const room = new Room({ code: 'ABCD', ...opts });
  const players = names.map((name) => room.addPlayer({ name }).player);
  return { room, players };
}

test('players get unique colors, characters and names', () => {
  const { players } = roomWith(['Sam', 'sam', 'Alex', 'Jo']);
  assert.equal(new Set(players.map((p) => p.color)).size, 4);
  assert.equal(new Set(players.map((p) => p.character)).size, 4);
  assert.deepEqual(
    players.map((p) => p.name),
    ['Sam', 'sam2', 'Alex', 'Jo'],
  );
});

test('names are cleaned and empty names rejected', () => {
  assert.equal(sanitizeName('  Big\n  Tooter  '), 'Big Tooter');
  assert.equal(sanitizeName('x'.repeat(40)).length, LIMITS.nameMax);
  const room = new Room({ code: 'ABCD' });
  assert.ok(room.addPlayer({ name: '   ' }).error);
});

test('room is capped at max players', () => {
  const { room } = roomWith(Array.from({ length: LIMITS.maxPlayers }, (_, i) => `P${i}`));
  assert.match(room.addPlayer({ name: 'Late' }).error, /full/);
});

test('rejoin needs the matching token', () => {
  const { room, players } = roomWith(['Sam']);
  const [sam] = players;
  room.markDisconnected(sam.id);
  assert.equal(room.rejoin(sam.id, 'wrong'), null);
  assert.equal(room.rejoin(sam.id, sam.token), sam);
  assert.equal(sam.connected, true);
});

test('restoring a forgotten player keeps id, token and preferred look', () => {
  const room = new Room({ code: 'ABCD' });
  const { player } = room.addPlayer({ name: 'Sam', playerId: 'p_old', token: 'tok_old', prefs: { color: 'grape', character: 'fox', team: 1 } });
  assert.equal(player.id, 'p_old');
  assert.equal(player.token, 'tok_old');
  assert.equal(player.color, 'grape');
  assert.equal(player.character, 'fox');
  assert.equal(player.team, 1);
});

test('new players fill the smaller team; teams cap at 4 in race', () => {
  const { room, players } = roomWith(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']);
  assert.deepEqual(
    players.map((p) => p.team),
    [0, 1, 0, 1, 0, 1, 0, 1],
  );
  room.updateSettings({ mode: 'race' });
  assert.match(room.setTeam(players[0].id, 1), /full/);
});

test('auto-balance evens out teams, moving latest joiners', () => {
  const { room, players } = roomWith(['A', 'B', 'C', 'D', 'E']);
  room.updateSettings({ mode: 'race' });
  players.forEach((p) => (p.team = 0));
  room.autoBalance();
  const sizes = room.teamSizes();
  assert.ok(Math.abs(sizes[0] - sizes[1]) <= 1);
  assert.equal(players[0].team, 0, 'first joiner stays put');
});

test('seats are assigned per raft in join order', () => {
  const { room, players } = roomWith(['A', 'B', 'C']);
  const coop = room.computeRafts();
  assert.equal(coop.length, 1);
  assert.equal(coop[0].seatCount, 3);
  assert.deepEqual(
    coop[0].players.map((p) => p.id),
    players.map((p) => p.id),
  );

  room.updateSettings({ mode: 'race' });
  const race = room.computeRafts();
  assert.equal(race.length, 2);
  assert.deepEqual(
    race.map((r) => r.seatCount),
    [2, 1],
  );
  assert.deepEqual(
    race[0].players.map((p) => p.seat),
    [0, 1],
  );
});

test('start rules: co-op max 4, race needs both teams', () => {
  const { room, players } = roomWith(['A', 'B', 'C', 'D', 'E']);
  assert.match(room.startError(), /Co-op fits 4/);
  room.updateSettings({ mode: 'race' });
  assert.equal(room.startError(), null);
  players.forEach((p) => room.setTeam(p.id, 0)); // 5th is refused: team cap is 4
  assert.equal(room.teamSizes()[0], 4);
  assert.equal(room.startError(), null);
  players.forEach((p) => (p.team = 0)); // force an overfull team
  assert.match(room.startError(), /too many players/);

  const pair = roomWith(['A', 'B']);
  pair.room.updateSettings({ mode: 'race' });
  pair.players.forEach((p) => pair.room.setTeam(p.id, 0));
  assert.match(pair.room.startError(), /Team Blue needs a player/);

  const empty = new Room({ code: 'WXYZ' });
  assert.match(empty.startError(), /Waiting for players/);
});

test('start freezes a roster and moves through phases', () => {
  const { room, players } = roomWith(['A', 'B']);
  const { roster } = room.start();
  assert.equal(room.phase, PHASE.PLAYING);
  assert.equal(roster.rafts[0].players.length, 2);
  assert.equal(roster.rafts[0].players[1].seat, 1);
  assert.ok(roster.rafts[0].players[0].name);
  assert.ok(!('token' in roster.rafts[0].players[0]), 'roster must not leak tokens');

  const late = room.addPlayer({ name: 'Late' }).player;
  assert.equal(late.inRound, false);
  assert.equal(players[0].inRound, true);
  assert.equal(room.updateSettings({ mode: 'race' }), false, 'settings locked during a round');

  assert.ok(room.end({ time: 42 }));
  assert.equal(room.phase, PHASE.RESULTS);
  assert.ok(room.toLobby());
  assert.equal(room.phase, PHASE.LOBBY);
  assert.equal(room.roster, null);
});

test('VIP is the earliest connected player and moves on disconnect', () => {
  const { room, players } = roomWith(['A', 'B']);
  assert.equal(room.vipId(), players[0].id);
  room.markDisconnected(players[0].id);
  assert.equal(room.vipId(), players[1].id);
});

test('lobby sweep drops players gone longer than the grace period', () => {
  let now = 1000;
  const { room, players } = roomWith(['A', 'B'], { now: () => now });
  room.markDisconnected(players[0].id);
  now += LOBBY_GRACE_MS - 1;
  assert.deepEqual(room.sweep(), []);
  now += 2;
  assert.deepEqual(room.sweep(), [players[0].id]);
  assert.equal(room.players.size, 1);
});

test('public state never includes tokens', () => {
  const { room } = roomWith(['A']);
  assert.ok(!JSON.stringify(room.publicState()).includes(room.players.values().next().value.token));
});

test('cycling skips colors other players hold', () => {
  const { room, players } = roomWith(['A', 'B']);
  const [a, b] = players;
  room.cycle(a.id, 'color', 1);
  assert.notEqual(a.color, b.color);
  for (let i = 0; i < 10; i++) {
    room.cycle(a.id, 'character', -1);
    assert.notEqual(a.character, b.character);
  }
});

test('room manager resumes, recreates after restart, and rejects wrong host tokens', () => {
  const mgr = new RoomManager();
  const room = mgr.create();
  assert.equal(mgr.resumeForTv(room.code, room.hostToken), room);
  assert.notEqual(mgr.resumeForTv(room.code, 'not-the-token').code, room.code);

  const fresh = new RoomManager(); // "server restarted"
  const back = fresh.resumeForTv(room.code, room.hostToken);
  assert.equal(back.code, room.code);
  assert.equal(back.hostToken, room.hostToken);
});
