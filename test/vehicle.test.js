import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { CarPhysics, STEP } from '../src/sim/vehicle.js';

await RAPIER.init();

test('four wheels settle on the road, accelerate, steer and brake', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(180, 0.2, 180).setTranslation(0, -0.2, 0));
    const car = new CarPhysics(world, { x: 0, z: 0, yaw: 0 });
    const step = (frames, command = {}) => {
      for (let i = 0; i < frames; i++) {
        car.step(command);
        world.step();
      }
    };
    step(90);
    assert.equal(car.wheels.filter((wheel) => wheel.load > 1000).length, 4);
    assert.ok(Math.abs(car.body.translation().y - 0.5) < 0.15);
    step(150, { forward: true });
    const speed = car.speed;
    assert.ok(speed > 9);
    assert.ok(car.body.translation().z > 11);
    const loads = car.wheels.map((wheel) => wheel.load);
    assert.ok(loads[2] + loads[3] > loads[0] + loads[1]);
    step(30, { steer: 1 });
    assert.ok(car.body.translation().x > 0.5);
    step(90, { handbrake: true });
    assert.ok(car.speed < speed * 0.4);
  } finally {
    world.free();
  }
});

test('a raised patch compresses its own suspension more than the opposite wheel', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.2, 10).setTranslation(0, -0.2, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(0.35, 0.065, 0.42).setTranslation(0.88, 0.065, 1.36));
    const car = new CarPhysics(world, { x: 0, z: 0, yaw: 0 });
    for (let i = 0; i < 90; i++) {
      car.step({ parked: true });
      world.step();
    }
    const [frontLeft, frontRight] = car.wheels;
    assert.ok(frontRight.length + 0.025 < frontLeft.length);
    assert.ok(frontRight.load > frontLeft.load);
  } finally {
    world.free();
  }
});
