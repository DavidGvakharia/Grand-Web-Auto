import RAPIER from '@dimforge/rapier3d-compat';
import { Vec3 } from 'playcanvas';
import { angleDelta, clamp, rotate } from '../sim/math.js';

const MODES = ['Chase', 'Wide chase', 'Hood'];

export class FollowCamera {
  constructor(scene, physics) {
    this.camera = scene.camera;
    this.sky = scene.sky;
    this.world = physics;
    this.yaw = Math.PI - 0.03;
    this.orbit = 0;
    this.pitch = 0;
    this.index = 0;
    this.position = new Vec3();
    this.target = new Vec3();
    this.aim = new Vec3();
    this.anchor = new Vec3();
    this.wanted = new Vec3();
    this.offset = new Vec3();
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.snap = true;
  }

  get name() {
    return MODES[this.index];
  }

  cycle() {
    this.index = (this.index + 1) % MODES.length;
    this.snap = true;
  }

  followVehicle(yaw) {
    this.yaw = yaw;
    this.orbit = 0;
    this.pitch = 0;
    this.snap = true;
  }

  look({ x, y }, driving) {
    if (driving) this.orbit = clamp(this.orbit - x * 0.005, -2.4, 2.4);
    else this.yaw -= x * 0.005;
    this.pitch = clamp(this.pitch + y * 0.0036, -0.26, 0.52);
  }

  update(dt, position, car) {
    const rate = this.snap ? 1 : 1 - Math.exp(-dt * 11.5);
    if (car) {
      this.yaw += angleDelta(this.yaw, car.yaw + this.orbit) * (this.snap ? 1 : 1 - Math.exp(-dt * 7));
    }
    const fx = Math.sin(this.yaw);
    const fz = Math.cos(this.yaw);
    const speed = car?.speed ?? 0;
    if (car && this.index === 2) {
      const hood = rotate({ x: 0, y: 1.02, z: 0.94 }, car.body.rotation());
      this.wanted.set(position.x + hood.x, position.y + hood.y, position.z + hood.z);
      this.aim.set(this.wanted.x + fx * 13, this.wanted.y + 0.12 - this.pitch * 10, this.wanted.z + fz * 13);
      this.camera.camera.fov = 63 + Math.min(8, speed * 0.24);
    } else {
      const wide = car && this.index === 1;
      const distance = car ? (wide ? 12.6 : 7.8) : 6.75;
      const shoulder = car ? 0 : 0.85;
      const height = (car ? wide ? 6.7 : 3.6 : 3.45) + this.pitch * distance;
      const lookHeight = car ? 1.02 : 1.29;
      this.anchor.set(position.x - fz * shoulder, position.y + lookHeight, position.z + fx * shoulder);
      this.wanted.set(this.anchor.x - fx * distance, position.y + height, this.anchor.z - fz * distance);
      this.offset.sub2(this.wanted, this.anchor);
      const length = this.offset.length();
      this.offset.mulScalar(1 / length);
      this.ray.origin = this.anchor;
      this.ray.dir = this.offset;
      const hit = this.world.castRay(this.ray, length, false, RAPIER.QueryFilterFlags.ONLY_FIXED);
      if (hit) this.wanted.copy(this.anchor).add(this.offset.mulScalar(Math.max(0.55, hit.timeOfImpact - 0.27)));
      const ahead = car ? 1.35 + Math.min(3, speed * 0.095) : 1.2;
      this.aim.set(this.anchor.x + fx * ahead, this.anchor.y - this.pitch * 0.72, this.anchor.z + fz * ahead);
      this.camera.camera.fov = (car ? 60 : 61) + Math.min(9, speed * 0.28);
      if (hit && this.position.distance(this.anchor) > hit.timeOfImpact) this.position.copy(this.wanted);
    }
    this.position.lerp(this.position, this.wanted, rate);
    this.target.lerp(this.target, this.aim, rate);
    this.camera.setPosition(this.position);
    this.camera.lookAt(this.target);
    this.sky.setPosition(this.position);
    this.snap = false;
  }
}
