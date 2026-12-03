// One game room: the lobby roster, settings and game phase.
// Pure state, no sockets, so it can be unit-tested directly.

import { MODES, PHASE, LIMITS, LEVELS, CAMERA_MODES, DISPLAYS } from '../shared/protocol.js';
import { PLAYER_COLORS, CHARACTERS, TEAMS } from '../shared/palette.js';
import { randomToken, randomPlayerId } from './ids.js';
import { SIM_TUNING_DEFAULTS } from '../shared/sim/tuning.js';

// A phone that drops out of the lobby keeps its spot this long.
export const LOBBY_GRACE_MS = 90_000;

export class Room {
  constructor({ code, hostToken = randomToken(), now = Date.now } = {}) {
    this.code = code;
    this.hostToken = hostToken;
    this.now = now;
    this.tvSocketId = null;
    this.tvLastSeen = now();
    this.phase = PHASE.LOBBY;
    this.tuning = { ...SIM_TUNING_DEFAULTS }; // game feel, tuned live from the TV (T key)
    this.settings = { mode: MODES.coop.id, levelId: LEVELS[0].id, camera: CAMERA_MODES[0], display: 'tv' };
    this.lastActive = now(); // last time a phone left (for cleaning up TV-less rooms)
    this.players = new Map(); // id -> player
    this.roster = null; // frozen at game start
    this.results = null;
    this.joinCounter = 0;
  }

  // ---- players -----------------------------------------------------------

  /**
   * Add a new player, or restore one the server forgot (it restarted) when
   * the phone still holds its playerId and token.
   * @returns {{ player?: object, error?: string }}
   */
  addPlayer({ name, playerId, token, prefs = {} } = {}) {
    if (this.players.size >= LIMITS.maxPlayers) return { error: `Room is full (${LIMITS.maxPlayers} players max)` };
    const clean = sanitizeName(name);
    if (!clean) return { error: 'Type a name first' };

    const id = playerId && !this.players.has(playerId) ? playerId : randomPlayerId();
    const player = {
      id,
      token: token || randomToken(),
      name: this.uniqueName(clean),
      color: this.pickFree('color', PLAYER_COLORS, prefs.color),
      character: this.pickFree('character', CHARACTERS, prefs.character),
      team: this.pickTeam(prefs.team),
      joinOrder: ++this.joinCounter,
      connected: true,
      socketId: null,
      disconnectedAt: null,
      inRound: false,
      rtt: null,
    };
    this.players.set(id, player);
    return { player };
  }

  /** Reattach a returning phone. Returns the player, or null if id/token don't match. */
  rejoin(playerId, token) {
    const p = this.players.get(playerId);
    if (!p || p.token !== token) return null;
    p.connected = true;
    p.disconnectedAt = null;
    return p;
  }

  removePlayer(playerId) {
    return this.players.delete(playerId);
  }

  markDisconnected(playerId) {
    const p = this.players.get(playerId);
    if (!p) return;
    p.connected = false;
    p.socketId = null;
    p.disconnectedAt = this.now();
    this.lastActive = this.now();
  }

  /** Drop lobby players whose phones have been gone longer than the grace period. */
  sweep() {
    if (this.phase !== PHASE.LOBBY) return [];
    const cutoff = this.now() - LOBBY_GRACE_MS;
    const removed = [];
    for (const p of this.players.values()) {
      if (!p.connected && p.disconnectedAt <= cutoff) removed.push(p.id);
    }
    removed.forEach((id) => this.players.delete(id));
    return removed;
  }

  uniqueName(name) {
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) {
      const suffix = String(n);
      const candidate = name.slice(0, LIMITS.nameMax - suffix.length) + suffix;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  pickFree(field, list, preferred, exceptId = null) {
    const used = new Set([...this.players.values()].filter((p) => p.id !== exceptId).map((p) => p[field]));
    if (preferred && list.some((x) => x.id === preferred) && !used.has(preferred)) return preferred;
    const free = list.find((x) => !used.has(x.id));
    return (free || list[0]).id;
  }

  /** Step a player's color or character to the next one nobody else has. */
  cycle(playerId, what, dir = 1) {
    const p = this.players.get(playerId);
    if (!p || this.phase !== PHASE.LOBBY) return false;
    const list = what === 'color' ? PLAYER_COLORS : what === 'character' ? CHARACTERS : null;
    if (!list) return false;
    const used = new Set([...this.players.values()].filter((o) => o.id !== playerId).map((o) => o[what]));
    const start = list.findIndex((x) => x.id === p[what]);
    const step = dir < 0 ? -1 : 1;
    for (let i = 1; i <= list.length; i++) {
      const next = list[(start + step * i + list.length * i) % list.length];
      if (!used.has(next.id)) {
        p[what] = next.id;
        return true;
      }
    }
    return false;
  }

  // ---- teams & seats -----------------------------------------------------

  /** How many teams exist right now: one per raft in multi-raft modes. */
  teamCount() {
    const rafts = MODES[this.settings.mode].rafts;
    return Math.min(rafts > 1 ? rafts : TEAMS.length, TEAMS.length);
  }

  teamSizes() {
    const sizes = new Array(TEAMS.length).fill(0);
    for (const p of this.players.values()) sizes[p.team]++;
    return sizes;
  }

  /** New players go to the team they asked for if it has room, else the smallest. */
  pickTeam(preferred) {
    const sizes = this.teamSizes().slice(0, this.teamCount());
    const max = MODES.race.maxPerRaft;
    if (Number.isInteger(preferred) && preferred >= 0 && preferred < sizes.length && sizes[preferred] < max) return preferred;
    let best = 0;
    sizes.forEach((n, i) => {
      if (n < sizes[best]) best = i;
    });
    return best;
  }

  setTeam(playerId, team) {
    const p = this.players.get(playerId);
    if (!p) return 'No such player';
    if (this.phase !== PHASE.LOBBY) return 'Game already running';
    if (!Number.isInteger(team) || team < 0 || team >= this.teamCount()) return 'No such team';
    if (p.team === team) return null;
    const max = MODES[this.settings.mode].maxPerRaft;
    if (this.teamSizes()[team] >= max) return `${TEAMS[team].name} is full`;
    p.team = team;
    return null;
  }

  /** Even out team sizes, moving the most recent joiners first. */
  autoBalance() {
    const k = this.teamCount();
    const byJoin = [...this.players.values()].sort((a, b) => a.joinOrder - b.joinOrder);
    byJoin.forEach((p) => {
      if (p.team >= k) p.team = 0;
    });
    for (let guard = 0; guard < 64; guard++) {
      const sizes = this.teamSizes().slice(0, k);
      const big = sizes.indexOf(Math.max(...sizes));
      const small = sizes.indexOf(Math.min(...sizes));
      if (sizes[big] - sizes[small] <= 1) break;
      const mover = byJoin.filter((p) => p.team === big).pop();
      mover.team = small;
    }
  }

  /**
   * Which raft and seat each player gets for the current mode.
   * Seats are 0..n-1 around the raft, in join order.
   */
  computeRafts({ connectedOnly = true } = {}) {
    const mode = MODES[this.settings.mode];
    const rafts = Array.from({ length: mode.rafts }, (_, index) => ({
      index,
      team: mode.rafts > 1 ? index : null,
      players: [],
    }));
    const eligible = [...this.players.values()]
      .filter((p) => !connectedOnly || p.connected)
      .sort((a, b) => a.joinOrder - b.joinOrder);
    for (const p of eligible) {
      const raftIndex = mode.rafts > 1 ? p.team : 0;
      if (rafts[raftIndex]) rafts[raftIndex].players.push(p);
    }
    return rafts.map((r) => ({
      index: r.index,
      team: r.team,
      seatCount: r.players.length,
      players: r.players.map((p, seat) => ({ id: p.id, seat })),
    }));
  }

  /** Why the game can't start yet, or null if it can. */
  startError() {
    if (this.phase !== PHASE.LOBBY) return 'Game already running';
    const mode = MODES[this.settings.mode];
    const connected = [...this.players.values()].filter((p) => p.connected).length;
    if (connected === 0) return 'Waiting for players to join';
    const rafts = this.computeRafts();
    for (const r of rafts) {
      const who = r.team === null ? mode.name : `Team ${TEAMS[r.team].name}`;
      if (r.seatCount < mode.minPerRaft) return `${who} needs a player`;
      if (r.seatCount > mode.maxPerRaft) {
        return mode.rafts > 1
          ? `${who} has too many players (max ${mode.maxPerRaft}). Try Auto-balance`
          : `${mode.name} fits ${mode.maxPerRaft} players. Switch to Team Race`;
      }
    }
    return null;
  }

  // ---- settings & phases -------------------------------------------------

  updateSettings(partial = {}) {
    if (this.phase !== PHASE.LOBBY) return false;
    let changed = false;
    if (partial.mode && MODES[partial.mode] && partial.mode !== this.settings.mode) {
      this.settings.mode = partial.mode;
      changed = true;
    }
    if (partial.levelId && LEVELS.some((l) => l.id === partial.levelId) && partial.levelId !== this.settings.levelId) {
      this.settings.levelId = partial.levelId;
      changed = true;
    }
    if (partial.camera && CAMERA_MODES.includes(partial.camera) && partial.camera !== this.settings.camera) {
      this.settings.camera = partial.camera;
      changed = true;
    }
    if (partial.display && DISPLAYS.includes(partial.display) && partial.display !== this.settings.display) {
      this.settings.display = partial.display;
      changed = true;
    }
    return changed;
  }

  start() {
    const error = this.startError();
    if (error) return { error };
    const rafts = this.computeRafts();
    this.round = (this.round || 0) + 1;
    this.roster = {
      round: this.round, // new number every start, so screens rebuild on "Play again"
      mode: this.settings.mode,
      levelId: this.settings.levelId,
      camera: this.settings.camera,
      rafts: rafts.map((r) => ({
        ...r,
        players: r.players.map(({ id, seat }) => ({ ...this.publicPlayer(this.players.get(id)), seat })),
      })),
    };
    for (const p of this.players.values()) p.inRound = false;
    for (const r of rafts) for (const { id } of r.players) this.players.get(id).inRound = true;
    this.phase = PHASE.PLAYING;
    this.results = null;
    return { roster: this.roster };
  }

  end(results) {
    if (this.phase !== PHASE.PLAYING) return false;
    this.phase = PHASE.RESULTS;
    this.results = results ?? null;
    return true;
  }

  toLobby() {
    if (this.phase === PHASE.LOBBY) return false;
    this.phase = PHASE.LOBBY;
    this.roster = null;
    this.results = null;
    for (const p of this.players.values()) {
      p.inRound = false;
      if (!p.connected) p.disconnectedAt = this.now(); // full grace period starts now
    }
    return true;
  }

  // ---- snapshots ---------------------------------------------------------

  vipId() {
    let vip = null;
    for (const p of this.players.values()) {
      if (p.connected && (!vip || p.joinOrder < vip.joinOrder)) vip = p;
    }
    return vip ? vip.id : null;
  }

  publicPlayer(p) {
    return { id: p.id, name: p.name, color: p.color, character: p.character, team: p.team, connected: p.connected };
  }

  /** Everything clients may see. Never includes tokens. */
  publicState() {
    const seatOf = new Map();
    for (const r of this.computeRafts()) {
      for (const { id, seat } of r.players) seatOf.set(id, { raft: r.index, seat, seatCount: r.seatCount });
    }
    const players = [...this.players.values()]
      .sort((a, b) => a.joinOrder - b.joinOrder)
      .map((p) => ({ ...this.publicPlayer(p), ...seatOf.get(p.id), inRound: p.inRound, rtt: p.rtt }));
    return {
      code: this.code,
      phase: this.phase,
      settings: { ...this.settings },
      players,
      vipId: this.vipId(),
      tvConnected: this.tvSocketId !== null,
      startError: this.phase === PHASE.LOBBY ? this.startError() : null,
      roster: this.roster,
      results: this.results,
    };
  }
}

/** Trim, drop control characters and collapse spaces; keep emoji and accents. */
export function sanitizeName(name) {
  return [...String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim()]
    .slice(0, LIMITS.nameMax)
    .join('')
    .trim();
}
