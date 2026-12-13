// Keeps the frame rate up on weak TV GPUs: renders fewer pixels when FPS
// drops, and creeps back up when there's headroom. Force a level with
// ?quality=high|medium|low|potato.
//
// "Good" is measured against the screen's real refresh rate, not 60: many
// TVs run at 50 Hz and some TV browsers cap animation frames at 30, and a
// fixed 60 fps target would push those to the lowest resolution for good.
// The refresh rate is the shortest frame interval seen often (a GPU-bound
// page still hits vsync on some frames), snapped to a common rate. Under
// FLOOR_FPS always counts as too slow.

const LEVELS = [1, 0.85, 0.7, 0.55];
const NAMES = { high: 0, medium: 1, low: 2, potato: 3 };
const RATES = [30, 50, 60, 72, 75, 90, 100, 120, 144];
const FLOOR_FPS = 27; // always too slow, whatever the screen (a slow GPU can look like a 30 Hz screen)

export class Quality {
  constructor(onChange) {
    this.onChange = onChange;
    const forced = new URLSearchParams(location.search).get('quality');
    this.locked = forced in NAMES;
    // Start where this screen settled last time (a weak TV starts low instead of
    // stuttering through the first seconds of every game).
    let saved = 0;
    try {
      saved = Math.min(LEVELS.length - 1, Math.max(0, Number(localStorage.getItem('tb.quality')) || 0));
    } catch {}
    this.level = this.locked ? NAMES[forced] : saved;
    this.frames = 0;
    this.time = 0;
    this.good = 0;
    this.warmup = 1.5;
    this.fps = 60;
    this.hz = 60;
    this.intervals = [];
    this.minLevel = 0; // never go sharper than this (set when sharper proved too slow)
    this.sinceUp = 99;
  }

  get scale() {
    return LEVELS[this.level];
  }

  /** Screen refresh rate from the 15th-percentile frame interval, snapped to a common rate. */
  measureHz(dt) {
    if (dt <= 0 || dt > 0.1) return;
    this.intervals.push(dt);
    if (this.intervals.length < 120) return;
    const sorted = this.intervals.slice().sort((a, b) => a - b);
    this.intervals.length = 0;
    const raw = 1 / sorted[Math.floor(sorted.length * 0.15)];
    let best = RATES[0];
    for (const r of RATES) if (Math.abs(r - raw) < Math.abs(best - raw)) best = r;
    this.hz = best;
  }

  /** Call every frame with the real (unclamped) frame time. */
  frame(dt) {
    this.sinceUp += dt;
    this.measureHz(dt);
    if (this.warmup > 0) {
      this.warmup -= dt;
      return;
    }
    this.frames++;
    this.time += dt;
    // Way too slow: react after 1 s instead of 2.
    if (this.time < 2 && !(this.time >= 1 && this.frames / this.time < this.hz * 0.6)) return;
    this.fps = this.frames / this.time;
    this.frames = 0;
    this.time = 0;
    if (this.locked) return;
    if (this.fps < Math.max(this.hz * 0.8, FLOOR_FPS) && this.level < LEVELS.length - 1) {
      this.level++;
      if (this.sinceUp < 8) this.minLevel = this.level; // going sharper didn't hold: stop trying
      this.good = 0;
      this.warmup = 1;
      this.save();
      this.onChange();
    } else if (this.fps > this.hz * 0.95 && this.level > this.minLevel) {
      if (++this.good >= 3) {
        this.level--;
        this.sinceUp = 0;
        this.good = 0;
        this.warmup = 1;
        this.save();
        this.onChange();
      }
    } else {
      this.good = 0;
    }
  }

  save() {
    try {
      localStorage.setItem('tb.quality', String(this.level));
    } catch {}
  }
}
