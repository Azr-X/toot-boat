// Phone controller entry point: join/rejoin, then show the screen that fits
// the room's phase. Sends only input and lobby choices; no game logic here.

import './play.css';
import { h, $, clear, setText } from '../common/dom.js';
import { connect, request, startPingLoop } from '../common/socket.js';
import { EV, PHASE } from '../../shared/protocol.js';
import { JoinScreen } from './screens/JoinScreen.js';
import { LobbyScreen } from './screens/LobbyScreen.js';
import { ControllerScreen } from './screens/ControllerScreen.js';
import { PhoneGameScreen } from './screens/PhoneGameScreen.js';
import { haptics } from './haptics.js';
import { enterFullscreen } from './fullscreen.js';

const STORAGE_KEY = 'tootboat.player';
const app = $('#app');
const socket = connect();

const urlCode = (new URLSearchParams(location.search).get('room') || '').trim().toUpperCase();
let session = loadSession(); // { code, playerId, token, name, prefs, phones }
let room = null;
let invite = null; // { joinUrl, qrSvg } for showing friends how to join
let joined = false;
let rejoinTries = 0;
let joinGen = 0; // bumped when the player leaves, cancelling pending rejoin retries

function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || null;
  } catch {
    return null;
  }
}
function saveSession() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}
const me = () => room?.players.find((p) => p.id === session?.playerId) || null;

// ---- topbar (moved into whichever screen is showing) -------------------

const codeVal = h('b', {});
const codeChip = h('span', { class: 'chip' }, h('span', { class: 'chip-label' }, 'Room'), codeVal);
const connDot = h('span', { class: 'dot off' });
const pingEl = h('span', { class: 'ping' });
const fsBtn = h('button', { class: 'btn icon-btn', 'aria-label': 'Full screen', onclick: () => toggleFullscreen() }, '⛶');
const topbar = h('div', { class: 'topbar' }, codeChip, connDot, pingEl, h('div', { class: 'spacer' }), fsBtn);
if (!document.documentElement.requestFullscreen) fsBtn.style.display = 'none';

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen?.();
  else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
}

// ---- overlay for (re)connecting ----------------------------------------

const overlayText = h('p', {});
const overlay = h(
  'div',
  { class: 'overlay' },
  h(
    'div',
    { class: 'card' },
    h('div', { class: 'spinner' }),
    h('h2', {}, 'Reconnecting…'),
    overlayText,
    h('button', { class: 'btn', onclick: () => leaveRoom('') }, 'Join a different room'),
  ),
);
function showOverlay(text) {
  if (text === null) return overlay.remove();
  setText(overlayText, text);
  if (!overlay.isConnected) document.body.appendChild(overlay);
}

// ---- actions -----------------------------------------------------------

let lastInput = 0;
let lastMove = 0;
let lastStick = '';
const actions = {
  input(down) {
    const d = down ? 1 : 0;
    if (d === lastInput) return;
    lastInput = d;
    if (socket.connected) socket.emit(EV.INPUT, { d });
  },
  /** -1 = scoot ↺, 1 = scoot ↻, 0 = stop. */
  move(m) {
    if (m === lastMove) return;
    lastMove = m;
    if (socket.connected) socket.emit(EV.MOVE, { m });
  },
  /** Slide direction while holding TOOT: { x, y } unit vector, or null. */
  stick(s) {
    const key = s ? `${s.x},${s.y}` : '';
    if (key === lastStick) return;
    lastStick = key;
    if (socket.connected) socket.emit(EV.STICK, s ? { x: s.x, y: s.y } : { x: 0, y: 0 });
  },
  toLobby: () => socket.emit(EV.GAME_TO_LOBBY),
  cycle: (what, dir) => socket.emit(EV.PLAYER_CYCLE, { what, dir }),
  setTeam: (team) => socket.emit(EV.PLAYER_SET_TEAM, { team }),
  vipSettings: (partial) => socket.emit(EV.VIP_SETTINGS, partial),
  async start() {
    // Phone Only: the START tap is our chance to go full screen.
    if (room?.settings.display === 'phones') enterFullscreen();
    try {
      const res = await request(socket, EV.GAME_START);
      if (!res.ok) haptics.pattern([60, 40, 60]);
    } catch {
      /* the room state will tell us */
    }
  },
};

// ---- screens -----------------------------------------------------------

const screens = {
  join: new JoinScreen({ onJoin: ({ code, name }) => join({ code, name, fresh: true }), onCreate: ({ name }) => createRoom(name) }),
  lobby: new LobbyScreen({ actions }),
  controller: new ControllerScreen({ actions }),
  game: new PhoneGameScreen({ actions }),
};
let active = null;

function show(screen) {
  if (active === screen) return;
  active?.onHide?.();
  actions.input(false);
  actions.move(0);
  actions.stick(null);
  clear(app);
  active = screen;
  if (screen !== screens.join && screen !== screens.game) screen.el.prepend(topbar);
  app.appendChild(screen.el);
  screen.onShow?.();
}

function render() {
  const self = me();
  if (!joined || !room || !self) return show(screens.join);
  const playing = room.phase === PHASE.PLAYING && self.inRound;
  const phones = room.settings.display === 'phones';
  // Phone Only keeps the 3D view (with the results card) after the finish.
  const watching = phones && self.inRound && (room.phase === PHASE.PLAYING || room.phase === PHASE.RESULTS);
  show(watching ? screens.game : playing ? screens.controller : screens.lobby);
  active.update(room, self, invite);
  setText(codeVal, room.code);
}

// ---- joining -----------------------------------------------------------

async function join({ code, name, fresh }) {
  if (!code || !name) return screens.join.setError(!code ? 'Type the room code from the TV' : 'Type your name');
  const sameRoom = session && session.code === code;
  const gen = joinGen;
  screens.join.setBusy(true);
  try {
    const res = await request(socket, EV.PLAYER_JOIN, {
      code,
      name,
      playerId: sameRoom ? session.playerId : undefined,
      token: sameRoom ? session.token : undefined,
      prefs: session?.prefs,
      phones: sameRoom ? session.phones : undefined, // lets a Phone Only room come back after a server restart
    });
    if (gen !== joinGen) return; // player gave up on this room meanwhile
    if (!res.ok) {
      if (!fresh && res.retryable && rejoinTries++ < 15) {
        // Server restarted and the TV hasn't reclaimed the room yet: wait.
        showOverlay(`Looking for room ${code}… Is the TV page open?`);
        setTimeout(() => gen === joinGen && join({ code, name, fresh: false }), 1500);
        return;
      }
      joined = false;
      showOverlay(null);
      render();
      screens.join.prefill({ code, name });
      screens.join.setError(res.error);
      return;
    }
    rejoinTries = 0;
    joined = false;
    onJoined(res, { name, fresh });
  } catch {
    if (!fresh) setTimeout(() => gen === joinGen && socket.connected && join({ code, name, fresh: false }), 1500);
    else screens.join.setError('No answer from the server. Same Wi-Fi as the TV?');
  } finally {
    screens.join.setBusy(false);
  }
}

function onJoined(res, { name, fresh }) {
  session = { code: res.room.code, name, playerId: res.playerId, token: res.token, prefs: session?.prefs || {}, phones: res.room.settings.display === 'phones' };
  saveSession();
  room = res.room;
  invite = res.invite || null;
  joined = true;
  showOverlay(null);
  if (fresh) haptics.tap(40);
  render();
}

/** No TV: this phone starts a Phone Only room and joins it. */
async function createRoom(name) {
  if (!name) return screens.join.setError('Type your name');
  joinGen++;
  screens.join.setBusy(true);
  try {
    const res = await request(socket, EV.PLAYER_CREATE, { name, prefs: session?.prefs });
    if (!res.ok) return screens.join.setError(res.error);
    onJoined(res, { name, fresh: true });
  } catch {
    screens.join.setError('No answer from the server. Same Wi-Fi as the laptop?');
  } finally {
    screens.join.setBusy(false);
  }
}

function leaveRoom(message) {
  joinGen++;
  rejoinTries = 0;
  joined = false;
  room = null;
  if (session) {
    session = { name: session.name, prefs: session.prefs };
    saveSession();
  }
  showOverlay(null);
  render();
  screens.join.prefill({ code: '', name: session?.name || '' });
  screens.join.setError(message);
}

// ---- socket ------------------------------------------------------------

socket.on('connect', () => {
  connDot.classList.remove('off');
  if (joined || (session?.token && (!urlCode || urlCode === session.code))) {
    // Returning phone: rejoin silently with the saved identity.
    showOverlay(`Rejoining room ${session.code}…`);
    join({ code: session.code, name: session.name, fresh: false });
  } else {
    showOverlay(null);
    render();
    screens.join.prefill({ code: urlCode || session?.code || '', name: session?.name || '' });
  }
});

socket.on('disconnect', () => {
  connDot.classList.add('off');
  actions.input(false);
  actions.move(0);
  actions.stick(null);
  lastInput = 0;
  lastMove = 0;
  lastStick = '';
  if (joined) showOverlay('Lost connection to the TV. Hang on…');
});

socket.on(EV.ROOM_STATE, (state) => {
  if (!joined) return;
  room = state;
  const self = me();
  if (self && session) {
    session.prefs = { color: self.color, character: self.character, team: self.team };
    session.name = self.name;
    session.phones = state.settings.display === 'phones';
    saveSession();
  }
  render();
});

socket.on(EV.GAME_START, () => haptics.pattern([80, 60, 80]));

socket.on(EV.KICKED, () => leaveRoom('The TV removed you from the room.'));

// Feedback from the game running on the TV.
socket.on(EV.FX, ({ type, data } = {}) => {
  if (type === 'vibrate') haptics.pattern(data);
  else if (type === 'gas' && (active === screens.controller || active === screens.game)) active.setGas(data.level, data.empty);
  else if (type === 'crew' && active === screens.controller) screens.controller.setCrew(data.angles);
});

// Phone Only: game state to draw.
socket.on(EV.SNAPSHOT, (snap) => active === screens.game && screens.game.onSnapshot(snap));

startPingLoop(socket, (rtt) => {
  setText(pingEl, `${Math.round(rtt)} ms`);
  if (joined) socket.emit(EV.PLAYER_RTT, { rtt });
});

// A phone that locks its screen mid-press must not keep farting.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') {
    active?.release?.();
    actions.input(false);
    actions.move(0);
    actions.stick(null);
  }
});

render();
screens.join.prefill({ code: urlCode || session?.code || '', name: session?.name || '' });
