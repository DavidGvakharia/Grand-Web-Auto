export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
export const lerp = (from, to, ratio) => from + (to - from) * ratio;
export const angleDelta = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;

export function rotate(v, q) {
  const x = 2 * (q.y * v.z - q.z * v.y);
  const y = 2 * (q.z * v.x - q.x * v.z);
  const z = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * x + q.y * z - q.z * y,
    y: v.y + q.w * y + q.z * x - q.x * z,
    z: v.z + q.w * z + q.x * y - q.y * x,
  };
}

export function yawRotation(yaw) {
  return { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) };
}
