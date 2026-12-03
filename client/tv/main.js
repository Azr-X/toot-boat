// TV entry point: owns the room session and switches screens by game phase.

import './tv.css';
import { h, $, setText, escapeHtml } from '../common/dom.js';
import { connect, request } from '../common/socket.js';
import { EV, PHASE } from '../../shared/protocol.js';
import { fitStage } from './stage.js';
import { createFocusNav } from './focusNav.js';
import { InputHub } from './input.js';
import { LobbyScreen } from './screens/LobbyScreen.js';
import { GameScreen } from './screens/GameScreen.js';
import { DebugLog } from './ui/DebugLog.js';
import { simTuning } from '../game/tuning.js';

const STORAGE_KEY = 'tootboat.tv';

const stage = $('#stage');
fitStage(stage);

const socket = connect();
const input = new InputHub();
const nav = createFocusNav();
const rtts = new Map(); // playerId -> ms
let room = null;
let cover = null; // "opened on another screen" overlay

// ---- session storage (survives reloads and TV browser restarts) ----------

const loadSession = () => {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || null;
  } catch {
    return null;
  }
};
const saveSession = (s) => localStorage.setItem(STORAGE_KEY, JSON.stringify(s));

// ---- overlays ------------------------------------------------------------

const banner = h('div', { class: 'banner' });
const toastEl = h('div', { class: 'toast' });
let toastTimer;
function toast(text) {
  setText(toastEl, text);
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2800);
}
function showBanner(text) {
  if (text) setText(banner, text);
  banner.classList.toggle('show', Boolean(text));
}

const debug = new DebugLog();

// ---- actions the screens can trigger ------------------------------------

const actions = {
  setSettings: (partial) => socket.emit(EV.TV_SETTINGS, partial),
  setTeam: (playerId, team) => socket.emit(EV.TV_SET_TEAM, { playerId, team }),
  autoBalance: () => socket.emit(EV.TV_AUTO_BALANCE),
  kick: (playerId) => socket.emit(EV.TV_KICK, { playerId }),
  async start() {
    try {
      const res = await request(socket, EV.GAME_START);
      if (!res.ok) toast(res.error);
    } catch {
      toast('Server did not answer. Try again.');
    }
  },
  toLobby: () => socket.emit(EV.GAME_TO_LOBBY),
  /** Game-feel values from the tuning panel; the server's physics uses them. */
  sendTuning: () => socket.emit(EV.TV_TUNING, simTuning()),
  /** Frame rate / resolution report (read at /debug/perf on the laptop). */
  sendPerf: (stats) => {
    socket.emit(EV.TV_PERF, stats);
    debug.perf(stats);
  },
  /** Put the rafts back at the start (R key). */
  respawn: () => socket.emit(EV.TV_RESPAWN),
  /** Feedback to one phone: vibrate, gas level, ... */
  toPlayer: (playerId, type, data) => socket.emit(EV.TV_TO_PLAYER, { playerId, type, data }),
  /** Feedback to every phone in the room. */
  toAll: (type, data) => socket.emit(EV.TV_TO_ALL, { type, data }),
};

// ---- screens -------------------------------------------------------------

const screens = {
  lobby: new LobbyScreen({ actions, input, nav, rtts }),
  game: new GameScreen({ actions, nav }),
};
let active = null;

stage.append(screens.lobby.el, screens.game.el, banner, toastEl, debug.el);
for (const s of Object.values(screens)) s.el.style.display = 'none';

function show(screen) {
  if (active === screen) return;
  if (active) {
    active.onHide?.();
    active.el.style.display = 'none';
  }
  active = screen;
  screen.el.style.display = '';
  screen.onShow?.();
}

function render() {
  if (!room) return;
  show(room.phase === PHASE.LOBBY ? screens.lobby : screens.game);
  active.update(room);
}

// ---- socket --------------------------------------------------------------

async function claimRoom({ fresh = false } = {}) {
  const saved = fresh ? null : loadSession();
  if (fresh) room = null;
  try {
    const res = saved
      ? await request(socket, EV.TV_RESUME, { ...saved, settings: room?.settings })
      : await request(socket, EV.TV_CREATE);
    saveSession({ code: res.room.code, hostToken: res.hostToken });
    actions.sendTuning(); // this screen's saved game feel
    screens.lobby.setJoinInfo({ joinUrl: res.joinUrl, qrSvg: res.qrSvg, code: res.room.code });
    room = res.room;
    if (cover) {
      cover.remove();
      cover = null;
      active?.onShow?.(); // give the remote focus back to the screen
    }
    render();
    debug.log(`room <b>${res.room.code}</b> ${saved ? 'resumed' : 'created'}`);
  } catch {
    setTimeout(() => socket.connected && claimRoom({ fresh }), 1000);
  }
}

socket.on('connect', () => {
  showBanner(null);
  claimRoom();
});

socket.on('disconnect', () => showBanner('Lost the server… reconnecting'));

socket.on(EV.ROOM_STATE, (state) => {
  room = state;
  input.releaseMissing(new Set(state.players.filter((p) => p.connected).map((p) => p.id)));
  render();
});

socket.on(EV.RELAY_INPUT, (msg) => input.handle(msg));
socket.on(EV.RELAY_MOVE, (msg) => input.handleMove(msg));
socket.on(EV.RELAY_STICK, (msg) => input.handleStick(msg));
socket.on(EV.SNAPSHOT, (snap) => screens.game.onSnapshot(snap));

socket.on(EV.RELAY_RTT, ({ p, rtt }) => {
  rtts.set(p, rtt);
  if (active === screens.lobby) screens.lobby.refreshRtt(p);
  debug.setRtt(p, rtt);
});

socket.on(EV.GAME_START, () => input.releaseAll());
socket.on(EV.GAME_TO_LOBBY, () => input.releaseAll());

// Another TV tab took over this room.
socket.on(EV.TV_REPLACED, () => {
  const useHere = h('button', { class: 'btn', onclick: () => claimRoom() }, 'Use this screen');
  const fresh = h('button', { class: 'btn', onclick: () => claimRoom({ fresh: true }) }, 'New room');
  cover = h('div', { class: 'cover' }, h('div', { class: 'sticker' }, h('h2', {}, 'Opened on another screen'), h('p', {}, 'This room moved to another TV or tab.'), useHere, fresh));
  stage.appendChild(cover);
  nav.setScope(cover, useHere);
});

const nameOf = (p) => escapeHtml(room?.players.find((x) => x.id === p)?.name || p);
input.on((p, down) => debug.log(`${down ? '▼' : '▲'} ${nameOf(p)}`));
input.onMove((p, dir) => debug.log(`${dir === 'stick' ? '✥' : dir > 0 ? '↻' : dir < 0 ? '↺' : '·'} ${nameOf(p)}`));

// Keep a laptop on HDMI from dimming. Needs a secure context (localhost),
// so it is silently skipped when the TV opens the page over Wi-Fi.
async function keepAwake() {
  try {
    await navigator.wakeLock?.request('screen');
  } catch {
    /* not available */
  }
}
keepAwake();
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && keepAwake());
