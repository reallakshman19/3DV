import { viewAxes } from '../render/StageCameraMath.js';

/**
 * Functionality: turns the camera of a saved view into that of Navisworks and back.
 * Parameters: { yaw, pitch, radius, target } in model units; or an eye point, a quaternion { a, b, c, d } with d as its real
 * part, and the way to the point looked at. Navisworks looks along the negative third axis of the rotation.
 * Outputs: eye and quaternion, a camera, and points of the redline plane. That plane stands at distance 1 in front of the eye,
 * so its numbers are sideways and upward distance divided by depth. In a parallel view they are the distances themselves.
 * Fallback: a tilted Navisworks camera is set upright, because this viewer has no tilt.
 */

export const FIELD_OF_VIEW = Math.PI / 4; // Of this viewer, from top to bottom.

export function navisEye({ yaw, pitch, radius, target }) {
  const { right, up, back } = viewAxes(yaw, pitch);
  return { eye: target.map((value, axis) => value + back[axis] * radius), rotation: quaternion(right, up, back) };
}

export function cameraFromNavis(eye, rotation, depth) {
  const { right, back } = axesOf(rotation);
  // The sideways axis tells the direction also when the camera looks straight down.
  const yaw = Math.hypot(right[0], right[1]) > 1e-6 ? Math.atan2(-right[0], right[1]) : Math.atan2(back[1], back[0]);
  return { yaw, pitch: Math.asin(Math.min(Math.max(back[2], -1), 1)), radius: depth, target: eye.map((value, axis) => value - back[axis] * depth) };
}

export function isTilted(rotation) { return Math.abs(axesOf(rotation).right[2]) > 0.01; }

export function depthOf(point, eye, rotation) {
  const { back } = axesOf(rotation);
  return back.reduce((sum, value, axis) => sum - value * (point[axis] - eye[axis]), 0);
}

export function redlinePoint(point, eye, rotation, parallel) {
  const { right, up } = axesOf(rotation), scale = parallel ? 1 : Math.max(depthOf(point, eye, rotation), 1e-9), way = point.map((value, axis) => value - eye[axis]);
  const along = (axis) => axis.reduce((sum, value, i) => sum + value * way[i], 0) / scale;
  return { x: along(right), y: along(up) };
}

export function pointFromRedline({ x, y }, depth, eye, rotation, parallel) {
  const { right, up, back } = axesOf(rotation), scale = parallel ? 1 : depth;
  return eye.map((value, axis) => value - back[axis] * depth + (right[axis] * x + up[axis] * y) * scale);
}

function axesOf({ a, b, c, d }) {
  return { right: [1 - 2 * (b * b + c * c), 2 * (a * b + c * d), 2 * (a * c - b * d)], up: [2 * (a * b - c * d), 1 - 2 * (a * a + c * c), 2 * (b * c + a * d)], back: [2 * (a * c + b * d), 2 * (b * c - a * d), 1 - 2 * (a * a + b * b)] };
}

function quaternion([m00, m10, m20], [m01, m11, m21], [m02, m12, m22]) {
  const trace = m00 + m11 + m22;
  if (trace > 0) { const s = Math.sqrt(trace + 1) * 2; return { a: (m21 - m12) / s, b: (m02 - m20) / s, c: (m10 - m01) / s, d: s / 4 }; }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return { a: s / 4, b: (m01 + m10) / s, c: (m02 + m20) / s, d: (m21 - m12) / s }; }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return { a: (m01 + m10) / s, b: s / 4, c: (m12 + m21) / s, d: (m02 - m20) / s }; }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return { a: (m02 + m20) / s, b: (m12 + m21) / s, c: s / 4, d: (m10 - m01) / s };
}
