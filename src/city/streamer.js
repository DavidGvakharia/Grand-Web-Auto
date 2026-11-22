import RAPIER from '@dimforge/rapier3d-compat';
import { Entity } from 'playcanvas';
import { buildChunk, CHUNK_SIZE, CITY_MAX, CITY_MIN, CURB, ROAD_WIDTH, WORLD_EDGE } from './layout.js';
import { clamp } from '../sim/math.js';
import { Vegetation } from '../render/vegetation.js';

const keyAt = (x, z) => `${x},${z}`;
const radians = 180 / Math.PI;
const distance = (ax, az, bx, bz) => Math.max(Math.abs(ax - bx), Math.abs(az - bz));
const BLOCK_HALF = CHUNK_SIZE / 2;
const RENDER_RADIUS = 2;
const PHYSICS_RADIUS = 1;

export class CityStreamer {
  constructor(scene, world, models, x, z) {
    this.scene = scene;
    this.world = world;
    this.models = models;
    this.vegetation = new Vegetation(scene.shapes);
    this.vegetationTick = 0;
    this.chunks = new Map();
    this.ready = [];
    this.pending = new Set();
    this.worker = null;
    try {
      this.worker = new Worker(new URL('./layout.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => this.ready.push(data);
      this.worker.onerror = () => {
        this.worker.terminate();
        this.worker = null;
        this.pending.clear();
        this.centerX = undefined;
      };
    } catch {
      this.worker = null;
    }
    this.collider(0, -0.21, 0, WORLD_EDGE * 2, 0.42, WORLD_EDGE * 2);
    for (const edge of [-WORLD_EDGE, WORLD_EDGE]) {
      this.collider(edge, 1.2, 0, 0.75, 2.4, WORLD_EDGE * 2 + 2);
      this.collider(0, 1.2, edge, WORLD_EDGE * 2 + 2, 2.4, 0.75);
    }
    const { app, shapes } = scene;
    shapes.shape(app.root, 'Bay', 'box', -405, -0.24, 0, 440, 0.17, 810, 'water', false);
    shapes.shape(app.root, 'Ground', 'box', 53, -0.15, 0, 520, 0.24, 620, 'dirt', false);
    for (const edge of [-WORLD_EDGE, WORLD_EDGE]) {
      shapes.shape(app.root, 'Boundary wall', 'box', edge, 0.46, 0, 0.75, 0.92, WORLD_EDGE * 2, 'seawall');
      shapes.shape(app.root, 'Boundary wall', 'box', 0, 0.46, edge, WORLD_EDGE * 2, 0.92, 0.75, 'seawall');
    }
    this.update(x, z);
  }

  collider(x, y, z, sx, sy, sz) {
    return this.world.createCollider(RAPIER.ColliderDesc.cuboid(sx / 2, sy / 2, sz / 2)
      .setTranslation(x, y, z).setFriction(0.77));
  }

  activatePhysics(chunk) {
    const x = chunk.data.cx * CHUNK_SIZE;
    const z = chunk.data.cz * CHUNK_SIZE;
    const lot = CHUNK_SIZE - ROAD_WIDTH;
    chunk.colliders.push(this.collider(x + BLOCK_HALF, CURB / 2, z + BLOCK_HALF, lot, CURB, lot));
    for (const b of chunk.data.buildings) {
      chunk.colliders.push(this.collider(b.x, CURB + b.height / 2, b.z, b.width, b.height, b.depth));
    }
    for (const tree of chunk.data.vegetation.trees) {
      const width = tree.species === 'palm' ? 0.38 : 0.49;
      chunk.colliders.push(this.collider(tree.x, 1, tree.z, width, 2, width));
    }
  }

  setChunk(data, near) {
    const id = keyAt(data.cx, data.cz);
    if (this.chunks.has(id)) return;
    const root = new Entity(`City block ${id}`);
    this.scene.app.root.addChild(root);
    const bounds = { x: data.cx * CHUNK_SIZE, z: data.cz * CHUNK_SIZE };
    const chunk = { data, root, bounds, colliders: [], buffers: [], nearBuffers: [], detail: null };
    this.chunks.set(id, chunk);
    for (const [material, values] of Object.entries(data.boxes)) {
      this.boxBatch(root, chunk.buffers, bounds, material, values);
    }
    const far = new Entity('Distant buildings');
    root.addChild(far);
    chunk.far = far;
    const silhouettes = {};
    for (const b of data.buildings) {
      (silhouettes[`stone${b.style}`] ??= []).push(b.x, b.height / 2 + CURB, b.z, b.width, b.height, b.depth);
      (silhouettes.roof ??= []).push(b.x, b.height + CURB + 0.17, b.z, b.width + 0.32, 0.34, b.depth + 0.32);
    }
    for (const [material, values] of Object.entries(silhouettes)) this.boxBatch(far, chunk.buffers, bounds, material, values);
    chunk.plants = this.vegetation.add(chunk);
    this.setDetail(chunk, near);
    if (near) this.activatePhysics(chunk);
  }

  boxBatch(parent, buffers, bounds, material, values, shadow = false) {
    const { shapes } = this.scene;
    buffers.push(shapes.batch(parent, material, bounds, shapes.box, shapes.material(material), values, shadow));
  }

  setDetail(chunk, active) {
    if (chunk.detail) chunk.detail.enabled = active;
    chunk.far.enabled = !active;
    if (chunk.detail || !active) return;
    const root = new Entity('Street detail');
    chunk.root.addChild(root);
    chunk.detail = root;
    const boxes = {};
    const assets = {};
    const box = (key, ...values) => (boxes[key] ??= []).push(...values);
    const model = (key, ...values) => (assets[key] ??= []).push(...values);
    for (const b of chunk.data.buildings) {
      const { x, z, width: w, depth: d, height: h, style } = b;
      const fitted = this.models[b.model];
      if (fitted) {
        const [sx, sy, sz] = fitted.size;
        model(b.model, x, CURB, z, w / sx, h / sy, d / sz, 0, 0, 0);
        continue;
      }
      box(`stone${style}`, x, h / 2 + CURB, z, w, h, d);
      box('roof', x, h + CURB + 0.14, z, w + 0.47, 0.29, d + 0.47);
      box('steel', x + w * 0.15, h + CURB + 0.66, z - d * 0.19, w * 0.22, 0.95, d * 0.25);
      box('trim', x, 3.35, z, w + 0.14, 0.24, d + 0.14);
      const glass = style === 0 || style === 3 ? 'glassWarm' : 'glass';
      for (let y = 4.8; y < h - 0.55; y += 2.72) {
        for (const dx of [-0.34, -0.17, 0, 0.17, 0.34]) {
          box(glass, x + w * dx, y, z - d / 2 - 0.025, w * 0.104, 1.27, 0.06);
          box(glass, x + w * dx, y, z + d / 2 + 0.025, w * 0.104, 1.27, 0.06);
        }
        for (const dz of [-0.31, -0.1, 0.1, 0.31]) {
          box(glass, x - w / 2 - 0.025, y, z + d * dz, 0.06, 1.27, d * 0.13);
          box(glass, x + w / 2 + 0.025, y, z + d * dz, 0.06, 1.27, d * 0.13);
        }
      }
      box('glass', x, 1.65, z - d / 2 - 0.035, w * 0.72, 2.25, 0.11);
      box('glass', x - w / 2 - 0.034, 1.65, z, 0.11, 2.25, d * 0.72);
      if (this.models.awning && style % 2 === 0) {
        model('awning', x, 2.4, z - d / 2 + 0.4, 13, 2.7, 4.3, 0, 180, 0);
      }
    }
    for (const { x, z, yaw, kind } of chunk.data.props) {
      const fitted = this.models[kind];
      if (fitted) {
        const scale = kind === 'lamp' ? 9.4 : 9.1;
        model(kind, x, CURB, z, scale, scale, scale, 0, yaw * radians, 0);
      } else if (kind === 'bench') {
        box('steel', x, 0.36, z - 0.72, 0.46, 0.4, 0.14);
        box('steel', x, 0.36, z + 0.72, 0.46, 0.4, 0.14);
        box('bark', x, 0.58, z, 0.63, 0.12, 1.8);
        box('bark', x + 0.34, 0.85, z, 0.12, 0.48, 1.8);
      } else {
        box('steel', x, 2.5, z, 0.105, 5, 0.105);
        box('steel', x, 4.94, z + 0.6, 0.11, 0.12, 1.34);
        box('light', x, 4.91, z + 1.12, 0.38, 0.09, 0.52);
      }
    }
    const buffers = chunk.nearBuffers;
    const { shapes } = this.scene;
    for (const [material, values] of Object.entries(boxes)) {
      this.boxBatch(root, buffers, chunk.bounds, material, values,
        material.startsWith('stone') || material === 'roof' || material === 'bark');
    }
    for (const [name, values] of Object.entries(assets)) {
      const { mesh, material } = this.models[name];
      buffers.push(shapes.batch(root, name, chunk.bounds, mesh, material, values, name !== 'awning', 9));
    }
  }

  update(x, z) {
    const cx = clamp(Math.floor(x / CHUNK_SIZE), CITY_MIN, CITY_MAX);
    const cz = clamp(Math.floor(z / CHUNK_SIZE), CITY_MIN, CITY_MAX);
    if (this.centerX !== cx || this.centerZ !== cz) {
      this.centerX = cx;
      this.centerZ = cz;
      for (const [id, chunk] of this.chunks) {
        const d = distance(cx, cz, chunk.data.cx, chunk.data.cz);
        if (d > RENDER_RADIUS + 1) {
          chunk.root.destroy();
          for (const buffer of [...chunk.buffers, ...chunk.nearBuffers]) buffer?.destroy();
          for (const collider of chunk.colliders) this.world.removeCollider(collider, false);
          this.chunks.delete(id);
        } else {
          chunk.root.enabled = d <= RENDER_RADIUS;
          this.setDetail(chunk, d <= PHYSICS_RADIUS);
          if (d <= PHYSICS_RADIUS && !chunk.colliders.length) this.activatePhysics(chunk);
          if (d > PHYSICS_RADIUS && chunk.colliders.length) {
            for (const collider of chunk.colliders) this.world.removeCollider(collider, false);
            chunk.colliders.length = 0;
          }
        }
      }
      for (let dx = -RENDER_RADIUS; dx <= RENDER_RADIUS; dx++) {
        for (let dz = -RENDER_RADIUS; dz <= RENDER_RADIUS; dz++) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < CITY_MIN || nx > CITY_MAX || nz < CITY_MIN || nz > CITY_MAX) continue;
          const id = keyAt(nx, nz);
          if (this.chunks.has(id)) continue;
          if (distance(cx, cz, nx, nz) <= PHYSICS_RADIUS) {
            this.setChunk(buildChunk(nx, nz), true);
          } else if (!this.pending.has(id)) {
            this.pending.add(id);
            if (this.worker) this.worker.postMessage({ cx: nx, cz: nz });
            else this.ready.push(buildChunk(nx, nz));
          }
        }
      }
    }
    if (this.ready.length) {
      const chunk = this.ready.shift();
      this.pending.delete(keyAt(chunk.cx, chunk.cz));
      const d = distance(cx, cz, chunk.cx, chunk.cz);
      if (d <= RENDER_RADIUS) this.setChunk(chunk, d <= PHYSICS_RADIUS);
    }
  }

  renderVegetation(dt, x, z) {
    this.vegetation.updateWind(dt);
    this.vegetationTick -= dt;
    if (this.vegetationTick > 0) return;
    this.vegetationTick = 0.15;
    for (const chunk of this.chunks.values()) {
      if (chunk.root.enabled) this.vegetation.updateLod(chunk, x, z);
    }
  }
}
