// Phone Only mode: this phone draws the 3D game itself (camera on its own
// raft) with the controls on top: full-screen game, small HUD at the top
// (name, team, gas, race timer + progress), a see-through TOOT button
// bottom-right hugged by the ↺ ↻ arcs, and the results card at the end.
// Made for holding the phone upright: the river runs up the screen so you
// see far ahead. The server still runs the game.

import { h, clear, setText, setStyle } from '../../common/dom.js';
import { MODES, PHASE } from '../../../shared/protocol.js';
import { RaceHud } from '../../game/RaceHud.js';
import { colorById, characterById, TEAMS } from '../../../shared/palette.js';
import { GameView } from '../../game/GameView.js';
import { Sound } from '../../game/Sound.js';
import { Labels } from '../../game/view/Labels.js';
import { Viewport3D } from '../../game/Viewport3D.js';
import { FartButton } from '../FartButton.js';
import { scootRing } from '../ScootRing.js';
import { teamVars } from '../ui.js';
import { enterFullscreen, leaveFullscreen } from '../fullscreen.js';

const ZOOM_KEY = 'tb.zoom';
const ZOOM_MIN = 0.75;
const ZOOM_MAX = 2.2;

export class PhoneGameScreen {
  constructor({ actions }) {
    this.actions = actions;
    this.game = null;
    this.rosterKey = '';
    this.visible = false;
    this.raf = 0;
    this.sound = new Sound();

    this.canvas = h('canvas', { class: 'gl' });
    this.viewport = new Viewport3D({
      canvas: this.canvas,
      cssSize: () => ({ width: window.innerWidth, height: window.innerHeight, pxPerCss: Math.min(window.devicePixelRatio || 1, 2) }),
      onResize: () => {
        this.labels.width = window.innerWidth;
        this.labels.height = window.innerHeight;
        this.game?.setViewport(this.viewport.height, this.viewport.maxPointSize);
      },
    });
    this.labels = new Labels({ width: window.innerWidth, height: window.innerHeight });

    this.button = new FartButton({
      label: 'TOOT',
      onChange: (down) => actions.input(down),
      onSwipe: (stick) => actions.stick(stick),
    });
    const ring = scootRing((dir) => actions.move(dir));
    this.ccw = ring.ccw;
    this.cw = ring.cw;
    this.button.el.appendChild(ring.el);

    this.who = h('span', { class: 'chip who' });
    this.teamChip = h('span', { class: 'chip team-chip' });
    this.gasFill = h('div', { class: 'fill' });
    this.gas = h('div', { class: 'gas live' }, this.gasFill);
    this.exitBtn = h('button', { class: 'btn exit', onclick: () => actions.toLobby() }, '⬅ Lobby');
    this.message = h('div', { class: 'gl-message', hidden: true });
    // Zoom: − / + buttons on the left, or pinch the river with two fingers.
    this.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Number(localStorage.getItem(ZOOM_KEY)) || 1));
    this.zoomBox = h(
      'div',
      { class: 'zoom' },
      h('button', { class: 'btn', 'aria-label': 'Zoom in', onclick: () => this.setZoom(this.zoom / 1.2) }, '+'),
      h('button', { class: 'btn', 'aria-label': 'Zoom out', onclick: () => this.setZoom(this.zoom * 1.2) }, '−'),
    );
    this.pinch = new Map();
    this.canvas.addEventListener('pointerdown', (e) => {
      this.pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch.size === 2) this.pinchStart = { d: this.pinchDist(), z: this.zoom };
    });
    this.canvas.addEventListener('pointermove', (e) => {
      if (!this.pinch.has(e.pointerId)) return;
      this.pinch.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pinch.size === 2 && this.pinchStart) this.setZoom((this.pinchStart.z * this.pinchStart.d) / Math.max(20, this.pinchDist()));
    });
    const lift = (e) => {
      this.pinch.delete(e.pointerId);
      if (this.pinch.size < 2) this.pinchStart = null;
    };
    for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) this.canvas.addEventListener(ev, lift);
    this.hud = new RaceHud({ compact: true });
    this.againBtn = h('button', { class: 'btn primary', onclick: () => actions.start() }, 'Play again');
    this.lobbyBtn = h('button', { class: 'btn', onclick: () => actions.toLobby() }, 'Lobby');

    this.el = h(
      'div',
      { class: 'screen pgame' },
      this.canvas,
      this.labels.el,
      this.hud.el,
      h('div', { class: 'hud' }, this.who, this.teamChip, this.gas, h('div', { class: 'spacer' }), this.exitBtn),
      h('div', { class: 'pad' }, this.button.el),
      this.zoomBox,
      this.message,
    );
    // Any tap: go full screen where the phone allows it.
    this.el.addEventListener('pointerdown', () => enterFullscreen(), { capture: true });

    this.onKey = (e) => {
      if (e.repeat) return;
      const down = e.type === 'keydown';
      if (e.key === ' ') this.button.set(down);
      else if (e.key === 'ArrowLeft') this.ccw.set(down);
      else if (e.key === 'ArrowRight') this.cw.set(down);
      else return;
      e.preventDefault();
    };
  }

  pinchDist() {
    const [a, b] = [...this.pinch.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  setZoom(z) {
    this.zoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
    localStorage.setItem(ZOOM_KEY, String(Math.round(this.zoom * 100) / 100));
    this.game?.setZoom(this.zoom);
  }

  update(room, me) {
    this.room = room;
    this.me = me;
    const roster = room.roster;
    if (!roster) return;
    const color = colorById(me.color);
    this.button.setPlayer({ color: color.hex, emoji: characterById(me.character).emoji });
    setText(this.who, me.name);
    setStyle(this.who, { '--pc': color.hex });
    const multi = MODES[roster.mode]?.rafts > 1;
    const raftIndex = roster.rafts.findIndex((r) => r.players.some((p) => p.id === me.id));
    const raft = roster.rafts[raftIndex];
    this.teamChip.style.display = multi && raft ? '' : 'none';
    if (multi && raft) {
      setStyle(this.teamChip, teamVars(raft.team));
      setText(this.teamChip, `Team ${TEAMS[raft.team].name}`);
    }
    this.exitBtn.style.display = room.vipId === me.id ? '' : 'none';

    const key = JSON.stringify([roster.round, roster.rafts.map((r) => r.players.map((p) => p.id))]);
    if (key !== this.rosterKey) {
      this.rosterKey = key;
      this.roster = roster;
      this.follow = Math.max(0, raftIndex);
      if (this.visible) this.buildGame();
    }
    const online = new Map(room.players.map((p) => [p.id, p.connected]));
    for (const p of room.players) this.labels.setOffline(p.id, online.get(p.id) === false);
    this.syncResults();
  }

  syncResults() {
    const room = this.room;
    if (room?.phase === PHASE.RESULTS && room.results && this.roster) {
      const vip = room.vipId === this.me?.id;
      const vipName = room.players.find((p) => p.id === room.vipId)?.name;
      const opts = vip ? { buttons: [this.againBtn, this.lobbyBtn] } : { note: `Waiting for ${vipName || 'the VIP'} 👑 to play again…` };
      this.hud.present(room.results, this.game, opts);
    } else this.hud.hideResults();
  }

  buildGame() {
    this.destroyGame();
    if (!this.roster) return;
    if (!this.viewport.ensure()) {
      setText(this.message, `${this.viewport.error} Try Chrome, or play with a TV.`);
      this.message.hidden = false;
      return;
    }
    this.game = new GameView({ roster: this.roster, sound: this.sound, follow: this.follow, preset: 'phone', onEvent: (ev) => this.hud.event(ev) });
    this.game.setZoom(this.zoom);
    this.viewport.resize();
    this.game.warm(this.viewport.renderer);
    this.hud.setup(this.roster, this.follow);
    this.syncResults();
    const players = this.roster.rafts.flatMap((r) => r.players);
    this.labels.set(players.map((p) => ({ id: p.id, name: p.name, color: colorById(p.color).hex, ink: colorById(p.color).ink })));
  }

  destroyGame() {
    this.game?.dispose();
    this.game = null;
  }

  /** Game state from the server (~30 per second). */
  onSnapshot(snap) {
    this.game?.onSnapshot(snap);
  }

  /** Gas level from the server (0..1). */
  setGas(level, empty) {
    this.gas.classList.toggle('empty', Boolean(empty));
    this.gasFill.style.transform = `scaleX(${Math.max(0, Math.min(1, level))})`;
  }

  onShow() {
    this.visible = true;
    window.addEventListener('keydown', this.onKey);
    window.addEventListener('keyup', this.onKey);
    document.body.classList.add('in-pgame');
    this.sound.unlock();
    this.buildGame();
    let last = performance.now();
    const frame = (now) => {
      this.raf = requestAnimationFrame(frame);
      const real = (now - last) / 1000;
      last = now;
      this.tick(Math.min(0.05, real), real);
    };
    this.raf = requestAnimationFrame(frame);
  }

  tick(dt, real) {
    const game = this.game;
    if (!game) return;
    game.update(dt);
    game.render(this.viewport.renderer, this.viewport.width, this.viewport.height);
    this.labels.update((id) => game.viewOf(id), (id, out) => game.headOf(id, out));
    this.hud.update(game);
    this.viewport.frame(real);
  }

  release() {
    this.button.forceRelease();
    this.ccw.release();
    this.cw.release();
  }

  onHide() {
    this.visible = false;
    cancelAnimationFrame(this.raf);
    this.release();
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keyup', this.onKey);
    document.body.classList.remove('in-pgame');
    this.destroyGame();
    clear(this.labels.el);
    leaveFullscreen();
  }
}
