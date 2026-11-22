import RAPIER from '@dimforge/rapier3d-compat';
import { clamp, dot, rotate, yawRotation } from './math.js';

export const STEP = 1 / 60;
export const WHEEL_RADIUS = 0.34;
const MASS = 1260;
const REST = 0.34;
const TRAVEL = 0.23;
const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };
const ZERO = { x: 0, y: 0, z: 0 };
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

export class CarPhysics {
  constructor(world, spawn) {
    this.world = world;
    this.spawn = spawn;
    this.steer = 0;
    this.wheels = [1.36, -1.28].flatMap((z, axle) => [-0.88, 0.88].map((x) => ({
      mount: { x, y: 0.08, z },
      axle,
      length: REST,
      steer: 0,
      spin: 0,
      load: 0,
    })));
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(spawn.x, 0.58, spawn.z)
      .setRotation(yawRotation(spawn.yaw))
      .setCanSleep(false)
      .setCcdEnabled(true)
      .setAngularDamping(0.32)
      .setAdditionalMassProperties(MASS, { x: 0, y: -0.19, z: 0.05 },
        { x: 2180, y: 2420, z: 600 }, IDENTITY));
    world.createCollider(RAPIER.ColliderDesc.roundCuboid(0.91, 0.29, 1.99, 0.11)
      .setTranslation(0, 0.23, 0).setDensity(0).setFriction(0.45), this.body);
    world.createCollider(RAPIER.ColliderDesc.roundCuboid(0.69, 0.18, 0.82, 0.09)
      .setTranslation(0, 0.70, -0.27).setDensity(0).setFriction(0.5), this.body);
    this.ray = new RAPIER.Ray(ZERO, { x: 0, y: -1, z: 0 });
  }

  get speed() {
    const { x, z } = this.body.linvel();
    return Math.hypot(x, z);
  }

  get yaw() {
    const forward = rotate({ x: 0, y: 0, z: 1 }, this.body.rotation());
    return Math.atan2(forward.x, forward.z);
  }

  reset(x = this.spawn.x, y = 0.65, z = this.spawn.z, yaw = this.spawn.yaw) {
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation(yawRotation(yaw), true);
    this.body.setLinvel(ZERO, true);
    this.body.setAngvel(ZERO, true);
    this.steer = 0;
  }

  step({ forward = false, back = false, steer = 0, handbrake = false, parked = false }) {
    const body = this.body;
    const p = body.translation();
    const q = body.rotation();
    const v = body.linvel();
    const speed = Math.hypot(v.x, v.z);
    const chassisForward = rotate({ x: 0, y: 0, z: 1 }, q);
    const longitudinalSpeed = dot(v, chassisForward);
    const direction = Number(forward) - Number(back);
    const serviceBrake = direction * longitudinalSpeed < -0.65;
    const maxSteer = 0.52 / (1 + speed * 0.048);
    this.steer += clamp(steer * maxSteer - this.steer, -STEP * 2.75, STEP * 2.75);
    const up = rotate({ x: 0, y: 1, z: 0 }, q);
    const engine = serviceBrake ? 0 : direction * (direction < 0
      ? 4200 * clamp(1 - speed / 11, 0, 1) : 8550 * clamp(1 - speed / 54, 0, 1));
    const drag = 0.48 * speed;
    body.applyImpulse({ x: -v.x * drag * STEP, y: 0, z: -v.z * drag * STEP }, false);

    for (const wheel of this.wheels) {
      const mount = rotate(wheel.mount, q);
      this.ray.origin = { x: p.x + mount.x, y: p.y + mount.y, z: p.z + mount.z };
      this.ray.dir = { x: -up.x, y: -up.y, z: -up.z };
      wheel.hit = this.world.castRayAndGetNormal(this.ray, REST + TRAVEL + WHEEL_RADIUS, true,
        RAPIER.QueryFilterFlags.ONLY_FIXED, undefined, undefined, body);
      wheel.steer = wheel.axle === 0 ? this.steer : 0;
      wheel.length = wheel.hit ? clamp(wheel.hit.timeOfImpact - WHEEL_RADIUS, 0.09, REST + TRAVEL) : REST + TRAVEL;
      wheel.load = 0;
      if (wheel.hit) wheel.point = this.ray.pointAt(wheel.hit.timeOfImpact);
    }

    for (let i = 0; i < this.wheels.length; i++) {
      const wheel = this.wheels[i];
      if (!wheel.hit) continue;
      const sibling = this.wheels[i ^ 1];
      const { normal } = wheel.hit;
      const point = wheel.point;
      const alignment = Math.max(0.25, dot(up, normal));
      const pointVelocity = body.velocityAtPoint(point);
      const damping = dot(pointVelocity, normal) * 4300;
      const roll = sibling.hit ? 5200 * (sibling.length - wheel.length) : 0;
      wheel.load = clamp((35300 * (REST - wheel.length) + roll) / alignment - damping, 0, 14500);
      const heading = rotate({ x: Math.sin(wheel.steer), y: 0, z: Math.cos(wheel.steer) }, q);
      const right = cross(normal, heading);
      const tangent = Math.max(0.1, Math.hypot(right.x, right.y, right.z));
      right.x /= tangent;
      right.y /= tangent;
      right.z /= tangent;
      const along = cross(right, normal);
      const rolling = dot(pointVelocity, along);
      const sliding = dot(pointVelocity, right);
      const locked = handbrake && wheel.axle === 1;
      const braking = serviceBrake || parked || locked;
      const brakingForce = serviceBrake ? (wheel.axle === 0 ? 5100 : 3400) : 6500;
      const drive = wheel.axle === 1 ? engine / 2 : 0;
      const friction = locked ? 0.67 : 1.14;
      let lateral = -sliding * (locked ? 990 : 2950);
      let thrust = braking ? clamp(-rolling * 9400, -brakingForce, brakingForce)
        : drive - clamp(rolling * 115, -240, 240);
      const demand = Math.hypot(lateral, thrust);
      const grip = Math.min(1, wheel.load * friction / Math.max(1, demand));
      lateral *= grip;
      thrust *= grip;
      body.applyImpulseAtPoint({
        x: (normal.x * wheel.load + along.x * thrust + right.x * lateral) * STEP,
        y: (normal.y * wheel.load + along.y * thrust + right.y * lateral) * STEP,
        z: (normal.z * wheel.load + along.z * thrust + right.z * lateral) * STEP,
      }, point, true);
      if (!locked) wheel.spin = (wheel.spin + rolling / WHEEL_RADIUS * STEP) % (Math.PI * 2);
    }
  }
}
