import { Vec3 } from 'playcanvas';
import { randomFrom } from '../city/layout.js';

const TAU = Math.PI * 2;
const up = new Vec3(0, 1, 0);
const east = new Vec3(1, 0, 0);
const direction = (angle) => new Vec3(Math.cos(angle), 0, Math.sin(angle));
const vertex = (x, y, z) => new Vec3(x, y, z);
const plus = (a, b, amount = 1) => a.clone().addScaled(b, amount);

class PlantMesh {
  positions = [];
  colors = [];
  indices = [];

  add(point, color) {
    const index = this.positions.length / 3;
    this.positions.push(point.x, point.y, point.z);
    this.colors.push(...color, 255);
    return index;
  }

  tube(points, radii, sides, color) {
    const start = this.positions.length / 3;
    for (let i = 0; i < points.length; i++) {
      const axis = points[Math.min(points.length - 1, i + 1)].clone().sub(points[Math.max(0, i - 1)]).normalize();
      const across = new Vec3().cross(axis, Math.abs(axis.y) < 0.93 ? up : east).normalize();
      const side = new Vec3().cross(axis, across);
      for (let j = 0; j < sides; j++) {
        const angle = TAU * j / sides;
        this.add(plus(plus(points[i], across, Math.cos(angle) * radii[i]), side, Math.sin(angle) * radii[i]), color);
        if (!i) continue;
        const a = start + (i - 1) * sides + j;
        const b = start + (i - 1) * sides + (j + 1) % sides;
        this.indices.push(a, b, a + sides, b, b + sides, a + sides);
      }
    }
  }

  leaf(base, tip, width, angle, color) {
    const middle = base.clone().lerp(base, tip, 0.48);
    const axis = direction(angle + Math.PI / 2);
    const a = this.add(base, color);
    this.add(plus(middle, axis, width), color);
    this.add(plus(middle, up, width * 0.32), color.map((v) => Math.min(255, v + 9)));
    this.add(plus(middle, axis, -width), color);
    this.add(tip, color);
    this.indices.push(a, a + 1, a + 2, a, a + 2, a + 3,
      a + 1, a + 4, a + 2, a + 2, a + 4, a + 3);
  }
}

const bark = [113, 90, 67];
const green = [[70, 107, 60], [82, 128, 68], [112, 143, 73], [67, 111, 73]];

function elm(mesh, rng) {
  mesh.tube([vertex(0, 0, 0), vertex(-0.1, 1.65, 0), vertex(0.04, 3.2, 0.06), vertex(0.24, 4.15, 0.1)],
    [0.255, 0.19, 0.11, 0.02], 7, bark);
  for (let i = 0; i < 11; i++) {
    const angle = i * 2.4;
    const ray = direction(angle);
    const origin = vertex(-0.06, 1.75 + i * 0.155, 0.035);
    const length = 1.3 + rng() * 0.98 - Math.max(0, i - 7) * 0.13;
    const elbow = plus(plus(origin, ray, length * 0.57), up, 0.57);
    const tip = plus(plus(origin, ray, length), up, 1.08 + rng() * 0.55);
    mesh.tube([origin, elbow, tip], [0.095, 0.052, 0.008], 5, bark);
    for (let j = 0; j < 5; j++) {
      const fork = tip.clone().lerp(elbow, tip, 0.22 + j * 0.17);
      const azimuth = angle + (j % 2 === 0 ? 1 : -1) * (0.4 + rng() * 0.76);
      const twigTip = plus(plus(fork, direction(azimuth), 0.38 + rng() * 0.65), up, 0.28 + rng() * 0.31);
      mesh.tube([fork, twigTip], [0.027, 0.004], 4, bark);
      for (let k = 0; k < 11; k++) {
        const theta = azimuth + k * 2.4;
        const base = fork.clone().lerp(fork, twigTip, k / 11);
        const leafTip = plus(plus(base, direction(theta), 0.23 + rng() * 0.5), up, (rng() - 0.25) * 0.49);
        mesh.leaf(base, leafTip, 0.09 + rng() * 0.13, theta, green[(i + j + k) % green.length]);
      }
    }
  }
}

function palm(mesh, rng) {
  const crown = vertex(0.46, 5.85, 0.14);
  mesh.tube([vertex(0, 0, 0), vertex(-0.06, 1.7, -0.025), vertex(0.07, 3.4, 0), crown],
    [0.23, 0.17, 0.143, 0.125], 8, [126, 104, 77]);
  for (let i = 0; i < 10; i++) {
    const angle = i * 2.4 + rng() * 0.21;
    const ray = direction(angle);
    const side = direction(angle + Math.PI / 2);
    const length = 1.8 + rng() * 0.92;
    const lift = i < 4 ? 0.94 : 0.48;
    const path = Array.from({ length: 8 }, (_, k) => {
      const t = k / 7;
      return plus(plus(crown, ray, t * length), up, Math.sin(t * Math.PI) * lift - t * t * (i < 4 ? 0.36 : 0.92));
    });
    mesh.tube(path, path.map((_, j) => 0.05 * (1 - j / 8)), 4, [110, 128, 55]);
    for (let k = 1; k < 19; k++) {
      const t = k / 19;
      const sample = t * 7;
      const p = path[Math.floor(sample)].clone().lerp(path[Math.floor(sample)], path[Math.ceil(sample)], sample % 1);
      const span = Math.sin(t * Math.PI) ** 0.78 * (0.61 + rng() * 0.17);
      for (const sign of [-1, 1]) {
        const end = plus(plus(plus(p, side, sign * span), ray, 0.16 + t * 0.25), up, -span * 0.5);
        mesh.leaf(p, end, 0.057 + rng() * 0.019, angle + sign * 0.96, green[(i + k + 1) % 4]);
      }
    }
  }
}

function cypress(mesh, rng) {
  mesh.tube([vertex(0, 0, 0), vertex(0, 2.1, 0), vertex(0.12, 4.95, 0.04)],
    [0.21, 0.12, 0.02], 7, [94, 76, 60]);
  for (let i = 0; i < 33; i++) {
    const t = i / 34;
    const y = 0.98 + t * 4.45;
    const angle = i * 2.4;
    const ray = direction(angle);
    const base = vertex(t * 0.1, y, 0);
    const span = (Math.sin((t + 0.16) * Math.PI * 0.86) * (1.10 - t * 0.62) + 0.17) * (0.81 + rng() * 0.24);
    const end = plus(plus(base, ray, span), up, 0.33);
    mesh.tube([base, end], [0.046, 0.006], 4, bark);
    for (let j = 0; j < 13; j++) {
      const at = j / 13;
      const start = base.clone().lerp(base, end, 0.18 + at * 0.81);
      const theta = angle + (j % 2 === 0 ? -1 : 1) * (0.3 + rng() * 1.25);
      const tip = plus(plus(start, direction(theta), 0.16 + rng() * 0.55 * (1 - t * 0.64)), up, 0.15 + rng() * 0.39);
      mesh.leaf(start, tip, (0.08 + rng() * 0.07) * (1 - t * 0.35), theta, green[(i + j) % 3 === 0 ? 0 : 3]);
    }
  }
}

function grass(mesh, rng) {
  const shades = [[71, 102, 53], [93, 125, 60], [123, 143, 70], [142, 148, 84]];
  for (let i = 0; i < 14; i++) {
    const angle = i * 2.4;
    const across = direction(angle + Math.PI / 2);
    const ray = direction(angle);
    const base = plus(vertex(0, 0, 0), ray, rng() * 0.29);
    const height = 0.27 + rng() * 0.39;
    const bend = 0.12 + rng() * 0.36;
    const width = 0.023 + rng() * 0.022;
    const start = mesh.positions.length / 3;
    for (let j = 0; j < 4; j++) {
      const t = j / 4;
      const p = plus(plus(base, up, t * height), ray, bend * t * t);
      const shade = shades[(i + (j > 1 ? 1 : 0)) % shades.length];
      mesh.add(plus(p, across, width * (1 - t)), shade);
      mesh.add(plus(p, across, -width * (1 - t)), shade);
      if (j) {
        const n = start + j * 2;
        mesh.indices.push(n - 2, n, n - 1, n, n + 1, n - 1);
      }
    }
    mesh.add(plus(plus(base, up, height), ray, bend), shades[i % shades.length]);
    mesh.indices.push(start + 6, start + 8, start + 7);
  }
}

export function plantGeometry(species) {
  const generators = { elm, cypress, palm, grass };
  const seeds = { elm: 31771, cypress: 28701, palm: 13933, grass: 23003 };
  const mesh = new PlantMesh();
  generators[species](mesh, randomFrom(seeds[species]));
  return mesh;
}
