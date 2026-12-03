// End-to-end over real sockets: a TV and phones join, press, rejoin, start.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { io as connectClient } from 'socket.io-client';
import { startServer } from '../server/index.js';
import { EV, PHASE } from '../shared/protocol.js';

let server;
let url;
const sockets = [];

before(async () => {
  server = await startServer({ port: 0, build: false, quiet: true });
  url = `http://127.0.0.1:${server.port}`;
});

after(async () => {
  sockets.forEach((s) => s.close());
  await server.close();
});

function client() {
  const s = connectClient(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  sockets.push(s);
  return new Promise((resolve) => s.on('connect', () => resolve(s)));
}

const ask = (s, ev, payload) => s.timeout(2000).emitWithAck(ev, payload);
const next = (s, ev, filter = () => true) =>
  new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting for ${ev}`)), 2000);
    const fn = (msg) => {
      if (!filter(msg)) return;
      clearTimeout(t);
      s.off(ev, fn);
      resolve(msg);
    };
    s.on(ev, fn);
  });

test('TV creates a room with a QR code and join URL', async () => {
  const tv = await client();
  const res = await ask(tv, EV.TV_CREATE);
  assert.ok(res.ok);
  assert.match(res.room.code, /^[A-Z]{4}$/);
  assert.match(res.joinUrl, new RegExp(`/play\\?room=${res.room.code}$`));
  assert.match(res.qrSvg, /^<svg/);
  tv.close();
});

test('phones join, fart input reaches the TV, rejoin keeps the seat, game starts', async () => {
  const tv = await client();
  const created = await ask(tv, EV.TV_CREATE);
  const code = created.room.code;

  // Two phones join.
  const p1 = await client();
  const j1 = await ask(p1, EV.PLAYER_JOIN, { code, name: 'Tooty' });
  assert.ok(j1.ok, j1.error);
  const p2 = await client();
  const j2 = await ask(p2, EV.PLAYER_JOIN, { code: code.toLowerCase(), name: 'Gassy' });
  assert.ok(j2.ok, j2.error);
  assert.equal(j2.room.players.length, 2);

  // Wrong code gives a friendly error.
  const p3 = await client();
  const bad = await ask(p3, EV.PLAYER_JOIN, { code: 'ZZZZ', name: 'Lost' });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /No room/);

  // Press and release reach the TV tagged with the right player.
  const down = next(tv, EV.RELAY_INPUT, (m) => m.d === 1);
  p1.emit(EV.INPUT, { d: 1 });
  assert.deepEqual(await down, { p: j1.playerId, d: 1 });
  const up = next(tv, EV.RELAY_INPUT, (m) => m.d === 0);
  p1.emit(EV.INPUT, { d: 0 });
  assert.deepEqual(await up, { p: j1.playerId, d: 0 });

  // Scoot buttons reach the TV as -1 / 0 / 1, junk is clamped.
  const scoot = next(tv, EV.RELAY_MOVE, (m) => m.m === 1);
  p1.emit(EV.MOVE, { m: 7 });
  assert.deepEqual(await scoot, { p: j1.playerId, m: 1 });
  const stop = next(tv, EV.RELAY_MOVE, (m) => m.m === 0);
  p1.emit(EV.MOVE, { m: 0 });
  assert.deepEqual(await stop, { p: j1.playerId, m: 0 });

  // Slide-to-steer reaches the TV clamped to [-1, 1]; zero clears it.
  const steerMsg = next(tv, EV.RELAY_STICK, (m) => m.x === 1);
  p1.emit(EV.STICK, { x: 5, y: -0.5 });
  assert.deepEqual(await steerMsg, { p: j1.playerId, x: 1, y: -0.5 });
  const steerOff = next(tv, EV.RELAY_STICK, (m) => m.x === 0 && m.y === 0);
  p1.emit(EV.STICK, { x: 0, y: 0 });
  await steerOff;

  // Dropping mid-press auto-releases on the TV.
  p2.emit(EV.INPUT, { d: 1 });
  await next(tv, EV.RELAY_INPUT, (m) => m.p === j2.playerId && m.d === 1);
  const released = next(tv, EV.RELAY_INPUT, (m) => m.p === j2.playerId && m.d === 0);
  const stoppedScoot = next(tv, EV.RELAY_MOVE, (m) => m.p === j2.playerId && m.m === 0);
  const offline = next(tv, EV.ROOM_STATE, (st) => st.players.some((p) => p.id === j2.playerId && !p.connected));
  p2.close();
  await released;
  await stoppedScoot;
  await offline;

  // Same phone comes back with its saved id + token: same player, same seat.
  const p2b = await client();
  const back = await ask(p2b, EV.PLAYER_JOIN, { code, name: 'Gassy', playerId: j2.playerId, token: j2.token });
  assert.ok(back.ok);
  assert.equal(back.playerId, j2.playerId);
  const me = back.room.players.find((p) => p.id === j2.playerId);
  assert.equal(me.connected, true);
  assert.equal(me.seat, 1);

  // Practice pond: no countdown, so a toot moves the raft straight away.
  tv.emit(EV.TV_SETTINGS, { levelId: 'practice' });
  await next(p1, EV.ROOM_STATE, (st) => st.settings.levelId === 'practice');

  // A non-VIP phone cannot start; the VIP (first joiner) can.
  const denied = await ask(p2b, EV.GAME_START);
  assert.equal(denied.ok, false);
  const started = next(p2b, EV.GAME_START);
  const ok = await ask(p1, EV.GAME_START);
  assert.ok(ok.ok, ok.error);
  const { roster } = await started;
  assert.equal(roster.rafts.length, 1);
  assert.equal(roster.rafts[0].seatCount, 2);

  // The server runs the game: the TV gets snapshots, a toot moves the raft,
  // and the tooting phone gets its gas meter.
  const first = await next(tv, EV.SNAPSHOT);
  assert.equal(first.r.length, 1);
  const startZ = first.r[0][1];
  const toot = next(tv, EV.SNAPSHOT, (snap) => (snap.e || []).some((e) => e[0] === 't' && e[1] === j1.playerId));
  const gas = next(p1, EV.FX, (m) => m.type === 'gas' && m.data.level < 1);
  p1.emit(EV.INPUT, { d: 1 });
  await toot;
  await gas;
  const moved = await next(tv, EV.SNAPSHOT, (snap) => Math.hypot(snap.r[0][3], snap.r[0][4]) > 0.5);
  p1.emit(EV.INPUT, { d: 0 });
  assert.ok(Math.hypot(moved.r[0][0] - first.r[0][0], moved.r[0][1] - startZ) > 0.01, 'raft moved');

  // Back to lobby.
  const lobby = next(p1, EV.ROOM_STATE, (st) => st.phase === PHASE.LOBBY);
  tv.emit(EV.GAME_TO_LOBBY);
  await lobby;
});

test('TV reload resumes the same room; a second TV takes over', async () => {
  const tv = await client();
  const created = await ask(tv, EV.TV_CREATE);
  const tv2 = await client();
  const replaced = next(tv, EV.TV_REPLACED);
  const resumed = await ask(tv2, EV.TV_RESUME, { code: created.room.code, hostToken: created.hostToken });
  assert.equal(resumed.room.code, created.room.code);
  await replaced;
});

test('team race: phones pick teams, TV auto-balances', async () => {
  const tv = await client();
  const { room } = await ask(tv, EV.TV_CREATE);
  const phones = [];
  for (const name of ['A', 'B', 'C', 'D']) {
    const s = await client();
    const j = await ask(s, EV.PLAYER_JOIN, { code: room.code, name });
    phones.push({ s, id: j.playerId });
  }
  tv.emit(EV.TV_SETTINGS, { mode: 'race' });
  await next(tv, EV.ROOM_STATE, (st) => st.settings.mode === 'race');

  for (const { s } of phones) s.emit(EV.PLAYER_SET_TEAM, { team: 0 });
  const lopsided = await next(tv, EV.ROOM_STATE, (st) => st.players.every((p) => p.team === 0));
  assert.match(lopsided.startError, /needs a player/);

  tv.emit(EV.TV_AUTO_BALANCE);
  const balanced = await next(tv, EV.ROOM_STATE, (st) => st.players.filter((p) => p.team === 1).length === 2);
  assert.equal(balanced.startError, null);
});
