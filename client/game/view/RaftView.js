// Draws one raft: a striped inflatable ring around a wooden deck, a little
// flag in the middle (so you can see it spin), and the crew on the deck.
// Rides the waves, leans when pushed, bounces on every toot.

import * as THREE from 'three';
import { colorById } from '../../../shared/palette.js';
import { bySeat } from '../../../shared/sim/Crew.js';
import { Critter } from './Critter.js';
import { toon, toonGradient } from './toon.js';
import { waveHeight } from './Water.js';

export const SEAT_RADIUS = 1.45; // where the crew stand, from the raft center
export const DECK_Y = 0.32;

let plankTexture = null;
function planks() {
  if (plankTexture) return plankTexture;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const tones = ['#d99a5b', '#c98a4d', '#e0a565', '#cf914f', '#d6975a', '#c48446'];
  for (let i = 0; i < 6; i++) {
    g.fillStyle = tones[i];
    g.fillRect(0, i * 21.3, 128, 21.3);
    g.fillStyle = 'rgba(80,40,10,0.35)';
    g.fillRect(0, i * 21.3, 128, 2);
  }
  plankTexture = new THREE.CanvasTexture(c);
  plankTexture.colorSpace = THREE.SRGBColorSpace;
  return plankTexture;
}

function ringGeometry(color) {
  const geo = new THREE.TorusGeometry(2.12, 0.43, 8, 32);
  geo.rotateX(Math.PI / 2);
  // Life-ring stripes: 8 segments, alternating raft color and white.
  const a = new THREE.Color(color);
  const b = new THREE.Color('#fffaf0');
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const ang = Math.atan2(pos.getZ(i), pos.getX(i)) + Math.PI;
    const c = Math.floor((ang / (Math.PI * 2)) * 8 + 0.0001) % 2 ? b : a;
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

export class RaftView {
  /**
   * @param {{ raft: object, color: string }} o raft = roster raft; color =
   *   raft accent (team color in a race)
   */
  constructor({ raft, color }) {
    this.raft = raft;
    this.group = new THREE.Group();
    this.tilt = new THREE.Group(); // lean, rock and bounce
    this.group.add(this.tilt);

    const ring = new THREE.Mesh(ringGeometry(color), new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient() }));
    ring.position.y = 0.22;
    const deck = new THREE.Mesh(
      new THREE.CylinderGeometry(1.95, 1.95, 0.22, 28),
      [new THREE.MeshToonMaterial({ color: '#b97a3e', gradientMap: toonGradient() }), new THREE.MeshToonMaterial({ map: planks(), gradientMap: toonGradient() }), toon('#9a6330')],
    );
    deck.position.y = DECK_Y - 0.11;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.7, 6), toon('#8a5a2b'));
    pole.position.y = DECK_Y + 0.85;
    const flagShape = new THREE.Shape();
    flagShape.moveTo(0, 0);
    flagShape.lineTo(0.8, -0.22);
    flagShape.lineTo(0, -0.46);
    const flag = new THREE.Mesh(new THREE.ShapeGeometry(flagShape), new THREE.MeshToonMaterial({ color, gradientMap: toonGradient(), side: THREE.DoubleSide }));
    flag.position.set(0.04, DECK_Y + 1.68, 0);
    this.flag = flag;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), toon('#ffd23f'));
    knob.position.y = DECK_Y + 1.72;
    this.tilt.add(ring, deck, pole, flag, knob);

    this.critters = new Map();
    for (const p of bySeat(raft.players)) {
      const critter = new Critter({ species: p.character, color: colorById(p.color).hex });
      this.critters.set(p.id, critter);
      this.tilt.add(critter.root);
    }

    this.bounce = 0;
    this.bounceV = 0;
    this.lean = new THREE.Vector2();
    this.leanV = new THREE.Vector2();
    this.phase = Math.random() * 10;
  }

  /** A toot started on this raft. */
  kick(id) {
    this.bounceV -= 1.4;
    this.critters.get(id)?.poke(3.2);
  }

  /** Everyone on board cheers. */
  cheer(seconds) {
    for (const c of this.critters.values()) c.cheer(seconds);
  }

  /** 0..1 danger nearby: the crew looks scared. */
  setFear(level) {
    for (const c of this.critters.values()) c.fear = level;
  }

  /** Bumped into something hard. */
  bump(strength) {
    this.bounceV += Math.min(3, strength * 0.6);
    for (const c of this.critters.values()) {
      c.scare(0.9);
      c.poke(-1.2);
    }
  }

  /**
   * @param {object} rs interpolated raft state from the snapshots:
   *   { x, z, yaw, tx, tz, members: [{ id, angle, tooting, walking }] }
   */
  sync(dt, t, rs) {
    // Spiked or squashed: tip over and sink, crew flailing.
    this.sinkT = rs.sinking ? (this.sinkT || 0) + dt : 0;
    const sink = Math.min(1, this.sinkT * 1.6);
    this.group.position.set(rs.x, waveHeight(rs.x, rs.z, t) * 0.85 - sink * sink * 1.6, rs.z);
    this.group.rotation.set(sink * 0.5 * Math.sin(this.sinkT * 7), rs.yaw + this.sinkT * this.sinkT * 5, sink * 0.4);
    for (const c of this.critters.values()) c.flail = Boolean(rs.sinking);

    // Lean against the push (bow lifts), in the raft's own frame.
    const yaw = rs.yaw;
    const k = 0.065 / 120;
    const lx = (rs.tx * Math.cos(yaw) - rs.tz * Math.sin(yaw)) * k;
    const lz = (rs.tx * Math.sin(yaw) + rs.tz * Math.cos(yaw)) * k;
    this.leanV.x += ((lx - this.lean.x) * 60 - this.leanV.x * 7) * dt;
    this.leanV.y += ((lz - this.lean.y) * 60 - this.leanV.y * 7) * dt;
    this.lean.x += this.leanV.x * dt;
    this.lean.y += this.leanV.y * dt;
    this.bounceV += (-120 * this.bounce - 9 * this.bounceV) * dt;
    this.bounce += this.bounceV * dt;
    this.tilt.rotation.z = this.lean.x + Math.sin(t * 1.3 + this.phase) * 0.025;
    this.tilt.rotation.x = -this.lean.y + Math.sin(t * 1.05 + this.phase * 2) * 0.025;
    this.tilt.position.y = this.bounce * 0.12;
    this.flag.rotation.y = Math.sin(t * 6 + this.phase) * 0.25;

    for (const m of rs.members) {
      const critter = this.critters.get(m.id);
      if (!critter) continue;
      const a = m.angle;
      critter.root.position.set(Math.cos(a) * SEAT_RADIUS, DECK_Y, Math.sin(a) * SEAT_RADIUS);
      critter.root.rotation.y = Math.atan2(-Math.cos(a), -Math.sin(a)); // face the middle
      critter.update(dt, t, { walking: m.walking, tooting: m.tooting });
    }
  }

  /** World position of a player's head (for name tags). */
  headPosition(id, out) {
    const c = this.critters.get(id);
    return c ? c.root.localToWorld(out.set(0, 1.75, 0)) : out;
  }

  dispose() {
    for (const c of this.critters.values()) c.dispose();
  }
}
