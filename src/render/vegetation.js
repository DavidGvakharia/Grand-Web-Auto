import {
  ADDRESS_CLAMP_TO_EDGE, calculateNormals, CULLFACE_NONE, Entity, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR,
  Mesh, PIXELFORMAT_SRGBA8, ShaderChunks, SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL, StandardMaterial, Texture,
} from 'playcanvas';
import { CHUNK_SIZE } from '../city/layout.js';
import { vegetationLod } from '../city/vegetation.js';
import { plantGeometry } from './plant-geometry.js';

const SPECIES = ['elm', 'cypress', 'palm'];
const TILE = 128;

function windMaterial(device, heightInv, amplitude, flutter) {
  const material = new StandardMaterial();
  material.diffuse.set(1, 1, 1);
  material.diffuseMapVertexColor = true;
  material.gloss = 0.13;
  material.cull = CULLFACE_NONE;
  material.twoSidedLighting = true;
  for (const language of [SHADERLANGUAGE_GLSL, SHADERLANGUAGE_WGSL]) {
    const wgsl = language === SHADERLANGUAGE_WGSL;
    const scalar = wgsl ? 'let' : 'float';
    const vector = wgsl ? 'vec2f' : 'vec2';
    const time = wgsl ? 'uniform.uWindTime' : 'uWindTime';
    const position = wgsl ? 'var posW: vec4f = modelMatrix * vec4f(localPos, 1.0);'
      : 'vec4 posW = modelMatrix * vec4(localPos, 1.0);';
    const wind = `
      ${scalar} heightWeight = clamp(localPos.y * ${heightInv.toFixed(4)}, 0.0, 1.0);
      ${scalar} wave = dot(posW.xz, ${vector}(0.083, 0.041)) - ${time} * 1.55;
      ${scalar} gust = sin(wave) * 0.60 + sin(wave * 0.47 + ${time} * 0.64) * 0.24 + 0.25;
      ${scalar} shake = sin(dot(localPos.xz, ${vector}(4.2, 5.4)) + wave * 2.1 - ${time} * 2.7);
      ${scalar} motion = heightWeight * heightWeight;
      posW.x += motion * (${amplitude.toFixed(4)} * gust + ${flutter.toFixed(4)} * shake);
      posW.z += motion * (${(amplitude * 0.62).toFixed(4)} * gust - ${(flutter * 0.73).toFixed(4)} * shake);
      posW.y -= motion * ${(amplitude * 0.085).toFixed(4)} * gust * gust;
    `;
    const declaration = wgsl ? 'uniform uWindTime: f32;' : 'uniform float uWindTime;';
    const original = ShaderChunks.get(device, language).get('transformVS');
    if (!original?.includes(position)) throw Error('PlayCanvas transform chunk changed. Update the vegetation wind insertion.');
    material.getShaderChunks(language).set('transformVS', `${declaration}\n${original.replace(position, position + wind)}`);
  }
  return material;
}

function meshFromPlant(device, { positions, colors, indices }) {
  const mesh = new Mesh(device);
  mesh.setPositions(positions);
  mesh.setColors32(colors);
  mesh.setNormals(calculateNormals(positions, indices));
  mesh.setIndices(indices);
  mesh.update();
  mesh.incRefCount();
  return mesh;
}

function impostor(device, data) {
  const { positions, indices, colors } = data;
  let width = 0;
  let height = 0;
  for (let i = 0; i < positions.length; i += 3) {
    width = Math.max(width, Math.abs(positions[i]), Math.abs(positions[i + 2]));
    height = Math.max(height, positions[i + 1]);
  }
  width *= 1.06;
  height *= 1.04;
  const canvas = document.createElement('canvas');
  canvas.width = TILE * 2;
  canvas.height = TILE;
  const ctx = canvas.getContext('2d');
  const cardPositions = [];
  const uvs = [];
  const cardIndices = [];
  for (let view = 0; view < 2; view++) {
    const horizontal = view === 0 ? 0 : 2;
    const depth = view === 0 ? 2 : 0;
    const order = [];
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] * 3;
      const b = indices[i + 1] * 3;
      const c = indices[i + 2] * 3;
      order.push([i, positions[a + depth] + positions[b + depth] + positions[c + depth]]);
    }
    order.sort((a, b) => a[1] - b[1]);
    for (const [i, depthSum] of order) {
      const color = indices[i] * 4;
      const lighting = 0.84 + Math.max(-0.11, Math.min(0.12, depthSum * 0.043));
      ctx.fillStyle = `rgb(${colors.slice(color, color + 3).map((value) => Math.round(value * lighting)).join(' ')})`;
      ctx.beginPath();
      for (let k = 0; k < 3; k++) {
        const p = indices[i + k] * 3;
        const x = view * TILE + TILE * (0.5 + positions[p + horizontal] / (2 * width));
        const y = TILE * (1 - positions[p + 1] / height) - 1;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.fill();
    }
    for (const [h, y] of [[-width, 0], [width, 0], [width, height], [-width, height]]) {
      cardPositions.push(view === 0 ? h : 0, y, view === 0 ? 0 : h);
      // Canvas uploads use top-origin rows on both backends when flipY is off.
      uvs.push((view + (h > 0 ? 0.996 : 0.004)) / 2, y > 0 ? 0 : 1);
    }
    const n = view * 4;
    cardIndices.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  const texture = new Texture(device, {
    name: 'Foliage impostor atlas', width: canvas.width, height: canvas.height, format: PIXELFORMAT_SRGBA8,
    minFilter: FILTER_LINEAR_MIPMAP_LINEAR, magFilter: FILTER_LINEAR, mipmaps: true,
    addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE,
  });
  texture.setSource(canvas);
  const mesh = new Mesh(device);
  mesh.setPositions(cardPositions);
  mesh.setUvs(0, uvs);
  mesh.setNormals(calculateNormals(cardPositions, cardIndices));
  mesh.setIndices(cardIndices);
  mesh.update();
  mesh.incRefCount();
  const material = windMaterial(device, 0.18, 0.19, 0);
  material.useLighting = false;
  material.diffuseMapVertexColor = false;
  material.diffuse.set(0, 0, 0);
  material.emissive.set(1, 1, 1);
  material.emissiveMap = texture;
  material.emissiveIntensity = 0.95;
  material.opacityMap = texture;
  material.opacityMapChannel = 'a';
  material.alphaTest = 0.32;
  return { mesh, material };
}

function transforms(plants) {
  return plants.flatMap(({ x, y, z, yaw, size }) => [x, y, z, size, size, size, 0, yaw, 0]);
}

export class Vegetation {
  constructor(shapes) {
    this.shapes = shapes;
    this.time = 0;
    const { device } = shapes;
    this.treeMaterial = windMaterial(device, 0.18, 0.32, 0.056);
    this.grassMaterial = windMaterial(device, 1.65, 0.22, 0.044);
    this.grassMesh = meshFromPlant(device, plantGeometry('grass'));
    this.species = Object.fromEntries(SPECIES.map((name) => {
      const geometry = plantGeometry(name);
      return [name, { near: meshFromPlant(device, geometry), far: impostor(device, geometry) }];
    }));
    this.materials = [this.treeMaterial, this.grassMaterial, ...SPECIES.map((name) => this.species[name].far.material)];
    this.materials.forEach((material) => material.update());
    this.updateWind(0);
  }

  updateWind(dt) {
    this.time += dt;
    for (const material of this.materials) material.setParameter('uWindTime', this.time);
  }

  add(chunk) {
    const group = (name) => {
      const root = new Entity(name);
      chunk.root.addChild(root);
      return root;
    };
    const near = group('Detailed vegetation');
    const far = group('Tree impostors');
    const grass = group('Grass');
    const { trees } = chunk.data.vegetation;
    const batches = new Map();
    for (const species of SPECIES) {
      const values = transforms(trees.filter((tree) => tree.species === species));
      if (!values.length) continue;
      batches.set(species, values);
      const { mesh, material } = this.species[species].far;
      chunk.buffers.push(this.shapes.batch(far, `${species} impostors`, chunk.bounds, mesh, material, values, false, 9));
    }
    near.enabled = false;
    grass.enabled = false;
    return { near, far, grass, batches, nearBuilt: false, grassBuilt: false };
  }

  updateLod(chunk, x, z) {
    const { near, far, grass, batches } = chunk.plants;
    const distance = Math.hypot(x - chunk.bounds.x - CHUNK_SIZE / 2, z - chunk.bounds.z - CHUNK_SIZE / 2);
    const level = vegetationLod(distance, near.enabled, grass.enabled);
    if (level.trees && !chunk.plants.nearBuilt) {
      for (const [species, values] of batches) {
        chunk.buffers.push(this.shapes.batch(near, species, chunk.bounds, this.species[species].near,
          this.treeMaterial, values, true, 9));
      }
      chunk.plants.nearBuilt = true;
    }
    if (level.grass && !chunk.plants.grassBuilt) {
      const values = transforms(chunk.data.vegetation.grass);
      chunk.buffers.push(this.shapes.batch(grass, 'Grass clumps', chunk.bounds, this.grassMesh,
        this.grassMaterial, values, false, 9));
      chunk.plants.grassBuilt = true;
    }
    near.enabled = level.trees;
    far.enabled = !level.trees;
    grass.enabled = level.grass;
  }
}
