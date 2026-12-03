// Laptop-only panel for tuning the game feel live. Toggle with T on the TV
// page. Game-feel values go to the server (it runs the physics); camera
// values stay on this screen. All are saved in this browser.

import { h } from '../common/dom.js';
import { TUNING_SPEC, tuning, saveTuning, resetTuning } from '../game/tuning.js';

export class TuningPanel {
  /** @param {{ onSimChange: () => void }} o called when a game-feel value changes */
  constructor({ onSimChange }) {
    this.onSimChange = onSimChange;
    this.inputs = new Map();
    this.info = h('div', { class: 'info' });
    const rows = TUNING_SPEC.map((s) => {
      const out = h('output', {}, fmt(tuning[s.key]));
      const input = h('input', { type: 'range', min: s.min, max: s.max, step: s.step, value: tuning[s.key] });
      input.addEventListener('input', () => {
        tuning[s.key] = Number(input.value);
        out.textContent = fmt(tuning[s.key]);
        saveTuning();
        this.onSimChange();
      });
      // Arrow keys belong to the remote navigation, not the sliders.
      input.addEventListener('keydown', (e) => e.preventDefault());
      this.inputs.set(s.key, { input, out });
      return h('label', {}, h('span', {}, s.label), input, out);
    });
    const reset = h('button', { type: 'button', onclick: () => this.reset() }, 'Reset');
    const copy = h('button', { type: 'button', onclick: () => this.copy(copy) }, 'Copy values');
    this.el = h('div', { class: 'tuning' }, h('h3', {}, 'Tuning  (T to close, R to respawn)'), ...rows, h('div', { class: 'row' }, reset, copy), this.info);
    this.el.hidden = true;
    window.addEventListener('keydown', (e) => {
      if (e.key === 't' || e.key === 'T') this.el.hidden = !this.el.hidden;
    });
  }

  get open() {
    return !this.el.hidden;
  }

  reset() {
    resetTuning();
    for (const [key, { input, out }] of this.inputs) {
      input.value = tuning[key];
      out.textContent = fmt(tuning[key]);
    }
    this.onSimChange();
  }

  copy(btn) {
    const text = JSON.stringify(tuning, null, 2);
    console.log('[tuning]', text);
    navigator.clipboard?.writeText(text).then(
      () => (btn.textContent = 'Copied!'),
      () => (btn.textContent = 'See console'),
    );
    setTimeout(() => (btn.textContent = 'Copy values'), 1500);
  }

  setInfo(text) {
    if (this.open) this.info.textContent = text;
  }
}

const fmt = (v) => (Math.abs(v) >= 10 ? String(Math.round(v)) : v.toFixed(2));
