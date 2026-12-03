// Cameras for one screen. A single chase cam frames every raft and pulls
// back as they spread out; in a race, once the rafts get too far apart the
// screen splits into side-by-side views (raft 0 / Team Red on the left),
// each with its own chase cam. It merges again when they come back together.
//
// No hard cut: when the split starts, each half shows exactly its half of the
// shared picture (same camera, cropped with a view offset), then glides to its
// own chase cam over BLEND seconds; merging plays the same thing backwards.
// A split waits until the rafts have been far apart for a moment and lasts a
// few seconds at least, so the screen doesn't flicker between the two.

import * as THREE from 'three';
import { ChaseCam } from './ChaseCam.js';

const SPLIT_AT = 26; // meters between rafts
const MERGE_AT = 18;
const SPLIT_DELAY = 0.5; // seconds over SPLIT_AT before splitting
const MIN_SPLIT = 3; // seconds a split lasts at least
const BLEND = 0.7; // seconds for the glide between one view and halves
const smooth = (k) => k * k * (3 - 2 * k);

const newCamera = () => new THREE.PerspectiveCamera(46, 16 / 9, 0.5, 170);

export class CameraRig {
  /** @param {number} raftCount  @param {(x, z) => number} [headingAt] river direction at a point */
  constructor(raftCount, headingAt = null) {
    this.merged = new ChaseCam(newCamera(), headingAt);
    this.solos = raftCount > 1 ? Array.from({ length: raftCount }, () => new ChaseCam(newCamera(), headingAt)) : [];
    // Halves are tall, so their chase cams frame for that shape even before a split.
    this.solos.forEach((c) => {
      c.camera.aspect = 16 / 9 / raftCount;
      c.camera.updateProjectionMatrix();
    });
    this.blendCams = this.solos.map(() => newCamera()); // what each half really draws with
    this.split = false; // where we're heading
    this.k = 0; // 0 = one view .. 1 = fully split
    this.farFor = 0;
    this.splitFor = 0;
    this.look = new THREE.Vector3();
  }

  /** 0..1 how split the screen is (eased), for overlays. */
  get amount() {
    return smooth(this.k);
  }

  startIntro(targets) {
    this.merged.startIntro(targets);
    this.solos.forEach((c, i) => c.startIntro([targets[i]]));
  }

  /** Shake the view(s) showing raft i (or every view). */
  shake(amount, raft = null) {
    this.merged.shake(amount);
    this.solos.forEach((c, i) => (raft === null || raft === i) && c.shake(amount));
  }

  /** Camera mood for this frame: drama 0..1 = low dramatic angle, pull 0..1 = back off (rapids). */
  mood(drama, pull) {
    for (const c of [this.merged, ...this.solos]) {
      c.dramaTarget = drama;
      c.pullTarget = pull;
    }
  }

  /** Player zoom for every camera (> 1 = further out). */
  setUserZoom(z) {
    for (const c of [this.merged, ...this.solos]) {
      c.userZoom = z;
      c.camera.far = Math.max(170, 170 * Math.pow(z, 0.7));
      c.camera.updateProjectionMatrix();
    }
  }

  /** Jump straight to the targets (after a cut, e.g. a replay starting or ending). */
  cut(targets, focus = null) {
    this.merged.update(0, focus == null ? targets : [targets[focus]], true);
    this.solos.forEach((c, i) => targets[i] && c.update(0, [targets[i]], true));
  }

  /** focus = frame just that raft in one view (replays). */
  update(dt, targets, focus = null) {
    if (focus != null) {
      this.split = false;
      this.k = 0;
      this.solos.forEach((c, i) => targets[i] && c.update(dt, [targets[i]]));
      this.merged.update(dt, [targets[focus] || targets[0]]);
      return;
    }
    if (this.solos.length) {
      let far = 0;
      for (let i = 0; i < targets.length; i++) for (let j = i + 1; j < targets.length; j++) far = Math.max(far, targets[i].distanceTo(targets[j]));
      if (!this.split) {
        this.farFor = far > SPLIT_AT ? this.farFor + dt : 0;
        if (this.farFor > SPLIT_DELAY) {
          this.split = true;
          this.splitFor = 0;
        }
      } else {
        this.splitFor += dt;
        if (far < MERGE_AT && this.splitFor > MIN_SPLIT) {
          this.split = false;
          this.farFor = 0;
        }
      }
      this.k = Math.max(0, Math.min(1, this.k + ((this.split ? 1 : -1) * dt) / BLEND));
      // Keep every cam tracking, so switching views never jumps.
      this.solos.forEach((c, i) => c.update(dt, [targets[i]]));
    }
    this.merged.update(dt, targets);
  }

  /**
   * Viewports for this frame: x and w are fractions of the screen width;
   * camera = what to draw with; e (halves only) = how far each half has
   * glided from its crop of the shared view (0) to its own chase cam (1).
   */
  views() {
    if (this.k <= 0) return [{ cam: this.merged, camera: this.merged.camera, x: 0, w: 1, raft: null }];
    const e = smooth(this.k);
    const n = this.solos.length;
    const from = this.merged.camera;
    return this.solos.map((cam, i) => {
      const c = this.blendCams[i];
      c.position.lerpVectors(from.position, cam.camera.position, e);
      c.lookAt(this.look.lerpVectors(this.merged.look, cam.look, e));
      c.fov = from.fov + (cam.camera.fov - from.fov) * e;
      c.far = Math.max(from.far, cam.camera.far);
      return { cam, camera: c, x: i / n, w: 1 / n, raft: i, e };
    });
  }
}
