// Cartoon water: gentle waves moved in the vertex shader, two-tone color,
// drifting glints, and foam rings around anything floating in it.
// The same wave formula runs in JS (waveHeight) so rafts and balls bob with it.

import * as THREE from 'three';

// [dirX, dirZ, frequency, speed, amplitude]
const WAVES = [
  [0.96, 0.29, 0.42, 1.1, 0.08],
  [-0.37, 0.93, 0.63, 1.5, 0.05],
  [0.71, -0.71, 1.15, 2.1, 0.025],
];

export function waveHeight(x, z, t) {
  let h = 0;
  for (const [dx, dz, f, s, a] of WAVES) h += a * Math.sin((dx * x + dz * z) * f + t * s);
  return h;
}

const f = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const GLSL_WAVE = WAVES.map(([dx, dz, fr, s, a]) => `${f(a)} * sin((${f(dx)} * p.x + ${f(dz)} * p.y) * ${f(fr)} + t * ${f(s)})`).join(' + ');

export const MAX_FOAM = 12;

const vertexShader = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  varying float vH;
  varying float vFogDepth;
  float wave(vec2 p, float t) { return ${GLSL_WAVE}; }
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    float h = wave(wp.xz, uTime);
    wp.y += h;
    vWorld = wp.xyz;
    vH = h;
    vec4 mv = viewMatrix * wp;
    vFogDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFoamColor;
  uniform vec3 uFogColor;
  uniform float uFogNear;
  uniform float uFogFar;
  uniform vec3 uFoam[${MAX_FOAM}]; // x, z, radius (radius 0 = unused)
  varying vec3 vWorld;
  varying float vH;
  varying float vFogDepth;
  void main() {
    vec2 p = vWorld.xz;
    float t = uTime;
    vec3 col = mix(uDeep, uShallow, smoothstep(-0.14, 0.16, vH));

    // Drifting cartoon glints.
    float g = sin(p.x * 0.55 + sin(p.y * 0.35 + t * 0.6) * 1.8 + t * 0.9)
            * sin(p.y * 0.8 - t * 0.7 + sin(p.x * 0.3) * 1.5);
    col = mix(col, uFoamColor, step(0.94, g) * 0.55);
    // Light crests.
    col = mix(col, uFoamColor, smoothstep(0.12, 0.16, vH) * 0.22);

    // Foam rings with a wobbly edge.
    float wob = sin(p.x * 3.1 + t * 2.0) * sin(p.y * 2.7 - t * 1.6) * 0.16;
    float foam = 0.0;
    for (int i = 0; i < ${MAX_FOAM}; i++) {
      vec3 c = uFoam[i];
      if (c.z <= 0.0) continue;
      float d = distance(p, c.xy) - c.z;
      foam = max(foam, 1.0 - smoothstep(0.05, 0.55, d + wob));
    }
    col = mix(col, uFoamColor, step(0.5, foam) * 0.9);

    col = mix(col, uFogColor, smoothstep(uFogNear, uFogFar, vFogDepth));
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

export class Water {
  /**
   * @param {{ geometry?: THREE.BufferGeometry, size?: number, segments?: number, deep?: string, shallow?: string }} o
   *   geometry = a fixed water surface (the river ribbon); otherwise a square
   *   plane that follows the camera.
   */
  constructor({ geometry = null, size = 200, segments = 90, deep = '#13a3c7', shallow = '#47d5e8' } = {}) {
    this.follow = !geometry;
    const geo = geometry || new THREE.PlaneGeometry(size, size, segments, segments);
    if (!geometry) geo.rotateX(-Math.PI / 2);
    this.step = size / segments;
    this.foam = Array.from({ length: MAX_FOAM }, () => new THREE.Vector3());
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(deep) },
        uShallow: { value: new THREE.Color(shallow) },
        uFoamColor: { value: new THREE.Color('#ffffff') },
        uFogColor: { value: new THREE.Color('#bfeaff') },
        uFogNear: { value: 40 },
        uFogFar: { value: 110 },
        uFoam: { value: this.foam },
      },
      vertexShader,
      fragmentShader,
    });
    this.mesh = new THREE.Mesh(geo, this.material);
    this.mesh.frustumCulled = false;
  }

  setFog(fog) {
    this.material.uniforms.uFogColor.value.copy(fog.color);
    this.material.uniforms.uFogNear.value = fog.near;
    this.material.uniforms.uFogFar.value = fog.far;
  }

  /** Foam circles for this frame: [{ x, z, r }], nearest first. */
  setFoam(circles) {
    for (let i = 0; i < MAX_FOAM; i++) {
      const c = circles[i];
      if (c) this.foam[i].set(c.x, c.z, c.r);
      else this.foam[i].z = 0;
    }
  }

  /** Keep the water under the camera. Snaps to the grid so waves don't swim. */
  update(t, center) {
    this.material.uniforms.uTime.value = t;
    if (!this.follow) return;
    this.mesh.position.x = Math.round(center.x / this.step) * this.step;
    this.mesh.position.z = Math.round(center.z / this.step) * this.step;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
