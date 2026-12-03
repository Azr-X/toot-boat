// The race overlay drawn over the 3D view, shared by the TV and phones:
// timer, a progress strip with every raft on it, the 3-2-1 countdown, short
// pop-up messages (checkpoint, spiked, finished), letterbox bars during
// slow-mo, and the end of a round: the worst-fart replay, then the results
// card with awards and confetti (present()).

import './hud.css';
import { h, clear, setText } from '../common/dom.js';
import { MODES } from '../../shared/protocol.js';
import { colorById, characterById, TEAMS } from '../../shared/palette.js';
import { levelById } from '../../shared/levels/index.js';
import { trackOf, START_S } from '../../shared/levels/track.js';

/** 72500 ms -> "1:12.5" */
export function formatTime(ms) {
  if (ms == null || ms < 0) return '—';
  const t = Math.floor(ms / 100);
  const m = Math.floor(t / 600);
  const s = Math.floor((t % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${t % 10}`;
}

const MEDALS = ['🥇', '🥈', '🥉', '4th'];
const CONFETTI = ['#ff4f6d', '#ffd23f', '#3ec1ff', '#7cff6b', '#b06cff', '#ff9a2e'];
const WHY = { spike: 'got the raft SPIKED 💥', crush: 'got the raft SQUASHED 🔨' };

export class RaceHud {
  /**
   * @param {{ compact?: boolean, onPhase?: (phase: 'replay' | 'results' | 'none', focus?: HTMLElement) => void }} o
   *   compact = phone layout; onPhase = the end-of-round overlay changed (TV moves the remote's focus)
   */
  constructor({ compact = false, onPhase = () => {} } = {}) {
    this.onPhase = onPhase;
    this.timer = h('div', { class: 'rh-timer' });
    this.strip = h('div', { class: 'rh-strip' });
    this.count = h('div', { class: 'rh-count' });
    this.toasts = h('div', { class: 'rh-toasts' });
    this.resultsCard = h('div', { class: 'rh-results-card' });
    this.results = h('div', { class: 'rh-results', hidden: true }, this.resultsCard);
    this.skipBtn = h('button', { class: 'btn small rh-skip', onclick: () => this.game?.stopReplay() }, 'Skip ▶');
    this.replayWho = h('div', { class: 'rh-replay-who' });
    this.replayBanner = h(
      'div',
      { class: 'rh-replay', hidden: true },
      h('div', { class: 'rh-rec' }, h('span', { class: 'rh-rec-dot' }), 'REPLAY'),
      this.replayWho,
      this.skipBtn,
    );
    this.confetti = h('div', { class: 'rh-confetti' });
    this.el = h(
      'div',
      { class: `rh${compact ? ' compact' : ''}` },
      h('div', { class: 'rh-bars' }, h('i'), h('i')),
      h('div', { class: 'rh-top' }, this.timer, this.strip),
      this.count,
      this.toasts,
      this.replayBanner,
      this.results,
      this.confetti,
    );
    this.presentedId = '';
    this.dots = [];
    this.lastTimer = '';
    this.resultsKey = '';
  }

  /** A new round. follow = this screen's raft (phones), or null. */
  setup(roster, follow = null) {
    this.roster = roster;
    this.follow = follow;
    this.level = levelById(roster.levelId);
    this.track = trackOf(this.level);
    this.multi = MODES[roster.mode]?.rafts > 1;
    const free = Boolean(this.level.freeplay);
    this.el.classList.toggle('free', free);
    clear(this.strip);
    clear(this.toasts);
    this.hideResults();
    this.presentedId = '';
    this.dots = [];
    setText(this.count, '');
    if (free) return;
    const span = this.track.finish - START_S;
    const bar = h('div', { class: 'rh-bar' });
    for (const c of this.track.checkpoints) bar.appendChild(h('span', { class: 'rh-tick', style: { left: `${((c - START_S) / span) * 100}%` } }));
    bar.appendChild(h('span', { class: 'rh-flag' }, '🏁'));
    this.dots = roster.rafts.map((r, i) => {
      const dot = h('span', { class: `rh-dot${i === follow ? ' me' : ''}`, style: { '--c': this.multi ? TEAMS[r.team].hex : '#ff9a2e' } });
      bar.appendChild(dot);
      return dot;
    });
    this.strip.appendChild(bar);
  }

  /** Every frame. */
  update(game) {
    if (!game) return;
    this.el.classList.toggle('cine', game.cinematic);
    this.el.classList.toggle('replaying', game.replaying);
    if (this.level?.freeplay) return;
    const t = game.raceTime();
    const info = game.raceInfo();
    const mine = this.follow != null ? info[this.follow] : info.length === 1 ? info[0] : null;
    let text;
    if (mine && mine.finishMs >= 0) text = formatTime(mine.finishMs);
    else if (t == null || t < 0) text = '0:00.0';
    else text = formatTime(t * 1000);
    if (text !== this.lastTimer) {
      setText(this.timer, text);
      this.lastTimer = text;
    }
    this.timer.classList.toggle('done', Boolean(mine && mine.finishMs >= 0));
    info.forEach((r, i) => {
      const dot = this.dots[i];
      if (dot) dot.style.left = `${Math.max(0, Math.min(1, r.progress)) * 100}%`;
    });
  }

  /** A race event from the game (see shared/sim/snapshot.js). */
  event(ev) {
    const [type] = ev;
    const who = (raft) => (this.multi ? `${TEAMS[this.roster.rafts[raft]?.team]?.name || ''} ` : '');
    const mineOrAll = (raft) => this.follow == null || this.follow === raft;
    if (type === 'c') {
      if (ev[1] > 3) return;
      setText(this.count, ev[1] > 0 ? String(ev[1]) : 'TOOT!');
      this.count.classList.remove('pop', 'go');
      void this.count.offsetWidth;
      this.count.classList.add('pop');
      if (ev[1] === 0) {
        this.count.classList.add('go');
        setTimeout(() => setText(this.count, ''), 900);
      }
    } else if (type === 'k' && mineOrAll(ev[1])) {
      this.toast(`${who(ev[1])}Checkpoint! 🚩`, 'good');
    } else if (type === 'r' && mineOrAll(ev[1])) {
      this.toast(`${who(ev[1])}${ev[2] === 'crush' ? 'SQUASHED! 🔨' : 'SPIKED! 💥'}`, 'bad');
    } else if (type === 'f') {
      const place = this.multi ? ` ${MEDALS[ev[3] - 1] || ''}` : '';
      if (mineOrAll(ev[1]) || ev[3] === 1) this.toast(`${who(ev[1])}FINISHED!${place} ${formatTime(ev[2])}`, 'win');
    }
  }

  toast(text, kind = '') {
    const el = h('div', { class: `rh-toast ${kind}` }, text);
    this.toasts.appendChild(el);
    while (this.toasts.children.length > 3) this.toasts.firstChild.remove();
    setTimeout(() => el.remove(), 2200);
  }

  /**
   * End of a round: plays the worst-fart replay first (if the game still has
   * it), then shows the results card. Call it on every room update; it only
   * starts over when the results change.
   * @param {object} results  @param {import('./GameView.js').GameView} game  @param {object} opts as showResults
   */
  present(results, game, opts = {}) {
    this.game = game;
    this.lastOpts = opts;
    const id = JSON.stringify(results);
    if (id !== this.presentedId) {
      this.presentedId = id;
      this.replayDone = true;
      const worst = results.awards?.worstFart;
      if (worst && game?.canReplay(worst)) {
        this.replayDone = false;
        this.showReplay(worst);
        game.playReplay(worst).then(() => {
          if (this.presentedId !== id) return;
          this.replayBanner.hidden = true;
          this.replayDone = true;
          this.showResults(results, this.lastOpts);
          this.onPhase('results');
        });
        return;
      }
      this.showResults(results, opts);
      this.onPhase('results');
      return;
    }
    if (this.replayDone) this.showResults(results, opts);
  }

  showReplay(worst) {
    const p = this.playerById(worst.id);
    clear(this.replayWho).append(
      h('span', { class: 'rh-replay-title' }, '💨 WORST FART'),
      h('span', { class: 'rh-replay-name', style: { '--pc': p ? colorById(p.color).hex : '#fff' } }, p ? `${characterById(p.character).emoji} ${p.name}` : '???'),
    );
    this.replayBanner.hidden = false;
    this.onPhase('replay', this.skipBtn);
  }

  playerById(id) {
    for (const r of this.roster?.rafts || []) for (const p of r.players) if (p.id === id) return p;
    return null;
  }

  /** Award lines under the results. */
  awards(results) {
    const a = results.awards || {};
    const lines = [];
    const tag = (p) => h('span', { class: 'rh-mate', style: { '--pc': colorById(p.color).hex } }, characterById(p.character).emoji, ' ', p.name);
    const worst = a.worstFart && this.playerById(a.worstFart.id);
    if (worst) {
      const why = WHY[a.worstFart.why] || `let rip for ${a.worstFart.seconds} s straight`;
      lines.push(h('div', { class: 'rh-award' }, h('b', {}, '💨 Worst fart'), tag(worst), h('span', { class: 'rh-why' }, why)));
    }
    const gassy = a.gassiest && this.playerById(a.gassiest.id);
    if (gassy && a.gassiest.toots > 0) {
      lines.push(h('div', { class: 'rh-award' }, h('b', {}, '⛽ Gassiest'), tag(gassy), h('span', { class: 'rh-why' }, `${a.gassiest.toots} toot${a.gassiest.toots === 1 ? '' : 's'} · ${a.gassiest.seconds} s of gas`)));
    }
    return lines.length ? h('div', { class: 'rh-awards' }, lines) : null;
  }

  /** Paper confetti falling over the results. */
  rain() {
    const c = clear(this.confetti);
    const n = this.el.classList.contains('compact') ? 36 : 70;
    for (let i = 0; i < n; i++) {
      // The <i> falls, the <b> inside flutters (two transforms, two elements).
      c.appendChild(
        h(
          'i',
          { style: { left: `${Math.random() * 100}%`, animationDelay: `${(Math.random() * 1.6).toFixed(2)}s`, animationDuration: `${(2.6 + Math.random() * 2).toFixed(2)}s` } },
          h('b', { style: { background: CONFETTI[i % CONFETTI.length], animationDuration: `${(0.5 + Math.random() * 0.7).toFixed(2)}s` } }),
        ),
      );
    }
    c.classList.remove('go');
    void c.offsetWidth;
    c.classList.add('go');
  }

  /**
   * The results card.
   * @param {object} results from the server; roster = the round's roster
   * @param {{ buttons?: HTMLElement[], note?: string }} o buttons (Play again / Lobby) or a note
   */
  showResults(results, { buttons = [], note = '' } = {}) {
    const key = JSON.stringify(results) + buttons.length + note;
    if (key === this.resultsKey) return;
    this.resultsKey = key;
    const roster = this.roster;
    const card = clear(this.resultsCard);
    const raftOf = (i) => roster.rafts.find((r) => r.index === i);
    const crew = (r) =>
      h(
        'div',
        { class: 'rh-crew' },
        raftOf(r.index).players.map((p) => h('span', { class: 'rh-mate', style: { '--pc': colorById(p.color).hex } }, characterById(p.character).emoji, ' ', p.name)),
      );
    if (results.rafts.length === 1) {
      const r = results.rafts[0];
      const done = r.timeMs != null;
      card.append(
        h('div', { class: 'rh-title' }, done ? '🎉 You made it!' : '⏰ Out of time'),
        h('div', { class: 'rh-big' }, done ? formatTime(r.timeMs) : `${Math.round(r.progress * 100)}%`),
        h('div', { class: 'rh-sub' }, r.resets ? `Sent back ${r.resets} time${r.resets > 1 ? 's' : ''}` : 'Not a single scratch!'),
        crew(r),
      );
    } else {
      const winner = results.winner != null ? raftOf(results.winner) : null;
      card.append(h('div', { class: 'rh-title' }, winner ? `🏆 Team ${TEAMS[winner.team].name} wins!` : 'Nobody finished!'));
      const rows = [...results.rafts].sort((a, b) => a.place - b.place);
      for (const r of rows) {
        const team = TEAMS[raftOf(r.index).team];
        card.appendChild(
          h(
            'div',
            { class: 'rh-row', style: { '--c': team.hex } },
            h('span', { class: 'rh-place' }, MEDALS[r.place - 1] || `${r.place}`),
            h('div', { class: 'rh-col' }, h('span', { class: 'rh-team' }, `Team ${team.name}`), crew(r)),
            h('span', { class: 'rh-time' }, r.timeMs != null ? formatTime(r.timeMs) : `${Math.round(r.progress * 100)}%`),
          ),
        );
      }
    }
    const awards = this.awards(results);
    if (awards) card.appendChild(awards);
    if (buttons.length) card.appendChild(h('div', { class: 'rh-buttons' }, buttons));
    if (note) card.appendChild(h('div', { class: 'rh-note' }, note));
    const wasHidden = this.results.hidden;
    this.results.hidden = false;
    const party = results.rafts.some((r) => r.timeMs != null);
    if (wasHidden && party) this.rain();
  }

  hideResults() {
    const wasShowing = !this.results.hidden || !this.replayBanner.hidden;
    if (!this.replayBanner.hidden) this.game?.stopReplay();
    this.replayBanner.hidden = true;
    this.results.hidden = true;
    this.resultsKey = '';
    this.presentedId = '';
    this.confetti.classList.remove('go');
    clear(this.confetti);
    if (wasShowing) this.onPhase('none');
  }
}
