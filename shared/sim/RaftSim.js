// One raft: its crew (seats on the rim), each player's gas tank, and the
// physics body. Turns phone input into walking and pushing.
//
// A toot pushes the raft straight away from the tooter's seat, through the
// center, so farts never spin the raft (bumps still do).

import * as CANNON from 'cannon-es';
import { Crew } from './Crew.js';
import { GasTank } from './Gas.js';
import { floatingBody, RAFT_RADIUS, RAFT_MASS, yawOf } from './physics.js';

export class RaftSim {
  /**
   * @param {{ raft: object, physics: object, tuning: object, x: number, z: number, yaw?: number }} o
   *   raft = one entry of roster.rafts: { index, team, seatCount, players }
   *   tuning = live tuning values (read every step)
   */
  constructor({ raft, physics, tuning, x, z, yaw = 0 }) {
    this.tuning = tuning;
    this.index = raft.index;
    this.team = raft.team;
    this.players = raft.players;
    this.crew = new Crew(raft.players, raft.seatCount, { speed: tuning.walkSpeed });
    this.tanks = new Map(raft.players.map((p) => [p.id, new GasTank()]));
    this.body = floatingBody({ mass: RAFT_MASS, shape: new CANNON.Sphere(RAFT_RADIUS), material: physics.mats.raft, x, z, yaw });
    this.body.raftSim = this;
    physics.world.addBody(this.body);
    this.thrust = new CANNON.Vec3();
    this.flow = new CANNON.Vec3(); // the river's current, set by the simulation
    this.impulse = new CANNON.Vec3();
    // Local seat angle + viewRotation = angle on screen. Set by the
    // simulation from the river direction (which the cameras follow);
    // slide-to-steer and the phone sketches use it.
    this.viewRotation = 0;
  }

  get yaw() {
    return yawOf(this.body.quaternion);
  }

  /** Seat angle in world x/z (atan2(z, x)) for a player on this raft. */
  worldAngle(id) {
    return this.crew.angleOf(id) - this.yaw;
  }

  isTooting(id) {
    return this.tanks.get(id)?.flowing || false;
  }

  /** Once per step: walking, gas, and this step's push. */
  update(dt, input) {
    const tuning = this.tuning;
    const crew = this.crew;
    crew.opts.speed = tuning.walkSpeed;
    for (const m of crew.members) {
      // A slide on the TOOT button beats the ↺ / ↻ buttons.
      const stick = input.stick(m.id);
      crew.setDir(m.id, stick ? crew.stickDir(m.id, stick, this.viewRotation) : input.moveDir(m.id));
    }
    const { moved, bumped } = crew.update(dt);

    const events = { moved, bumped, started: [], stopped: [], emptied: [] };
    const yaw = this.yaw;
    this.thrust.set(0, 0, 0);
    for (const [id, tank] of this.tanks) {
      tank.opts.drain = tuning.gasDrain;
      tank.opts.refill = tuning.gasRefill;
      const ev = tank.update(dt, input.isDown(id));
      if (ev.started) events.started.push(id);
      if (ev.stopped) events.stopped.push(id);
      if (ev.emptied) events.emptied.push(id);
      if (!tank.flowing) continue;
      const a = crew.angleOf(id) - yaw;
      const px = -Math.cos(a);
      const pz = -Math.sin(a);
      this.thrust.x += px * tuning.thrust;
      this.thrust.z += pz * tuning.thrust;
      if (ev.started) {
        // A little kick on each new press makes taps feel punchy.
        this.impulse.set(px * tuning.burst, 0, pz * tuning.burst);
        this.body.applyImpulse(this.impulse);
      }
    }
    this.body.linearDamping = tuning.drag;
    this.body.angularDamping = tuning.spinDrag;
    return events;
  }

  /** Every physics step (cannon clears forces after each one). */
  applyForces() {
    if (this.thrust.x || this.thrust.z) this.body.applyForce(this.thrust);
    if (this.flow.x || this.flow.z) this.body.applyForce(this.flow);
  }
}
