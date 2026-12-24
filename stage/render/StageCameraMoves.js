import * as THREE from 'three';
import { boundsCenter, boundsOf, viewAxes } from './StageCameraMath.js';
import { pickStagePreviewPoint } from './StagePreviewPicking.js';

/**
 * Functionality: turns, shifts and zooms the Stage preview camera from distances on the screen.
 * Parameters: the camera controls { yaw, pitch, radius, target, pivot, rendererState }.
 * Outputs: changed controls. The caller places the camera.
 * Fallback: with nothing under the pointer, what else is in view sets the pace. With the whole model behind, it stays as it was.
 */

const MIN_RADIUS = 0.001, MAX_RADIUS = 1e8, LOOK_ROUND = [0.1, 0.3, 0.5, 0.7, 0.9];

// What is under the pointer sets the pace: it is what the view turns around, what a shift holds on to, and what a zoom goes to.
// The camera itself does not move here.
export function aimAt(controls, clientX, clientY) {
  const { rendererState } = controls, point = pickStagePreviewPoint(rendererState, clientX, clientY);
  controls.pivot = point;
  if (rendererState.projectionMode === 'orthographic') return;
  const back = new THREE.Vector3().fromArray(viewAxes(controls.yaw, controls.pitch).back), nearness = (at) => at.clone().sub(controls.target).dot(back);
  const nearer = point ? nearness(point) : middleOf(pointsInView(controls).map(nearness));
  if (nearer === undefined || controls.radius - nearer < MIN_RADIUS) return;
  controls.target.addScaledVector(back, nearer);
  controls.radius -= nearer;
}

function pointsInView(controls) {
  const { left, top, width, height } = canvasBounds(controls), { rendererState } = controls;
  const found = LOOK_ROUND.flatMap((x) => LOOK_ROUND.map((y) => pickStagePreviewPoint(rendererState, left + x * width, top + y * height))).filter(Boolean);
  // Thin pipes far away are easily missed. The middle of the model then has to do.
  return found.length ? found : [new THREE.Vector3().fromArray(boundsCenter(boundsOf(rendererState.currentBbox)))];
}
function middleOf(numbers) { return numbers.sort((a, b) => a - b)[numbers.length >> 1]; }

// Dragging the full height of the view turns the model once, and the near side follows the cursor.
export function orbit(controls, dx, dy) {
  const perPixel = (2 * Math.PI) / canvasBounds(controls).height, pivot = controls.pivot || controls.target, before = axesOf(controls), way = controls.target.clone().sub(pivot);
  const inView = before.map((axis) => way.dot(axis));
  controls.yaw -= dx * perPixel;
  controls.pitch = Math.min(Math.max(controls.pitch + dy * perPixel, -Math.PI / 2), Math.PI / 2);
  // The pivot keeps its place on the screen.
  if (controls.pivot) controls.target.copy(axesOf(controls).reduce((sum, axis, i) => sum.addScaledVector(axis, inView[i]), pivot.clone()));
}

export function pan(controls, dx, dy) {
  const unit = unitsPerPixel(controls);
  moveTarget(controls, -dx * unit, dy * unit);
}

export function zoomAt(controls, clientX, clientY, factor) {
  const bounds = canvasBounds(controls);
  const before = unitsPerPixel(controls);
  controls.radius = clampRadius(controls.radius * factor);
  const shift = before - unitsPerPixel(controls);
  moveTarget(controls, (clientX - bounds.left - bounds.width / 2) * shift, (bounds.top + bounds.height / 2 - clientY) * shift);
}

export function moveTarget(controls, alongRight, alongUp) {
  const [right, up] = axesOf(controls);
  controls.target.addScaledVector(right, alongRight).addScaledVector(up, alongUp);
}

export function unitsPerPixel(controls) {
  return (2 * controls.radius * Math.tan(fovOf(controls.rendererState.perspCamera) / 2)) / canvasBounds(controls).height;
}

export function canvasBounds(controls) {
  const { left, top, width, height } = controls.rendererState.renderer.domElement.getBoundingClientRect();
  return { left, top, width: Math.max(width, 1), height: Math.max(height, 1) };
}

export function fovOf(camera) { return THREE.MathUtils.degToRad(camera.fov); }
export function clampRadius(radius) { return Math.min(Math.max(radius, MIN_RADIUS), MAX_RADIUS); }
export function axesOf({ yaw, pitch }) { const { right, up, back } = viewAxes(yaw, pitch); return [right, up, back].map((axis) => new THREE.Vector3().fromArray(axis)); }
