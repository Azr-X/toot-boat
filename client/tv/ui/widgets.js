// Small TV UI pieces: logo, outlined text, player card, scenery.

import { h, spawnPuff, replayClass, setText } from '../../common/dom.js';
import { colorById, characterById, TEAMS } from '../../../shared/palette.js';

const LOGO_COLORS = ['#ff5a4e', '#ff9a2e', '#ffd23f', '#8ee04a', '#4cb8ff', '#a77bff', '#ff7ccf', '#3fe0b8'];

/** Big bubbly outlined text. Extra classes go in `cls`. */
export function outlined(tag, text, cls = '') {
  return h(tag, { class: `outline ${cls}`.trim(), 'data-text': text }, text);
}

export function Logo() {
  let i = 0;
  const letters = [...'TOOT BOAT'].map((ch) => {
    if (ch === ' ') return h('span', { class: 'gap' });
    const color = LOGO_COLORS[i % LOGO_COLORS.length];
    const el = h('span', { class: 'l outline', 'data-text': ch, style: { '--c': color, '--i': String(i) } }, ch);
    i++;
    return el;
  });
  return h('div', { class: 'logo', 'aria-label': 'Toot Boat' }, letters);
}

export function Scenery() {
  const clouds = [
    { top: 60, w: 220, dur: 70, delay: -10 },
    { top: 150, w: 160, dur: 95, delay: -60 },
    { top: 250, w: 260, dur: 120, delay: -30 },
    { top: 110, w: 140, dur: 85, delay: -75 },
  ].map((c) =>
    h('div', {
      class: 'cloud',
      style: { top: `${c.top}px`, width: `${c.w}px`, animationDuration: `${c.dur}s`, animationDelay: `${c.delay}s` },
    }),
  );
  return h('div', { class: 'scenery' }, h('div', { class: 'sun' }), clouds, h('div', { class: 'waves w1' }), h('div', { class: 'waves w2' }), h('div', { class: 'waves w3' }));
}

function signalClass(rtt) {
  if (rtt == null) return '';
  if (rtt < 60) return 'good';
  if (rtt < 150) return 'ok';
  return 'bad';
}

/**
 * A player tile in the lobby. Keeps its DOM between updates so toot
 * animations are not interrupted by room-state broadcasts.
 */
export class PlayerCard {
  constructor({ onKick, onActivate } = {}) {
    this.avatarFace = h('span', { class: 'face' });
    this.avatar = h('div', { class: 'avatar' }, this.avatarFace);
    this.nameEl = h('div', { class: 'name' });
    this.seatPill = h('span', { class: 'pill' });
    this.signal = h('span', { class: 'signal', title: 'Connection' });
    this.meta = h('div', { class: 'meta' }, this.seatPill, this.signal);
    this.crown = h('div', { class: 'crown' }, '👑');
    this.status = h('div', { class: 'status' }, 'reconnecting…');
    this.toots = h('div', { class: 'toots' });
    this.puffs = h('div', { class: 'puffs' });
    this.kickBtn = h('button', { class: 'btn kick', title: 'Remove player', onclick: (e) => (e.stopPropagation(), onKick?.(this.player)) }, '✕');
    this.el = h(
      'div',
      { class: 'pcard focusable', tabindex: '0', onclick: () => onActivate?.(this.player) },
      this.avatar,
      this.nameEl,
      this.meta,
      this.toots,
      this.puffs,
      this.kickBtn,
    );
    this.el.style.setProperty('--wobble-delay', `${-Math.random() * 2}s`);
    this.puffTimer = null;
  }

  update(player, { isVip, showSeat, rtt, presses }) {
    this.player = player;
    const color = colorById(player.color);
    const character = characterById(player.character);
    this.el.style.setProperty('--pc', color.hex);
    setText(this.avatarFace, character.emoji);
    setText(this.nameEl, player.name);
    this.el.classList.toggle('offline', !player.connected);
    if (!player.connected) this.el.appendChild(this.status);
    else this.status.remove();
    if (isVip) this.el.appendChild(this.crown);
    else this.crown.remove();
    const seatText = showSeat && player.seat != null ? `Seat ${player.seat + 1}` : character.name;
    setText(this.seatPill, seatText);
    this.signal.className = `signal ${signalClass(rtt)}`;
    this.setPresses(presses);
  }

  setPresses(n) {
    setText(this.toots, n ? `💨 ${n}` : '');
  }

  /** Visual reaction to the phone's button: squash + puffs while held. */
  setTooting(on) {
    const color = colorById(this.player?.color).hex;
    if (on) {
      this.el.classList.add('tooting');
      const puff = () => spawnPuff(this.puffs, { x: 0.5, y: 0.32, spread: 90, rise: 50, color, size: 1.1, cone: 0.7 });
      puff();
      clearInterval(this.puffTimer);
      this.puffTimer = setInterval(puff, 90);
    } else {
      this.el.classList.remove('tooting');
      replayClass(this.el, 'toot-once');
      clearInterval(this.puffTimer);
      this.puffTimer = null;
    }
  }

  destroy() {
    clearInterval(this.puffTimer);
    this.el.remove();
  }
}

export function EmptyCard(label = 'Waiting…') {
  return h('div', { class: 'pcard empty' }, h('div', { class: 'avatar' }, '?'), h('div', { class: 'name' }, label));
}

export function teamStyle(teamId) {
  const t = TEAMS[teamId];
  return { '--team': t.hex, '--team-ink': t.ink, '--team-tint': mix(t.hex, '#ffffff', 0.72) };
}

/** Blend two hex colors; amount = share of b. Avoids color-mix() for old TV browsers. */
export function mix(a, b, amount) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (p, s) => (p >> s) & 255;
  const out = [16, 8, 0].map((s) => Math.round(ch(pa, s) * (1 - amount) + ch(pb, s) * amount));
  return `#${out.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
