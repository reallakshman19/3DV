import * as THREE from 'three';
import { VIEW_PRESETS } from './StageCameraMath.js';
import { STAGE_RENDER_PLAN_SCHEMA } from './StageRenderPlan.js';
import { createPreviewObject } from './StagePreviewGeometry.js';
import { disposeObjectTree } from './StagePreviewDisposal.js';
import {
  attachStagePreviewCameraControls,
  detachStagePreviewCameraControls,
  fitStagePreviewCamera,
  refitStagePreviewCamera,
  resetStagePreviewCamera,
  syncStagePreviewOrthoCamera,
} from './StagePreviewCameraControls.js';
import { attachStagePreviewPicking, detachStagePreviewPicking, isStagePreviewDrag, makeStageSelectionRefFromObject, pickStagePreviewObject, pickStagePreviewPoint } from './StagePreviewPicking.js';
import { attachStagePreviewMarqueeZoom, detachStagePreviewMarqueeZoom } from './StagePreviewMarqueeZoom.js';
import { attachStagePreviewBoxSelect, detachStagePreviewBoxSelect } from './StagePreviewBoxSelect.js';
import { attachStagePreviewMeasureTool, detachStagePreviewMeasureTool } from './StagePreviewMeasureTool.js';
import { disposeStagePreviewClip } from './StagePreviewClipTools.js';
import { buildStagePreviewBatches, disposeStagePreviewBatches, keepStagePreviewBatches, moveStagePreviewBatches, prepareStagePreviewBatches, touchStagePreviewBatches } from './StageDrawBatches.js';
import { AT_REST, createFrameLoop } from './StageFrameLoop.js';
import { keepSameParts, partMadeFrom } from './StagePartReuse.js';
import { forgetPartTree, shownPartBox } from './StagePartTree.js';
import { orderSeeThrough } from './StagePreviewSeeThrough.js';
import { disposeStagePreviewTags } from './StagePreviewTagTools.js';
import { clearStagePreviewSelection, markStagePreviewSelection } from './StagePreviewSelection.js';
import { collectObjectsForRef } from './StagePreviewVisibilityTools.js';

const SUPPORTED_RENDER_KINDS = ['CYLINDER', 'BOX', 'ELBOW', 'FACET_GROUP', 'UNKNOWN_DIAGNOSTIC', 'hidden'];

export function setStagePreviewExplode(rendererState, factor) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.explodeFactor = factor;
  applyExplode(rendererState);
  updateStagePreviewSelection(rendererState);
}

export function setStagePreviewProjection(rendererState, mode) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.projectionMode = mode === 'orthographic' ? 'orthographic' : 'perspective';
  if (rendererState.projectionMode === 'orthographic') syncStagePreviewOrthoCamera(rendererState);
  rendererState.camera = rendererState.projectionMode === 'orthographic' ? rendererState.orthoCamera : rendererState.perspCamera;
  refitStagePreviewCamera(rendererState);
  draw(rendererState);
  rendererState.onCameraUpdate?.(rendererState.camera);
}

// colors maps render entry ids to hex numbers; null restores the default colours. The caller redraws.
export function setStagePreviewColors(rendererState, colors) {
  if (!rendererState || rendererState.disposed) return;
  clearStagePreviewSelection(rendererState);
  rendererState.partColors = colors;
  for (const object of rendererState.rootGroup.children) {
    const { renderEntryId, baseColor } = object.userData;
    object.material.color.setHex(colors?.get(renderEntryId) ?? baseColor);
  }
  touchStagePreviewBatches(rendererState);
}

export function createStageThreePreviewRenderer(canvasHost) {
  canvasHost.querySelector('.json-viewer-webgl-canvas')?.remove();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020617);
  const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 10000);
  // logarithmicDepthBuffer eliminates Z-fighting on large industrial models by replacing the
  // standard 1/z depth distribution with log2, giving near-uniform precision across the full range.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, logarithmicDepthBuffer: true });
  renderer.domElement.className = 'json-viewer-webgl-canvas';

  const rootGroup = new THREE.Group(); // Holds the parts, but is not in the scene: the batches draw them.
  const selectionGroup = new THREE.Group();
  scene.add(selectionGroup, new THREE.AmbientLight(0xffffff, 0.7));
  const light = new THREE.DirectionalLight(0xffffff, 0.85);
  light.position.set(3, -4, 5); // Z-up: lights the faces seen in the ISO and front views.
  scene.add(light);

  canvasHost.appendChild(renderer.domElement);
  const state = createState(canvasHost, scene, camera, renderer, rootGroup, selectionGroup);
  orderSeeThrough(state);
  state.pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  state.frames = createFrameLoop((detail) => paint(state, detail));
  // Follows panel resizing, panel collapse and the bottom drawer as well as the window.
  state.resizeObserver = new ResizeObserver(() => resizeStagePreview(state));
  state.resizeObserver.observe(canvasHost);
  attachStagePreviewCameraControls(state);
  attachStagePreviewPicking(state, (ref) => state.selectionCallback?.(ref));
  attachStagePreviewMarqueeZoom(state);
  attachStagePreviewBoxSelect(state, (refs) => state.boxSelectCallback?.(refs));
  attachStagePreviewMeasureTool(state, (text) => state.measureCallback?.(text));
  // The coordinates under the pointer, once per frame, and not while something is being dragged.
  state.onHoverMove = (event) => {
    const idle = state.hoverAt === undefined;
    state.hoverAt = event.buttons || !state.hoverCallback ? null : { x: event.clientX, y: event.clientY };
    if (idle) requestAnimationFrame(() => { const at = state.hoverAt; state.hoverAt = undefined; if (at && !state.disposed) state.hoverCallback?.(pickStagePreviewPoint(state, at.x, at.y)); });
  };
  state.onCanvasClick = (event) => {
    if (isStagePreviewDrag(state, event)) return;
    state.canvasClickCallback?.({
      point: pointRecord(pickStagePreviewPoint(state, event.clientX, event.clientY)),
      ref: makeStageSelectionRefFromObject(pickStagePreviewObject(state, event.clientX, event.clientY)),
      pointAtDepthOf: (anchor) => pointRecord(stagePointAtDepth(state, event.clientX, event.clientY, anchor)),
    });
  };
  renderer.domElement.addEventListener('pointermove', state.onHoverMove);
  renderer.domElement.addEventListener('click', state.onCanvasClick);
  resizeStagePreview(state);
  return state;
}

export function setStagePreviewHoverCallback(rendererState, callback) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.hoverCallback = callback;
}

export function setStagePreviewMeasureCallback(rendererState, callback) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.measureCallback = callback;
}

export function setStagePreviewCanvasClickCallback(rendererState, callback) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.canvasClickCallback = callback;
}

export function renderStagePreview(rendererState, model, renderPlan) {
  if (!rendererState || rendererState.disposed) return;
  const isShown = model && renderPlan?.schema === STAGE_RENDER_PLAN_SCHEMA, entries = (isShown && renderPlan.entries) || [];
  const primitiveById = new Map((isShown && model.primitives ? model.primitives : []).map((primitive) => [primitive.id, primitive]));
  const kept = keepSameParts(rendererState, entries, primitiveById);
  keepStagePreviewBatches(rendererState, new Set(kept.values()));
  disposeObjectTree(rendererState.selectionGroup);
  forgetPartTree(rendererState.rootGroup);
  resetObjectIndex(rendererState);
  rendererState.markedObjects = [];
  if (!isShown) return draw(rendererState);

  const visibleBboxes = [];
  for (const entry of entries) addRenderEntry(rendererState, entry, primitiveById, visibleBboxes, kept);
  rendererState.partBboxes = visibleBboxes.filter(isBbox);
  rendererState.currentBbox = mergeBboxes(rendererState.partBboxes) || modelBbox(model);
  rendererState.lastModel = model;
  rendererState.lastRenderPlan = renderPlan;
  buildStagePreviewBatches(rendererState);
  if (rendererState.forceFit || !rendererState.cameraControls?.initialized) fitStagePreviewCamera(rendererState, rendererState.partBboxes, VIEW_PRESETS.iso);
  rendererState.forceFit = false;
  applyExplode(rendererState);
  updateStagePreviewSelection(rendererState, model);
}

export function setStagePreviewSelectionCallback(rendererState, callback) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.selectionCallback = callback;
}

export function setStagePreviewBoxSelectCallback(rendererState, callback) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.boxSelectCallback = callback;
}

export function updateStagePreviewSelection(rendererState, model = rendererState?.lastModel) {
  if (!rendererState || rendererState.disposed) return;
  disposeObjectTree(rendererState.selectionGroup);
  markStagePreviewSelection(rendererState, model, selectedRefs(rendererState));
  draw(rendererState);
}

export function fitStagePreviewToModel(rendererState, model = rendererState?.lastModel) {
  fitStagePreviewCamera(rendererState, [modelBbox(model)].filter(isBbox));
}

export function fitStagePreviewToRenderPlan(rendererState, renderPlan = rendererState?.lastRenderPlan) {
  fitStagePreviewCamera(rendererState, (renderPlan?.entries || []).filter((entry) => entry.output !== 'hidden').map((entry) => entry.bboxWorld).filter(isBbox));
}

export function fitStagePreviewToSelection(rendererState, model = rendererState?.lastModel, refs = rendererState?.selectedRef) {
  const bboxes = (Array.isArray(refs) ? refs : [refs]).map((ref) => selectedBbox(model, ref) || drawnBbox(rendererState, model, ref)).filter(isBbox);
  fitStagePreviewCamera(rendererState, bboxes.length ? bboxes : rendererState?.partBboxes);
}

export function resetStagePreview(rendererState) {
  resetStagePreviewCamera(rendererState);
}

// Draws at once, so that the picture can be read right after. Everything else asks the frame loop for the next frame.
export function requestStagePreviewRender(rendererState) {
  if (!rendererState || rendererState.disposed) return;
  rendererState.frames.now();
}

export function disposeStageThreePreviewRenderer(rendererState) {
  if (!rendererState || rendererState.disposed) return;
  detachStagePreviewPicking(rendererState);
  detachStagePreviewCameraControls(rendererState);
  detachStagePreviewMarqueeZoom(rendererState);
  detachStagePreviewBoxSelect(rendererState);
  detachStagePreviewMeasureTool(rendererState);
  rendererState.renderer.domElement.removeEventListener('pointermove', rendererState.onHoverMove);
  rendererState.renderer.domElement.removeEventListener('click', rendererState.onCanvasClick);
  rendererState.resizeObserver.disconnect();
  rendererState.frames.stop();
  disposeStagePreviewClip(rendererState);
  disposeStagePreviewTags(rendererState);
  disposeStagePreviewBatches(rendererState);
  disposeObjectTree(rendererState.rootGroup);
  disposeObjectTree(rendererState.selectionGroup);
  rendererState.renderer.dispose();
  rendererState.renderer.domElement.remove();
  rendererState.disposed = true;
}

function createState(canvasHost, scene, camera, renderer, rootGroup, selectionGroup) {
  const orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 100000);
  return {
    canvasHost, scene, camera, renderer, rootGroup, selectionGroup,
    perspCamera: camera,
    orthoCamera,
    projectionMode: 'perspective',
    selectedRef: null,
    selectedRefs: [],
    selectionCallback: null,
    boxSelectCallback: null,
    hoverCallback: null,
    measureCallback: null,
    canvasClickCallback: null,
    disposed: false,
    forceFit: true,
    currentBbox: null,
    partBboxes: [],
    markedObjects: [],
    lastModel: null,
    lastRenderPlan: null,
    objectIndex: createObjectIndex(),
    clipGroup: null,
    tagGroup: null,
  };
}

function addRenderEntry(state, entry, primitiveById, visibleBboxes, kept) {
  if (entry.output === 'hidden') return;
  const primitive = primitiveById.get(entry.primitiveId), object = kept.get(entry.primitiveId) || createPreviewObject(entry, primitive);
  if (!object) return;
  object.userData.madeFrom = partMadeFrom(entry, primitive);
  object.userData.baseColor = object.material.color.getHex();
  object.userData.originalPosition = object.position.clone();
  object.userData.renderEntryId = entry.id;
  object.userData.stageRenderEntryId = entry.id;
  object.userData.primitiveId = entry.primitiveId || '';
  object.userData.componentId = entry.componentId || '';
  object.userData.nodeId = entry.nodeId || '';
  state.rootGroup.add(object);
  addToIndex(state.objectIndex, entry, object);
  if (entry.bboxWorld) visibleBboxes.push(entry.bboxWorld);
}

function addToIndex(index, entry, object) {
  if (entry.primitiveId) index.primitiveId.set(entry.primitiveId, object);
  pushIndex(index.componentId, entry.componentId, object);
  pushIndex(index.nodeId, entry.nodeId, object);
}

function selectedBbox(model, ref) {
  if (!model || !ref) return null;
  if (ref.type === 'node') return model.hierarchy?.nodes?.find((item) => item.id === ref.id)?.bboxWorld;
  if (ref.type === 'component') return model.components?.find((item) => item.id === ref.id)?.bboxWorld;
  if (ref.type === 'primitive') return model.primitives?.find((item) => item.id === ref.id)?.transform?.bboxWorld;
  return modelBbox(model);
}

// ATT hierarchy nodes carry no bboxWorld, so measure what is drawn for them.
function drawnBbox(rendererState, model, ref) {
  if (!ref || ref.type === 'root') return null;
  const box = new THREE.Box3();
  for (const object of collectObjectsForRef(rendererState, model, ref)) box.union(shownPartBox(object));
  return box.isEmpty() ? null : [...box.min.toArray(), ...box.max.toArray()];
}

function selectedRefs(rendererState) {
  const refs = Array.isArray(rendererState?.selectedRefs) && rendererState.selectedRefs.length ? rendererState.selectedRefs : [rendererState?.selectedRef];
  return refs.filter((ref) => ref?.type && ref?.id);
}

function modelBbox(model) {
  const bboxes = [...(model?.components || []), ...(model?.hierarchy?.nodes || [])].map((item) => item.bboxWorld).filter(Boolean);
  return mergeBboxes(bboxes);
}

function mergeBboxes(bboxes) {
  if (!bboxes?.length) return null;
  return bboxes.reduce((box, next) => [
    Math.min(box[0], next[0]), Math.min(box[1], next[1]), Math.min(box[2], next[2]),
    Math.max(box[3], next[3]), Math.max(box[4], next[4]), Math.max(box[5], next[5]),
  ]);
}

function resizeStagePreview(state) {
  const width = Math.max(state.canvasHost.clientWidth || 1, 1);
  const height = Math.max(state.canvasHost.clientHeight || 1, 1);
  const aspect = width / height;
  state.perspCamera.aspect = aspect;
  state.perspCamera.updateProjectionMatrix();
  if (state.projectionMode === 'orthographic') syncStagePreviewOrthoCamera(state);
  state.renderer.setSize(width, height, false);
  if (state.frames) state.frames.now(); // Changing the size clears the picture.
}

function draw(state) { state.frames.request(); }

// detail: how fine this frame is, see StageFrameLoop.js.
function paint(state, { scale, minPixels } = AT_REST) {
  if (state.disposed) return;
  const ratio = state.pixelRatio * scale;
  if (state.renderer.getPixelRatio() !== ratio) state.renderer.setPixelRatio(ratio);
  prepareStagePreviewBatches(state, minPixels);
  state.renderer.render(state.scene, state.camera);
  if (state.cameraMoved) { state.cameraMoved = false; state.onCameraUpdate?.(state.camera); }
}

function applyExplode(state) {
  const factor = state.explodeFactor || 0;
  if (!factor && !state.exploded) return;
  state.exploded = Boolean(factor);
  const axis = state.explodeAxis || 'radial';
  if (!state.currentBbox) return;
  const center = new THREE.Vector3(
    (state.currentBbox[0] + state.currentBbox[3]) / 2,
    (state.currentBbox[1] + state.currentBbox[4]) / 2,
    (state.currentBbox[2] + state.currentBbox[5]) / 2,
  );
  
  const bboxSize = new THREE.Vector3(
    state.currentBbox[3] - state.currentBbox[0],
    state.currentBbox[4] - state.currentBbox[1],
    state.currentBbox[5] - state.currentBbox[2],
  );
  const explodeScale = Math.max(bboxSize.length() / 4, 1);

  state.rootGroup.children.forEach(obj => {
    if (obj.userData.originalPosition) {
      if (factor === 0) {
        obj.position.copy(obj.userData.originalPosition);
      } else {
        const dir = new THREE.Vector3().subVectors(obj.userData.originalPosition, center);
        if (axis === 'x') { dir.y = 0; dir.z = 0; }
        else if (axis === 'y') { dir.x = 0; dir.z = 0; }
        else if (axis === 'z') { dir.x = 0; dir.y = 0; }
        
        if (dir.lengthSq() < 1e-10) return;
        obj.position.copy(obj.userData.originalPosition).addScaledVector(dir.normalize(), factor * 0.01 * explodeScale);
      }
      obj.updateMatrixWorld(true);
    }
  });
  forgetPartTree(state.rootGroup);
  moveStagePreviewBatches(state);
}

function createObjectIndex() {
  return { primitiveId: new Map(), componentId: new Map(), nodeId: new Map() };
}

function resetObjectIndex(state) {
  state.objectIndex = createObjectIndex();
}

function pushIndex(map, key, object) {
  if (!key) return;
  if (!map.has(key)) map.set(key, []);
  map.get(key).push(object);
}

function pointRecord(point) {
  return point ? { x: point.x, y: point.y, z: point.z } : null;
}

// Screen point projected onto the camera-facing plane through anchor, for tag labels placed in empty space.
function stagePointAtDepth(state, clientX, clientY, anchor) {
  const bounds = state.renderer.domElement.getBoundingClientRect();
  const pointer = new THREE.Vector2(
    ((clientX - bounds.left) / Math.max(bounds.width, 1)) * 2 - 1,
    -(((clientY - bounds.top) / Math.max(bounds.height, 1)) * 2 - 1),
  );
  const raycaster = new THREE.Raycaster();
  const normal = new THREE.Vector3();
  state.camera.getWorldDirection(normal);
  const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(anchor.x, anchor.y, anchor.z));
  raycaster.setFromCamera(pointer, state.camera);
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}

export { SUPPORTED_RENDER_KINDS };

function isBbox(bbox) {
  return Array.isArray(bbox) && bbox.length === 6 && bbox.every(Number.isFinite);
}
