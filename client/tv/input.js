// Tracks what each phone is holding right now: the fart button, and the
// scoot buttons (↺ / ↻). The game reads isDown(id) / moveDir(id) every frame;
// UI subscribes to fart press/release with on(), scoots with onMove().

export class InputHub {
  constructor() {
    this.down = new Map(); // playerId -> true
    this.moves = new Map(); // playerId -> -1 | 1
    this.sticks = new Map(); // playerId -> { x, y } slide direction while holding TOOT
    this.listeners = new Set();
    this.moveListeners = new Set();
    this.pressCount = new Map(); // playerId -> total presses (for fun stats)
  }

  /** Feed a relayed event from the server: { p: playerId, d: 1 | 0 }. */
  handle({ p, d }) {
    const wasDown = this.down.has(p);
    if (d && !wasDown) {
      this.down.set(p, true);
      this.pressCount.set(p, (this.pressCount.get(p) || 0) + 1);
      this.emit(p, true);
    } else if (!d && wasDown) {
      this.down.delete(p);
      this.emit(p, false);
    }
  }

  /** Feed a relayed scoot event: { p: playerId, m: -1 | 0 | 1 }. */
  handleMove({ p, m }) {
    const dir = Math.sign(m) || 0;
    if ((this.moves.get(p) || 0) === dir) return;
    if (dir) this.moves.set(p, dir);
    else this.moves.delete(p);
    for (const fn of this.moveListeners) fn(p, dir);
  }

  /** Feed a relayed slide: { p, x, y }; a zero vector clears it. */
  handleStick({ p, x, y }) {
    const active = Math.hypot(x, y) > 0.1;
    if (active) this.sticks.set(p, { x, y });
    else if (this.sticks.has(p)) this.sticks.delete(p);
    else return;
    for (const fn of this.moveListeners) fn(p, active ? 'stick' : 0);
  }

  /** Slide direction { x, y } (screen axes, y down), or null. */
  stick(playerId) {
    return this.sticks.get(playerId) || null;
  }

  isDown(playerId) {
    return this.down.has(playerId);
  }

  /** -1 = scooting counter-clockwise, 1 = clockwise, 0 = sitting still. */
  moveDir(playerId) {
    return this.moves.get(playerId) || 0;
  }

  presses(playerId) {
    return this.pressCount.get(playerId) || 0;
  }

  /** Release anyone who is no longer connected (phone dropped mid-hold). */
  releaseMissing(connectedIds) {
    for (const id of [...this.down.keys()]) {
      if (!connectedIds.has(id)) this.handle({ p: id, d: 0 });
    }
    for (const id of [...this.moves.keys()]) {
      if (!connectedIds.has(id)) this.handleMove({ p: id, m: 0 });
    }
    for (const id of [...this.sticks.keys()]) {
      if (!connectedIds.has(id)) this.handleStick({ p: id, x: 0, y: 0 });
    }
  }

  releaseAll() {
    for (const id of [...this.down.keys()]) this.handle({ p: id, d: 0 });
    for (const id of [...this.moves.keys()]) this.handleMove({ p: id, m: 0 });
    for (const id of [...this.sticks.keys()]) this.handleStick({ p: id, x: 0, y: 0 });
  }

  /** fn(playerId, isDown). Returns an unsubscribe function. */
  on(fn) {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** fn(playerId, dir). Returns an unsubscribe function. */
  onMove(fn) {
    this.moveListeners.add(fn);
    return () => this.moveListeners.delete(fn);
  }

  emit(p, isDown) {
    for (const fn of this.listeners) fn(p, isDown);
  }
}
