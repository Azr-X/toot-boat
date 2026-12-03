// Chunky low-poly animals with big eyes. Each one is three draw calls
// (body, eyes, mouth): the body parts are merged into one vertex-colored mesh.
// A floatie ring around the belly is the player's color.
//
// Feel: idle wobble, waddle while walking, squash & stretch on every toot,
// strained squint while tooting, random blinks. Moods: scared (wide eyes,
// "o" mouth, trembling) near danger or after a crash, happy (^^ eyes, big
// grin, hopping) at checkpoints and the finish, flailing while sinking.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GEO, part, toonVertexColors } from './toon.js';

const TORUS = new THREE.TorusGeometry(0.5, 0.11, 6, 18);
const INK = '#2a1d3a';

// Species: colors and which bits they get. Front = +z, up = +y, ~1.2 tall.
const SPECIES = {
  frog: { body: '#69c94a', belly: '#d9f5a8', feet: '#4fa834', eyes: 'top', mouth: 'wide' },
  duck: { body: '#ffd84a', belly: '#fff3bd', feet: '#ff9a2e', beak: 'duck', extra: 'tuft' },
  pig: { body: '#ffafc4', belly: '#ffd3df', feet: '#e8849f', snout: 'pig', ears: 'flop' },
  cat: { body: '#ffab45', belly: '#ffe2bd', feet: '#e88b2a', nose: '#ff7a9a', ears: 'pointy', tail: 'thin' },
  bear: { body: '#a8714a', belly: '#e3bd92', feet: '#7d5133', muzzle: '#e3bd92', nose: INK, ears: 'round' },
  bunny: { body: '#f6f2ff', belly: '#ffffff', feet: '#e9e2ff', nose: '#ff8fb1', ears: 'long', tail: 'puff' },
  fox: { body: '#ff7a2e', belly: '#fff3e3', feet: '#3a2a35', muzzle: '#fff3e3', nose: INK, ears: 'pointy', tail: 'fox' },
  penguin: { body: '#34405f', belly: '#ffffff', feet: '#ffa630', beak: 'penguin' },
};

function bodyGeometry(sp, color) {
  const S = GEO.sphere;
  const s = GEO.smallSphere;
  const parts = [
    part(S, sp.body, { p: [0, 0.62, 0], s: [0.56, 0.6, 0.52] }),
    part(S, sp.belly, { p: [0, 0.56, 0.3], s: [0.42, 0.44, 0.26] }),
    part(TORUS, color, { p: [0, 0.38, 0], r: [Math.PI / 2, 0, 0], s: [1.04, 1.04, 1] }),
    part(s, sp.feet, { p: [-0.21, 0.06, 0.14], s: [0.17, 0.08, 0.23] }),
    part(s, sp.feet, { p: [0.21, 0.06, 0.14], s: [0.17, 0.08, 0.23] }),
    part(s, sp.body, { p: [-0.55, 0.58, 0.05], r: [0, 0, 0.5], s: [0.12, 0.2, 0.12] }),
    part(s, sp.body, { p: [0.55, 0.58, 0.05], r: [0, 0, -0.5], s: [0.12, 0.2, 0.12] }),
  ];
  const C = GEO.cone;
  if (sp.eyes === 'top') {
    parts.push(part(s, sp.body, { p: [-0.21, 1.08, 0.24], s: 0.21 }), part(s, sp.body, { p: [0.21, 1.08, 0.24], s: 0.21 }));
  }
  if (sp.ears === 'pointy') {
    for (const x of [-1, 1]) {
      parts.push(part(C, sp.body, { p: [x * 0.29, 1.16, 0], r: [0, 0, -x * 0.32], s: [0.15, 0.3, 0.11] }));
      parts.push(part(C, sp.feet === INK ? INK : sp.belly, { p: [x * 0.335, 1.27, 0.01], r: [0, 0, -x * 0.32], s: [0.07, 0.12, 0.06] }));
    }
  }
  if (sp.ears === 'round') for (const x of [-1, 1]) parts.push(part(s, sp.body, { p: [x * 0.34, 1.1, 0], s: [0.15, 0.15, 0.09] }));
  if (sp.ears === 'flop') for (const x of [-1, 1]) parts.push(part(C, sp.feet, { p: [x * 0.27, 1.1, 0.1], r: [0.7, 0, -x * 0.4], s: [0.14, 0.22, 0.08] }));
  if (sp.ears === 'long') {
    for (const x of [-1, 1]) {
      parts.push(part(s, sp.body, { p: [x * 0.17, 1.42, -0.02], r: [0, 0, -x * 0.14], s: [0.11, 0.36, 0.08] }));
      parts.push(part(s, sp.nose, { p: [x * 0.17, 1.42, 0.05], r: [0, 0, -x * 0.14], s: [0.06, 0.26, 0.03] }));
    }
  }
  if (sp.extra === 'tuft') parts.push(part(C, sp.body, { p: [0, 1.25, 0.05], r: [0.3, 0, 0], s: [0.07, 0.2, 0.07] }));
  if (sp.beak === 'duck') parts.push(part(s, sp.feet, { p: [0, 0.72, 0.52], s: [0.2, 0.07, 0.17] }));
  if (sp.beak === 'penguin') parts.push(part(C, sp.feet, { p: [0, 0.74, 0.58], r: [Math.PI / 2, 0, 0], s: [0.09, 0.18, 0.09] }));
  if (sp.snout === 'pig') {
    parts.push(part(GEO.cylinder, sp.feet, { p: [0, 0.71, 0.52], r: [Math.PI / 2, 0, 0], s: [0.15, 0.1, 0.12] }));
    for (const x of [-1, 1]) parts.push(part(s, INK, { p: [x * 0.05, 0.71, 0.575], s: 0.025 }));
  }
  if (sp.muzzle) parts.push(part(s, sp.muzzle, { p: [0, 0.69, 0.46], s: [0.19, 0.13, 0.12] }));
  if (sp.nose) parts.push(part(s, sp.nose, { p: [0, sp.muzzle ? 0.75 : 0.74, sp.muzzle ? 0.575 : 0.53], s: [0.055, 0.04, 0.04] }));
  if (sp.tail === 'thin') parts.push(part(GEO.cylinder, sp.body, { p: [0, 0.55, -0.6], r: [-0.9, 0, 0], s: [0.05, 0.5, 0.05] }));
  if (sp.tail === 'puff') parts.push(part(s, '#ffffff', { p: [0, 0.35, -0.52], s: 0.14 }));
  if (sp.tail === 'fox') {
    parts.push(part(C, sp.body, { p: [0, 0.42, -0.72], r: [-1.9, 0, 0], s: [0.2, 0.62, 0.2] }));
    parts.push(part(s, '#fff3e3', { p: [0, 0.32, -0.98], s: 0.11 }));
  }
  return mergeGeometries(parts);
}

const EYE_PIVOT = { normal: [0, 0.86, 0.38], top: [0, 1.12, 0.32] };

function eyesGeometry(sp) {
  const s = GEO.smallSphere;
  const parts = [];
  for (const x of [-1, 1]) {
    parts.push(part(s, '#ffffff', { p: [x * 0.2, 0, 0.04], s: [0.17, 0.18, 0.12] }));
    parts.push(part(s, INK, { p: [x * 0.19, 0, 0.13], s: [0.09, 0.1, 0.06] }));
    parts.push(part(s, '#ffffff', { p: [x * 0.19 - 0.03, 0.04, 0.18], s: 0.03 }));
  }
  if (sp.eyes === 'top') parts.forEach((g) => g.translate(0, 0, 0.02));
  return mergeGeometries(parts);
}

export class Critter {
  /** @param {{ species: string, color: string }} o color = player color (floatie ring) */
  constructor({ species, color }) {
    const sp = SPECIES[species] || SPECIES.frog;
    this.root = new THREE.Group(); // placed on the raft by the raft view
    this.pivot = new THREE.Group(); // squash, stretch and waddle happen here
    this.root.add(this.pivot);

    const vc = toonVertexColors();
    this.body = new THREE.Mesh(bodyGeometry(sp, color), vc);
    this.eyes = new THREE.Mesh(eyesGeometry(sp), vc);
    this.eyes.position.set(...EYE_PIVOT[sp.eyes === 'top' ? 'top' : 'normal']);
    this.eyeY0 = this.eyes.position.y;
    this.mouth = new THREE.Mesh(GEO.smallSphere, new THREE.MeshBasicMaterial({ color: INK }));
    const wide = sp.mouth === 'wide';
    this.mouthBase = wide ? [0.2, 0.035, 0.05] : [0.07, 0.045, 0.04];
    this.mouth.position.set(0, wide ? 0.78 : 0.68, sp.muzzle ? 0.56 : 0.5);
    this.mouth.visible = !sp.beak && !sp.snout;
    this.pivot.add(this.body, this.eyes, this.mouth);

    this.squash = 0;
    this.squashV = 0;
    this.phase = Math.random() * 10;
    this.blink = 2 + Math.random() * 3;
    this.scared = 0;
    this.fear = 0; // 0..1, set every frame by the game (danger nearby)
    this.happy = 0; // seconds of cheering left
    this.flail = false; // sinking
  }

  /** Cheer: happy face and hops for a while. */
  cheer(seconds = 1.5) {
    this.happy = Math.max(this.happy, seconds);
    this.poke(-1.5);
  }

  /** Squash down (positive) or stretch up (negative) with a springy rebound. */
  poke(amount) {
    this.squashV -= amount;
  }

  /** Wide eyes for a moment (after a crash). */
  scare(seconds = 0.8) {
    this.scared = seconds;
  }

  update(dt, t, { walking = false, tooting = false } = {}) {
    // Spring for squash & stretch.
    const acc = -170 * this.squash - 11 * this.squashV;
    this.squashV += acc * dt;
    this.squash += this.squashV * dt;
    // Squash & stretch, plus a shiver while straining out a toot.
    const s = this.squash + (tooting ? 0.05 * Math.sin(t * 46) : 0);
    this.pivot.scale.set(1 - s * 0.55, 1 + s, 1 - s * 0.55);

    this.happy = Math.max(0, this.happy - dt);
    const afraid = this.flail || this.scared > 0 || this.fear > 0.35;
    const w = t * 13 + this.phase;
    this.pivot.position.x = 0;
    if (this.flail) {
      this.pivot.position.y = Math.abs(Math.sin(t * 17 + this.phase)) * 0.25;
      this.pivot.rotation.z = Math.sin(t * 23 + this.phase) * 0.45;
    } else if (this.happy > 0 && !tooting) {
      this.pivot.position.y = Math.abs(Math.sin(t * 9 + this.phase)) * 0.32;
      this.pivot.rotation.z = Math.sin(t * 9 + this.phase) * 0.15;
    } else if (walking) {
      this.pivot.position.y = Math.abs(Math.sin(w)) * 0.13;
      this.pivot.rotation.z = Math.sin(w) * 0.2;
    } else {
      this.pivot.position.y = 0;
      this.pivot.rotation.z = Math.sin(t * 2.1 + this.phase) * 0.045;
      if (this.fear > 0.35) this.pivot.position.x = Math.sin(t * 60 + this.phase) * 0.03 * this.fear; // trembling
    }
    // Lean in and strain while tooting.
    const lean = tooting ? 0.22 : 0;
    this.pivot.rotation.x += (lean - this.pivot.rotation.x) * Math.min(1, dt * 12);

    this.scared = Math.max(0, this.scared - dt);
    this.blink -= dt;
    if (this.blink < -0.12) this.blink = 2 + Math.random() * 3.5;
    let eyeY = 1;
    let eyeXZ = 1;
    let mouthW = 1;
    let open = 1;
    if (tooting) {
      eyeY = 0.28;
      mouthW = 0.8;
      open = 1.8;
    } else if (afraid) {
      eyeY = eyeXZ = 1.35;
      mouthW = 0.7;
      open = 2.8;
    } else if (this.happy > 0) {
      eyeY = 0.22; // ^^
      mouthW = 1.5;
      open = 2.2;
    } else if (this.blink < 0) eyeY = 0.1;
    this.eyes.scale.set(eyeXZ, eyeY, 1);
    this.eyes.position.y = this.eyeY0 + (this.happy > 0 && !tooting && !afraid ? 0.04 : 0);

    const [mx, my, mz] = this.mouthBase;
    this.mouth.scale.set(mx * mouthW, my * open, mz);
  }

  dispose() {
    this.body.geometry.dispose();
    this.eyes.geometry.dispose();
    this.mouth.material.dispose();
  }
}
