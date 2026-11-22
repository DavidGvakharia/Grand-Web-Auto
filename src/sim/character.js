import RAPIER from '@dimforge/rapier3d-compat';
import { angleDelta, clamp } from './math.js';
import { STEP } from './vehicle.js';

const HALF = 0.54;
const RADIUS = 0.32;
export const CHARACTER_HEIGHT = HALF + RADIUS;
export const GAIT = { walk: 1.65, run: 3.7, sprint: 5.9 };

export class CharacterPhysics {
  constructor(world, spawn) {
    this.world = world;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(spawn.x, CHARACTER_HEIGHT + 0.2, spawn.z));
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(HALF, RADIUS)
      .setFriction(0), this.body);
    this.controller = world.createCharacterController(0.03);
    this.controller.enableAutostep(0.25, 0.28, false);
    this.controller.enableSnapToGround(0.22);
    this.controller.setSlideEnabled(true);
    this.yaw = Math.PI;
    this.velocityX = this.velocityZ = this.speed = this.turnRate = 0;
    this.runTime = this.acceleration = 0;
    this.vertical = 0;
    this.grounded = true;
    this.airTime = 0;
    this.landing = 0;
    this.motion = 'idle';
  }

  step(command, viewYaw) {
    const { forward, back, steer, run, jump, facing, maxSpeed } = command;
    const straight = Number(forward) - Number(back);
    const magnitude = Math.hypot(straight, steer) || 1;
    const dx = (Math.sin(viewYaw) * straight - Math.cos(viewYaw) * steer) / magnitude;
    const dz = (Math.cos(viewYaw) * straight + Math.sin(viewYaw) * steer) / magnitude;
    const moving = straight !== 0 || steer !== 0;
    this.runTime = moving && run ? this.runTime + STEP : 0;
    const speedLimit = maxSpeed ?? (this.runTime > 0.62 ? GAIT.sprint : run ? GAIT.run : GAIT.walk);
    const difference = facing !== undefined ? angleDelta(this.yaw, facing) : moving ? angleDelta(this.yaw, Math.atan2(dx, dz)) : 0;
    const turn = clamp(difference * 11, -10.5, 10.5);
    this.turnRate += (turn - this.turnRate) * 0.34;
    this.yaw += this.turnRate * STEP;
    const target = moving ? speedLimit * (1 - Math.min(1, Math.abs(difference) / Math.PI) * 0.59) : 0;
    const changeX = dx * target - this.velocityX;
    const changeZ = dz * target - this.velocityZ;
    const change = Math.hypot(changeX, changeZ);
    const response = this.grounded ? target > this.speed ? 9.2 : 13.0 : 2.8;
    const blend = Math.min(1, response * STEP / Math.max(change, 0.0001));
    this.velocityX += changeX * blend;
    this.velocityZ += changeZ * blend;
    if (jump && this.grounded) {
      this.vertical = 5.2;
      this.grounded = false;
      this.airTime = 0;
    }
    this.vertical = Math.max(-18, this.vertical - 15.4 * STEP);
    this.controller.computeColliderMovement(this.collider, {
      x: this.velocityX * STEP, y: this.vertical * STEP, z: this.velocityZ * STEP,
    });
    const p = this.body.translation();
    const move = this.controller.computedMovement();
    const speed = Math.hypot(move.x, move.z) / STEP;
    this.acceleration += ((speed - this.speed) / STEP - this.acceleration) * 0.18;
    this.speed = speed;
    this.body.setNextKinematicTranslation({ x: p.x + move.x, y: p.y + move.y, z: p.z + move.z });
    const grounded = this.controller.computedGrounded();
    if (grounded && this.vertical < 0) {
      if (this.airTime > 0.2) this.landing = 0.16;
      this.airTime = 0;
      this.vertical = -0.3;
    } else {
      this.airTime += STEP;
      if (this.vertical > 0 && move.y < this.vertical * STEP * 0.5) this.vertical = 0;
    }
    this.landing = Math.max(0, this.landing - STEP);
    this.grounded = grounded;
    this.motion = this.airTime > 0.035 ? (this.airTime < 0.19 ? 'jumpStart' : 'jump')
      : this.landing > 0 ? 'land'
        : speed < 0.12 ? 'idle' : speed < 2.25 ? 'walk' : speed < 4.35 ? 'run' : 'sprint';
  }

  seat() {
    this.body.setEnabled(false);
  }

  walkTo(target, yaw) {
    const p = this.body.translation();
    const x = target.x - p.x;
    const z = target.z - p.z;
    const range = Math.hypot(x, z);
    if (range < 0.075 && this.speed < 0.16 && Math.abs(angleDelta(this.yaw, yaw)) < 0.10) return true;
    const heading = Math.atan2(x, z);
    this.step({
      forward: range > 0.048, back: false, steer: 0, run: false, jump: false,
      maxSpeed: Math.min(1.55, range * 4.5), facing: range > 0.38 ? heading : yaw,
    }, heading);
    return false;
  }

  place(feet, yaw) {
    const position = { x: feet.x, y: feet.y + CHARACTER_HEIGHT, z: feet.z };
    this.body.setTranslation(position, true);
    this.body.setNextKinematicTranslation(position);
    this.body.setEnabled(true);
    this.vertical = 0;
    this.yaw = yaw;
    this.grounded = true;
    this.airTime = 0;
    this.landing = 0;
    this.motion = 'idle';
    this.velocityX = this.velocityZ = this.speed = this.turnRate = this.acceleration = this.runTime = 0;
  }
}

export const footY = (p) => p.y - HALF - RADIUS;
