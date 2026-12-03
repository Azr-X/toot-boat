// Shared contract between server, TV and phones.
// Event names are short strings; keep them here so nothing drifts.

export const EV = {
  // TV -> server
  TV_CREATE: 'tv:create', // ack({ ok, room, hostToken, joinUrl, qrSvg })
  TV_RESUME: 'tv:resume', // { code, hostToken } ack(same as create)
  TV_SETTINGS: 'tv:settings', // { mode?, levelId?, camera? }
  TV_SET_TEAM: 'tv:setTeam', // { playerId, team }
  TV_AUTO_BALANCE: 'tv:autoBalance',
  TV_KICK: 'tv:kick', // { playerId }
  TV_TO_PLAYER: 'tv:toPlayer', // { playerId, type, data } relayed as FX to that phone
  TV_TO_ALL: 'tv:toAll', // { type, data } relayed as FX to all phones
  TV_REPLACED: 'tv:replaced', // server -> old TV when another TV takes the room

  // Phone -> server
  PLAYER_JOIN: 'player:join', // { code, name, playerId?, token?, prefs? } ack({ ok, player, token, error })
  PLAYER_SET_TEAM: 'player:setTeam', // { team }
  PLAYER_CYCLE: 'player:cycle', // { what: 'color' | 'character', dir: 1 | -1 }
  PLAYER_RTT: 'player:rtt', // { rtt }
  PING: 'ping', // ack(serverTime)
  VIP_SETTINGS: 'vip:settings', // same payload as TV_SETTINGS, only the VIP may send
  INPUT: 'in', // { d: 1 | 0 } fart button down / up
  MOVE: 'mv', // { m: -1 | 0 | 1 } scoot around the rim: -1 = ↺ counter-clockwise, 1 = ↻ clockwise
  STICK: 'st', // { x, y } slide direction while holding TOOT (unit vector, screen axes, y down); {0,0} = none

  // Game flow (TV or VIP -> server, server -> everyone)
  GAME_START: 'game:start', // request: {}  broadcast: { roster }. From the results screen = play again
  GAME_END: 'game:end', // server -> everyone when the round is over: { results } (see Simulation.makeResults)
  GAME_TO_LOBBY: 'game:toLobby',

  // Server -> clients
  ROOM_STATE: 'room:state', // public room snapshot, sent on every change
  KICKED: 'kicked',
  RELAY_INPUT: 'in', // server -> TV: { p: playerId, d: 1 | 0 }
  RELAY_MOVE: 'mv', // server -> TV: { p: playerId, m: -1 | 0 | 1 }
  RELAY_STICK: 'st', // server -> TV: { p: playerId, x, y }
  HELLO: 'hello', // server -> any client on connect: { build } (stale pages reload)
  PLAYER_CREATE: 'p:create', // phone -> server: { name, prefs } make a Phone Only room and join it
  SNAPSHOT: 'snap', // server -> viewers: game state ~30 Hz (see shared/sim/snapshot.js)
  TV_TUNING: 'tv:tuning', // TV -> server: { thrust, drag, ... } game-feel values
  TV_PERF: 'tv:perf', // TV -> server: { fps, hz, w, h, gpu, ... } every few seconds while playing
  TV_RESPAWN: 'tv:respawn', // TV -> server: put the rafts back at the start
  RELAY_RTT: 'rtt', // server -> TV: { p, rtt }
  FX: 'fx', // server -> phone: { type, data }  types: vibrate, gas, crew
  DEV_RELOAD: 'dev:reload',
};

export const PHASE = {
  LOBBY: 'lobby',
  PLAYING: 'playing',
  RESULTS: 'results',
};

// Game modes are data. `rafts` is how many rafts the mode spawns, and the
// raft index doubles as the team index. Add a mode here and the lobby,
// seats and roster all follow; nothing else assumes 1 or 2 rafts.
export const MODES = {
  coop: { id: 'coop', name: 'Co-op', blurb: 'Everyone on one raft', rafts: 1, minPerRaft: 1, maxPerRaft: 4 },
  race: { id: 'race', name: 'Team Race', blurb: 'Red vs Blue, first across wins', rafts: 2, minPerRaft: 1, maxPerRaft: 4 },
};
export const MODE_IDS = Object.keys(MODES);

export const CAMERA_MODES = ['follow', 'split'];

// Where the game is shown: on the TV, or on every phone (no TV needed).
export const DISPLAYS = ['tv', 'phones'];

// Levels come from the JSON files in /levels.
export { LEVELS } from './levels/index.js';

export const LIMITS = {
  maxPlayers: 8,
  nameMax: 12,
  codeLength: 4,
};

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPRSTUVWXY'; // no I, O, Q, Z
