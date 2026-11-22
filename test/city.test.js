import assert from 'node:assert/strict';
import test from 'node:test';
import { buildChunk, CHUNK_SIZE, ROAD_WIDTH, START } from '../src/city/layout.js';

test('city batches are deterministic and contain solid shop lots clear of the road', () => {
  const chunk = buildChunk(0, 0);
  assert.deepEqual(chunk, buildChunk(0, 0));
  assert.ok(chunk.buildings.length > 0);
  for (const { x, z, width, depth } of chunk.buildings) {
    assert.ok(x - width / 2 > ROAD_WIDTH / 2);
    assert.ok(x + width / 2 < CHUNK_SIZE - ROAD_WIDTH / 2);
    assert.ok(z - depth / 2 > ROAD_WIDTH / 2);
    assert.ok(z + depth / 2 < CHUNK_SIZE - ROAD_WIDTH / 2);
  }
});

test('the starter is within interaction distance and faces a clear road', () => {
  assert.ok(Math.hypot(START.player.x - START.car.x, START.player.z - START.car.z) < 3.4);
  assert.ok(Math.abs(START.car.x) < ROAD_WIDTH / 2 - 0.9);
});
