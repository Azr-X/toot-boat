// Pooled soft particles drawn as one point cloud (a single draw call).
// Used for fart smoke (soft lobed clouds in the player's color), foam in
// the raft's wake, and splashes. Particles close to the camera fade out so
// smoke never blocks the view.

import * as THREE from 'three';

const vertexShader = /* glsl */ `
  attribute vec3 aColor;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aSeed;
  uniform float uScale;
  uniform float uMaxSize;
  uniform float uNearFade;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    float dist = max(0.1, -mv.z);
    gl_PointSize = min(aSize * uScale / dist, uMaxSize);
    vAlpha = aAlpha * smoothstep(uNearFade * 0.35, uNearFade, dist);
    vColor = aColor;
    vSeed = aSeed;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uSoft;
  uniform float uShade;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vSeed;
  void main() {
    vec2 p = gl_PointCoord * 2.0 - 1.0;
    float s = vSeed * 6.2831;
    float a = 0.0;
    #ifdef SQUARE
    // Confetti: a little rectangle, each one turned and stretched differently.
    vec2 q = vec2(cos(s) * p.x - sin(s) * p.y, sin(s) * p.x + cos(s) * p.y);
    a = step(abs(q.x), 0.55) * step(abs(q.y), 0.2 + 0.3 * fract(vSeed * 7.0));
    #else
    // Three overlapping blobs make a puffy, irregular cloud.
    for (int i = 0; i < 3; i++) {
      float ang = s + float(i) * 2.094;
      vec2 o = vec2(cos(ang), sin(ang)) * 0.3;
      float r = 0.6 - float(i) * 0.05;
      a = max(a, 1.0 - smoothstep(r * uSoft, r, length(p - o)));
    }
    #endif
    a *= vAlpha;
    if (a < 0.01) discard;
    vec3 col = vColor * (1.0 - uShade + uShade * 1.4 * (1.0 - gl_PointCoord.y));
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }
`;

export class Particles {
  /**
   * @param {{ capacity?: number, soft?: number, shade?: number, nearFade?: number }} o
   *   soft: 0 = fuzzy edge, 1 = hard edge. shade: top-lit shading amount. square: confetti pieces.
   */
  constructor({ capacity = 500, soft = 0.2, shade = 0.3, nearFade = 6, square = false } = {}) {
    this.cap = capacity;
    this.count = 0;
    // Simulation state (structure of arrays).
    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.age = new Float32Array(capacity);
    this.life = new Float32Array(capacity);
    this.size0 = new Float32Array(capacity);
    this.size1 = new Float32Array(capacity);
    this.alpha0 = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);
    // GPU attributes.
    this.col = new Float32Array(capacity * 3);
    this.size = new Float32Array(capacity);
    this.alpha = new Float32Array(capacity);
    this.seed = new Float32Array(capacity);

    const geo = new THREE.BufferGeometry();
    const attr = (arr, n) => new THREE.BufferAttribute(arr, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr(this.pos, 3));
    geo.setAttribute('aColor', attr(this.col, 3));
    geo.setAttribute('aSize', attr(this.size, 1));
    geo.setAttribute('aAlpha', attr(this.alpha, 1));
    geo.setAttribute('aSeed', attr(this.seed, 1));
    geo.setDrawRange(0, 0);
    this.geo = geo;
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uScale: { value: 500 },
        uMaxSize: { value: 256 },
        uNearFade: { value: nearFade },
        uSoft: { value: soft },
        uShade: { value: shade },
      },
      vertexShader,
      fragmentShader,
      defines: square ? { SQUARE: '' } : {},
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 2;
  }

  /** World size -> pixels, from the drawing buffer height and camera FOV. */
  setViewport(bufferHeight, fovDeg, maxPointSize) {
    this.material.uniforms.uScale.value = bufferHeight / (2 * Math.tan((fovDeg * Math.PI) / 360));
    this.material.uniforms.uMaxSize.value = maxPointSize;
  }

  /**
   * @param {object} o position, velocity, THREE.Color, sizes (world units),
   *   life (s), drag (per second), gravity (m/s², negative = falls)
   */
  spawn({ x, y, z, vx = 0, vy = 0, vz = 0, color, size = 1, grow = 1, life = 1, alpha = 1, drag = 0, gravity = 0 }) {
    if (this.count >= this.cap) return;
    const i = this.count++;
    const i3 = i * 3;
    this.pos[i3] = x;
    this.pos[i3 + 1] = y;
    this.pos[i3 + 2] = z;
    this.vel[i3] = vx;
    this.vel[i3 + 1] = vy;
    this.vel[i3 + 2] = vz;
    this.col[i3] = color.r;
    this.col[i3 + 1] = color.g;
    this.col[i3 + 2] = color.b;
    this.age[i] = 0;
    this.life[i] = life;
    this.size0[i] = size;
    this.size1[i] = size * grow;
    this.alpha0[i] = alpha;
    this.drag[i] = drag;
    this.grav[i] = gravity;
    this.seed[i] = Math.random();
    this.size[i] = size;
    this.alpha[i] = 0;
  }

  update(dt) {
    let i = 0;
    while (i < this.count) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        this.kill(i);
        continue;
      }
      const i3 = i * 3;
      const k = Math.exp(-this.drag[i] * dt);
      this.vel[i3] *= k;
      this.vel[i3 + 1] = this.vel[i3 + 1] * k + this.grav[i] * dt;
      this.vel[i3 + 2] *= k;
      this.pos[i3] += this.vel[i3] * dt;
      this.pos[i3 + 1] += this.vel[i3 + 1] * dt;
      this.pos[i3 + 2] += this.vel[i3 + 2] * dt;
      const u = this.age[i] / this.life[i];
      const ease = 1 - (1 - u) * (1 - u);
      this.size[i] = this.size0[i] + (this.size1[i] - this.size0[i]) * ease;
      // Pop in fast, fade out slow.
      this.alpha[i] = this.alpha0[i] * Math.min(1, u / 0.08) * Math.pow(1 - u, 1.3);
      i++;
    }
    const g = this.geo;
    g.setDrawRange(0, this.count);
    for (const name of ['position', 'aColor', 'aSize', 'aAlpha', 'aSeed']) {
      const a = g.attributes[name];
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Swap the last live particle into slot i. */
  kill(i) {
    const j = --this.count;
    if (i === j) return;
    const i3 = i * 3;
    const j3 = j * 3;
    for (let c = 0; c < 3; c++) {
      this.pos[i3 + c] = this.pos[j3 + c];
      this.vel[i3 + c] = this.vel[j3 + c];
      this.col[i3 + c] = this.col[j3 + c];
    }
    this.age[i] = this.age[j];
    this.life[i] = this.life[j];
    this.size0[i] = this.size0[j];
    this.size1[i] = this.size1[j];
    this.alpha0[i] = this.alpha0[j];
    this.drag[i] = this.drag[j];
    this.grav[i] = this.grav[j];
    this.seed[i] = this.seed[j];
    this.size[i] = this.size[j];
    this.alpha[i] = this.alpha[j];
  }

  clear() {
    this.count = 0;
  }

  dispose() {
    this.geo.dispose();
    this.material.dispose();
  }
}
