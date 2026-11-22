import { Color, Entity } from 'playcanvas';

const DEG = 180 / Math.PI;

// Wheel order follows the four suspension mounts: front -X/+X, rear -X/+X.
export const FALCON_ASSET = {
  levels: [
    { key: 'falconNear', file: 'spectral-falcon-near' },
    { key: 'falconFar', file: 'spectral-falcon-far' },
  ],
  wheels: ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'],
  driverDoor: 'Driver_Door',
  steeringWheel: 'Steering_Wheel',
  paint: ['Paint', 'PaintShadow'],
  defaultPaint: '#397f96',
  headlight: 'Headlamp',
  taillight: 'Taillamp',
  lampPosition: [0.54, 0.073, 2.105],
};

export function paintColor(hex, fallback = FALCON_ASSET.defaultPaint) {
  return typeof hex === 'string' && /^#?[0-9a-f]{6}$/i.test(hex) ? `#${hex.replace(/^#/, '')}` : fallback;
}

function levelFromModel(model, settings, asset, shadows) {
  if (!model) return null;
  const root = model.instantiateRenderEntity({ castShadows: shadows });
  const wheelNodes = asset.wheels.map((name) => root.findByName(name));
  if (wheelNodes.some((node) => !node)) {
    root.destroy();
    return null;
  }
  const slots = new Map();
  for (const node of root.findComponents('render')) {
    for (const piece of node.meshInstances) {
      const name = piece.material.name;
      if (!asset.paint.includes(name) && name !== asset.headlight && name !== asset.taillight && !settings.materials?.[name]) continue;
      if (!slots.has(name)) slots.set(name, (settings.materials?.[name] ?? piece.material).clone());
      piece.material = slots.get(name);
    }
  }
  const color = new Color().fromString(paintColor(settings.paint, asset.defaultPaint));
  for (const [i, name] of asset.paint.entries()) {
    const material = slots.get(name);
    if (!material) continue;
    material.diffuse.set(color.r * (i ? 0.62 : 1), color.g * (i ? 0.68 : 1), color.b * (i ? 0.73 : 1));
    material.update();
  }
  const steeringWheel = root.findByName(asset.steeringWheel);
  const door = root.findByName(asset.driverDoor);
  if (steeringWheel && !shadows) steeringWheel.enabled = false;
  const wheels = wheelNodes.map((spin) => {
    const pivot = new Entity(`${spin.name} suspension`);
    spin.parent.addChild(pivot);
    spin.reparent(pivot);
    return { pivot, spin };
  });
  return { root, wheels, steeringWheel, door, head: slots.get(asset.headlight), tail: slots.get(asset.taillight) };
}

function headlights(root, [offset, y, z]) {
  return [-offset, offset].map((x) => {
    const beam = new Entity('Headlight beam');
    beam.addComponent('light', {
      type: 'spot', range: 22, intensity: 3.8, innerConeAngle: 16, outerConeAngle: 30,
      castShadows: false, color: new Color(0.89, 0.94, 1),
    });
    root.addChild(beam);
    beam.setLocalPosition(x, y, z + 0.045);
    beam.setLocalEulerAngles(-79, x > 0 ? 3 : -3, 0);
    beam.enabled = false;
    return beam;
  });
}

export function makeFalcon(parent, models, physics, settings = {}, asset = FALCON_ASSET) {
  const [high, low] = asset.levels.map(({ key }, index) => levelFromModel(models[key], settings, asset, index === 0));
  const levels = [high, low].filter(Boolean);
  if (!levels.length) return null;
  const root = new Entity('Falcon XR');
  parent.addChild(root);
  for (const level of levels) {
    root.addChild(level.root);
    level.root.enabled = level === levels[0];
  }
  const beams = headlights(root, asset.lampPosition);
  let lampsOn = true;
  let braking = false;
  let appliedLamps;
  let appliedBrake;
  let detail = levels[0];
  let beamsOn = false;
  let doorAngle = 0;
  return {
    root,
    hasDoor: levels.every((level) => Boolean(level.door)),
    setDoor(angle) {
      if (doorAngle === angle) return;
      doorAngle = angle;
      for (const { door } of levels) door?.setLocalEulerAngles(0, angle * DEG, 0);
    },
    toggleLamps() { lampsOn = !lampsOn; },
    get state() {
      return {
        model: detail === high ? 'spectral-near' : 'spectral-far',
        lampsOn, braking, beamsOn, doorAngle, paint: paintColor(settings.paint, asset.defaultPaint),
        wheels: detail.wheels.map(({ pivot, spin }) => [pivot.getLocalEulerAngles().y, spin.getLocalEulerAngles().x]),
      };
    },
    update(position, rotation, view, brake) {
      root.setPosition(position.x, position.y, position.z);
      root.setRotation(rotation);
      const range = Math.hypot(view.x - position.x, view.y - position.y, view.z - position.z);
      root.enabled = range < 124;
      const wanted = high && low && range > (detail === high ? 45 : 39) ? low : high ?? low;
      if (wanted !== detail) {
        detail.root.enabled = false;
        detail = wanted;
        detail.root.enabled = true;
      }
      braking = brake;
      if (appliedLamps !== lampsOn || appliedBrake !== brake) {
        for (const level of levels) {
          if (level.head) {
            level.head.emissiveIntensity = lampsOn ? 2.7 : 0.06;
            level.head.update();
          }
          if (level.tail) {
            level.tail.emissiveIntensity = brake ? 4.1 : lampsOn ? 1.05 : 0.06;
            level.tail.update();
          }
        }
        appliedLamps = lampsOn;
        appliedBrake = brake;
      }
      beamsOn = lampsOn && range < 32;
      for (const beam of beams) beam.enabled = beamsOn;
      if (!root.enabled) return;
      for (const [i, { pivot, spin }] of detail.wheels.entries()) {
        const wheel = physics.wheels[i];
        pivot.setLocalPosition(wheel.mount.x, wheel.mount.y - wheel.length, wheel.mount.z);
        pivot.setLocalEulerAngles(0, wheel.steer * DEG, 0);
        spin.setLocalEulerAngles(wheel.spin * DEG, 0, 0);
      }
      if (detail.steeringWheel?.enabled) detail.steeringWheel.setLocalEulerAngles(0, 0, -physics.steer * DEG * 4);
    },
  };
}
