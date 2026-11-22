import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { CharacterPhysics, GAIT } from '../src/sim/character.js';
import { STEP } from '../src/sim/vehicle.js';

await RAPIER.init();

test('character accelerates, reaches all three gaits, and brakes progressively', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.2, 30).setTranslation(0, -0.2, 0));
    const player = new CharacterPhysics(world, { x: 0, z: 0 });
    const step = (count, options) => {
      for (let i = 0; i < count; i++) {
        player.step({ forward: false, back: false, steer: 0, run: false, jump: false, ...options }, Math.PI);
        world.step();
      }
    };
    step(25);
    step(1, { forward: true });
    assert.ok(player.speed > 0 && player.speed < GAIT.walk * 0.4);
    step(30, { forward: true });
    assert.equal(player.motion, 'walk');
    step(27, { forward: true, run: true });
    assert.equal(player.motion, 'run');
    step(55, { forward: true, run: true });
    assert.equal(player.motion, 'sprint');
    assert.ok(player.speed > GAIT.run);
    const speed = player.speed;
    step(1);
    assert.ok(Math.abs(player.velocityZ) > 0 && Math.abs(player.velocityZ) < GAIT.sprint);
    step(5);
    assert.ok(player.speed > 0 && player.speed < speed);
    step(50);
    assert.equal(player.motion, 'idle');
    assert.ok(player.speed < 0.05);
  } finally {
    world.free();
  }
});

test('walking at normal pace climbs a curb after decelerating into it', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(10, 0.2, 10).setTranslation(0, -0.2, 0));
    world.createCollider(RAPIER.ColliderDesc.cuboid(2, 0.08, 4).setTranslation(-2.7, 0.08, 0));
    const player = new CharacterPhysics(world, { x: 0, z: 0 });
    for (let i = 0; i < 145; i++) {
      player.step({ forward: false, back: false, steer: i > 35 ? -1 : 0, run: false, jump: false }, Math.PI);
      world.step();
    }
    const position = player.body.translation();
    assert.ok(position.x < -1.6, JSON.stringify(position));
    assert.ok(position.y > 1.02, JSON.stringify(position));
  } finally {
    world.free();
  }
});
