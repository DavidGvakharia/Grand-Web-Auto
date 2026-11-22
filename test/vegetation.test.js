import assert from 'node:assert/strict';
import test from 'node:test';
import { buildChunk, CHUNK_SIZE, ROAD_WIDTH } from '../src/city/layout.js';
import { vegetationLod } from '../src/city/vegetation.js';

test('park grass stays off sidewalks and paths, with deterministic plant variation', () => {
  const block = buildChunk(-1, -1);
  assert.deepEqual(block.vegetation, buildChunk(-1, -1).vegetation);
  assert.ok(block.vegetation.grass.length >= 100);
  for (const { x, z } of block.vegetation.grass) {
    assert.ok(x > -CHUNK_SIZE + ROAD_WIDTH / 2 && x < -ROAD_WIDTH / 2);
    assert.ok(z > -CHUNK_SIZE + ROAD_WIDTH / 2 && z < -ROAD_WIDTH / 2);
    assert.ok(Math.abs(x + 32) > 1.8 && Math.abs(z + 32) > 1.8);
  }
  const species = new Set([[-1, -1], [-1, 0], [0, 0], [0, -1], [1, 0]]
    .flatMap(([x, z]) => buildChunk(x, z).vegetation.trees.map((tree) => tree.species)));
  assert.deepEqual([...species].sort(), ['cypress', 'elm', 'palm']);
});

test('vegetation LOD uses hysteresis around each cutoff', () => {
  assert.equal(vegetationLod(10, false, false).trees, true);
  assert.equal(vegetationLod(100, true, true).trees, false);
  assert.equal(vegetationLod(65, true, true).trees, true);
  assert.equal(vegetationLod(65, false, false).trees, false);
  assert.equal(vegetationLod(65, true, true).grass, true);
  assert.equal(vegetationLod(65, false, false).grass, false);
});
