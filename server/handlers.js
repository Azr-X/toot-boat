// Socket.io wiring: turns socket events into Room calls and broadcasts.
// While a game is on, the server runs the simulation (see Match.js): phone
// input goes into it, snapshots go out to the viewers (the TV), and
// feedback (vibration, gas level, seat sketch) goes back to the phones.

import QRCode from 'qrcode';
import { EV, PHASE } from '../shared/protocol.js';
import { sanitizeSimTuning } from '../shared/sim/tuning.js';
import { normalizeRoomCode, isValidRoomCode } from './ids.js';
import { Match } from './Match.js';

const phonesChannel = (code) => `${code}:phones`;
// Everyone who renders the game and needs snapshots (the TV for now).
const viewChannel = (code) => `${code}:view`;

export function attachHandlers(io, rooms, { joinUrlFor, buildId = () => 'dev' }) {
  const qrCache = new Map(); // url -> svg
  const matches = new Map(); // room code -> running Match

  function startMatch(room) {
    stopMatch(room.code);
    const match = new Match({
      roster: room.roster,
      tuning: room.tuning,
      send: {
        snapshot: (snap) => {
          io.to(viewChannel(room.code)).emit(EV.SNAPSHOT, snap);
          // Phone Only: every phone draws the game itself.
          if (room.settings.display === 'phones') io.to(phonesChannel(room.code)).emit(EV.SNAPSHOT, snap);
        },
        toPlayer: (id, type, data) => {
          const p = room.players.get(id);
          if (p?.socketId) io.to(p.socketId).emit(EV.FX, { type, data });
        },
        toPhones: (type, data) => io.to(phonesChannel(room.code)).emit(EV.FX, { type, data }),
        // Round over: show the results. The match keeps running underneath
        // (players can toot around) until someone picks Play again or Lobby.
        end: (results) => {
          if (!room.end(results)) return;
          io.to(room.code).emit(EV.GAME_END, { results: room.results });
          broadcast(room);
        },
      },
    });
    matches.set(room.code, match);
    match.start();
  }

  function stopMatch(code) {
    matches.get(code)?.stop();
    matches.delete(code);
  }

  /**
   * The public address a page was opened at (tunnel hostname), or null for
   * localhost / plain IP addresses (then the QR uses the Wi-Fi address).
   */
  function publicOrigin(socket) {
    const hd = socket?.handshake?.headers || {};
    const host = String(hd['x-forwarded-host'] || hd.host || '').split(',')[0].trim();
    const name = host.replace(/:\d+$/, '');
    if (!name || name === 'localhost' || /^[\d.]+$/.test(name) || name.includes(':') || name.endsWith('.local')) return null;
    const proto = String(hd['x-forwarded-proto'] || 'https').split(',')[0].trim();
    return `${proto}://${host}`;
  }

  /** Join link + QR code for a room (shown on the TV, or on phones with no TV). */
  async function invite(room, socket = null) {
    const joinUrl = joinUrlFor(room.code, publicOrigin(socket));
    if (!qrCache.has(joinUrl)) {
      qrCache.set(
        joinUrl,
        await QRCode.toString(joinUrl, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#241a4a', light: '#ffffff' } }),
      );
    }
    return { joinUrl, qrSvg: qrCache.get(joinUrl) };
  }

  async function tvPayload(room, socket) {
    return { ok: true, room: room.publicState(), hostToken: room.hostToken, ...(await invite(room, socket)) };
  }

  function broadcast(room) {
    io.to(room.code).emit(EV.ROOM_STATE, room.publicState());
  }

  const reply = (ack, payload) => typeof ack === 'function' && ack(payload);

  function claimTv(socket, room) {
    if (room.tvSocketId && room.tvSocketId !== socket.id) {
      io.to(room.tvSocketId).emit(EV.TV_REPLACED);
      const old = io.sockets.sockets.get(room.tvSocketId);
      old?.leave(room.code);
      old?.leave(viewChannel(room.code));
    }
    room.tvSocketId = socket.id;
    room.tvLastSeen = Date.now();
    socket.data = { role: 'tv', code: room.code };
    socket.join(room.code);
    socket.join(viewChannel(room.code));
  }

  io.on('connection', (socket) => {
    socket.data = { role: null, code: null, playerId: null };
    socket.emit(EV.HELLO, { build: buildId() });

    const roomOf = () => (socket.data.code ? rooms.get(socket.data.code) : null);
    const asTv = (fn) => (...args) => {
      const room = roomOf();
      if (socket.data.role === 'tv' && room && room.tvSocketId === socket.id) fn(room, ...args);
    };
    const asPlayer = (fn) => (...args) => {
      const room = roomOf();
      const player = room?.players.get(socket.data.playerId);
      if (socket.data.role === 'player' && player && player.socketId === socket.id) fn(room, player, ...args);
    };

    socket.on(EV.PING, (_payload, ack) => reply(ack, Date.now()));

    // ---- TV --------------------------------------------------------------

    socket.on(EV.TV_CREATE, async (_payload, ack) => {
      const room = rooms.create();
      claimTv(socket, room);
      reply(ack, await tvPayload(room, socket));
      broadcast(room);
    });

    socket.on(EV.TV_RESUME, async (payload, ack) => {
      const room = rooms.resumeForTv(payload?.code, payload?.hostToken, payload?.settings);
      claimTv(socket, room);
      reply(ack, await tvPayload(room, socket));
      broadcast(room);
    });

    socket.on(EV.TV_SETTINGS, asTv((room, partial) => room.updateSettings(partial) && broadcast(room)));

    // Game feel from the TV's tuning panel; applies live to a running game.
    socket.on(EV.TV_TUNING, asTv((room, values) => Object.assign(room.tuning, sanitizeSimTuning(values))));
    // How the TV is coping (fps, resolution, GPU): kept for GET /debug/perf.
    socket.on(EV.TV_PERF, asTv((room, p) => {
      if (!p || typeof p !== 'object') return;
      const clean = {};
      for (const [k, v] of Object.entries(p).slice(0, 16)) {
        if (typeof v === 'number' || typeof v === 'boolean') clean[k] = v;
        else if (typeof v === 'string') clean[k] = v.slice(0, 200);
      }
      room.perf = { ...clean, at: new Date().toISOString() };
    }));
    socket.on(EV.TV_RESPAWN, asTv((room) => matches.get(room.code)?.sim.respawn()));

    socket.on(
      EV.TV_SET_TEAM,
      asTv((room, { playerId, team } = {}) => {
        if (!room.setTeam(playerId, team)) broadcast(room);
      }),
    );

    socket.on(
      EV.TV_AUTO_BALANCE,
      asTv((room) => {
        room.autoBalance();
        broadcast(room);
      }),
    );

    socket.on(
      EV.TV_KICK,
      asTv((room, { playerId } = {}) => {
        const p = room.players.get(playerId);
        if (!p) return;
        if (p.socketId) {
          io.to(p.socketId).emit(EV.KICKED);
          const s = io.sockets.sockets.get(p.socketId);
          s?.leave(room.code);
          s?.leave(phonesChannel(room.code));
          if (s) s.data = { role: null, code: null, playerId: null };
        }
        matches.get(room.code)?.input.release(playerId);
        room.removePlayer(playerId);
        broadcast(room);
      }),
    );

    socket.on(
      EV.TV_TO_PLAYER,
      asTv((room, { playerId, type, data } = {}) => {
        const p = room.players.get(playerId);
        if (p?.socketId) io.to(p.socketId).emit(EV.FX, { type, data });
      }),
    );

    socket.on(
      EV.TV_TO_ALL,
      asTv((room, { type, data } = {}) => io.to(phonesChannel(room.code)).emit(EV.FX, { type, data })),
    );

    socket.on(
      EV.GAME_END,
      asTv((room, { results } = {}) => {
        if (room.end(results)) {
          io.to(room.code).emit(EV.GAME_END, { results: room.results });
          broadcast(room);
        }
      }),
    );

    // ---- phones ----------------------------------------------------------

    async function joinRoom(room, payload, ack) {
      // Leaving another room first (phone re-used for a new game).
      if (socket.data.code && socket.data.code !== room.code) {
        socket.leave(socket.data.code);
        socket.leave(phonesChannel(socket.data.code));
      }

      let player = payload.playerId && payload.token ? room.rejoin(payload.playerId, payload.token) : null;
      if (player) {
        // Same phone again (reload or reconnect): drop the old socket.
        if (player.socketId && player.socketId !== socket.id) io.sockets.sockets.get(player.socketId)?.disconnect(true);
      } else {
        const unknownId = payload.playerId && !room.players.has(payload.playerId);
        const result = room.addPlayer({
          name: payload.name,
          // Restoring identity only for ids the room has never seen (server restart).
          playerId: unknownId ? payload.playerId : undefined,
          token: unknownId ? payload.token : undefined,
          prefs: payload.prefs,
        });
        if (result.error) return reply(ack, { ok: false, error: result.error });
        player = result.player;
      }

      player.socketId = socket.id;
      player.connected = true;
      socket.data = { role: 'player', code: room.code, playerId: player.id };
      socket.join(room.code);
      socket.join(phonesChannel(room.code));
      reply(ack, { ok: true, playerId: player.id, token: player.token, room: room.publicState(), invite: await invite(room, socket) });
      broadcast(room);
    }

    socket.on(EV.PLAYER_JOIN, (payload = {}, ack) => {
      const code = normalizeRoomCode(payload.code);
      let room = rooms.get(code);
      // A Phone Only room lost in a server restart: the first phone back
      // recreates it under the same code (TV rooms are recreated by the TV).
      if (!room && payload.phones && payload.playerId && payload.token && isValidRoomCode(code)) {
        room = rooms.create({ code });
        room.settings.display = 'phones';
      }
      if (!room) return reply(ack, { ok: false, error: `No room called "${code}". Check the code on the TV.`, retryable: true });
      joinRoom(room, payload, ack);
    });

    // A phone starting a room with no TV.
    socket.on(EV.PLAYER_CREATE, (payload = {}, ack) => {
      const room = rooms.create();
      room.settings.display = 'phones';
      joinRoom(room, { name: payload.name, prefs: payload.prefs }, ack);
    });

    socket.on(
      EV.PLAYER_SET_TEAM,
      asPlayer((room, player, { team } = {}) => {
        room.setTeam(player.id, team);
        broadcast(room); // also on failure, so the phone snaps back
      }),
    );

    socket.on(
      EV.PLAYER_CYCLE,
      asPlayer((room, player, { what, dir } = {}) => room.cycle(player.id, what, dir) && broadcast(room)),
    );

    socket.on(
      EV.PLAYER_RTT,
      asPlayer((room, player, { rtt } = {}) => {
        if (!Number.isFinite(rtt)) return;
        player.rtt = Math.round(rtt);
        if (room.tvSocketId) io.to(room.tvSocketId).emit(EV.RELAY_RTT, { p: player.id, rtt: player.rtt });
      }),
    );

    socket.on(
      EV.VIP_SETTINGS,
      asPlayer((room, player, partial) => {
        if (room.vipId() === player.id && room.updateSettings(partial)) broadcast(room);
      }),
    );

    // Hot paths: fart button, walk buttons, slide-to-steer. Input goes into
    // the running match; it's also relayed to the TV (lobby smoke, debug log).
    socket.on(
      EV.INPUT,
      asPlayer((room, player, msg) => {
        const d = msg && msg.d ? 1 : 0;
        matches.get(room.code)?.input.setDown(player.id, d);
        if (room.tvSocketId) io.to(room.tvSocketId).emit(EV.RELAY_INPUT, { p: player.id, d });
      }),
    );

    socket.on(
      EV.MOVE,
      asPlayer((room, player, msg) => {
        const m = msg && msg.m > 0 ? 1 : msg && msg.m < 0 ? -1 : 0;
        matches.get(room.code)?.input.setMove(player.id, m);
        if (room.tvSocketId) io.to(room.tvSocketId).emit(EV.RELAY_MOVE, { p: player.id, m });
      }),
    );

    socket.on(
      EV.STICK,
      asPlayer((room, player, msg) => {
        const clamp = (v) => (Number.isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0);
        const x = clamp(msg?.x);
        const y = clamp(msg?.y);
        matches.get(room.code)?.input.setStick(player.id, x, y);
        if (room.tvSocketId) io.to(room.tvSocketId).emit(EV.RELAY_STICK, { p: player.id, x, y });
      }),
    );

    // ---- game flow: TV or VIP -------------------------------------------

    const isTvOrVip = (room) =>
      (socket.data.role === 'tv' && room.tvSocketId === socket.id) ||
      (socket.data.role === 'player' && room.vipId() === socket.data.playerId);

    socket.on(EV.GAME_START, (_payload, ack) => {
      const room = roomOf();
      if (!room || !isTvOrVip(room)) return reply(ack, { ok: false, error: 'Only the TV or the VIP can start' });
      // "Play again" from the results screen: same settings, fresh round.
      if (room.phase === PHASE.RESULTS) {
        stopMatch(room.code);
        room.toLobby();
      }
      const result = room.start();
      if (result.error) {
        broadcast(room);
        return reply(ack, { ok: false, error: result.error });
      }
      io.to(room.code).emit(EV.GAME_START, { roster: result.roster });
      broadcast(room);
      startMatch(room);
      reply(ack, { ok: true });
    });

    socket.on(EV.GAME_TO_LOBBY, () => {
      const room = roomOf();
      if (room && isTvOrVip(room) && room.toLobby()) {
        stopMatch(room.code);
        io.to(room.code).emit(EV.GAME_TO_LOBBY);
        broadcast(room);
      }
    });

    // ---- disconnect ------------------------------------------------------

    socket.on('disconnect', () => {
      const room = roomOf();
      if (!room) return;
      if (socket.data.role === 'tv' && room.tvSocketId === socket.id) {
        room.tvSocketId = null;
        room.tvLastSeen = Date.now();
        broadcast(room);
      } else if (socket.data.role === 'player') {
        const player = room.players.get(socket.data.playerId);
        if (player && player.socketId === socket.id) {
          room.markDisconnected(player.id);
          matches.get(room.code)?.input.release(player.id);
          // A phone that drops mid-fart must not leave the button stuck down.
          if (room.tvSocketId) {
            io.to(room.tvSocketId).emit(EV.RELAY_INPUT, { p: player.id, d: 0 });
            io.to(room.tvSocketId).emit(EV.RELAY_MOVE, { p: player.id, m: 0 });
            io.to(room.tvSocketId).emit(EV.RELAY_STICK, { p: player.id, x: 0, y: 0 });
          }
          broadcast(room);
        }
      }
    });
  });

  // Periodic cleanup of stale lobby players and empty rooms (and their games).
  const timer = setInterval(() => {
    rooms.sweep().forEach(broadcast);
    for (const code of matches.keys()) {
      const phase = rooms.get(code)?.phase;
      if (phase !== PHASE.PLAYING && phase !== PHASE.RESULTS) stopMatch(code);
    }
  }, 10_000);
  timer.unref();

  return {
    broadcast,
    matches, // room code -> Match (tests and tools)
    stop() {
      clearInterval(timer);
      for (const code of [...matches.keys()]) stopMatch(code);
    },
  };
}
