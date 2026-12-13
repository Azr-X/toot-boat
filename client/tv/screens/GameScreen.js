// The game on the TV: a WebGL canvas with the 3D raft world, name tags and
// a HUD on top (race timer + progress, countdown, crew gas meters, back
// button, sound hint) and the results card at the end. The server runs the
// game; this screen draws its snapshots (see client/game/GameView.js) and
// splits into side-by-side views when race rafts drift far apart.

import { h, clear, setText } from '../../common/dom.js';
import { MODES, PHASE } from '../../../shared/protocol.js';
import { levelById } from '../../../shared/levels/index.js';
import { START_S } from '../../../shared/levels/track.js';
import { RaceHud } from '../../game/RaceHud.js';
import { colorById, characterById, TEAMS } from '../../../shared/palette.js';
import { STAGE_W, STAGE_H } from '../stage.js';
import { GameView } from '../../game/GameView.js';
import { Sound } from '../../game/Sound.js';
import { Labels } from '../../game/view/Labels.js';
import { Viewport3D } from '../../game/Viewport3D.js';
import { TuningPanel } from '../TuningPanel.js';
import { outlined, teamStyle } from '../ui/widgets.js';

// TV browsers render at most 1080p (more is wasted on a weak GPU); laptops up
// to 1.5x. Antialiasing is on everywhere (cheap on the tile-based GPUs TVs
// use, and jagged edges look bad on a big screen); ?aa=0 turns it off.
const TV_LIKE = /Android|SmartTV|Tizen|Web0S|AFT|BRAVIA|TV/i.test(navigator.userAgent) && !/Mobile/i.test(navigator.userAgent);
const ANTIALIAS = new URLSearchParams(location.search).get('aa') !== '0';
const MAX_PX_PER_CSS = TV_LIKE ? 1 : 1.5;
const PERF_EVERY = 5; // seconds between perf reports to the server

export class GameScreen {
  constructor({ actions, nav }) {
    this.actions = actions;
    this.nav = nav;
    this.game = null;
    this.rosterKey = '';
    this.roster = null;
    this.visible = false;
    this.raf = 0;
    this.sound = new Sound();
    this.tuningPanel = new TuningPanel({ onSimChange: () => actions.sendTuning() });
    this.labels = new Labels({ width: STAGE_W, height: STAGE_H });
    this.chips = new Map();

    this.canvas = h('canvas', { class: 'gl' });
    // The canvas is 1920x1080 CSS px inside the scaled stage.
    this.viewport = new Viewport3D({
      canvas: this.canvas,
      antialias: ANTIALIAS,
      cssSize: () => {
        // Real device pixels per stage CSS pixel (a TV browser often says 960 wide at 2x).
        const k = Math.min(window.innerWidth / STAGE_W, window.innerHeight / STAGE_H);
        return { width: STAGE_W, height: STAGE_H, pxPerCss: Math.min(k * (window.devicePixelRatio || 1), MAX_PX_PER_CSS) };
      },
      onResize: () => this.game?.setViewport(this.viewport.height, this.viewport.maxPointSize),
    });
    this.backBtn = h('button', { class: 'btn small back', onclick: () => actions.toLobby() }, '⬅ Lobby');
    this.soundHint = h('div', { class: 'chip sound-hint' }, '🔈 Press OK for sound');
    this.crewBar = h('div', { class: 'crew-bar' });
    this.introTitle = h('div', {});
    this.introText = h('p', {});
    this.intro = h('div', { class: 'intro' }, this.introTitle, this.introText);
    this.hud = new RaceHud({
      onPhase: (phase, focus) => {
        if (!this.visible) return;
        if (phase === 'replay') this.nav.setScope(this.hud.replayBanner, focus); // OK = skip
        else if (phase === 'results') this.nav.setScope(this.hud.results, this.againBtn);
        else this.nav.setScope(this.el, this.backBtn);
      },
    });
    this.againBtn = h('button', { class: 'btn primary', onclick: () => actions.start() }, 'Play again');
    this.lobbyBtn = h('button', { class: 'btn', onclick: () => actions.toLobby() }, 'Lobby');
    this.message = h('div', { class: 'gl-message', hidden: true });
    this.splitLine = h('div', { class: 'split-line' });
    // Split screen: a team-colored frame + tag (team, place, gap) over each half.
    this.halves = h('div', { class: 'halves' });
    this.halfTags = [];
    this.el = h(
      'div',
      { class: 'screen game' },
      this.canvas,
      this.halves,
      this.splitLine,
      this.labels.el,
      this.intro,
      this.hud.el,
      h('div', { class: 'hud-top' }, this.backBtn, h('div', { class: 'spacer' }), this.soundHint),
      this.crewBar,
      this.message,
      this.tuningPanel.el,
    );

    window.addEventListener('keydown', (e) => {
      if (!this.visible || e.repeat) return;
      if (e.key === 'r' || e.key === 'R') actions.respawn();
      // Laptop: - / = zoom the camera out / in.
      if (e.key === '-' || e.key === '=' || e.key === '+') {
        this.zoom = Math.min(2.2, Math.max(0.75, (this.zoom || 1) * (e.key === '-' ? 1.2 : 1 / 1.2)));
        this.game?.setZoom(this.zoom);
      }
    });
  }

  /** Create the WebGL renderer once; reused across games. */
  ensureRenderer() {
    if (this.viewport.ensure()) return true;
    this.showMessage(`${this.viewport.error} Use the laptop over HDMI, or try Chrome on the TV.`);
    return false;
  }

  showMessage(text) {
    setText(this.message, text);
    this.message.hidden = false;
  }

  update(room) {
    this.room = room;
    const roster = room.roster;
    if (roster) {
      const key = JSON.stringify([roster.round, roster.rafts.map((r) => r.players.map((p) => p.id))]);
      if (key !== this.rosterKey) {
        this.rosterKey = key;
        this.roster = roster;
        if (this.visible) this.buildGame();
      }
    }
    const online = new Map(room.players.map((p) => [p.id, p.connected]));
    for (const [id, chip] of this.chips) {
      const off = online.get(id) === false;
      chip.el.classList.toggle('offline', off);
      this.labels.setOffline(id, off);
    }
    this.syncResults();
  }

  /** Results card when the round is over (remote: Play again / Lobby). */
  syncResults() {
    const room = this.room;
    if (room?.phase === PHASE.RESULTS && room.results && this.roster) {
      this.hud.present(room.results, this.game, { buttons: [this.againBtn, this.lobbyBtn] });
    } else this.hud.hideResults();
  }

  buildGame() {
    this.destroyGame();
    if (!this.roster || !this.ensureRenderer()) return;
    this.game = new GameView({ roster: this.roster, sound: this.sound, onEvent: (ev) => this.hud.event(ev) });
    if (this.zoom) this.game.setZoom(this.zoom);
    if (/[?&]debug\b/.test(location.search)) window.__game = this.game; // poke at it from the console
    this.viewport.resize();
    this.game.warm(this.viewport.renderer);
    this.hud.setup(this.roster);
    const level = levelById(this.roster.levelId);
    clear(this.introTitle).appendChild(outlined('h1', level.name));
    setText(
      this.introText,
      level.freeplay ? 'Toot to push · slide while tooting to walk · bump the beach balls!' : 'Steer together · dodge spikes, mines and crushers · first to the 🏁 wins!',
    );

    const players = this.roster.rafts.flatMap((r) => r.players.map((p) => ({ ...p, team: r.team })));
    this.labels.set(players.map((p) => ({ id: p.id, name: p.name, color: colorById(p.color).hex, ink: colorById(p.color).ink })));

    clear(this.halves);
    this.halfTags = [];
    this.halves.style.opacity = '0';
    if (this.roster.rafts.length > 1) {
      for (const raft of this.roster.rafts) {
        const tag = h('div', { class: 'half-tag' });
        this.halves.appendChild(h('div', { class: 'half', style: teamStyle(raft.team) }, tag));
        this.halfTags.push({ el: tag, name: TEAMS[raft.team].name.toUpperCase(), text: '' });
      }
    }

    // Crew bar: one chip per player with a gas meter, grouped by raft.
    clear(this.crewBar);
    this.chips.clear();
    const multi = MODES[this.roster.mode]?.rafts > 1;
    for (const raft of this.roster.rafts) {
      const group = h('div', { class: multi ? 'crew-group team' : 'crew-group', style: multi ? teamStyle(raft.team) : {} });
      if (multi) group.appendChild(h('span', { class: 'team-name' }, TEAMS[raft.team].name));
      for (const p of raft.players) {
        const fill = h('div', { class: 'fill' });
        const el = h(
          'div',
          { class: 'crew-chip', style: { '--pc': colorById(p.color).hex } },
          h('span', { class: 'face' }, characterById(p.character).emoji),
          h('div', { class: 'col' }, h('span', { class: 'name' }, p.name), h('div', { class: 'gas' }, fill)),
        );
        group.appendChild(el);
        this.chips.set(p.id, { el, fill, level: -1, state: '' });
      }
      this.crewBar.appendChild(group);
    }
    this.intro.classList.remove('show');
    void this.intro.offsetWidth;
    this.intro.classList.add('show');
    this.syncResults();
  }

  /** Game state from the server (~30 per second). */
  onSnapshot(snap) {
    this.game?.onSnapshot(snap);
  }

  destroyGame() {
    if (!this.game) return;
    this.game.dispose();
    this.game = null;
  }

  onShow() {
    this.visible = true;
    this.nav.setScope(this.el, this.backBtn);
    this.sound.unlock(); // works if anyone has pressed a key on this page before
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

  onHide() {
    this.visible = false;
    cancelAnimationFrame(this.raf);
    this.destroyGame();
  }

  /** Split-screen overlay: fades with the split; tags say place and the gap in meters. */
  updateHalves(game) {
    if (!this.halfTags.length) return;
    const k = game.splitAmount;
    const op = k.toFixed(2);
    if (this.halves.style.opacity !== op) this.halves.style.opacity = op;
    if (k <= 0) return;
    const info = game.raceInfo();
    const len = (game.track.finish ?? game.track.length) - START_S;
    const order = info.map((r, i) => i).sort((a, b) => (info[a].finishMs >= 0 ? -1e9 + info[a].finishMs : -info[a].progress) - (info[b].finishMs >= 0 ? -1e9 + info[b].finishMs : -info[b].progress));
    const best = info[order[0]].progress;
    const second = order.length > 1 ? info[order[1]].progress : best;
    this.halfTags.forEach((t, i) => {
      const r = info[i];
      if (!r) return;
      const place = order.indexOf(i) + 1;
      const gap = Math.round(((place === 1 ? r.progress - second : r.progress - best) * len));
      const text = r.finishMs >= 0 ? `${t.name} · 🏁 ${['1st', '2nd', '3rd', '4th'][place - 1]}` : `${t.name} · ${['1st', '2nd', '3rd', '4th'][place - 1] || place + 'th'} · ${gap >= 0 ? '+' : '−'}${Math.abs(gap)} m`;
      if (text !== t.text) {
        t.text = text;
        t.el.textContent = text;
      }
    });
  }

  tick(dt, real) {
    const game = this.game;
    if (!game) return;
    game.update(dt);
    game.render(this.viewport.renderer, this.viewport.width, this.viewport.height);
    this.labels.update((id) => game.viewOf(id), (id, out) => game.headOf(id, out));
    this.hud.update(game);
    this.splitLine.classList.toggle('show', game.isSplit);
    this.updateHalves(game);
    this.el.classList.toggle('replaying', game.replaying);
    this.viewport.frame(real);
    this.perfClock = (this.perfClock || 0) + real;
    if (this.perfClock > PERF_EVERY) {
      this.perfClock = 0;
      const st = this.viewport.stats();
      if (st) this.actions.sendPerf({ ...st, tv: TV_LIKE, ua: navigator.userAgent.slice(0, 160) });
    }

    for (const [id, chip] of this.chips) {
      const g = game.gasOf(id);
      if (!g) continue;
      const level = Math.round(g.level * 100) / 100;
      if (level !== chip.level) {
        chip.level = level;
        chip.fill.style.transform = `scaleX(${level})`;
      }
      const state = g.empty ? 'empty' : g.tooting ? 'tooting' : '';
      if (state !== chip.state) {
        chip.el.classList.toggle('empty', state === 'empty');
        chip.el.classList.toggle('tooting', state === 'tooting');
        chip.state = state;
      }
    }
    this.soundHint.classList.toggle('show', !this.sound.ready);
    const q = this.viewport.quality;
    this.tuningPanel.setInfo(`${Math.round(q.fps)} fps · render scale ${q.scale} · ${this.viewport.renderer.info.render.calls} draw calls`);
  }
}
