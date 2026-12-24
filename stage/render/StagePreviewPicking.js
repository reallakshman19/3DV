import * as THREE from 'three';
import { nearestPartHit } from './StagePartTree.js';

export function attachStagePreviewPicking(rendererState, onSelect) {
  if (!rendererState || rendererState.picking) return rendererState?.picking;
  const canvas = rendererState.renderer.domElement;
  const picking = { onSelect, startX: 0, startY: 0 };
  picking.onPointerDown = (event) => {
    picking.startX = event.clientX;
    picking.startY = event.clientY;
  };
  picking.onClick = (event) => {
    if (dragDistance(picking, event) > 6) return;
    const ref = makeStageSelectionRefFromObject(pickStagePreviewObject(rendererState, event.clientX, event.clientY));
    if (ref) picking.onSelect?.({ ...ref, additive: event.ctrlKey || event.shiftKey || event.metaKey, partOnly: event.altKey });
  };
  canvas.addEventListener('pointerdown', picking.onPointerDown);
  canvas.addEventListener('click', picking.onClick);
  rendererState.picking = picking;
  return picking;
}

export function detachStagePreviewPicking(rendererState) {
  const picking = rendererState?.picking;
  if (!picking) return;
  const canvas = rendererState.renderer.domElement;
  canvas.removeEventListener('pointerdown', picking.onPointerDown);
  canvas.removeEventListener('click', picking.onClick);
  rendererState.picking = null;
}

export function pickStagePreviewObject(rendererState, clientX, clientY) {
  return stagePreviewHit(rendererState, clientX, clientY)?.object || null;
}

export function pickStagePreviewPoint(rendererState, clientX, clientY) {
  return stagePreviewHit(rendererState, clientX, clientY)?.point || null;
}

// The nearest part that is shown at a place on the screen: { object, point }.
export function stagePreviewHit(rendererState, clientX, clientY) {
  if (!rendererState?.rootGroup) return null;
  // A click goes through see-through parts to what stands behind.
  return nearestPartHit(rendererState.rootGroup, stagePreviewRay(rendererState, clientX, clientY), (hit) => isHitShown(rendererState, hit), (hit) => !hit.object.userData.seeThrough);
}

export function stagePreviewRay(rendererState, clientX, clientY) {
  const bounds = rendererState.renderer.domElement.getBoundingClientRect();
  const pointer = new THREE.Vector2(
    ((clientX - bounds.left) / Math.max(bounds.width, 1)) * 2 - 1,
    -(((clientY - bounds.top) / Math.max(bounds.height, 1)) * 2 - 1),
  );
  const raycaster = new THREE.Raycaster();
  raycaster.params.Line.threshold = Math.max((rendererState.cameraControls?.radius || 1) * 0.01, 0.02);
  raycaster.setFromCamera(pointer, rendererState.camera);
  return raycaster;
}

// The raycaster also returns hidden meshes and points cut away by clipping, which the user cannot see.
function isHitShown(rendererState, hit) {
  if (hit.object.visible === false) return false;
  return (rendererState.renderer.clippingPlanes || []).every((plane) => plane.distanceToPoint(hit.point) >= 0);
}

export function makeStageSelectionRefFromObject(object) {
  const data = firstStageData(object);
  if (!data) return null;
  if (data.primitiveId) return { type: 'primitive', id: data.primitiveId };
  if (data.componentId) return { type: 'component', id: data.componentId };
  if (data.nodeId) return { type: 'node', id: data.nodeId };
  return null;
}

function firstStageData(object) {
  let current = object;
  while (current) {
    const data = current.userData || {};
    if (data.primitiveId || data.componentId || data.nodeId) return data;
    current = current.parent;
  }
  return null;
}

export function isStagePreviewDrag(rendererState, event) {
  return Boolean(rendererState?.picking) && dragDistance(rendererState.picking, event) > 6;
}

function dragDistance(picking, event) {
  return Math.hypot(event.clientX - picking.startX, event.clientY - picking.startY);
}
