// Third-person chase camera: behind and above the raft(s), looking
// downstream. Follows the river direction, not the raft's spin, so the raft
// turns under it and the view swings round each bend. Soft lag, small
// shake, a low swoop at the start, and it pulls back to fit every raft in a
// race. On a tall (portrait) screen it rises and looks further ahead.
// Mood (set each frame by the game): `drama` drops it to a low, close angle
// (finish line, crushers, slow-mo, replays); `pull` backs off in rapids.

import * as THREE from 'three';
import { tuning } from '../tuning.js';

const smootherstep = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

const BASE_FOV = 46;

export class ChaseCam {
  /** @param {THREE.PerspectiveCamera} camera  @param {(x, z) => number} [headingAt] river direction */
  constructor(camera, headingAt = null) {
    this.camera = camera;
    this.headingAt = headingAt;
    // Direction the river flows, as an angle in x/z (atan2(z, x)). -z = away from camera.
    this.heading = -Math.PI / 2;
    this.pos = new THREE.Vector3();
    this.look = new THREE.Vector3();
    this.center = new THREE.Vector3();
    this.shakeAmt = 0;
    this.introT = 0;
    this.introLen = 2.6;
    this.tmp = new THREE.Vector3();
    this.drama = 0;
    this.dramaTarget = 0;
    this.pull = 0;
    this.pullTarget = 0;
    this.userZoom = 1; // player's zoom: > 1 = further out (pinch / − + buttons)
  }

  /** How far screen "right" is turned from world +x; used to map slides. */
  get screenOffset() {
    return this.heading + Math.PI / 2;
  }

  shake(amount) {
    this.shakeAmt = Math.min(0.6, this.shakeAmt + amount);
  }

  /** Start the low swoop again and jump straight to it. */
  startIntro(targets) {
    this.introT = 0;
    this.update(0, targets, true);
  }

  desired(targets, dt, snap) {
    const c = this.center.set(0, 0, 0);
    for (const t of targets) c.add(t);
    if (targets.length) c.divideScalar(targets.length);
    if (this.headingAt) {
      const want = this.headingAt(c.x, c.z);
      let d = want - this.heading;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.heading += snap ? d : d * (1 - Math.exp(-dt * 2.2));
    }
    const portrait = this.camera.aspect < 0.9;
    let spread = 0;
    for (const t of targets) spread = Math.max(spread, t.distanceTo(c));
    const zoom = (1 + Math.max(0, spread - 2) / 9) * this.userZoom;

    const k = snap ? 1 : 1 - Math.exp(-dt * 1.8);
    this.drama += (this.dramaTarget - this.drama) * k;
    this.pull += (this.pullTarget - this.pull) * k;
    const drama = this.drama * (portrait ? 0.55 : 1); // phones still need to see ahead
    const mood = (1 + 0.18 * this.pull) * (1 - 0.4 * drama);

    const e = smootherstep(this.introT / this.introLen);
    const height = THREE.MathUtils.lerp(2.4, tuning.camHeight * zoom * mood * (portrait ? 1.45 : 1), e);
    const dist = THREE.MathUtils.lerp(6.5, tuning.camDist * zoom * (1 + 0.18 * this.pull) * (1 - 0.18 * drama) * (portrait ? 0.85 : 1), e);
    const orbit = THREE.MathUtils.lerp(0.9, 0, e); // swing round from the side
    const back = this.heading + Math.PI + orbit;
    const fx = Math.cos(this.heading);
    const fz = Math.sin(this.heading);
    this.tmp.set(c.x + Math.cos(back) * dist, height, c.z + Math.sin(back) * dist);
    const lead = THREE.MathUtils.lerp(0.5, (portrait ? 4.5 : 3) * Math.sqrt(this.userZoom), e);
    return { pos: this.tmp, lookX: c.x + fx * lead, lookZ: c.z + fz * lead, lookY: THREE.MathUtils.lerp(1.2, 0.9 * drama, e) };
  }

  update(dt, targets, snap = false) {
    this.introT += dt;
    // Tall screen: widen the view so the river still fits across.
    const a = this.camera.aspect;
    const fov = a < 0.9 ? Math.min(74, (2 * Math.atan(Math.tan((24 * Math.PI) / 180) / a) * 180) / Math.PI) : BASE_FOV;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    const d = this.desired(targets, dt, snap);
    const kp = snap ? 1 : 1 - Math.exp(-dt * (this.introT < this.introLen ? 6 : 3.2));
    const kl = snap ? 1 : 1 - Math.exp(-dt * 6);
    this.pos.lerp(d.pos, kp);
    this.look.x += (d.lookX - this.look.x) * kl;
    this.look.y += (d.lookY - this.look.y) * kl;
    this.look.z += (d.lookZ - this.look.z) * kl;

    this.shakeAmt *= Math.exp(-dt * 7);
    const s = this.shakeAmt;
    this.camera.position.set(this.pos.x + (Math.random() - 0.5) * s, this.pos.y + (Math.random() - 0.5) * s, this.pos.z + (Math.random() - 0.5) * s);
    this.camera.lookAt(this.look);
  }
}
