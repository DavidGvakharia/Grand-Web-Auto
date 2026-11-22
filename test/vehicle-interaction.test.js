import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { CharacterPhysics } from '../src/sim/character.js';
import { CarPhysics, STEP } from '../src/sim/vehicle.js';
import { VehicleInteraction } from '../src/sim/vehicle-interaction.js';

await RAPIER.init();

function scenario(check, playerX = 2.48) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  try {
    world.timestep = STEP;
    world.createCollider(RAPIER.ColliderDesc.cuboid(30, 0.2, 30).setTranslation(0, -0.2, 0));
    const player = new CharacterPhysics(world, { x: playerX, z: -0.7 });
    const car = new CarPhysics(world, { x: 0, z: 0, yaw: 0 });
    const interaction = new VehicleInteraction(world, player, car);
    const tick = () => {
      if (interaction.active) interaction.step();
      else if (!interaction.seated) player.step({ forward: false, back: false, steer: 0 }, 0);
      car.step({ parked: true });
      world.step();
    };
    for (let i = 0; i < 45; i++) tick();
    check({ world, car, player, interaction, tick });
  } finally {
    world.free();
  }
}

test('driver approaches, passes through an open door and exits after it closes', () => scenario(({ interaction, car, player, tick }) => {
  assert.equal(interaction.request(), '');
  assert.equal(interaction.mode, 'approach');
  const phases = new Set();
  let open = false;
  for (let i = 0; i < 300 && interaction.active; i++) {
    phases.add(interaction.mode);
    tick();
    if (interaction.angle < -0.95) open = true;
  }
  assert.deepEqual([...phases], ['approach', 'enter']);
  assert.equal(open, true);
  assert.equal(interaction.seated, true);
  assert.equal(player.body.isEnabled(), false);
  assert.equal(interaction.angle, 0);
  assert.ok(interaction.frame(car.body.translation(), car.body.rotation()).position.x < 0.6);
  assert.equal(interaction.request(), '');
  assert.equal(interaction.mode, 'exit');
  for (let i = 0; i < 150 && interaction.active; i++) tick();
  assert.equal(interaction.mode, 'onFoot');
  assert.equal(player.body.isEnabled(), true);
  assert.equal(interaction.angle, 0);
  assert.ok(player.body.translation().x > 1.45);
}));

test('driver interaction rejects moving cars and an obstructed door swing', () => scenario(({ interaction, car, world }) => {
  car.body.setLinvel({ x: 0.9, y: 0, z: 0 }, true);
  assert.match(interaction.request(), /Stop the car/);
  car.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.12, 0.48, 0.15).setTranslation(1.40, 0.63, 0.26));
  world.step();
  assert.match(interaction.request(), /blocked/);
  assert.equal(interaction.mode, 'onFoot');
}));

test('the passenger side does not offer boarding', () => scenario(({ interaction }) => {
  assert.equal(interaction.request(), '');
  assert.equal(interaction.mode, 'onFoot');
}, -1.9));

test('a new obstacle interrupts opening and keeps the player outside', () => scenario(({ interaction, player, world, tick }) => {
  interaction.request();
  for (let i = 0; i < 180 && interaction.mode === 'approach'; i++) tick();
  assert.equal(interaction.mode, 'enter');
  world.createCollider(RAPIER.ColliderDesc.cuboid(0.09, 0.45, 0.12).setTranslation(1.40, 0.63, 0.26));
  world.step();
  for (let i = 0; i < 10 && interaction.active; i++) tick();
  assert.equal(interaction.mode, 'onFoot');
  assert.equal(player.body.isEnabled(), true);
  assert.equal(interaction.angle, 0);
}));
