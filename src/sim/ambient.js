import RAPIER from '@dimforge/rapier3d-compat';
import { addComponent, addEntity, createWorld, query } from 'bitecs';
import { CHUNK_SIZE, randomFrom } from '../city/layout.js';
import { makeCar, makeCharacter } from '../render/assets.js';
import { clamp, yawRotation } from './math.js';

const VEHICLE_COUNT = 18;
const PEDESTRIAN_COUNT = 24;
const CAPACITY = VEHICLE_COUNT + PEDESTRIAN_COUNT + 1;
const RAD_TO_DEG = 180 / Math.PI;
const AI_INTERVAL = 4;
const squared = (x, z) => x * x + z * z;
const float = () => new Float32Array(CAPACITY);

function rectangle(x, z, w, h, radius) {
  const segments = [];
  let length = 0;
  const straight = (px, pz, dx, dz, n) => {
    segments.push({ end: length + n, px, pz, dx, dz });
    length += n;
  };
  const arc = (px, pz, angle) => {
    const n = radius * Math.PI / 2;
    segments.push({ end: length + n, px, pz, angle });
    length += n;
  };
  straight(x + radius, z, 1, 0, w - 2 * radius);
  arc(x + w - radius, z + radius, -Math.PI / 2);
  straight(x + w, z + radius, 0, 1, h - 2 * radius);
  arc(x + w - radius, z + h - radius, 0);
  straight(x + w - radius, z + h, -1, 0, w - 2 * radius);
  arc(x + radius, z + h - radius, Math.PI / 2);
  straight(x, z + h - radius, 0, -1, h - 2 * radius);
  arc(x + radius, z + radius, Math.PI);
  return { segments, length, radius };
}

function sample(route, progress, result) {
  const u = ((progress % route.length) + route.length) % route.length;
  let start = 0;
  for (const s of route.segments) {
    if (u < s.end) {
      const n = u - start;
      if (s.angle === undefined) {
        result.x = s.px + s.dx * n;
        result.z = s.pz + s.dz * n;
        result.yaw = Math.atan2(s.dx, s.dz);
      } else {
        const theta = s.angle + n / route.radius;
        result.x = s.px + Math.cos(theta) * route.radius;
        result.z = s.pz + Math.sin(theta) * route.radius;
        result.yaw = -theta;
      }
      return;
    }
    start = s.end;
  }
}

export class AmbientSim {
  constructor(scene, physics, models) {
    const pos = { x: float(), z: float(), yaw: float() };
    const path = { route: [], progress: float(), speed: float(), cruise: float(), target: float() };
    const cars = {};
    this.ecs = createWorld({ components: { pos, path, cars } });
    this.visuals = [];
    this.bodies = [];
    this.aiTick = 0;
    const { app, shapes } = scene;
    const random = randomFrom(852743);
    const cw = CHUNK_SIZE;
    const routes = [
      [-1, -1, 2, 2], [0, 0, 2, 1], [-2, -1, 1, 2], [-1, -2, 2, 1],
      [1, -2, 1, 2], [-2, 1, 2, 1], [0, 1, 2, 1], [-3, -3, 2, 2], [1, 1, 2, 2],
    ].map(([x, z, w, h]) => rectangle(x * cw + 2.9, z * cw + 2.9, w * cw - 5.8, h * cw - 5.8, 5.2));
    const walks = [
      [-1, 0], [0, 0], [0, -1], [-1, -1], [1, 0], [-2, 0],
      [0, 1], [-1, -2], [1, -1], [-2, -1], [1, 1], [-1, 1],
    ].map(([x, z]) => rectangle(x * cw + 8.15, z * cw + 8.15, cw - 16.3, cw - 16.3, 0.7));
    const color = ['#7896aa', '#b67d69', '#d4a673', '#728875', '#9b849f'];
    for (let i = 0; i < VEHICLE_COUNT + PEDESTRIAN_COUNT; i++) {
      const car = i < VEHICLE_COUNT;
      const id = addEntity(this.ecs);
      addComponent(this.ecs, id, pos);
      addComponent(this.ecs, id, path);
      if (car) addComponent(this.ecs, id, cars);
      const route = car ? routes[i % routes.length] : walks[(i - VEHICLE_COUNT) % walks.length];
      path.route[id] = route;
      path.progress[id] = (i < (car ? routes.length : VEHICLE_COUNT + walks.length) ? 0.08 : 0.58) *
        route.length + (random() - 0.5) * 24;
      if (i === 1) path.progress[id] = route.length - 9.3;
      if (i === VEHICLE_COUNT + 1) path.progress[id] = 14.5;
      path.speed[id] = path.cruise[id] = path.target[id] = car ? 8.5 + random() * 5.5 : 1.18 + random() * 0.75;
      sample(route, path.progress[id], this.samplePoint ??= {});
      pos.x[id] = this.samplePoint.x;
      pos.z[id] = this.samplePoint.z;
      pos.yaw[id] = this.samplePoint.yaw;
      if (car) {
        const kind = ['sedan', 'taxi', 'van'][i % 3];
        const body = physics.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setEnabled(false));
        physics.createCollider(RAPIER.ColliderDesc.roundCuboid(0.88, 0.53, 1.92, 0.1)
          .setTranslation(0, 0.67, 0).setFriction(0.45), body);
        this.bodies[id] = body;
        this.visuals[id] = makeCar(app.root, shapes, models, kind);
      } else {
        this.visuals[id] = makeCharacter(app.root, shapes, models.player, color[i % color.length], true);
      }
      this.visuals[id].root.enabled = false;
    }
    this.entities = query(this.ecs, [pos, path]);
    this.traffic = query(this.ecs, [pos, cars]);
  }

  step(dt, focus, obstacles) {
    const { pos, path } = this.ecs.components;
    this.aiTick = (this.aiTick + 1) % AI_INTERVAL;
    if (this.aiTick === 0) {
      for (const id of this.traffic) {
        if (squared(pos.x[id] - focus.x, pos.z[id] - focus.z) > 96 ** 2) {
          path.target[id] = path.cruise[id];
          continue;
        }
        let target = path.cruise[id];
        const x = pos.x[id];
        const z = pos.z[id];
        const fx = Math.sin(pos.yaw[id]);
        const fz = Math.cos(pos.yaw[id]);
        const check = (nx, nz, lateral, following = 0) => {
          const dx = nx - x;
          const dz = nz - z;
          const along = dx * fx + dz * fz;
          if (along > 0 && along < 18 && Math.abs(dx * fz - dz * fx) < lateral) {
            target = Math.min(target, Math.max(0, (along - 5.7) * 0.9 + following));
          }
        };
        for (const obstacle of obstacles) check(obstacle.x, obstacle.z, obstacle.width);
        for (const other of this.traffic) {
          if (id === other) continue;
          const co = Math.cos(pos.yaw[other] - pos.yaw[id]);
          if (co > 0.65) {
            check(pos.x[other], pos.z[other], 2.3, path.speed[other] * 0.6);
          } else if (other < id && Math.abs(co) < 0.62) {
            check(pos.x[other] + Math.sin(pos.yaw[other]) * path.speed[other] * 0.72,
              pos.z[other] + Math.cos(pos.yaw[other]) * path.speed[other] * 0.72, 2.6);
          }
        }
        path.target[id] = target;
      }
      for (const id of this.entities) {
        if (this.bodies[id]) continue;
        const x = pos.x[id];
        const z = pos.z[id];
        const fx = Math.sin(pos.yaw[id]);
        const fz = Math.cos(pos.yaw[id]);
        const blocked = obstacles.some((obstacle) => {
          const dx = obstacle.x - x;
          const dz = obstacle.z - z;
          const range = obstacle.width + 0.6;
          return dx * fx + dz * fz > -0.3 && squared(dx, dz) < range * range;
        });
        path.target[id] = blocked ? 0 : path.cruise[id];
      }
    }

    for (const id of this.entities) {
      path.speed[id] += clamp(path.target[id] - path.speed[id], -dt * 9.5, dt * 3.3);
      path.progress[id] = (path.progress[id] + dt * path.speed[id]) % path.route[id].length;
      sample(path.route[id], path.progress[id], this.samplePoint);
      const { x, z, yaw } = this.samplePoint;
      pos.x[id] = x;
      pos.z[id] = z;
      pos.yaw[id] = yaw;
      const body = this.bodies[id];
      if (body) {
        const active = squared(x - focus.x, z - focus.z) < 66 ** 2;
        if (active) {
          const point = { x, y: 0, z };
          const rotation = yawRotation(yaw);
          if (!body.isEnabled()) {
            body.setTranslation(point, false);
            body.setRotation(rotation, false);
            body.setEnabled(true);
          }
          body.setNextKinematicTranslation(point);
          body.setNextKinematicRotation(rotation);
        } else if (body.isEnabled()) {
          body.setEnabled(false);
        }
      }
    }
  }

  render(focus, dt, lag) {
    const { pos, path } = this.ecs.components;
    for (const id of this.entities) {
      const { root, animate } = this.visuals[id];
      const car = Boolean(this.bodies[id]);
      const range = car ? 107 : 42;
      root.enabled = squared(pos.x[id] - focus.x, pos.z[id] - focus.z) < range * range;
      if (!root.enabled) continue;
      sample(path.route[id], path.progress[id] - lag * path.speed[id], this.samplePoint);
      root.setPosition(this.samplePoint.x, car ? 0 : 0.17, this.samplePoint.z);
      root.setEulerAngles(0, this.samplePoint.yaw * RAD_TO_DEG, 0);
      animate?.(path.speed[id] > 0.2 ? 'walk' : 'idle', dt);
    }
  }

  get positions() {
    const { pos } = this.ecs.components;
    return { ids: this.traffic, x: pos.x, z: pos.z };
  }
}
