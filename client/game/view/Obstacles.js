// 3D models for the obstacle library (shared/levels/obstacles.js): rocks,
// buoy gates, gap walls, spinners (plain or spiky, bar or cross), sliding log
// walls, crushers and swinging maces on gantries, spiky mines, spiked logs
// and spiked bank rails. Everything deadly has the same white spikes and red
// bands, so players learn "spikes = back to the checkpoint". Moving parts are posed from the same shared math the
// server uses, driven by the (interpolated) match clock, so what you see is
// where the physics is.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  placeObstacle,
  axes,
  gapPieces,
  spinnerAngle,
  wallPosition,
  crusherState,
  minePosition,
  macePosition,
  logEnds,
  BUOY_R,
  SPINNER_POST_R,
  LOG_R,
  MACE_ARM,
  MACE_PIVOT_Y,
} from '../../../shared/levels/obstacles.js';
import { GEO, part, toon, toonGradient, toonVertexColors } from './toon.js';
import { waveHeight } from './Water.js';

const PRESS_TRAVEL = 7; // meters the crusher press lifts
const BEAM_Y = 11;
const SPIKE = '#eef1f6';
const DANGER = '#ff3047';
const LOG_WOOD = '#7a4a26';
const SPIKE_GEO = new THREE.ConeGeometry(1, 1, 6, 1);
const UP = new THREE.Vector3(0, 1, 0);

/** Yaw for a mesh whose local +x should point along world heading a. */
const yawFor = (a) => -a;

let shadowTex = null;
function softShadow() {
  if (shadowTex) return shadowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,1)');
  grad.addColorStop(0.6, 'rgba(0,0,0,0.75)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  shadowTex = new THREE.CanvasTexture(c);
  return shadowTex;
}

function buoyGeometry() {
  return mergeGeometries([
    part(GEO.cylinder, '#ff4d5e', { p: [0, 0.25, 0], s: [0.5, 0.5, 0.5] }),
    part(GEO.cylinder, '#ffffff', { p: [0, 0.65, 0], s: [0.42, 0.3, 0.42] }),
    part(GEO.cylinder, '#ff4d5e', { p: [0, 0.95, 0], s: [0.34, 0.3, 0.34] }),
    part(GEO.cone, '#ffffff', { p: [0, 1.3, 0], s: [0.3, 0.4, 0.3] }),
    part(GEO.smallSphere, '#ffd23f', { p: [0, 1.55, 0], s: 0.12 }),
  ]);
}

/** One spike: base `base` meters out from `at` along unit vector `dir`, `len` long. */
function spikePart(at, dir, base, len, rad, color = SPIKE) {
  const g = SPIKE_GEO.clone();
  g.scale(rad, len, rad);
  g.translate(0, base + len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
  g.translate(at.x, at.y, at.z);
  return part(g, color);
}

/** A spiked log along local x, `length` long, centered at y = 0.3: spikes all round its top half. */
function spikeLogGeometry(length) {
  const log = new THREE.CylinderGeometry(LOG_R, LOG_R, 1, 10);
  log.rotateZ(Math.PI / 2);
  const parts = [part(log, LOG_WOOD, { p: [0, 0.3, 0], s: [length, 1, 1] })];
  for (const x of [-0.5, 0.5]) parts.push(part(log, DANGER, { p: [x * (length - 0.4), 0.3, 0], s: [0.35, 1.08, 1.08] }));
  const n = Math.max(2, Math.round((length - 0.6) / 0.75));
  const at = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    at.set(-length / 2 + 0.3 + ((i + 0.5) * (length - 0.6)) / n, 0.3, 0);
    for (const deg of i % 2 ? [-60, 0, 60] : [-95, -30, 30, 95]) {
      const a = (deg * Math.PI) / 180;
      parts.push(spikePart(at, dir.set(0, Math.cos(a), Math.sin(a)), LOG_R * 0.7, 0.62, 0.17));
    }
  }
  return parts;
}

/**
 * Spiked rail along one bank from s0 to s1 (side -1 = left, 1 = right): a log
 * tube half sunk into the bank face, red bands every few meters, spikes
 * pointing into the river. One merged geometry per stretch.
 */
function spikedBankGeometry(track, s0, s1, side) {
  const RING = 8;
  const pos = [];
  const nor = [];
  const col = [];
  const idx = [];
  const wood = new THREE.Color(LOG_WOOD);
  const band = new THREE.Color(DANGER);
  const p = {};
  const rows = [];
  for (let s = s0; ; s += 1) {
    const ss = Math.min(s, s1);
    rows.push(ss);
    if (ss >= s1) break;
  }
  rows.forEach((s, r) => {
    track.point(s, 0, p);
    const w = p.w;
    track.point(s, side * (w / 2 + 0.08), p);
    const rx = -Math.sin(p.h);
    const rz = Math.cos(p.h);
    const c = (s - s0) % 6 < 0.7 || s1 - s < 0.7 ? band : wood;
    for (let k = 0; k <= RING; k++) {
      const phi = (k / RING) * Math.PI * 2;
      const nx = Math.cos(phi) * rx;
      const nz = Math.cos(phi) * rz;
      const ny = Math.sin(phi);
      pos.push(p.x + nx * LOG_R, 0.3 + ny * LOG_R, p.z + nz * LOG_R);
      nor.push(nx, ny, nz);
      col.push(c.r, c.g, c.b);
      if (r > 0 && k < RING) {
        const a = (r - 1) * (RING + 1) + k;
        const b = a + RING + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  });
  const tube = new THREE.BufferGeometry();
  tube.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  tube.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  tube.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  tube.setIndex(idx); // (a, b, a+1) faces outward: forward x around = out
  const parts = [tube];
  const at = new THREE.Vector3();
  const dir = new THREE.Vector3();
  let i = 0;
  for (let s = s0 + 0.4; s < s1 - 0.3; s += 0.8, i++) {
    track.point(s, 0, p);
    const w = p.w;
    track.point(s, side * (w / 2 + 0.08), p);
    const inX = side * Math.sin(p.h);
    const inZ = -side * Math.cos(p.h);
    const tilt = i % 2 ? 0.75 : 0.08;
    at.set(p.x, 0.3, p.z);
    dir.set(inX * Math.cos(tilt), Math.sin(tilt), inZ * Math.cos(tilt));
    parts.push(spikePart(at, dir, LOG_R * 0.6, 0.62, 0.17));
  }
  for (const g of parts) g.deleteAttribute('uv');
  return mergeGeometries(parts);
}

function mineGeometry(r, body = '#5b2a86') {
  const parts = [part(GEO.sphere, body, { s: r })];
  // Spikes all round, pointing out from the middle.
  const dirs = [];
  for (let i = 0; i < 14; i++) {
    const y = 1 - (i + 0.5) * (2 / 14);
    const rr = Math.sqrt(1 - y * y);
    const a = i * 2.39996;
    dirs.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr));
  }
  const up = new THREE.Vector3(0, 1, 0);
  for (const d of dirs) {
    const g = GEO.cone.clone();
    g.scale(0.22 * r, 0.75 * r, 0.22 * r);
    g.translate(0, r + 0.3 * r, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, d));
    parts.push(part(g, '#d9dee8'));
  }
  parts.push(part(GEO.smallSphere, '#ff3047', { p: [0, r * 1.02, 0], s: r * 0.28 }));
  return mergeGeometries(parts);
}

function spinnerPostGeometry() {
  const parts = [];
  for (let i = 0; i < 5; i++) parts.push(part(GEO.cylinder, i % 2 ? '#241a4a' : '#ffd23f', { p: [0, -0.4 + i * 0.5, 0], s: [SPINNER_POST_R, 0.5, SPINNER_POST_R] }));
  parts.push(part(GEO.sphere, '#ff4d5e', { p: [0, 2.2, 0], s: 0.35 }));
  return mergeGeometries(parts);
}

function spinnerArmGeometry(length, arms = 1, spiky = false) {
  const parts = [];
  const at = new THREE.Vector3();
  const dir = new THREE.Vector3();
  for (let k = 0; k < arms; k++) {
    const arm = [
      part(new THREE.BoxGeometry(1, 1, 1), spiky ? '#7a1f2b' : '#b97a3e', { p: [0, 0.55, 0], s: [length, 0.35, 0.8] }),
      part(new THREE.BoxGeometry(1, 1, 1), spiky ? '#561520' : '#8a5a2b', { p: [0, 0.75, 0], s: [length * 0.98, 0.08, 0.86] }),
      part(GEO.sphere, spiky ? DANGER : '#ff8a2e', { p: [length / 2, 0.45, 0], s: 0.6 }),
      part(GEO.sphere, spiky ? DANGER : '#ff8a2e', { p: [-length / 2, 0.45, 0], s: 0.6 }),
      part(GEO.cylinder, '#fff', { p: [length / 2, 0.45, 0], s: [0.62, 0.18, 0.62] }),
      part(GEO.cylinder, '#fff', { p: [-length / 2, 0.45, 0], s: [0.62, 0.18, 0.62] }),
    ];
    if (spiky) {
      // Spikes out of both long sides and the top, skipping the post in the middle.
      for (let x = -length / 2 + 0.7; x < length / 2 - 0.5; x += 0.7) {
        if (Math.abs(x) < 0.9) continue;
        at.set(x, 0.55, 0);
        for (const d of [[0, 0, 1], [0, 0, -1], [0, 1, 0]]) arm.push(spikePart(at, dir.set(...d), 0.3, 0.5, 0.15));
      }
    }
    for (const g of arm) {
      if (k) g.rotateY(Math.PI / 2);
      parts.push(g);
    }
  }
  return mergeGeometries(parts);
}

function logWallGeometry(length, thickness) {
  const log = new THREE.CylinderGeometry(0.5, 0.5, 1, 10);
  log.rotateZ(Math.PI / 2);
  const ring = new THREE.CylinderGeometry(0.52, 0.52, 1, 10);
  ring.rotateZ(Math.PI / 2);
  const parts = [part(log, '#8a5a2b', { p: [0, 0.45, 0], s: [length, Math.max(1, thickness * 1.1), Math.max(1, thickness * 1.1)] })];
  for (const x of [-0.42, -0.14, 0.14, 0.42]) parts.push(part(ring, '#6e4524', { p: [x * length, 0.45, 0], s: [0.06, Math.max(1, thickness * 1.1), Math.max(1, thickness * 1.1)] }));
  for (const x of [-0.5, 0.5]) {
    parts.push(part(GEO.cylinder, '#ffffff', { p: [x * length, 0.2, 0], s: [0.55, 0.5, 0.55] }));
    parts.push(part(GEO.cylinder, '#ff4d5e', { p: [x * length, 0.55, 0], s: [0.5, 0.2, 0.5] }));
  }
  return mergeGeometries(parts);
}

function pressGeometry(size) {
  const parts = [
    part(new THREE.BoxGeometry(1, 1, 1), '#8a5a2b', { p: [0, 0.9, 0], s: [size, 1.6, size] }),
    part(new THREE.BoxGeometry(1, 1, 1), '#565e6b', { p: [0, 1.75, 0], s: [size + 0.1, 0.2, size + 0.1] }),
    part(new THREE.BoxGeometry(1, 1, 1), '#565e6b', { p: [0, 0.15, 0], s: [size + 0.1, 0.2, size + 0.1] }),
    part(new THREE.BoxGeometry(1, 1, 1), '#ffd23f', { p: [0, 0.95, size / 2 + 0.03], s: [size * 0.7, 0.3, 0.06] }),
    part(new THREE.BoxGeometry(1, 1, 1), '#ffd23f', { p: [0, 0.95, -size / 2 - 0.03], s: [size * 0.7, 0.3, 0.06] }),
  ];
  // Spikes underneath.
  const n = Math.max(2, Math.round(size / 1.4));
  const spike = GEO.cone.clone();
  spike.rotateX(Math.PI);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const x = (i + 0.5) * (size / n) - size / 2;
      const z = (j + 0.5) * (size / n) - size / 2;
      parts.push(part(spike, '#d9dee8', { p: [x, -0.3, z], s: [0.28, 0.6, 0.28] }));
    }
  }
  return mergeGeometries(parts);
}

/**
 * @returns {{ group: THREE.Group, foam(): object[], update(dt, t): Array<{ x, z, size }> }}
 *   update returns crusher slams that happened this frame (for splashes and sound).
 */
export function buildObstacles(level, track, theme) {
  const group = new THREE.Group();
  const placed = (level.obstacles || []).map((o) => placeObstacle(o, track));
  const of = (type) => placed.filter((o) => o.type === type);
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const staticFoam = [];
  const updaters = [];
  const dynamicFoam = [];

  // ---- rocks ---------------------------------------------------------------
  const rocks = of('rock');
  if (rocks.length) {
    const mat = new THREE.MeshToonMaterial({ color: '#ffffff', flatShading: true, gradientMap: toonGradient() });
    const mesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), mat, rocks.length);
    const tones = theme.rock.map((c) => new THREE.Color(c));
    rocks.forEach((o, i) => {
      e.set(0.3 + i, i * 2.1, 0.2 * i);
      m4.compose(v.set(o.wx, 0.1, o.wz), q.setFromEuler(e), sc.set(o.r * 1.05, o.r * 0.85, o.r * 1.05));
      mesh.setMatrixAt(i, m4);
      mesh.setColorAt(i, tones[i % tones.length]);
      staticFoam.push({ x: o.wx, z: o.wz, r: o.r * 0.95 });
    });
    group.add(mesh);
  }

  // ---- buoy gates (bobbing) ------------------------------------------------
  const buoySpots = of('gate').flatMap((o) => {
    const rx = -Math.sin(o.h);
    const rz = Math.cos(o.h);
    return [-1, 1].map((k) => ({ x: o.wx + rx * k * (o.w / 2), z: o.wz + rz * k * (o.w / 2) }));
  });
  if (buoySpots.length) {
    const buoys = new THREE.InstancedMesh(buoyGeometry(), toonVertexColors(), buoySpots.length);
    buoys.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(buoys);
    for (const b of buoySpots) staticFoam.push({ x: b.x, z: b.z, r: BUOY_R * 0.9 });
    updaters.push((dt, t) => {
      buoySpots.forEach((b, i) => {
        e.set(Math.sin(t * 1.7 + i) * 0.12, i, Math.cos(t * 1.3 + i * 2) * 0.12);
        m4.compose(v.set(b.x, waveHeight(b.x, b.z, t) - 0.1, b.z), q.setFromEuler(e), sc.setScalar(1));
        buoys.setMatrixAt(i, m4);
      });
      buoys.instanceMatrix.needsUpdate = true;
    });
  }

  // ---- gaps: walls from both banks, striped posts at the opening -----------
  for (const o of of('gap')) {
    for (const g of gapPieces(o)) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(g.halfAcross * 2, 1.9, g.halfAlong * 2), toon(theme.wall));
      wall.position.set(g.cx, 0.35, g.cz);
      wall.rotation.y = yawFor(o.h + Math.PI / 2);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(g.halfAcross * 2 + 0.1, 0.2, g.halfAlong * 2 + 0.1), toon('#6e4524'));
      cap.position.set(g.cx, 1.35, g.cz);
      cap.rotation.y = wall.rotation.y;
      group.add(wall, cap);
    }
    const rx = -Math.sin(o.h);
    const rz = Math.cos(o.h);
    const postGeo = mergeGeometries([0, 1, 2, 3].map((i) => part(GEO.cylinder, i % 2 ? '#ffffff' : '#ff4d5e', { p: [0, 0.4 + i * 0.6, 0], s: [0.35, 0.6, 0.35] })));
    for (const k of [-1, 1]) {
      const post = new THREE.Mesh(postGeo, toonVertexColors());
      const off = o.x + (k * o.gap) / 2 - o.x;
      post.position.set(o.wx + rx * off, 0, o.wz + rz * off);
      group.add(post);
    }
  }

  // ---- spinners -------------------------------------------------------------
  for (const o of of('spinner')) {
    const post = new THREE.Mesh(spinnerPostGeometry(), toonVertexColors());
    post.position.set(o.wx, 0, o.wz);
    const arm = new THREE.Mesh(spinnerArmGeometry(o.length, o.arms === 2 ? 2 : 1, Boolean(o.spikes)), toonVertexColors());
    arm.position.set(o.wx, 0, o.wz);
    group.add(post, arm);
    staticFoam.push({ x: o.wx, z: o.wz, r: SPINNER_POST_R * 0.95 });
    updaters.push((dt, t) => {
      arm.rotation.y = yawFor(spinnerAngle(o, t));
      arm.position.y = waveHeight(o.wx, o.wz, t) * 0.5;
    });
  }

  // ---- sliding log walls ------------------------------------------------------
  for (const o of of('wall')) {
    const log = new THREE.Mesh(logWallGeometry(o.length, o.thickness), toonVertexColors());
    log.rotation.y = yawFor(o.h + Math.PI / 2);
    group.add(log);
    updaters.push((dt, t) => {
      const p = wallPosition(o, t);
      log.position.set(p.x, waveHeight(p.x, p.z, t) * 0.8, p.z);
    });
  }

  // ---- crushers: a gantry across the river, the press drops on a chain -------
  const slams = [];
  const presses = []; // { o, parts } to hide while the camera is inside one
  for (const o of of('crusher')) {
    const c = track.point(o.s);
    const gantry = new THREE.Group();
    gantry.position.set(c.x, 0, c.z);
    gantry.rotation.y = yawFor(c.h + Math.PI / 2);
    const span = c.w + 2.4;
    for (const x of [-span / 2, span / 2]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, BEAM_Y + 1.5, 0.9), toon('#6b7280'));
      pillar.position.set(x, BEAM_Y / 2 - 0.5, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 0.95), toon('#ffd23f'));
      stripe.position.set(x, 2.5, 0);
      gantry.add(pillar, stripe);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.9, 0.8, 1), toon('#565e6b'));
    beam.position.y = BEAM_Y + 0.2;
    const lampMat = new THREE.MeshBasicMaterial({ color: '#5a1018' });
    const lamp = new THREE.Mesh(GEO.smallSphere, lampMat);
    lamp.scale.setScalar(0.4);
    lamp.position.set(o.x, BEAM_Y + 0.85, 0);
    gantry.add(beam, lamp);
    const press = new THREE.Mesh(pressGeometry(o.size), toonVertexColors());
    const chains = [-1, 1].map((k) => {
      const chain = new THREE.Mesh(GEO.cylinder, toon('#3a3f48'));
      chain.position.x = o.x + k * o.size * 0.3;
      gantry.add(chain);
      return chain;
    });
    gantry.add(press);
    presses.push({ o, press, parts: [press, ...chains], ...axes(o) });
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: softShadow(), transparent: true, depthWrite: false, opacity: 0 }));
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.set(o.x, 0.15, 0);
    gantry.add(shadow);
    group.add(gantry);
    let last = 'up';
    updaters.push((dt, t) => {
      const st = crusherState(o, t);
      const y = 0.25 + st.lift * PRESS_TRAVEL;
      press.position.set(o.x, y, 0);
      for (const ch of chains) {
        const top = BEAM_Y - 0.2;
        const bottom = y + 1.8;
        ch.scale.set(0.07, Math.max(0.1, top - bottom), 0.07);
        ch.position.y = (top + bottom) / 2;
      }
      const near = st.state === 'warn' ? 0.25 + st.warn * 0.55 : st.state === 'up' ? 0.2 : st.state === 'rise' ? 0.2 * st.lift : 0;
      shadow.material.opacity = near;
      shadow.scale.setScalar(o.size * (1.6 - st.warn * 0.4));
      lampMat.color.set(st.state === 'warn' && Math.floor(t * 8) % 2 ? '#ff3047' : st.state === 'slam' || st.state === 'down' ? '#ff3047' : '#5a1018');
      if (st.state === 'down' && last === 'slam') slams.push({ x: o.wx, z: o.wz, size: o.size });
      last = st.state;
    });
  }

  // ---- spiked logs: all of them in one merged mesh (they never move) ------------
  const logs = of('spikelog');
  if (logs.length) {
    const parts = [];
    const m = new THREE.Matrix4();
    for (const o of logs) {
      const ends = logEnds(o);
      m.compose(v.set(o.wx, 0, o.wz), q.setFromAxisAngle(UP, yawFor(Math.atan2(ends.uz, ends.ux))), sc.setScalar(1));
      for (const g of spikeLogGeometry(o.length)) {
        g.applyMatrix4(m);
        g.deleteAttribute('uv');
        parts.push(g);
      }
      // Foam rings along the log where it lies in the water.
      const n = Math.max(1, Math.round(o.length / 1.6));
      for (let i = 0; i <= n; i++) {
        const k = i / n;
        staticFoam.push({ x: ends.ax + (ends.bx - ends.ax) * k, z: ends.az + (ends.bz - ends.az) * k, r: 0.6 });
      }
    }
    group.add(new THREE.Mesh(mergeGeometries(parts), toonVertexColors()));
  }

  // ---- spiked banks: a mesh per stretch, so far-away ones are culled ------------
  for (const k of level.spikes || []) {
    for (const side of k.side === 'both' ? [-1, 1] : [k.side === 'left' ? -1 : 1]) {
      group.add(new THREE.Mesh(spikedBankGeometry(track, k.from, Math.min(k.to, track.length), side), toonVertexColors()));
    }
  }

  // ---- maces: a spiked ball on a chain swinging across under a gantry ------------
  for (const o of of('mace')) {
    const c = track.point(o.s);
    const gantry = new THREE.Group();
    gantry.position.set(c.x, 0, c.z);
    gantry.rotation.y = yawFor(c.h + Math.PI / 2);
    const span = c.w + 2.4;
    for (const x of [-span / 2, span / 2]) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.9, BEAM_Y + 1.5, 0.9), toon('#6b7280'));
      pillar.position.set(x, BEAM_Y / 2 - 0.5, 0);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.5, 0.95), toon(DANGER));
      stripe.position.set(x, 2.5, 0);
      gantry.add(pillar, stripe);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.9, 0.8, 1), toon('#565e6b'));
    beam.position.y = BEAM_Y + 0.2;
    gantry.add(beam);
    const arm = new THREE.Group(); // pivots on the beam; rotation.z = swing angle
    arm.position.set(o.x, MACE_PIVOT_Y, 0);
    const chain = new THREE.Mesh(GEO.cylinder, toon('#3a3f48'));
    chain.scale.set(0.09, MACE_ARM, 0.09);
    chain.position.y = -MACE_ARM / 2;
    const ball = new THREE.Mesh(mineGeometry(o.r, '#3c4250'), toonVertexColors());
    ball.position.y = -MACE_ARM;
    arm.add(chain, ball);
    gantry.add(arm);
    group.add(gantry);
    const foam = { x: o.wx, z: o.wz, r: 0 };
    dynamicFoam.push(foam);
    updaters.push((dt, t) => {
      const p = macePosition(o, t);
      arm.rotation.z = p.angle;
      ball.rotation.y = t * 1.3;
      foam.x = p.x;
      foam.z = p.z;
      foam.r = p.y - o.r < 0.4 ? o.r * 0.8 : 0;
    });
  }

  // ---- mines -------------------------------------------------------------------
  const mines = of('mine');
  const mineMeshes = new Map();
  for (const o of mines) {
    if (!mineMeshes.has(o.r)) mineMeshes.set(o.r, mineGeometry(o.r));
    const mesh = new THREE.Mesh(mineMeshes.get(o.r), toonVertexColors());
    group.add(mesh);
    const foam = { x: o.wx, z: o.wz, r: o.r * 0.9 };
    dynamicFoam.push(foam);
    updaters.push((dt, t) => {
      const p = minePosition(o, t);
      mesh.position.set(p.x, waveHeight(p.x, p.z, t) + o.r * 0.25, p.z);
      mesh.rotation.set(Math.sin(t * 0.9 + o.s) * 0.3, t * 0.6 + o.s, Math.cos(t * 0.7) * 0.2);
      foam.x = p.x;
      foam.z = p.z;
    });
  }

  return {
    group,
    foam: () => staticFoam.concat(dynamicFoam),
    /** Hide a crusher press (and its chains) the camera is inside or right next to. Call before each render. */
    unblock(cam) {
      for (const c of presses) {
        const dx = cam.x - c.o.wx;
        const dz = cam.z - c.o.wz;
        const reach = c.o.size / 2 + 1.4;
        const y = c.press.position.y;
        const inside = Math.abs(dx * c.rx + dz * c.rz) < reach && Math.abs(dx * c.fx + dz * c.fz) < reach && cam.y > y - 2.2 && cam.y < y + 3.2;
        for (const m of c.parts) m.visible = !inside;
      }
    },
    update(dt, t) {
      slams.length = 0;
      for (const u of updaters) u(dt, t);
      return slams;
    },
  };
}
