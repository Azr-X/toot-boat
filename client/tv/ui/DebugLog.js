// Event log for testing phone -> TV input. Toggle with the D key, or open
// /tv?debug to show it from the start.

import { h } from '../../common/dom.js';

const MAX_LINES = 14;

export class DebugLog {
  constructor() {
    this.lines = [];
    this.rtts = new Map();
    this.el = h('div', { class: 'debug' });
    this.visible = new URLSearchParams(location.search).has('debug');
    this.el.style.display = this.visible ? '' : 'none';
    this.t0 = performance.now();
    window.addEventListener('keydown', (e) => {
      if (e.key === 'd' || e.key === 'D') {
        this.visible = !this.visible;
        this.el.style.display = this.visible ? '' : 'none';
        this.paint();
      }
    });
  }

  log(html) {
    const t = ((performance.now() - this.t0) / 1000).toFixed(2).padStart(7);
    this.lines.push(`${t}s  ${html}`);
    if (this.lines.length > MAX_LINES) this.lines.shift();
    this.paint();
  }

  setRtt(playerId, rtt) {
    this.rtts.set(playerId, rtt);
  }

  /** Latest frame-rate report from the game screen. */
  perf(st) {
    this.perfLine = `<b>${st.fps} fps</b> / ${st.hz} Hz  ${st.w}x${st.h} (x${st.scale})  aa ${st.aa ? 'on' : 'off'}  css ${st.css} @${st.dpr}\n${String(st.gpu).replace(/</g, "&lt;")}`;
    this.paint();
  }

  paint() {
    if (!this.visible) return;
    const rtt = [...this.rtts.values()];
    const avg = rtt.length ? Math.round(rtt.reduce((a, b) => a + b, 0) / rtt.length) : '–';
    const perf = this.perfLine ? `${this.perfLine}\n` : '';
    this.el.innerHTML = `${perf}<b>phone→TV events</b>   avg ping ${avg} ms\n${this.lines.join('\n')}`;
  }
}
