import { Entity } from 'playcanvas';
import { WHEEL_RADIUS } from '../sim/vehicle.js';
import { FALCON_ASSET } from './vehicle-visual.js';
import { PlayerAnimation } from './player-animation.js';

const FILES = {
  player: 'mannequin', playerMotion: 'player-motion', sport: 'sedan-sports', sedan: 'sedan', taxi: 'taxi', van: 'van',
  wheel: 'wheel-default', store: 'building-a', tower: 'building-skyscraper-c',
  awning: 'detail-awning', lamp: 'light-curved', signal: 'traffic-light',
};

export async function loadModels(app) {
  const files = Object.entries(FILES);
  for (const { key, file } of FALCON_ASSET.levels) files.push([key, file]);
  const assets = await Promise.all(files.map(([key, file]) => new Promise((resolve) => {
    app.assets.loadFromUrl(`${import.meta.env.BASE_URL}assets/${file}.glb`, 'container', (error, asset) => {
      if (error) console.warn(`Could not load ${file}.`, error);
      resolve([key, asset?.resource]);
    });
  })));
  return Object.fromEntries(assets);
}

export function staticModels(models) {
  const units = {
    store: [0.8836, 1.293, 0.94], tower: [1.28, 4.08, 1.388],
    awning: [0.4, 0.4, 0.15], lamp: [0.05, 0.675, 0.225], signal: [0.118, 0.515, 0.09],
  };
  const result = {};
  for (const [key, size] of Object.entries(units)) {
    if (!models[key]) continue;
    const source = models[key].instantiateRenderEntity();
    const instance = source.findComponents('render')[0]?.meshInstances[0];
    if (instance) result[key] = { source, size, mesh: instance.mesh, material: instance.material };
  }
  return result;
}

const CLIPS = {
  idle: ['Idle_Loop', 1, true],
  walk: ['Walk_Loop', 1.32, true],
  run: ['Sprint_Loop', 1.05, true],
  jumpStart: ['Jump_Start', 1.3, false],
  jump: ['Jump_Loop', 1, true],
  land: ['Jump_Land', 1.2, false],
};

export function makeCharacter(parent, shapes, model, color = '#d17b52', pedestrian = false, world = null) {
  const root = new Entity(pedestrian ? 'Pedestrian' : 'Player');
  parent.addChild(root);
  if (model) {
    const actor = model.instantiateRenderEntity({ castShadows: !pedestrian });
    root.addChild(actor);
    if (!world) actor.addComponent('anim', { activate: true });
    const layer = () => actor.anim.baseLayer;
    const resources = new Map(model.animations.map((asset) => [asset.resource.name, asset.resource]));
    let state = pedestrian ? 'walk' : 'idle';
    const names = pedestrian ? ['walk', 'idle'] : Object.keys(CLIPS);
    for (const name of world ? [] : [state, ...names.filter((name) => name !== state)]) {
      const [clip, rate, loop] = CLIPS[name];
      if (resources.has(clip)) actor.anim.assignAnimation(name, resources.get(clip), undefined, rate, loop);
    }
    const painted = new Map();
    for (const render of actor.findComponents('render')) {
      for (const piece of render.meshInstances) {
        const original = piece.material;
        if (!painted.has(original)) {
          const material = original.clone();
          material.diffuseMap = null;
          material.diffuse.fromString(original.name === 'M_Joints' ? '#394250' : color);
          material.metalness = 0.04;
          material.gloss = 0.32;
          material.update();
          painted.set(original, material);
        }
        piece.material = painted.get(original);
      }
    }
    if (world) return { root, controller: new PlayerAnimation(actor, model, world) };
    let initialized = false;
    return {
      root,
      animate(next) {
        if (!layer()) return;
        if (!initialized) {
          layer().play(state);
          initialized = true;
        }
        if (state === next || !resources.has(CLIPS[next][0])) return;
        state = next;
        layer().transition(state, 0.12);
      },
    };
  }

  const add = (name, type, x, y, z, sx, sy, sz, material) =>
    shapes.shape(root, name, type, x, y, z, sx, sy, sz, material, !pedestrian);
  add('Jacket', 'box', 0, 1.14, 0, 0.48, 0.57, 0.28, color);
  add('Head', 'sphere', 0, 1.62, 0.015, 0.29, 0.34, 0.28, '#ba927f');
  const limbs = [-1, 1].map((side) => {
    const leg = new Entity('Hip');
    const arm = new Entity('Shoulder');
    root.addChild(leg);
    root.addChild(arm);
    leg.setLocalPosition(side * 0.13, 0.91, 0);
    arm.setLocalPosition(side * 0.29, 1.34, 0);
    shapes.shape(leg, 'Leg', 'box', 0, -0.44, 0, 0.18, 0.83, 0.22, 'black', !pedestrian);
    shapes.shape(arm, 'Arm', 'box', 0, -0.25, 0, 0.14, 0.51, 0.15, color, !pedestrian);
    return { leg, arm, side };
  });
  let phase = 0;
  return {
    root,
    animate(state, dt) {
      const moving = state === 'walk' || state === 'run';
      phase += dt * (state === 'run' ? 10 : 6);
      const swing = moving ? Math.sin(phase) * (state === 'run' ? 39 : 24) : 0;
      for (const { leg, arm, side } of limbs) {
        leg.setLocalEulerAngles(swing * side, 0, 0);
        arm.setLocalEulerAngles(-swing * side, 0, 0);
      }
    },
  };
}

export function makeCar(parent, shapes, models, type, physics) {
  const root = new Entity(type === 'sport' ? 'Falcon XR' : type);
  parent.addChild(root);
  const actor = models[type]?.instantiateRenderEntity({ castShadows: Boolean(physics) });
  if (actor) {
    root.addChild(actor);
    if (physics) {
      for (const entity of actor.find((node) => node.name.startsWith('wheel-'))) entity.enabled = false;
      actor.setLocalPosition(0, -0.37, 0.04);
      actor.setLocalScale(1.48, 1.14, 1.63);
    } else {
      actor.setLocalScale(1.43, 1.25, type === 'taxi' ? 1.64 : 1.54);
    }
  } else {
    shapes.shape(root, 'Body', 'box', 0, physics ? 0.2 : 0.58, 0, 1.95, 0.55, 4.15, 'car');
    shapes.shape(root, 'Cabin', 'box', 0, physics ? 0.66 : 1.02, -0.25, 1.47, 0.49, 1.85, 'glass');
  }
  if (!physics) return { root };
  const pivots = physics.wheels.map(() => {
    const steer = new Entity('Steering pivot');
    const spin = new Entity('Wheel rotation');
    root.addChild(steer);
    steer.addChild(spin);
    const wheel = models.wheel?.instantiateRenderEntity({ castShadows: true });
    if (wheel) {
      spin.addChild(wheel);
      wheel.setLocalScale(0.67, WHEEL_RADIUS / 0.3, WHEEL_RADIUS / 0.3);
    } else {
      const tire = shapes.shape(spin, 'Tire', 'cylinder', 0, 0, 0,
        WHEEL_RADIUS * 2, 0.27, WHEEL_RADIUS * 2, 'rubber');
      tire.setLocalEulerAngles(0, 0, 90);
    }
    return { steer, spin };
  });
  return {
    root,
    update(position, rotation) {
      root.setPosition(position.x, position.y, position.z);
      root.setRotation(rotation);
      for (let i = 0; i < pivots.length; i++) {
        const { steer, spin } = pivots[i];
        const wheel = physics.wheels[i];
        steer.setLocalPosition(wheel.mount.x, wheel.mount.y - wheel.length, wheel.mount.z);
        steer.setLocalEulerAngles(0, wheel.steer * 180 / Math.PI, 0);
        spin.setLocalEulerAngles(wheel.spin * 180 / Math.PI, 0, 0);
      }
    },
  };
}
