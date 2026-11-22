import { Quat, Vec3 } from 'playcanvas';

const direction = new Vec3();
const bend = new Vec3();
const joint = new Vec3();
const tip = new Vec3();
const from = new Vec3();
const to = new Vec3();
const rotation = new Quat();
const result = new Quat();

function aim(bone, child, target) {
  from.sub2(child.getPosition(), bone.getPosition()).normalize();
  to.sub2(target, bone.getPosition()).normalize();
  rotation.setFromDirections(from, to);
  result.mul2(rotation, bone.getRotation());
  bone.setRotation(result);
}

export function limb(binder, names) {
  const [upper, lower, end] = names.map((name) => binder.findByName(name));
  if (!upper || !lower || !end) return null;
  return { upper, lower, end, a: lower.getLocalPosition().length(), b: end.getLocalPosition().length() };
}

// Preserve the bend plane of the sampled animation while solving the endpoint.
export function solveLimb(chain, target, pole) {
  const { upper, lower, end, a, b } = chain;
  const origin = upper.getPosition();
  direction.sub2(target, origin);
  const distance = Math.max(Math.abs(a - b) + 0.015, Math.min(a + b - 0.008, direction.length()));
  if (direction.lengthSq() < 1e-8) return;
  direction.normalize();
  bend.sub2(pole ?? lower.getPosition(), origin);
  bend.addScaled(direction, -bend.dot(direction));
  if (bend.lengthSq() < 1e-5) {
    bend.copy(Math.abs(direction.y) > 0.9 ? Vec3.FORWARD : Vec3.UP);
    bend.addScaled(direction, -bend.dot(direction));
  }
  bend.normalize();
  const reach = (a * a + distance * distance - b * b) / (2 * distance);
  const height = Math.sqrt(Math.max(0, a * a - reach * reach));
  joint.copy(origin).addScaled(direction, reach).addScaled(bend, height);
  tip.copy(origin).addScaled(direction, distance);
  aim(upper, lower, joint);
  aim(lower, end, tip);
}
