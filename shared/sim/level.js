// Builds the physics for a level: obstacles from the library (static,
// moving, hazards) and the beach balls. The river banks are not bodies: the
// simulation keeps everything inside the river itself (see Simulation.js),
// which is cheaper and never snags on seams in a bend.

import * as CANNON from 'cannon-es';
import { floatingBody, staticBox, staticSphere, RAFT_RADIUS } from './physics.js';
import {
  placeObstacle,
  axes,
  gapPieces,
  spinnerAngle,
  wallPosition,
  crusherState,
  logEnds,
  spikeGap,
  BUOY_R,
  LOG_R,
  SPINNER_POST_R,
  SPINNER_ARM_HALF_THICK,
  HAZARDS,
} from '../levels/obstacles.js';

const Y = new CANNON.Vec3(0, 1, 0);

/** Yaw that lines a body's local +x axis up with world heading a (atan2(z, x)). */
const yawFor = (a) => -a;

function kinematicBox(world, material, halfX, halfZ) {
  const body = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Box(new CANNON.Vec3(halfX, 2, halfZ)), material });
  world.addBody(body);
  return body;
}

/**
 * Physics for one obstacle. Returns { update(t), hazard(x, z, t) -> kind | null }.
 * update() runs before every physics step to move kinematic parts.
 */
function buildObstacle(physics, o) {
  const { world, mats } = physics;
  const none = { update() {}, hazard: () => null };
  switch (o.type) {
    case 'rock':
      staticSphere(world, mats.solid, o.wx, o.wz, o.r);
      return none;
    case 'gate': {
      const { rx, rz } = axes(o);
      for (const k of [-1, 1]) staticSphere(world, mats.solid, o.wx + rx * k * (o.w / 2), o.wz + rz * k * (o.w / 2), BUOY_R);
      return none;
    }
    case 'gap':
      for (const g of gapPieces(o)) staticBox(world, mats.solid, g.cx, g.cz, g.halfAcross, g.halfAlong, yawFor(o.h + Math.PI / 2));
      return none;
    case 'spinner': {
      staticSphere(world, mats.solid, o.wx, o.wz, SPINNER_POST_R);
      const arms = [];
      for (let i = 0; i < (o.arms === 2 ? 2 : 1); i++) {
        const arm = kinematicBox(world, mats.solid, o.length / 2, SPINNER_ARM_HALF_THICK);
        arm.position.set(o.wx, 0, o.wz);
        arms.push(arm);
      }
      return {
        update(t) {
          arms.forEach((arm, i) => {
            arm.quaternion.setFromAxisAngle(Y, yawFor(spinnerAngle(o, t) + (i * Math.PI) / 2));
            arm.angularVelocity.set(0, -o.speed, 0);
          });
        },
        hazard: o.spikes ? (x, z, t) => (spikeGap(o, x, z, t, RAFT_RADIUS) < 0 ? 'spike' : null) : () => null,
      };
    }
    case 'spikelog': {
      // Solid so a blinking (just respawned) raft bumps it; the spikes catch anyone else first.
      const e = logEnds(o);
      staticBox(world, mats.solid, o.wx, o.wz, o.length / 2, LOG_R, yawFor(Math.atan2(e.uz, e.ux)));
      return { update() {}, hazard: (x, z, t) => (spikeGap(o, x, z, t, RAFT_RADIUS) < 0 ? HAZARDS.spikelog : null) };
    }
    case 'mace':
      return { update() {}, hazard: (x, z, t) => (spikeGap(o, x, z, t, RAFT_RADIUS) < 0 ? HAZARDS.mace : null) };
    case 'wall': {
      const body = kinematicBox(world, mats.solid, o.length / 2, o.thickness / 2);
      body.quaternion.setFromAxisAngle(Y, yawFor(o.h + Math.PI / 2));
      return {
        update(t) {
          const p = wallPosition(o, t);
          body.position.set(p.x, 0, p.z);
          body.velocity.set(p.vx, 0, p.vz);
        },
        hazard: () => null,
      };
    }
    case 'crusher': {
      const half = o.size / 2;
      const body = staticBox(world, mats.solid, o.wx, o.wz, half, half, yawFor(o.h + Math.PI / 2));
      body.collisionResponse = false;
      const { fx, fz, rx, rz } = axes(o);
      return {
        update(t) {
          body.collisionResponse = crusherState(o, t).solid;
        },
        hazard(x, z, t) {
          if (!crusherState(o, t).crushing) return null;
          // Raft circle vs the square, forgiving by a bit.
          const dx = x - o.wx;
          const dz = z - o.wz;
          const a = dx * rx + dz * rz;
          const b = dx * fx + dz * fz;
          const ca = Math.max(-half, Math.min(half, a));
          const cb = Math.max(-half, Math.min(half, b));
          return Math.hypot(a - ca, b - cb) < RAFT_RADIUS * 0.75 ? HAZARDS.crusher : null;
        },
      };
    }
    case 'mine':
      return { update() {}, hazard: (x, z, t) => (spikeGap(o, x, z, t, RAFT_RADIUS) < 0 ? HAZARDS.mine : null) };
    default:
      return none;
  }
}

/** @returns {{ obstacles: object[], dynamic: CANNON.Body[] }} */
export function buildLevelPhysics(physics, level, track) {
  const obstacles = (level.obstacles || []).map((raw) => buildObstacle(physics, placeObstacle(raw, track)));
  const dynamic = (level.balls || []).map((b) => {
    const p = track.point(b.s, b.x);
    const body = floatingBody({ mass: 3, shape: new CANNON.Sphere(BALL_R), material: physics.mats.ball, x: p.x, z: p.z, linearDamping: 0.35, angularDamping: 0.5 });
    body.isBall = true;
    physics.world.addBody(body);
    return body;
  });
  return { obstacles, dynamic };
}

export const BALL_R = 0.8;
