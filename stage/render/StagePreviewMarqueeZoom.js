import * as THREE from 'three';
import { shownPartBox } from './StagePartTree.js';
import { zoomStagePreviewToRect } from './StagePreviewCameraControls.js';
import { pickStagePreviewPoint } from './StagePreviewPicking.js';

export function attachStagePreviewMarqueeZoom(rendererState) {
  if (!rendererState || rendererState.marqueeZoom) return rendererState?.marqueeZoom;
  const canvas = rendererState.renderer.domElement;
  const rectEl = document.createElement('div');
  rectEl.className = 'json-viewer-marquee-rect';
  rectEl.hidden = true;
  rendererState.canvasHost.appendChild(rectEl);
  const state = { active: false, dragging: false, startX: 0, startY: 0, rectEl };
  state.onPointerDown = (event) => {
    if (!state.active || event.button !== 0) return;
    event.preventDefault();
    state.dragging = true;
    state.startX = event.clientX;
    state.startY = event.clientY;
    updateRect(state, event.clientX, event.clientY);
    rectEl.hidden = false;
    canvas.setPointerCapture?.(event.pointerId);
  };
  state.onPointerMove = (event) => { if (state.dragging) updateRect(state, event.clientX, event.clientY); };
  state.onPointerUp = (event) => {
    if (!state.dragging) return;
    state.dragging = false;
    rectEl.hidden = true;
    applyZoom(rendererState, state, event.clientX, event.clientY);
  };
  canvas.addEventListener('pointerdown', state.onPointerDown);
  canvas.addEventListener('pointermove', state.onPointerMove);
  canvas.addEventListener('pointerup', state.onPointerUp);
  rendererState.marqueeZoom = state;
  return state;
}

export function setStagePreviewMarqueeActive(rendererState, active) {
  const state = rendererState?.marqueeZoom;
  if (!state) return;
  state.active = active;
  rendererState.renderer.domElement.classList.toggle('mode-marquee', active);
}

export function detachStagePreviewMarqueeZoom(rendererState) {
  const state = rendererState?.marqueeZoom;
  if (!state) return;
  const canvas = rendererState.renderer.domElement;
  canvas.removeEventListener('pointerdown', state.onPointerDown);
  canvas.removeEventListener('pointermove', state.onPointerMove);
  canvas.removeEventListener('pointerup', state.onPointerUp);
  state.rectEl.remove();
  rendererState.marqueeZoom = null;
}

function updateRect(state, x, y) {
  const left = Math.min(state.startX, x), top = Math.min(state.startY, y);
  const width = Math.abs(x - state.startX), height = Math.abs(y - state.startY);
  const canvasBounds = state.rectEl.parentElement.getBoundingClientRect();
  Object.assign(state.rectEl.style, { left: `${left - canvasBounds.left}px`, top: `${top - canvasBounds.top}px`, width: `${width}px`, height: `${height}px` });
}

function applyZoom(rendererState, state, endX, endY) {
  const width = Math.abs(endX - state.startX), height = Math.abs(endY - state.startY);
  if (width < 6 || height < 6) return;
  const rectLeft = Math.min(state.startX, endX), rectTop = Math.min(state.startY, endY);
  const rect = { left: rectLeft, top: rectTop, right: rectLeft + width, bottom: rectTop + height };
  zoomStagePreviewToRect(rendererState, rect, depthPointInRect(rendererState, rect));
}

// Perspective zoom needs a depth: use the object under the middle, else the median object inside the window.
function depthPointInRect(rendererState, rect) {
  const middle = pickStagePreviewPoint(rendererState, (rect.left + rect.right) / 2, (rect.top + rect.bottom) / 2);
  if (middle) return middle;
  const { camera, rootGroup, renderer } = rendererState;
  const bounds = renderer.domElement.getBoundingClientRect();
  const found = [];
  for (const object of rootGroup.children) {
    if (object.visible === false || object.userData.seeThrough) continue;
    const point = shownPartBox(object).getCenter(new THREE.Vector3());
    const ndc = point.clone().project(camera);
    const x = bounds.left + (ndc.x + 1) / 2 * bounds.width, y = bounds.top + (1 - ndc.y) / 2 * bounds.height;
    if (Math.abs(ndc.z) <= 1 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) found.push({ point, depth: point.distanceTo(camera.position) });
  }
  found.sort((a, b) => a.depth - b.depth);
  return found[Math.floor(found.length / 2)]?.point || null;
}
