import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { FALCON_ASSET, paintColor } from '../src/render/vehicle-visual.js';
import { WHEEL_RADIUS } from '../src/sim/vehicle.js';

async function glb(file) {
  const binary = await readFile(new URL(`../public/assets/${file}.glb`, import.meta.url));
  return JSON.parse(binary.toString('utf8', 20, 20 + binary.readUInt32LE(12)));
}

test('Falcon LODs share working wheel and lamp slots and cut distant geometry', async () => {
  const [near, far] = await Promise.all(FALCON_ASSET.levels.map(({ file }) => glb(file)));
  for (const asset of [near, far]) {
    const nodes = new Set(asset.nodes.map(({ name }) => name));
    assert.ok(FALCON_ASSET.wheels.every((name) => nodes.has(name)));
    const door = asset.nodes.find(({ name }) => name === 'Driver_Door');
    assert.ok(door?.mesh !== undefined && door.translation[0] > 0.7 && door.translation[2] > 0.4);
    const slots = new Set(asset.materials.map(({ name }) => name));
    assert.ok(FALCON_ASSET.paint.every((name) => slots.has(name)));
    assert.ok(slots.has(FALCON_ASSET.headlight) && slots.has(FALCON_ASSET.taillight));
    assert.ok(asset.meshes.flatMap(({ primitives }) => primitives).length <= 30);
    for (const name of FALCON_ASSET.wheels) {
      const wheel = asset.nodes.find((node) => node.name === name);
      const rubber = asset.meshes[wheel.mesh].primitives.find(({ material }) => asset.materials[material].name === 'Rubber');
      const { min, max } = asset.accessors[rubber.attributes.POSITION];
      assert.ok(Math.abs(Math.max(max[1], -min[1], max[2], -min[2]) - WHEEL_RADIUS) < 0.008);
    }
    const steering = asset.nodes.find((node) => node.name === FALCON_ASSET.steeringWheel);
    const ring = asset.meshes[steering.mesh].primitives.find(({ material }) => asset.materials[material].name === 'Trim');
    const { min, max } = asset.accessors[ring.attributes.POSITION];
    assert.ok(max[2] - min[2] < (max[0] - min[0]) * 0.25);
  }
  const triangles = (asset) => asset.meshes.flatMap(({ primitives }) => primitives)
    .reduce((sum, { indices }) => sum + asset.accessors[indices].count / 3, 0);
  assert.ok(triangles(near) < 55000);
  assert.ok(triangles(far) < triangles(near) * 0.42);
});

test('paint accepts a hex color and falls back for invalid input', () => {
  assert.equal(paintColor('cd725d'), '#cd725d');
  assert.equal(paintColor('#446688'), '#446688');
  assert.equal(paintColor('invalid'), FALCON_ASSET.defaultPaint);
});
