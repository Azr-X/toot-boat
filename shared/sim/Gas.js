// One player's gas tank. Holding TOOT streams gas while the tank drains;
// letting go refills it after a short pause. Running dry locks the tank for
// a moment ("out of gas") and the player has to let go and press again.
//
// Pure logic, no DOM or physics.

export const GAS_DEFAULTS = {
  drain: 0.3, // tank per second while tooting (~3.3 s from full)
  refill: 0.5, // tank per second while resting
  refillDelay: 0.3, // seconds after letting go before refilling starts
  emptyCooldown: 1, // seconds locked after running dry
  minToStart: 0.1, // a new toot needs at least this much gas
};

export class GasTank {
  constructor(opts = {}) {
    this.opts = { ...GAS_DEFAULTS, ...opts };
    this.level = 1;
    this.cooldown = 0;
    this.idle = 0;
    this.flowing = false;
    this.mustRelease = false;
  }

  /** True while locked out after running dry. */
  get empty() {
    return this.cooldown > 0 || this.mustRelease;
  }

  /**
   * @param {number} dt seconds
   * @param {boolean} held is the TOOT button down
   * @returns {{ started: boolean, stopped: boolean, emptied: boolean }}
   */
  update(dt, held) {
    const o = this.opts;
    const was = this.flowing;
    let emptied = false;
    if (!held) this.mustRelease = false;
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);

    const canFlow = held && !this.mustRelease && this.cooldown === 0 && this.level > 0 && (was || this.level >= o.minToStart);
    if (canFlow) {
      this.flowing = true;
      this.idle = 0;
      this.level -= o.drain * dt;
      if (this.level <= 0) {
        this.level = 0;
        this.flowing = false;
        this.cooldown = o.emptyCooldown;
        this.mustRelease = true;
        emptied = true;
      }
    } else {
      this.flowing = false;
      if (!this.mustRelease) this.idle += dt;
      if (this.cooldown === 0 && this.idle >= o.refillDelay) this.level = Math.min(1, this.level + o.refill * dt);
    }
    return { started: this.flowing && !was, stopped: was && !this.flowing, emptied };
  }
}
