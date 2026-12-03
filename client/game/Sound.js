// Synthesized sounds (Web Audio, no audio files). Every player gets their
// own fart voice: pitch, flutter and breathiness come from their color slot,
// with a little random wobble on each toot.
//
// Browsers only allow sound after someone presses a key or clicks on the
// page. Any press on the TV page (remote OK included) unlocks it.

const PROFILES = [
  { base: 92, flutter: 22, depth: 0.35, wave: 'sawtooth', noise: 0.22, noiseHz: 420, cutoff: 900 },
  { base: 68, flutter: 15, depth: 0.45, wave: 'square', noise: 0.3, noiseHz: 320, cutoff: 650 },
  { base: 128, flutter: 31, depth: 0.3, wave: 'sawtooth', noise: 0.15, noiseHz: 700, cutoff: 1300 },
  { base: 56, flutter: 11, depth: 0.5, wave: 'square', noise: 0.4, noiseHz: 260, cutoff: 520 },
  { base: 108, flutter: 26, depth: 0.4, wave: 'square', noise: 0.25, noiseHz: 520, cutoff: 1100 },
  { base: 80, flutter: 19, depth: 0.3, wave: 'sawtooth', noise: 0.45, noiseHz: 380, cutoff: 760 },
  { base: 150, flutter: 36, depth: 0.25, wave: 'square', noise: 0.18, noiseHz: 900, cutoff: 1500 },
  { base: 62, flutter: 13, depth: 0.55, wave: 'sawtooth', noise: 0.35, noiseHz: 300, cutoff: 600 },
];

const rand = (a, b) => a + Math.random() * (b - a);

export class Sound {
  constructor() {
    this.ctx = null;
    this.voices = new Map();
    this.wander = 0;
    const unlock = () => this.unlock();
    window.addEventListener('keydown', unlock);
    window.addEventListener('pointerdown', unlock);
  }

  get ready() {
    return this.ctx?.state === 'running';
  }

  unlock() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const comp = this.ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.ratio.value = 6;
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.8;
        this.master.connect(comp).connect(this.ctx.destination);
        // One second of white noise, looped by every voice.
        const len = this.ctx.sampleRate;
        this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch {
      /* no audio on this browser */
    }
  }

  /** Start a fart stream for a player. `slot` picks their voice; rate < 1 = deeper (slow-mo replay). */
  start(id, slot, rate = 1) {
    if (!this.ready) return;
    this.stop(id, true);
    const ctx = this.ctx;
    const p = PROFILES[((slot % PROFILES.length) + PROFILES.length) % PROFILES.length];
    const t = ctx.currentTime;
    const base = p.base * rand(0.85, 1.18) * rate;

    const osc = ctx.createOscillator();
    osc.type = p.wave;
    osc.frequency.setValueAtTime(base * 1.35, t);
    osc.frequency.exponentialRampToValueAtTime(base, t + 0.09);

    // Flutter: one wobbly oscillator shakes both pitch and loudness.
    const lfo = ctx.createOscillator();
    lfo.type = Math.random() < 0.5 ? 'square' : 'triangle';
    lfo.frequency.value = p.flutter * rand(0.85, 1.2);
    const pitchWob = ctx.createGain();
    pitchWob.gain.value = base * p.depth;
    lfo.connect(pitchWob).connect(osc.frequency);
    const amp = ctx.createGain();
    amp.gain.value = 0.65;
    const ampWob = ctx.createGain();
    ampWob.gain.value = 0.35;
    lfo.connect(ampWob).connect(amp.gain);

    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    noise.loop = true;
    noise.loopStart = Math.random() * 0.5;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = p.noiseHz * rand(0.8, 1.2);
    bp.Q.value = 0.9;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = p.noise;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = p.cutoff * rand(0.85, 1.15);
    lp.Q.value = 5;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(0.55, t + 0.025);
    env.gain.linearRampToValueAtTime(0.34, t + 0.22);

    osc.connect(amp).connect(lp);
    noise.connect(bp).connect(noiseGain).connect(lp);
    lp.connect(env).connect(this.master);
    osc.start(t);
    lfo.start(t);
    noise.start(t, noise.loopStart);
    this.voices.set(id, { osc, lfo, noise, env, lp, base, cutoff: lp.frequency.value });
  }

  /** End a stream with a little "pfft" (or cut it dead). */
  stop(id, instant = false) {
    const v = this.voices.get(id);
    if (!v) return;
    this.voices.delete(id);
    const t = this.ctx.currentTime;
    const end = t + (instant ? 0.02 : 0.17);
    const gain = v.env.gain.value;
    const freq = Math.max(20, v.osc.frequency.value);
    v.env.gain.cancelScheduledValues(t);
    v.env.gain.setValueAtTime(gain, t);
    v.env.gain.linearRampToValueAtTime(0, end);
    v.osc.frequency.cancelScheduledValues(t);
    v.osc.frequency.setValueAtTime(freq, t);
    v.osc.frequency.exponentialRampToValueAtTime(v.base * 0.55, end);
    for (const node of [v.osc, v.lfo, v.noise]) node.stop(end + 0.05);
  }

  isPlaying(id) {
    return this.voices.has(id);
  }

  stopAll() {
    for (const id of [...this.voices.keys()]) this.stop(id, true);
  }

  /** Call every frame: lets held toots wander in pitch and tone. */
  update(dt) {
    if (!this.ready || !this.voices.size) return;
    this.wander -= dt;
    if (this.wander > 0) return;
    this.wander = 0.12;
    const t = this.ctx.currentTime;
    for (const v of this.voices.values()) {
      v.osc.frequency.setTargetAtTime(v.base * rand(0.82, 1.15), t, 0.06);
      v.lp.frequency.setTargetAtTime(v.cutoff * rand(0.7, 1.3), t, 0.08);
    }
  }

  /** Tank ran dry: a sad little sputter. */
  sputter(slot) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const p = PROFILES[slot % PROFILES.length];
    for (let i = 0; i < 3; i++) {
      const t = ctx.currentTime + 0.05 + i * 0.11;
      const o = ctx.createOscillator();
      o.type = 'square';
      o.frequency.setValueAtTime(p.base * 1.6, t);
      o.frequency.exponentialRampToValueAtTime(p.base * 0.7, t + 0.07);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25 / (i + 1), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = 700;
      o.connect(f).connect(g).connect(this.master);
      o.start(t);
      o.stop(t + 0.1);
    }
  }

  /** Thud + splash when a raft hits something. strength ~ impact speed. */
  bump(strength, soft = false) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const vol = Math.min(1, strength / 6) * (soft ? 0.5 : 1);
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(soft ? 320 : 150, t);
    o.frequency.exponentialRampToValueAtTime(soft ? 160 : 48, t + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.9 * vol + 0.001, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.3);

    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(2400, t);
    f.frequency.exponentialRampToValueAtTime(400, t + 0.35);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.0001, t);
    ng.gain.exponentialRampToValueAtTime(0.45 * vol + 0.001, t + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    n.connect(f).connect(ng).connect(this.master);
    n.start(t, Math.random() * 0.5);
    n.stop(t + 0.45);
  }

  // ---- race sounds -------------------------------------------------------

  /** A short tone: freq Hz (or [from, to] for a slide), seconds, at delay seconds. */
  tone(freq, dur, { type = 'triangle', vol = 0.4, delay = 0 } = {}) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    o.type = type;
    const [f0, f1] = Array.isArray(freq) ? freq : [freq, freq];
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  /** 3, 2, 1 beeps; 0 = GO. */
  countdown(n) {
    if (n > 3) return;
    if (n > 0) this.tone(523, 0.18, { type: 'square', vol: 0.25 });
    else {
      this.tone(1046, 0.5, { type: 'square', vol: 0.3 });
      this.tone(784, 0.5, { type: 'triangle', vol: 0.3 });
    }
  }

  checkpoint() {
    [784, 988, 1318].forEach((f, i) => this.tone(f, 0.22, { vol: 0.3, delay: i * 0.07 }));
  }

  finish() {
    [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, i === 5 ? 0.7 : 0.18, { type: 'square', vol: 0.22, delay: i * 0.12 }));
  }

  /** Popped by a mine: a boing that sinks. */
  spiked() {
    this.tone([900, 120], 0.5, { type: 'square', vol: 0.3 });
    this.tone([600, 80], 0.6, { type: 'sawtooth', vol: 0.15, delay: 0.05 });
    this.bump(6);
  }

  /** Squashed by a crusher. */
  crushed() {
    this.slam(1.4);
    this.tone([300, 60], 0.45, { type: 'sawtooth', vol: 0.3, delay: 0.05 });
  }

  /** Filtered noise with a gain envelope: [[time, gain], ...] and a filter sweep. */
  noiseBurst({ dur, env, from = 800, to = from, q = 1, type = 'bandpass', vol = 0.4, delay = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    for (const [at, v] of env) g.gain.linearRampToValueAtTime(v * vol, t + at * dur);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  /** Slow-mo kicks in: a deep falling whoosh. */
  slowmo() {
    this.noiseBurst({ dur: 0.9, env: [[0.15, 1], [0.6, 0.5]], from: 1800, to: 160, q: 2, vol: 0.5 });
    this.tone([220, 70], 0.9, { type: 'sine', vol: 0.25 });
  }

  /** A crowd cheering (finish line). */
  crowd() {
    for (let i = 0; i < 3; i++) this.noiseBurst({ dur: 1.8, env: [[0.12, 1], [0.5, 0.8], [0.8, 0.4]], from: 900 + i * 500, to: 1100 + i * 400, q: 0.8, vol: 0.18, delay: i * 0.05 });
    [1800, 2300, 1500].forEach((f, i) => this.tone([f, f * 1.25], 0.22, { type: 'sine', vol: 0.08, delay: 0.25 + i * 0.32 })); // whistles
  }

  /** Tape rewinding into a replay. */
  rewind() {
    for (let i = 0; i < 7; i++) this.tone([700 + i * 180, 1400 + i * 260], 0.07, { type: 'square', vol: 0.08, delay: i * 0.06 });
    this.noiseBurst({ dur: 0.5, env: [[0.2, 1], [0.8, 0.6]], from: 2500, to: 5000, q: 1.5, vol: 0.2 });
  }

  /** A crusher hitting the water (louder when close). */
  slam(vol = 1) {
    this.bump(6 * Math.min(1.5, vol));
    this.tone([90, 35], 0.35, { type: 'sine', vol: Math.min(0.9, 0.6 * vol) });
  }
}
