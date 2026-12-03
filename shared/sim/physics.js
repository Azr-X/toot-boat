// cannon-es world for the water. Everything floats on one flat plane
// (y = 0): bodies slide on x/z and only spin around the vertical axis, so
// it plays like a 2D table, while the clients draw it in 3D.
// Runs on the server (the single source of truth).

import * as CANNON from 'cannon-es';

export const FIXED_STEP = 1 / 60;
export const RAFT_RADIUS = 2.55; // meters; matches the drawn raft's outer ring
export const RAFT_MASS = 40;

/** @param {object} tuning live tuning values (bounce is read every step) */
export function createPhysics(tuning) {
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, 0, 0) });
  world.allowSleep = false;
  world.defaultContactMaterial.friction = 0.2;
  world.defaultContactMaterial.restitution = 0.4;

  const mats = {
    raft: new CANNON.Material('raft'),
    solid: new CANNON.Material('solid'),
    ball: new CANNON.Material('ball'),
  };
  const raftSolid = new CANNON.ContactMaterial(mats.raft, mats.solid, { friction: 0.3, restitution: tuning.bounce });
  const raftRaft = new CANNON.ContactMaterial(mats.raft, mats.raft, { friction: 0.3, restitution: tuning.bounce });
  const raftBall = new CANNON.ContactMaterial(mats.raft, mats.ball, { friction: 0.1, restitution: 0.85 });
  const ballSolid = new CANNON.ContactMaterial(mats.ball, mats.solid, { friction: 0.1, restitution: 0.8 });
  const ballBall = new CANNON.ContactMaterial(mats.ball, mats.ball, { friction: 0.1, restitution: 0.9 });
  [raftSolid, raftRaft, raftBall, ballSolid, ballBall].forEach((c) => world.addContactMaterial(c));

  return {
    world,
    mats,
    syncTuning() {
      raftSolid.restitution = tuning.bounce;
      raftRaft.restitution = tuning.bounce;
    },
  };
}

/** A body that stays on the water plane and only spins around y. */
export function floatingBody({ mass, shape, material, x = 0, z = 0, yaw = 0, linearDamping = 0.4, angularDamping = 0.6 }) {
  const body = new CANNON.Body({ mass, shape, material, linearDamping, angularDamping });
  body.position.set(x, 0, z);
  body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
  body.linearFactor.set(1, 0, 1);
  body.angularFactor.set(0, 1, 0);
  return body;
}

export function staticSphere(world, material, x, z, r) {
  const body = new CANNON.Body({ mass: 0, shape: new CANNON.Sphere(r), material });
  body.position.set(x, 0, z);
  world.addBody(body);
  return body;
}

export function staticBox(world, material, x, z, halfX, halfZ, yaw = 0) {
  const body = new CANNON.Body({ mass: 0, shape: new CANNON.Box(new CANNON.Vec3(halfX, 2, halfZ)), material });
  body.position.set(x, 0, z);
  if (yaw) body.quaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), yaw);
  world.addBody(body);
  return body;
}

/** Yaw (rotation around y) of a body that only spins around y. */
export const yawOf = (q) => 2 * Math.atan2(q.y, q.w);
