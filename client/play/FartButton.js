// The big round button. It only reports press/release; the TV decides what
// a fart does. While held: squash, vibration, and smoke in the player's color.
//
// With `onSwipe`, sliding the thumb while holding also steers your
// character, like a joystick: slide toward where you want to walk on the TV
// (right = toward the right side of the raft, up = toward the top). The TV
// turns that into a walk along the rim, so it looks right from any seat.
// Back near where the thumb landed = stop. The anchor trails the thumb, so
// changing direction never needs a long slide back.

import { h, setText, spawnPuff } from '../common/dom.js';
import { haptics } from './haptics.js';
import { bindHold } from './hold.js';

const SWIPE_DEADZONE = 22; // px of slide before steering starts
const SWIPE_ANCHOR_MAX = 46; // px the thumb can lead the anchor (keeps reversals short)
const STICK_STEP = Math.PI / 8; // 16 directions: plenty, and few messages

export class FartButton {
  constructor({ small = false, label = 'HOLD TO TOOT', onChange, onSwipe } = {}) {
    this.small = small;
    this.puffTimer = null;
    this.onSwipe = onSwipe;
    this.stick = null; // { x, y, a } unit direction, or null
    this.swipePointer = null;
    this.anchor = { x: 0, y: 0 };

    this.face = h('span', { class: 'face' }, '💨');
    this.label = h('span', { class: 'label' }, label);
    this.button = h('button', { class: 'fart', 'aria-label': 'Fart' }, this.face, this.label);
    this.puffs = h('div', { class: 'puffs' });
    this.el = h('div', { class: `fart-wrap${small ? ' small' : ''}` }, this.button, this.puffs);
    if (onSwipe) {
      // An arrow orbiting the button, pointing where your character walks.
      this.el.append(h('span', { class: 'swipe-dir', 'aria-hidden': 'true' }));
      this.bindSwipe();
    }

    this.hold = bindHold(this.button, (down) => {
      if (!down) this.setStick(null);
      this.react(down);
      onChange?.(down);
    });
  }

  bindSwipe() {
    const b = this.button;
    b.addEventListener('pointerdown', (e) => {
      if (this.swipePointer !== null) return; // first finger steers
      this.swipePointer = e.pointerId;
      this.anchor = { x: e.clientX, y: e.clientY };
    });
    b.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.swipePointer) return;
      let dx = e.clientX - this.anchor.x;
      let dy = e.clientY - this.anchor.y;
      let dist = Math.hypot(dx, dy);
      if (dist > SWIPE_ANCHOR_MAX) {
        // Drag the anchor along behind the thumb.
        this.anchor.x = e.clientX - (dx / dist) * SWIPE_ANCHOR_MAX;
        this.anchor.y = e.clientY - (dy / dist) * SWIPE_ANCHOR_MAX;
        dx = e.clientX - this.anchor.x;
        dy = e.clientY - this.anchor.y;
        dist = SWIPE_ANCHOR_MAX;
      }
      if (dist < SWIPE_DEADZONE) return this.setStick(null);
      const a = Math.round(Math.atan2(dy, dx) / STICK_STEP) * STICK_STEP;
      this.setStick({ x: round2(Math.cos(a)), y: round2(Math.sin(a)), a });
    });
    const end = (e) => {
      if (e.pointerId !== this.swipePointer) return;
      this.swipePointer = null;
      this.setStick(null);
    };
    b.addEventListener('pointerup', end);
    b.addEventListener('pointercancel', end);
    b.addEventListener('lostpointercapture', end);
  }

  setStick(stick) {
    if ((stick && this.stick && stick.a === this.stick.a) || (!stick && !this.stick)) return;
    const wasIdle = !this.stick;
    this.stick = stick;
    this.el.classList.toggle('swiping', Boolean(stick));
    if (stick) {
      // Button leans the way you slide; the arrow points there.
      this.el.style.setProperty('--tx', `${stick.x * 12}px`);
      this.el.style.setProperty('--ty', `${stick.y * 8}px`);
      this.el.style.setProperty('--tilt', `${stick.x * 6}deg`);
      this.el.style.setProperty('--sa', `${stick.a}rad`);
      if (wasIdle) haptics.tap(15);
    } else {
      ['--tx', '--ty', '--tilt'].forEach((v) => this.el.style.removeProperty(v));
    }
    this.onSwipe?.(stick ? { x: stick.x, y: stick.y } : null);
  }

  setPlayer({ color, emoji }) {
    this.el.style.setProperty('--pc', color);
    setText(this.face, emoji);
    this.color = color;
  }

  setLabel(text) {
    setText(this.label, text);
  }

  /** Press/release from code (keyboard testing on a laptop). */
  set(down) {
    this.hold.set(down);
  }

  get down() {
    return this.hold.down;
  }

  react(down) {
    clearInterval(this.puffTimer);
    this.puffTimer = null;
    if (!down) return haptics.stopStream();
    haptics.startStream();
    // Smoke billows out of the bottom of the button.
    const puff = () =>
      spawnPuff(this.puffs, {
        x: 0.5 + (Math.random() - 0.5) * 0.35,
        y: 0.88,
        dir: Math.PI / 2,
        cone: 1.2,
        spread: this.small ? 45 : 90,
        rise: 0,
        color: this.color,
        size: this.small ? 0.9 : 1.05,
      });
    puff();
    this.puffTimer = setInterval(puff, this.small ? 130 : 100);
  }

  /** Called when the page hides or the screen changes mid-press. */
  forceRelease() {
    this.swipePointer = null;
    this.setStick(null);
    this.hold.release();
  }
}

const round2 = (v) => Math.round(v * 100) / 100;
