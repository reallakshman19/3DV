import * as THREE from 'three';
import { VIEW_PRESETS, boundsCenter, boundsOf, boundsRadius, fitView, presetForView, viewAxes, wheelZoomFactor } from './StageCameraMath.js';

/**
 * Functionality: orbit, pan, zoom, fit, presets and view history for the Stage preview camera.
 * Parameters: the renderer state created by StageThreePreviewRenderer.
 * Outputs: positioned perspective and orthographic cameras, redrawn at most once per frame while dragging.
 * Fallback: calls without attached controls are ignored.
 *
 * Left drag follows the active tool. In every tool, right drag orbits and middle drag pans.
 * On touch, one finger orbits (or pans with the Pan tool) and two fingers pan and zoom.
 */

const MIN_RADIUS = 0.001;
const MAX_RADIUS = 1e8;
const WHEEL_SETTLE_MS = 400;
const HISTORY_MAX = 32;

export function attachStagePreviewCameraControls(rendererState) {
  if (!rendererState || rendererState.cameraControls) return rendererState?.cameraControls;
  const canvas = rendererState.renderer.domElement;
  const controls = {
    rendererState, ...VIEW_PRESETS.iso,
    target: new THREE.Vector3(), radius: 10,
    lastFit: [], fittedView: null,
    mode: 'select', initialized: false,
    pointers: new Map(), action: '', moved: false,
    frameId: null, wheelTimer: null,
    viewHistory: [], viewHistoryIndex: -1,
  };
  controls.onPointerDown = (event) => pointerDown(event, controls);
  controls.onPointerMove = (event) => pointerMove(event, controls);
  controls.onPointerUp = (event) => pointerUp(event, controls);
  controls.onWheel = (event) => wheel(event, controls);
  controls.onContextMenu = (event) => event.preventDefault();
  controls.onMouseDown = (event) => { if (event.button === 1) event.preventDefault(); }; // No autoscroll while panning.
  canvas.addEventListener('pointerdown', controls.onPointerDown);
  window.addEventListener('pointermove', controls.onPointerMove);
  window.addEventListener('pointerup', controls.onPointerUp);
  window.addEventListener('pointercancel', controls.onPointerUp);
  canvas.addEventListener('wheel', controls.onWheel, { passive: false });
  canvas.addEventListener('contextmenu', controls.onContextMenu);
  canvas.addEventListener('mousedown', controls.onMouseDown);
  rendererState.cameraControls = controls;
  return controls;
}

export function detachStagePreviewCameraControls(rendererState) {
  const controls = rendererState?.cameraControls;
  if (!controls) return;
  cancelAnimationFrame(controls.frameId);
  clearTimeout(controls.wheelTimer);
  const canvas = rendererState.renderer.domElement;
  canvas.removeEventListener('pointerdown', controls.onPointerDown);
  window.removeEventListener('pointermove', controls.onPointerMove);
  window.removeEventListener('pointerup', controls.onPointerUp);
  window.removeEventListener('pointercancel', controls.onPointerUp);
  canvas.removeEventListener('wheel', controls.onWheel);
  canvas.removeEventListener('contextmenu', controls.onContextMenu);
  canvas.removeEventListener('mousedown', controls.onMouseDown);
  rendererState.cameraControls = null;
}

// Fits a list of [minX..maxZ] boxes. Keeps the viewing direction unless view gives another { yaw, pitch }.
export function fitStagePreviewCamera(rendererState, bboxes, view) {
  const controls = rendererState?.cameraControls || attachStagePreviewCameraControls(rendererState);
  if (!controls) return;
  changeView(controls, () => {
    const { perspCamera, projectionMode } = rendererState;
    Object.assign(controls, view);
    controls.lastFit = bboxes;
    const fit = fitView(bboxes, { yaw: controls.yaw, pitch: controls.pitch, fovRad: fovOf(perspCamera), aspect: perspCamera.aspect, orthographic: projectionMode === 'orthographic' });
    controls.target.fromArray(fit.target);
    controls.radius = clampRadius(fit.radius);
    controls.initialized = true;
  });
  controls.fittedView = controls.viewHistory[controls.viewHistoryIndex];
}

// The two projections need different framing, so a view that was just fitted is fitted again after switching.
export function refitStagePreviewCamera(rendererState) {
  const controls = rendererState?.cameraControls;
  if (!controls?.fittedView) return;
  settleView(controls);
  if (controls.viewHistory[controls.viewHistoryIndex] === controls.fittedView) fitStagePreviewCamera(rendererState, controls.lastFit);
}

export function resetStagePreviewCamera(rendererState) {
  if (rendererState?.cameraControls) fitStagePreviewCamera(rendererState, rendererState.cameraControls.lastFit, VIEW_PRESETS.iso);
}

export function setStagePreviewCameraMode(rendererState, mode) {
  const controls = rendererState?.cameraControls;
  if (!controls) return;
  controls.mode = ['orbit', 'pan', 'select'].includes(mode) ? mode : 'orbit';
  for (const name of ['orbit', 'pan']) rendererState.renderer.domElement.classList.toggle(`mode-${name}`, controls.mode === name);
}

export function setStagePreviewView(rendererState, preset) {
  const view = VIEW_PRESETS[preset];
  if (view && rendererState?.cameraControls) fitStagePreviewCamera(rendererState, rendererState.partBboxes, view);
}

export function activeStagePreviewView(rendererState) {
  const controls = rendererState?.cameraControls;
  return controls ? presetForView(controls.yaw, controls.pitch) : '';
}

// Fills the view with a screen rectangle. depthPoint is a model point the user is looking at inside it.
export function zoomStagePreviewToRect(rendererState, rect, depthPoint) {
  const controls = rendererState?.cameraControls;
  if (!controls) return;
  changeView(controls, () => {
    const bounds = canvasBounds(controls);
    const back = new THREE.Vector3().fromArray(viewAxes(controls.yaw, controls.pitch).back);
    const nearer = depthPoint ? depthPoint.clone().sub(controls.target).dot(back) : 0;
    const depthScale = rendererState.projectionMode === 'orthographic' ? 1 : Math.max(1 - nearer / controls.radius, 1e-6);
    const unit = unitsPerPixel(controls) * depthScale;
    moveTarget(controls, ((rect.left + rect.right) / 2 - bounds.left - bounds.width / 2) * unit, (bounds.top + bounds.height / 2 - (rect.top + rect.bottom) / 2) * unit);
    controls.target.addScaledVector(back, nearer);
    const share = Math.max((rect.right - rect.left) / bounds.width, (rect.bottom - rect.top) / bounds.height);
    controls.radius = clampRadius(controls.radius * depthScale * share);
  });
}

export function stepStagePreviewCameraHistory(rendererState, direction) {
  const controls = rendererState?.cameraControls;
  if (!controls) return false;
  settleView(controls);
  const view = controls.viewHistory[controls.viewHistoryIndex + (direction === 'prev' ? -1 : 1)];
  if (!view) return false;
  controls.viewHistoryIndex += direction === 'prev' ? -1 : 1;
  Object.assign(controls, { yaw: view.yaw, pitch: view.pitch, radius: view.radius });
  controls.target.copy(view.target);
  updateCamera(controls);
  return true;
}

// Matches the orthographic frame to what the perspective camera shows at the target.
export function syncStagePreviewOrthoCamera(rendererState) {
  const { cameraControls: controls, perspCamera, orthoCamera, currentBbox } = rendererState;
  if (!controls) return;
  const halfHeight = controls.radius * Math.tan(fovOf(perspCamera) / 2);
  // Stand outside the whole model, so zooming in does not slice off what is in front of the target.
  const bounds = boundsOf(currentBbox);
  const reach = controls.target.distanceTo(new THREE.Vector3().fromArray(boundsCenter(bounds))) + boundsRadius(bounds) * 1.5 + controls.radius;
  Object.assign(orthoCamera, { left: -halfHeight * perspCamera.aspect, right: halfHeight * perspCamera.aspect, top: halfHeight, bottom: -halfHeight, near: 0, far: reach * 2 });
  orthoCamera.quaternion.copy(perspCamera.quaternion);
  orthoCamera.position.fromArray(viewAxes(controls.yaw, controls.pitch).back).multiplyScalar(reach).add(controls.target);
  orthoCamera.updateProjectionMatrix();
}

function pointerDown(event, controls) {
  const touch = event.pointerType === 'touch';
  const action = touch ? touchAction(controls) : { 0: controls.mode, 1: 'pan', 2: 'orbit' }[event.button];
  if (!touch && (!action || action === 'select' || controls.pointers.size)) return;
  event.preventDefault();
  controls.action = action;
  controls.moved = false;
  controls.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  event.currentTarget.setPointerCapture?.(event.pointerId);
}

function touchAction({ mode, rendererState }) {
  if (rendererState.marqueeZoom?.active || rendererState.boxSelect?.active) return 'select';
  return mode === 'pan' ? 'pan' : 'orbit';
}

function pointerMove(event, controls) {
  const pointer = controls.pointers.get(event.pointerId);
  if (!pointer) return;
  event.preventDefault();
  const before = gesture(controls);
  pointer.x = event.clientX;
  pointer.y = event.clientY;
  const after = gesture(controls);
  const dx = after.x - before.x, dy = after.y - before.y;
  if (controls.pointers.size > 1) {
    pan(controls, dx, dy);
    if (after.spread > 0 && before.spread > 0) zoomAt(controls, after.x, after.y, before.spread / after.spread);
  } else if (controls.action === 'pan') pan(controls, dx, dy);
  else if (controls.action === 'orbit') orbit(controls, dx, dy);
  else return;
  controls.moved = true;
  requestFrame(controls);
}

function pointerUp(event, controls) {
  if (!controls.pointers.delete(event.pointerId) || controls.pointers.size) return;
  if (controls.moved) recordView(controls);
  controls.moved = false;
}

function wheel(event, controls) {
  event.preventDefault();
  zoomAt(controls, event.clientX, event.clientY, wheelZoomFactor(event, canvasBounds(controls).height));
  requestFrame(controls);
  clearTimeout(controls.wheelTimer);
  controls.wheelTimer = setTimeout(() => settleView(controls), WHEEL_SETTLE_MS);
}

function gesture(controls) {
  const [a, b] = controls.pointers.values();
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, spread: Math.hypot(a.x - b.x, a.y - b.y) } : { x: a.x, y: a.y, spread: 0 };
}

// Dragging the full height of the view turns the model once, and the near side follows the cursor.
function orbit(controls, dx, dy) {
  const perPixel = (2 * Math.PI) / canvasBounds(controls).height;
  controls.yaw -= dx * perPixel;
  controls.pitch = Math.min(Math.max(controls.pitch + dy * perPixel, -Math.PI / 2), Math.PI / 2);
}

function pan(controls, dx, dy) {
  const unit = unitsPerPixel(controls);
  moveTarget(controls, -dx * unit, dy * unit);
}

function zoomAt(controls, clientX, clientY, factor) {
  const bounds = canvasBounds(controls);
  const before = unitsPerPixel(controls);
  controls.radius = clampRadius(controls.radius * factor);
  const shift = before - unitsPerPixel(controls);
  moveTarget(controls, (clientX - bounds.left - bounds.width / 2) * shift, (bounds.top + bounds.height / 2 - clientY) * shift);
}

function moveTarget(controls, alongRight, alongUp) {
  const { right, up } = viewAxes(controls.yaw, controls.pitch);
  controls.target.addScaledVector(new THREE.Vector3().fromArray(right), alongRight);
  controls.target.addScaledVector(new THREE.Vector3().fromArray(up), alongUp);
}

function unitsPerPixel(controls) {
  return (2 * controls.radius * Math.tan(fovOf(controls.rendererState.perspCamera) / 2)) / canvasBounds(controls).height;
}

function canvasBounds(controls) {
  const { left, top, width, height } = controls.rendererState.renderer.domElement.getBoundingClientRect();
  return { left, top, width: Math.max(width, 1), height: Math.max(height, 1) };
}

function requestFrame(controls) {
  controls.frameId ??= requestAnimationFrame(() => updateCamera(controls));
}

function updateCamera(controls) {
  cancelAnimationFrame(controls.frameId);
  controls.frameId = null;
  const state = controls.rendererState;
  const { perspCamera } = state;
  const [right, up, back] = Object.values(viewAxes(controls.yaw, controls.pitch)).map((axis) => new THREE.Vector3().fromArray(axis));
  const sceneRadius = boundsRadius(boundsOf(state.currentBbox));
  // The logarithmic depth buffer keeps this near/far range free of Z-fighting.
  perspCamera.near = Math.max(Math.min(controls.radius / 1000, sceneRadius / 10000), 0.001);
  perspCamera.far = Math.max(controls.radius + sceneRadius * 6, controls.radius * 20, 5000);
  perspCamera.position.copy(controls.target).addScaledVector(back, controls.radius);
  perspCamera.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, back));
  perspCamera.updateProjectionMatrix();
  if (state.projectionMode === 'orthographic') syncStagePreviewOrthoCamera(state);
  state.renderer.render(state.scene, state.camera);
  state.onCameraUpdate?.(state.camera);
}

// Also for views from outside this file, such as a saved view: draws it and adds it to the history.
export function changeView(controls, change) {
  settleView(controls);
  change();
  updateCamera(controls);
  recordView(controls);
}

// Records a wheel zoom that has not reached its settle delay yet.
function settleView(controls) {
  if (!controls.wheelTimer) return;
  clearTimeout(controls.wheelTimer);
  controls.wheelTimer = null;
  recordView(controls);
}

// History holds settled views, with the current one at viewHistoryIndex.
function recordView(controls) {
  const view = { yaw: controls.yaw, pitch: controls.pitch, radius: controls.radius, target: controls.target.clone() };
  const current = controls.viewHistory[controls.viewHistoryIndex];
  if (current && current.yaw === view.yaw && current.pitch === view.pitch && current.radius === view.radius && current.target.equals(view.target)) return;
  controls.viewHistory = [...controls.viewHistory.slice(0, controls.viewHistoryIndex + 1), view].slice(-HISTORY_MAX);
  controls.viewHistoryIndex = controls.viewHistory.length - 1;
}

function fovOf(camera) {
  return THREE.MathUtils.degToRad(camera.fov);
}

function clampRadius(radius) {
  return Math.min(Math.max(radius, MIN_RADIUS), MAX_RADIUS);
}
