// Scenery for a river level: the water ribbon, banks (land strips with a
// dirt face), far ground, shoreline rocks, trees, lily pads, the start dock,
// checkpoint flags and the finish arch, plus the beach balls. Built from the
// level's track (shared/levels/track.js); the server builds the physics.

import * as THREE from 'three';
import { START_S } from '../../../shared/levels/track.js';
import { GEO, toon, toonGradient } from './toon.js';
import { waveHeight } from './Water.js';

const FLAT = 26; // meters of flat land beside each bank
const SLOPE = 12; // then it slopes down to the far ground
const FAR_Y = -3;

// Seeded random so the scenery looks the same every game.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const vertexColorToon = () => new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() });

/** Water surface following the river: `cols` across, a row every `step` meters. */
function waterRibbon(track, step, cols) {
  const pos = [];
  const idx = [];
  const rows = Math.ceil(track.length / step) + 1;
  const p = {};
  for (let r = 0; r < rows; r++) {
    const s = Math.min(track.length, r * step);
    const w = track.point(s, 0, p).w / 2 + 2; // tuck under the banks
    for (let c = 0; c <= cols; c++) {
      track.point(s, -w + (2 * w * c) / cols, p);
      pos.push(p.x, 0, p.z);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c;
      const b = a + cols + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** One bank: dirt face down into the water, flat grass, slope to the far ground. */
function bankRibbon(track, side, step, theme) {
  const H = theme.bankHeight;
  const dirt = new THREE.Color(theme.dirt);
  const grass = new THREE.Color(theme.grass);
  const far = new THREE.Color(theme.grassFar);
  // [lateral offset from the bank edge, y, color]
  const cols = [
    [0, -1.5, dirt],
    [0, H, dirt],
    [0, H, grass],
    [FLAT * 0.5, H, grass],
    [FLAT, H, grass],
    [FLAT + SLOPE, FAR_Y, far],
  ];
  const pos = [];
  const col = [];
  const idx = [];
  const rows = Math.ceil((track.length + 40) / step) + 1;
  const p = {};
  for (let r = 0; r < rows; r++) {
    const s = -20 + Math.min(track.length + 40, r * step);
    const edge = track.point(Math.max(0, Math.min(track.length, s)), 0, p).w / 2;
    for (const [off, y, c] of cols) {
      track.point(s, side * (edge + off), p);
      pos.push(p.x, y, p.z);
      col.push(c.r, c.g, c.b);
    }
  }
  const n = cols.length;
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < n - 1; c++) {
      if (c === 1) continue; // face top -> grass edge: same spot, color change only
      const a = r * n + c;
      const b = a + n;
      // Winding so normals face up / toward the river on both banks.
      if (side > 0) idx.push(a, a + 1, b, a + 1, b + 1, b);
      else idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** A block of land closing off one end of the river. */
function endCap(track, s, dir, theme) {
  const p = track.point(s + dir * 20);
  const w = track.point(s).w + 2 * (FLAT + SLOPE);
  const H = theme.bankHeight;
  const geo = new THREE.BoxGeometry(w, H - FAR_Y, 40);
  const mats = [toon(theme.dirt), toon(theme.dirt), toon(theme.grass), toon(theme.dirt), toon(theme.dirt), toon(theme.dirt)];
  const m = new THREE.Mesh(geo, mats);
  m.position.set(p.x, (H + FAR_Y) / 2, p.z);
  m.rotation.y = -(p.h + Math.PI / 2);
  return m;
}

function bannerTexture(text, a, b) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 96;
  const g = c.getContext('2d');
  for (let x = 0; x < 32; x++) {
    for (let y = 0; y < 6; y++) {
      g.fillStyle = (x + y) % 2 ? a : b;
      g.fillRect(x * 16, y * 16, 16, 16);
    }
  }
  g.fillStyle = '#fff';
  g.strokeStyle = '#241a4a';
  g.lineWidth = 10;
  g.font = '900 64px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeText(text, 256, 50);
  g.fillText(text, 256, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * @param {object} level level data, `track` its Track, `theme` from themes.js,
 * @param {{ low: boolean }} o low = phone preset (fewer things)
 */
export function buildRiver(level, track, theme, { low = false } = {}) {
  const group = new THREE.Group();
  const rand = rng(level.id.length * 97 + 7);
  const H = theme.bankHeight;
  const foam = []; // static foam circles { x, z, r }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const p = {};

  const waterGeometry = waterRibbon(track, low ? 2 : 1, low ? 6 : 10);

  // ---- land ---------------------------------------------------------------
  const bankMat = vertexColorToon();
  for (const side of [-1, 1]) group.add(new THREE.Mesh(bankRibbon(track, side, low ? 3 : 2, theme), bankMat));
  group.add(endCap(track, 0, -1, theme), endCap(track, track.length, 1, theme));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), toon(theme.grassFar));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = FAR_Y - 0.05;
  group.add(ground);

  // ---- shoreline rocks ----------------------------------------------------
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMat = new THREE.MeshToonMaterial({ color: '#ffffff', flatShading: true, gradientMap: toonGradient() });
  const tones = theme.rock.map((c) => new THREE.Color(c));
  const shore = [];
  const gapEvery = low ? 4.5 : 3;
  for (let s = 0; s < track.length; s += gapEvery + rand() * 2) {
    for (const side of [-1, 1]) {
      if (rand() < 0.35) continue;
      const w = track.point(s).w / 2;
      track.point(s, side * (w + 0.2 + rand() * 0.5), p);
      shore.push({ x: p.x, z: p.z, s: 0.6 + rand() * 0.8 + (H > 2 ? 0.6 : 0) });
    }
  }
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, shore.length);
  shore.forEach((r, i) => {
    e.set(rand() * 0.6, rand() * 6.28, rand() * 0.6);
    m4.compose(v.set(r.x, 0.1, r.z), q.setFromEuler(e), sc.set(r.s * 1.05, r.s * 0.75, r.s * 1.05));
    rocks.setMatrixAt(i, m4);
    rocks.setColorAt(i, tones[i % tones.length]);
  });
  group.add(rocks);

  // ---- trees / jungle / cacti ---------------------------------------------
  const spots = [];
  const treeGap = low ? 9 : 5;
  for (let s = -10; s < track.length + 15; s += treeGap * (0.7 + rand() * 0.6)) {
    for (const side of [-1, 1]) {
      const w = track.point(Math.max(0, Math.min(track.length, s))).w / 2;
      track.point(s, side * (w + 3 + rand() * (FLAT - 5)), p);
      spots.push({ x: p.x, z: p.z, k: 0.8 + rand() * 0.6 });
    }
  }
  const greens = theme.greens.map((c) => new THREE.Color(c));
  const crownMat = new THREE.MeshToonMaterial({ color: '#ffffff', flatShading: true, gradientMap: toonGradient() });
  if (theme.trees === 'canyon') {
    // Cacti and rock spires.
    const cactus = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.35, 1.6, 3, 6), toon(theme.greens[0]), spots.length * 2);
    const spire = new THREE.InstancedMesh(new THREE.ConeGeometry(1.4, 5, 5), rockMat, spots.length);
    let ci = 0;
    let si = 0;
    spots.forEach((t) => {
      if (rand() < 0.45) {
        m4.compose(v.set(t.x, H + 2.2 * t.k, t.z), q.setFromEuler(e.set(0, rand() * 6, 0)), sc.set(t.k, t.k * (1 + rand()), t.k));
        spire.setMatrixAt(si, m4);
        spire.setColorAt(si++, tones[Math.floor(rand() * tones.length)]);
      } else {
        m4.compose(v.set(t.x, H + 1.1 * t.k, t.z), q.identity(), sc.setScalar(t.k));
        cactus.setMatrixAt(ci++, m4);
        m4.compose(v.set(t.x + 0.45 * t.k, H + 1.4 * t.k, t.z), q.setFromEuler(e.set(0, 0, -0.9)), sc.setScalar(t.k * 0.55));
        cactus.setMatrixAt(ci++, m4);
      }
    });
    cactus.count = ci;
    spire.count = si;
    group.add(cactus, spire);
  } else {
    const tall = theme.trees === 'jungle';
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.22, 0.32, tall ? 3 : 1.6, 6), toon(theme.trunk), spots.length);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.3, 0), crownMat, spots.length * 3);
    let ci = 0;
    spots.forEach((t, i) => {
      const k = t.k;
      const trunkH = tall ? 3 : 1.6;
      m4.compose(v.set(t.x, H + (trunkH / 2) * k, t.z), q.identity(), sc.setScalar(k));
      trunks.setMatrixAt(i, m4);
      const layers = tall ? 3 : 2;
      for (let j = 0; j < layers; j++) {
        e.set(rand(), rand() * 6, rand());
        const y = H + (tall ? 3 + j * 0.9 : 2 + j * 1.1) * k;
        const s = tall ? k * (1.5 - j * 0.3) : k * (1.15 - j * 0.35);
        m4.compose(v.set(t.x + (rand() - 0.5) * 0.6, y, t.z + (rand() - 0.5) * 0.6), q.setFromEuler(e), sc.set(s * (tall ? 1.3 : 1), s * (tall ? 0.7 : 1), s * (tall ? 1.3 : 1)));
        crowns.setMatrixAt(ci, m4);
        crowns.setColorAt(ci++, greens[Math.floor(rand() * greens.length)]);
      }
    });
    crowns.count = ci;
    group.add(trunks, crowns);
  }

  // ---- lily pads ------------------------------------------------------------
  const pads = [];
  let lilies = null;
  if (theme.lilies) {
    const padGeo = new THREE.CircleGeometry(0.75, 12, 0.35, Math.PI * 2 - 0.7);
    padGeo.rotateX(-Math.PI / 2);
    for (let s = 10; s < track.length; s += (low ? 16 : 9) + rand() * 6) {
      const side = rand() < 0.5 ? -1 : 1;
      const w = track.point(s).w / 2;
      track.point(s, side * (w - 0.8 - rand() * 1.6), p);
      pads.push({ x: p.x, z: p.z, rot: rand() * 6.28, s: 0.7 + rand() * 0.6 });
    }
    lilies = new THREE.InstancedMesh(padGeo, toon('#58b947'), Math.max(1, pads.length));
    lilies.count = pads.length;
    lilies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(lilies);
  }

  // ---- start dock -------------------------------------------------------------
  const dockAt = track.point(0.6);
  const dock = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(7, 0.3, 3), toon('#c98a4d'));
  deck.position.y = 0.5;
  dock.add(deck);
  for (const x of [-3.2, 3.2]) {
    const post = new THREE.Mesh(GEO.cylinder, toon('#8a5a2b'));
    post.scale.set(0.2, 2, 0.2);
    post.position.set(x, 0.4, 1.2);
    dock.add(post);
  }
  dock.position.set(dockAt.x, 0, dockAt.z);
  dock.rotation.y = -(dockAt.h + Math.PI / 2);
  group.add(dock);

  // ---- checkpoints: a flag on each bank + a row of little floats ------------
  const flagShape = new THREE.Shape();
  flagShape.moveTo(0, 0);
  flagShape.lineTo(1.6, -0.45);
  flagShape.lineTo(0, -0.9);
  const flagGeo = new THREE.ShapeGeometry(flagShape);
  const checkpoints = track.checkpoints.map((s) => {
    const c = track.point(s);
    const mat = new THREE.MeshToonMaterial({ color: '#ffd23f', gradientMap: toonGradient(), side: THREE.DoubleSide });
    const flags = [];
    for (const side of [-1, 1]) {
      track.point(s, side * (c.w / 2 + 0.8), p);
      const pole = new THREE.Mesh(GEO.cylinder, toon('#ffffff'));
      pole.scale.set(0.12, 4.2, 0.12);
      pole.position.set(p.x, H + 2.1, p.z);
      const flag = new THREE.Mesh(flagGeo, mat);
      flag.position.set(p.x, H + 4.1, p.z);
      flag.rotation.y = -(c.h + Math.PI / 2) + (side > 0 ? Math.PI : 0);
      group.add(pole, flag);
      flags.push(flag);
    }
    const n = Math.max(4, Math.round(c.w / 2.2));
    const floats = new THREE.InstancedMesh(GEO.smallSphere, toon('#ffd23f'), n);
    const spots2 = [];
    for (let i = 0; i < n; i++) {
      track.point(s, -c.w / 2 + ((i + 0.5) * c.w) / n, p);
      spots2.push({ x: p.x, z: p.z });
    }
    floats.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(floats);
    return { mat, flags, floats, spots: spots2, reached: false };
  });

  // ---- finish arch ---------------------------------------------------------------
  let finishBanner = null;
  let finishAt = null; // { x, z, fx, fz }: arch center and downstream direction
  if (track.finish != null) {
    const c = track.point(track.finish);
    finishAt = { x: c.x, z: c.z, fx: Math.cos(c.h), fz: Math.sin(c.h) };
    const arch = new THREE.Group();
    const span = c.w + 2;
    for (const x of [-span / 2, span / 2]) {
      const post = new THREE.Mesh(GEO.cylinder, toon('#ffffff'));
      post.scale.set(0.3, 7.5, 0.3);
      post.position.set(x, 3.4, 0);
      const cap = new THREE.Mesh(GEO.smallSphere, toon('#ff4d5e'));
      cap.scale.setScalar(0.5);
      cap.position.set(x, 7.3, 0);
      arch.add(post, cap);
    }
    const tex = bannerTexture('FINISH', '#241a4a', '#ffffff');
    tex.wrapS = THREE.RepeatWrapping;
    finishBanner = new THREE.Mesh(new THREE.PlaneGeometry(span, 1.6), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, fog: true, transparent: true }));
    finishBanner.position.y = 6.2;
    arch.add(finishBanner);
    // A checkered stripe on the water.
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(c.w, 0.8), new THREE.MeshBasicMaterial({ map: bannerTexture('', '#241a4a', '#ffffff'), transparent: true, opacity: 0.85, depthWrite: false }));
    stripe.rotation.x = -Math.PI / 2;
    stripe.position.y = 0.12;
    arch.add(stripe);
    arch.position.set(c.x, 0, c.z);
    arch.rotation.y = -(c.h + Math.PI / 2);
    group.add(arch);
  }

  // ---- beach balls (dynamic) ---------------------------------------------------
  const BALL_R = 0.8;
  const balls = (level.balls || []).map((b) => {
    const geo = new THREE.SphereGeometry(BALL_R, 16, 10);
    const base = new THREE.Color(b.color || '#ff4d5e');
    const white = new THREE.Color('#ffffff');
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const ang = Math.atan2(pos.getZ(i), pos.getX(i)) + Math.PI;
      const c = Math.abs(pos.getY(i)) > BALL_R * 0.86 ? white : Math.floor((ang / (Math.PI * 2)) * 6) % 2 ? white : base;
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, vertexColorToon());
    track.point(b.s, b.x, p);
    mesh.position.set(p.x, 0, p.z);
    group.add(mesh);
    return { mesh, roll: new THREE.Quaternion() };
  });

  const axis = new THREE.Vector3();
  const dq = new THREE.Quaternion();
  const green = new THREE.Color('#5fe05a');
  void START_S;

  /**
   * Fade the finish banner while it sits between a camera and what it looks
   * at (a raft resting just past the line would otherwise hide behind it).
   */
  function unblock(cam, target) {
    if (!finishBanner) return;
    const dc = (cam.x - finishAt.x) * finishAt.fx + (cam.z - finishAt.z) * finishAt.fz;
    const dt = (target.x - finishAt.x) * finishAt.fx + (target.z - finishAt.z) * finishAt.fz;
    let blocked = false;
    if (dc < 0 && dt > 0) {
      const y = cam.y + (target.y - cam.y) * (-dc / (dt - dc));
      blocked = y > 4.6 && y < 7.8;
    }
    const m = finishBanner.material;
    m.opacity = blocked ? 0.12 : 1;
    m.depthWrite = !blocked;
  }

  return {
    unblock,
    group,
    waterGeometry,
    /** Foam circles for this frame (static + balls). */
    foam() {
      return foam.concat(balls.map((b) => ({ x: b.mesh.position.x, z: b.mesh.position.z, r: BALL_R * 0.9 })));
    },
    /** A checkpoint was reached (flags change color). */
    reachCheckpoint(i, color = green) {
      const c = checkpoints[i];
      if (!c || c.reached) return;
      c.reached = true;
      c.mat.color.set(color);
      c.floats.material = toon(`#${new THREE.Color(color).getHexString()}`);
    },
    /** dyn = interpolated ball states [{ x, z, vx, vz }]; center = where the camera looks. */
    update(dt, t, dyn = [], center) {
      if (center) ground.position.set(Math.round(center.x / 10) * 10, FAR_Y - 0.05, Math.round(center.z / 10) * 10);
      if (lilies) {
        pads.forEach((pd, i) => {
          e.set(0, pd.rot + Math.sin(t * 0.3 + i) * 0.2, 0);
          m4.compose(v.set(pd.x, waveHeight(pd.x, pd.z, t) + 0.03, pd.z), q.setFromEuler(e), sc.setScalar(pd.s));
          lilies.setMatrixAt(i, m4);
        });
        lilies.instanceMatrix.needsUpdate = true;
      }
      for (const c of checkpoints) {
        c.spots.forEach((sp, i) => {
          m4.compose(v.set(sp.x, waveHeight(sp.x, sp.z, t) + 0.05, sp.z), q.identity(), sc.setScalar(0.28));
          c.floats.setMatrixAt(i, m4);
        });
        c.floats.instanceMatrix.needsUpdate = true;
        for (const f of c.flags) f.rotation.x = Math.sin(t * 5 + f.position.x) * 0.15;
      }
      if (finishBanner) finishBanner.position.y = 6.2 + Math.sin(t * 2) * 0.08;
      balls.forEach((b, i) => {
        const s = dyn[i];
        if (!s) return;
        const speed = Math.hypot(s.vx, s.vz);
        if (speed > 0.01) {
          axis.set(s.vz, 0, -s.vx).normalize();
          dq.setFromAxisAngle(axis, (speed * dt) / BALL_R);
          b.roll.premultiply(dq);
        }
        b.mesh.position.set(s.x, waveHeight(s.x, s.z, t) + BALL_R * 0.55, s.z);
        b.mesh.quaternion.copy(b.roll);
      });
    },
  };
}
