import RAPIER from '@dimforge/rapier3d-compat';
import { angleDelta, clamp, lerp, rotate, yawRotation } from './math.js';
import { CHARACTER_HEIGHT, footY } from './character.js';
import { STEP } from './vehicle.js';

export const DRIVER_ENTRY = {
  stand: { x: 1.58, y: 0, z: -0.43 },
  hinge: { x: 0.762, y: 0.096, z: 0.482 },
  opening: -1.18,
  seat: { x: 0.34, y: -0.59, z: 0.035 },
  wheel: { x: 0.424, y: 0.529, z: 0.332 },
};
const DOOR_TIME = 2.05;
const STOP_SPEED = 0.31;
const CONTACT = 0.104;
const UPRIGHT = { x: 0, y: 0, z: 0, w: 1 };
const down = { x: 0, y: -1, z: 0 };
const until = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
const ease = (t) => t * t * (3 - 2 * t);
const range = (t, a, b) => ease(until(t, a, b));
const norm = (v) => Math.hypot(v.x, v.y, v.z);
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const blend = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) });
const local = (p, q, point) => add(p, rotate(point, q));

function doorAngle(t, opening) {
  return opening * range(t, 0.17, 0.58) * (1 - range(t, 1.53, 1.97));
}

function swingFoot(flat, lifted, floor, progress) {
  const point = blend(flat, floor, ease(progress));
  point.y += Math.sin(Math.PI * progress) * lifted;
  return point;
}

export class VehicleInteraction {
  constructor(world, player, car, entry = DRIVER_ENTRY) {
    this.world = world;
    this.player = player;
    this.car = car;
    this.entry = entry;
    this.mode = 'onFoot';
    this.elapsed = 0;
    this.angle = 0;
    this.stand = null;
    this.safetyCheck = 0;
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, down);
    this.clearance = new RAPIER.Capsule(0.51, 0.29);
    this.doorProbe = new RAPIER.Ball(0.135);
  }

  get active() { return ['approach', 'enter', 'exit'].includes(this.mode); }
  get seated() { return this.mode === 'seated'; }

  stopped() {
    return norm(this.car.body.linvel()) <= STOP_SPEED && norm(this.car.body.angvel()) < 0.55
      && rotate({ x: 0, y: 1, z: 0 }, this.car.body.rotation()).y > 0.79;
  }

  nearby() {
    const p = this.car.body.translation();
    const offset = sub(this.player.body.translation(), p);
    const v = rotate(offset, yawRotation(-this.car.yaw));
    return v.x > 1.09 && v.x < 3.45 && Math.abs(v.z - this.entry.stand.z) < 1.55 &&
      Math.abs(footY(this.player.body.translation()) - p.y) < 1.4;
  }

  obstacle(position, shape) {
    return this.world.intersectionWithShape(position, UPRIGHT, shape, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined, this.player.collider, this.car.body);
  }

  clearStand() {
    const p = this.car.body.translation();
    const q = this.car.body.rotation();
    const socket = local(p, q, this.entry.stand);
    this.ray.origin = { ...socket, y: socket.y + 0.77 };
    const hit = this.world.castRayAndGetNormal(this.ray, 1.95, true, RAPIER.QueryFilterFlags.ONLY_FIXED);
    if (!hit || hit.normal.y < 0.73) return null;
    const feet = this.ray.pointAt(hit.timeOfImpact);
    feet.y += 0.039;
    if (this.obstacle({ ...feet, y: feet.y + CHARACTER_HEIGHT + 0.065 }, this.clearance)) return null;
    // Sample the leading edge, middle and latch of the door through its opening arc.
    for (let sample = 0; sample <= 7; sample++) {
      const angle = this.entry.opening * sample / 7;
      const rot = yawRotation(angle);
      for (const z of [-0.29, -0.68, -1.08]) {
        for (const y of [-0.06, 0.36]) {
          const point = local(p, q, add(this.entry.hinge, rotate({ x: 0.02, y, z }, rot)));
          if (this.obstacle(point, this.doorProbe)) return null;
        }
      }
    }
    return feet;
  }

  clearApproach(feet) {
    const current = this.player.body.translation();
    const origin = { ...current, y: current.y + 0.11 };
    const velocity = sub({ ...feet, y: feet.y + CHARACTER_HEIGHT + 0.11 }, origin);
    if (norm(velocity) < 0.045) return true;
    return !this.world.castShape(origin, UPRIGHT, velocity, this.clearance, 0.012, 1, true,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, this.player.collider, undefined);
  }

  request() {
    if (this.active) return '';
    if (!this.seated && (!this.nearby() || !this.player.grounded)) return '';
    if (!this.stopped()) return 'Stop the car before using the driver’s door.';
    const stand = this.clearStand();
    if (!stand || (!this.seated && !this.clearApproach(stand))) return 'The driver’s door is blocked.';
    this.stand = stand;
    this.elapsed = 0;
    this.safetyCheck = 0;
    this.mode = this.seated ? 'exit' : 'approach';
    return '';
  }

  step() {
    if (!this.active) return '';
    const yaw = this.car.yaw - Math.PI * 0.5;
    this.elapsed += STEP;
    if (this.mode === 'approach') {
      if (!this.stopped() || this.elapsed > 2.9) {
        this.mode = 'onFoot';
        return 'Couldn’t reach the driver’s door.';
      }
      if (this.player.walkTo(this.stand, yaw)) {
        this.stand = this.clearStand();
        if (!this.stand) {
          this.mode = 'onFoot';
          return 'The driver’s door is blocked.';
        }
        this.player.seat();
        this.mode = 'enter';
        this.elapsed = 0;
        this.safetyCheck = 0;
      }
      return '';
    }
    const t = this.mode === 'enter' ? this.elapsed : DOOR_TIME - this.elapsed;
    this.angle = doorAngle(t, this.entry.opening);
    const moved = norm(this.car.body.linvel()) > 0.78 || norm(this.car.body.angvel()) > 0.9 ||
      rotate({ x: 0, y: 1, z: 0 }, this.car.body.rotation()).y < 0.76;
    const shouldCheck = this.elapsed >= this.safetyCheck;
    if (shouldCheck) this.safetyCheck = this.elapsed + 0.10;
    if (moved || (shouldCheck && !this.clearStand())) {
      return this.interrupt(t, yaw, moved ? 'The car moved during the door animation.' : 'The driver’s door is blocked.');
    }
    if (this.elapsed >= DOOR_TIME) {
      const leaving = this.mode === 'exit';
      this.angle = 0;
      if (leaving) {
        const clear = this.clearStand();
        if (!clear) {
          this.mode = 'seated';
          return 'The driver’s door is blocked.';
        }
        this.player.place(clear, yaw);
        this.mode = 'onFoot';
      } else this.mode = 'seated';
    }
    return '';
  }

  interrupt(t, yaw, message) {
    this.angle = 0;
    const feet = this.stand;
    const standClear = feet && !this.world.intersectionWithShape(
      { ...feet, y: feet.y + CHARACTER_HEIGHT }, UPRIGHT, this.player.collider.shape,
      RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, this.player.collider,
    );
    if (t < 1.03 && standClear) {
      this.player.place(feet, yaw);
      this.mode = 'onFoot';
    } else this.mode = 'seated';
    return message;
  }

  frame(position, rotation) {
    if (this.mode === 'onFoot' || this.mode === 'approach') return null;
    const entering = this.mode === 'enter';
    const leaving = this.mode === 'exit';
    const t = clamp(entering ? this.elapsed : leaving ? DOOR_TIME - this.elapsed : DOOR_TIME, 0, DOOR_TIME);
    const inverse = { x: -rotation.x, y: -rotation.y, z: -rotation.z, w: rotation.w };
    const stand = this.stand ? rotate(sub(this.stand, position), inverse) : { ...this.entry.stand, y: -0.35 };
    const standHeight = stand.y;
    const beforeSeat = { x: 1.06, y: standHeight - 0.06, z: -0.28 };
    const approachDoor = range(t, 0.57, 0.90);
    const sit = range(t, 0.84, 1.48);
    const x = blend(blend(stand, beforeSeat, approachDoor), this.entry.seat, sit);
    x.x -= Math.sin(Math.PI * range(t, 0.01, 0.58)) * 0.10;
    const yaw = lerp(-Math.PI * 0.5, 0, range(t, 0.65, 1.44));
    const footPaths = [
      [{ x: stand.x - 0.13, y: standHeight + CONTACT, z: stand.z + 0.18 }, { x: this.entry.seat.x + 0.14, y: -0.19, z: 0.35 }, 0.56, 1.15],
      [{ x: stand.x + 0.19, y: standHeight + CONTACT, z: stand.z - 0.09 }, { x: this.entry.seat.x - 0.13, y: -0.19, z: 0.38 }, 0.94, 1.50],
    ];
    const grip = (nearHinge) => add(this.entry.hinge, rotate({
      x: 0.025, y: 0.10, z: nearHinge ? -0.35 : -0.56,
    }, yawRotation(this.angle)));
    const steering = this.seated ? -this.car.steer * 4 : 0;
    const hands = [0.127, -0.127].map((x) => ({
      x: this.entry.wheel.x + x * Math.cos(steering) - 0.055 * Math.sin(steering),
      y: this.entry.wheel.y + x * Math.sin(steering) + 0.055 * Math.cos(steering),
      z: this.entry.wheel.z,
    }));
    const reachWeight = range(t, 0, 0.18) * (1 - range(t, 0.58, 0.77));
    const seatedWeight = range(t, 1.26, 1.58);
    const sitWeight = range(t, 0.56, 0.77) * (1 - seatedWeight);
    const sitTime = range(t, 0.62, 1.48);
    const clips = [
      ['reach', reachWeight, range(t, 0, 0.48) * 0.62],
      [leaving ? 'rise' : 'sit', sitWeight, leaving ? 1 - sitTime : sitTime],
      ['seated', seatedWeight, 0.3],
    ];
    const openHand = range(t, 0.03, 0.23) * (1 - range(t, 0.52, 0.68));
    const wheelHand = range(t, 1.30, 1.65);
    const handTargets = [
      { point: t < 0.98 ? grip(false) : blend(grip(true), hands[0], range(t, 1.84, 2.05)), influence: openHand + wheelHand },
      { point: hands[1], influence: wheelHand },
    ];
    const pivot = local(position, rotation, x);
    const feet = footPaths.map(([flat, floor, a, b]) => local(position, rotation,
      swingFoot(flat, 0.24, floor, until(t, a, b))));
    return {
      position: pivot, yaw, clips, feet,
      hands: handTargets.map(({ point, influence }) => ({ point: local(position, rotation, point), influence })),
      lean: 27 * range(t, 0.58, 0.83) * (1 - range(t, 1.30, 1.56)) + 13 * range(t, 1.26, 1.56),
      sideLean: -18 * range(t, 0.69, 0.91) * (1 - range(t, 1.27, 1.52)),
      duck: 24 * range(t, 0.67, 0.93) * (1 - range(t, 1.28, 1.63)),
    };
  }
}
