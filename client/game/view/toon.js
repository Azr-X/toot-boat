// Shared toon materials and geometry helpers for the cartoon look.

import * as THREE from 'three';

let gradient = null;

/** 3-step light ramp for MeshToonMaterial: shadow, mid, lit. */
export function toonGradient() {
  if (!gradient) {
    gradient = new THREE.DataTexture(new Uint8Array([120, 200, 255]), 3, 1, THREE.RedFormat);
    gradient.minFilter = THREE.NearestFilter;
    gradient.magFilter = THREE.NearestFilter;
    gradient.generateMipmaps = false;
    gradient.needsUpdate = true;
  }
  return gradient;
}

const cache = new Map();

/** Cached toon material for a flat color. */
export function toon(color) {
  const key = String(color);
  if (!cache.has(key)) cache.set(key, new THREE.MeshToonMaterial({ color, gradientMap: toonGradient() }));
  return cache.get(key);
}

let vcMat = null;
/** Toon material that takes its colors from the geometry (merged meshes). */
export function toonVertexColors() {
  if (!vcMat) vcMat = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });
  return vcMat;
}

const tmpColor = new THREE.Color();

/**
 * A copy of `geo`, moved by position/rotation/scale, painted one color.
 * Feed several to mergeGeometries() to draw a whole model in one call.
 */
export function part(geo, color, { p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1] } = {}) {
  const g = geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...p),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)),
    new THREE.Vector3(...(typeof s === 'number' ? [s, s, s] : s)),
  );
  g.applyMatrix4(m);
  tmpColor.set(color);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = tmpColor.r;
    colors[i * 3 + 1] = tmpColor.g;
    colors[i * 3 + 2] = tmpColor.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Shared low-poly primitives (all indexed, so they merge together). */
export const GEO = {
  sphere: new THREE.SphereGeometry(1, 14, 10),
  smallSphere: new THREE.SphereGeometry(1, 10, 8),
  cone: new THREE.ConeGeometry(1, 1, 10, 1),
  cylinder: new THREE.CylinderGeometry(1, 1, 1, 12, 1),
};

/** Free GPU memory for everything under `root` (except shared caches). */
export function disposeTree(root) {
  const shared = new Set([...Object.values(GEO), ...cache.values(), vcMat]);
  root.traverse((o) => {
    if (o.geometry && !shared.has(o.geometry)) o.geometry.dispose();
    const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of mats) if (!shared.has(m)) m.dispose();
  });
}
