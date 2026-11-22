import { plantVegetation } from './vegetation.js';

export const CHUNK_SIZE = 64;
export const ROAD_WIDTH = 14;
export const CITY_MIN = -3;
export const CITY_MAX = 2;
export const WORLD_EDGE = (CITY_MAX + 1) * CHUNK_SIZE + ROAD_WIDTH / 2 + 4;
export const CURB = 0.16;
export const START = {
  player: { x: -7.65, z: 17.9 },
  car: { x: -4.75, z: 16.7, yaw: Math.PI },
};

export function randomFrom(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n ^= n + Math.imul(n ^ (n >>> 7), 61 | n);
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
  };
}

export function districtAt(x, z) {
  if (x < -67) return 'West Harbor';
  if (z < -67) return 'Northpoint';
  if (x > 67) return 'East Market';
  if (z > 67) return 'Southbank';
  return 'Harbor District';
}

export function buildChunk(cx, cz) {
  const x = cx * CHUNK_SIZE;
  const z = cz * CHUNK_SIZE;
  const half = CHUNK_SIZE / 2;
  const road = ROAD_WIDTH / 2;
  const lot = CHUNK_SIZE - ROAD_WIDTH;
  const random = randomFrom((cx * 73856093) ^ (cz * 19349663));
  const boxes = {};
  const buildings = [];
  const props = [];
  const trees = [];
  const box = (key, px, py, pz, sx, sy, sz) => {
    (boxes[key] ??= []).push(px, py, pz, sx, sy, sz);
  };

  box('road', x, -0.048, z + half, ROAD_WIDTH, 0.08, CHUNK_SIZE);
  box('road', x + (half + road / 2), -0.048, z, CHUNK_SIZE - road, 0.08, ROAD_WIDTH);
  if (cx === CITY_MAX) box('road', x + CHUNK_SIZE, -0.048, z + half, ROAD_WIDTH, 0.08, CHUNK_SIZE);
  if (cz === CITY_MAX) box('road', x + half, -0.048, z + CHUNK_SIZE, CHUNK_SIZE, 0.08, ROAD_WIDTH);
  box('sidewalk', x + half, CURB / 2 - 0.01, z + half, lot, CURB + 0.02, lot);
  box('paving', x + half, CURB + 0.01, z + half, lot - 6.4, 0.025, lot - 6.4);
  for (const offset of [13, 22, 31, 40, 49]) {
    for (const lateral of [-0.11, 0.11]) {
      box('gold', x + lateral, 0.008, z + offset, 0.075, 0.013, 4.7);
      box('gold', x + offset, 0.008, z + lateral, 4.7, 0.013, 0.075);
    }
  }
  for (const offset of [-5.5, 5.5]) {
    box('paint', x + offset, 0.007, z + half, 0.095, 0.01, 43);
    box('paint', x + half, 0.007, z + offset, 43, 0.01, 0.095);
  }
  for (let i = -4; i <= 4; i++) {
    for (const edge of [-8.2, 8.2]) {
      box('paint', x + i * 1.18, 0.009, z + edge, 0.5, 0.012, 1.95);
      box('paint', x + edge, 0.009, z + i * 1.18, 1.95, 0.012, 0.5);
    }
  }

  const park = (cx === -1 && cz === -1) || (cx === 1 && cz === 0) || (cx === -3 && cz === 1);
  if (park) {
    box('grass', x + half, CURB + 0.035, z + half, lot - 8, 0.07, lot - 8);
    box('sidewalk', x + half, CURB + 0.08, z + half, 2.7, 0.035, lot - 8);
    box('sidewalk', x + half, CURB + 0.08, z + half, lot - 8, 0.035, 2.7);
    for (const dx of [17, 46]) {
      for (const dz of [17, 45]) trees.push([x + dx, z + dz, 1.25 + random() * 0.3]);
    }
    props.push({ kind: 'bench', x: x + 28, z: z + 24, yaw: Math.PI / 2 });
  } else {
    for (const dx of [19, 45]) {
      for (const dz of [19, 45]) {
        const width = 14 + random() * 6;
        const depth = 14 + random() * 6;
        let height = 7 + random() * (cz < 0 ? 29 : 16);
        if (cz <= -2 && Math.abs(cx) < 2) height += random() * 18;
        const style = Math.floor(random() * 5);
        const model = random() < 0.36 ? (style % 2 === 0 ? 'tower' : 'store') : null;
        buildings.push({ x: x + dx, z: z + dz, width, depth, height, style, model });
      }
    }
  }

  const palm = cx === -1 && cz === 0 || random() > 0.58;
  for (const dz of [12, 36, 53]) {
    trees.push([x + (cx === -1 ? 55 : 9.4), z + dz, palm ? -1 : 0.82 + random() * 0.3]);
  }
  props.push({ kind: 'lamp', x: x + 8.8, z: z + 10, yaw: Math.PI });
  props.push({ kind: 'lamp', x: x + 54.8, z: z + 54, yaw: 0 });
  if ((cx + cz) % 2 === 0) props.push({ kind: 'signal', x: x + 8.5, z: z + 8.5, yaw: Math.PI });

  return { cx, cz, boxes, buildings, props, vegetation: plantVegetation(trees, x, z, park, random, CURB) };
}

