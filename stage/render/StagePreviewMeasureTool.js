import * as THREE from 'three';
import { betweenLines } from './StageLineDistance.js';
import { isStagePreviewDrag, makeStageSelectionRefFromObject } from './StagePreviewPicking.js';
import { linesText, measureText } from './StagePreviewExtents.js';
import { outsideDiameterForDn } from './StageJsonEnrichmentEngine.js';
import { snapAt } from './StageSnapPoints.js';
import { metresPerUnit } from './StageUnits.js';
import { treeItemRef } from '../ui/JsonViewerSelection.js';

/**
 * Functionality: Measure: two clicks give the way between two points, which snap to ends, centre lines and corners.
 * Parameters: renderer state; onReadout(text) shows the lines of the result.
 * Outputs: the points and lines in the scene, a mark that says what the pointer would take, and the text.
 * Fallback: with Shift or Alt held, or where there is nothing to snap to, the point on the surface.
 */

const COLOR = 0xfbbf24, SHORTEST_COLOR = 0x22d3ee, POINT_PIXELS = 9;
const NAMES = { end: ['End', 'the end of'], centre: ['Centre line', 'the centre line of'], middle: ['Centre', 'the centre of'], bend: ['Corner of the bend', 'the corner of'], corner: ['Corner', 'a corner of'], edge: ['Edge', 'an edge of'], surface: ['Surface', 'the surface of'] };

export function attachStagePreviewMeasureTool(rendererState, onReadout) {
  if (!rendererState || rendererState.measureTool) return rendererState?.measureTool;
  const canvas = rendererState.renderer.domElement;
  const group = new THREE.Group();
  group.name = 'STAGE_PREVIEW_MEASURE_GROUP';
  rendererState.scene.add(group);
  const hint = document.createElement('div'); // An element of the page, so that following the pointer draws no frames.
  hint.className = 'json-viewer-snap-hint'; hint.hidden = true; rendererState.canvasHost.append(hint);
  const tool = { active: false, points: [], group, hint, onReadout };
  tool.onClick = (event) => {
    if (!tool.active || event.button !== 0 || isStagePreviewDrag(rendererState, event)) return;
    event.stopPropagation();
    const snap = snapAt(rendererState, event.clientX, event.clientY, event.shiftKey || event.altKey);
    if (snap) addPoint(rendererState, tool, snap);
  };
  tool.onMove = (event) => {
    if (!tool.active) return;
    if (tool.at === undefined) requestAnimationFrame(() => { const { at } = tool; tool.at = undefined; if (!rendererState.disposed) showHint(rendererState, tool, at); });
    tool.at = event.buttons ? null : { x: event.clientX, y: event.clientY, exact: event.shiftKey || event.altKey };
  };
  tool.onAway = () => { tool.at = tool.at && null; hint.hidden = true; };
  canvas.addEventListener('pointerup', tool.onClick);
  canvas.addEventListener('pointermove', tool.onMove);
  for (const name of ['pointerleave', 'wheel']) canvas.addEventListener(name, tool.onAway, { passive: true });
  rendererState.measureTool = tool;
  return tool;
}

export function setStagePreviewMeasureActive(rendererState, active) {
  const tool = rendererState?.measureTool;
  if (!tool) return;
  tool.active = active;
  if (!active) { tool.onAway(); clearMeasure(rendererState, tool); }
}

export function detachStagePreviewMeasureTool(rendererState) {
  const tool = rendererState?.measureTool;
  if (!tool) return;
  const canvas = rendererState.renderer.domElement;
  canvas.removeEventListener('pointerup', tool.onClick);
  canvas.removeEventListener('pointermove', tool.onMove);
  for (const name of ['pointerleave', 'wheel']) canvas.removeEventListener(name, tool.onAway);
  tool.hint.remove();
  clearMeasure(rendererState, tool);
  rendererState.scene.remove(tool.group);
  rendererState.measureTool = null;
}

function showHint(rendererState, tool, at) {
  const snap = at && tool.active ? snapAt(rendererState, at.x, at.y, at.exact) : null;
  tool.hint.hidden = !snap;
  if (!snap) return;
  const { x, y } = snap.point.clone().project(rendererState.camera), { offsetLeft, offsetTop, clientWidth, clientHeight } = rendererState.renderer.domElement;
  tool.hint.style.transform = `translate(${offsetLeft + ((x + 1) / 2) * clientWidth}px, ${offsetTop + ((1 - y) / 2) * clientHeight}px)`;
  [tool.hint.textContent] = NAMES[snap.kind];
}

function addPoint(rendererState, tool, snap) {
  if (!tool.points.length) clearMeasure(rendererState, tool);
  tool.points.push(snap);
  addMarker(tool, snap.point, rendererState);
  if (tool.points.length < 2) { tool.onReadout?.(`Measure: select second point\nFrom ${nameOf(rendererState, snap)}`); render(rendererState); return; }
  const [a, b] = tool.points, { units } = rendererState.lastModel?.source || {}, pipes = a.line && b.line && a.object !== b.object ? [a, b].map((snap) => ({ ...snap.line, radius: wallRadius(snap, rendererState.lastModel) })) : null, between = pipes && betweenLines(...pipes, a.point.toArray()), lines = between?.distance > pipes?.[0].radius / 100 ? between : null;
  drawLine(tool, a.point, b.point, COLOR);
  if (lines) drawLine(tool, ...lines.points.map((point) => new THREE.Vector3(...point)), SHORTEST_COLOR);
  tool.onReadout?.([measureText(a.point, b.point, units), `From ${nameOf(rendererState, a)} to ${nameOf(rendererState, b)}`, lines && linesText(lines, pipes, units)].filter(Boolean).join('\n'));
  tool.points = [];
  render(rendererState);
}

// A staged JSON or a UXML states nominal sizes, and its pipes are drawn with them: DN 100 as 100 mm. The wall is at 114.3 mm.
function wallRadius({ line: { radius }, object }, model) {
  const millimetre = (metresPerUnit(model.source?.units) || 0.001) * 1000, isMeasured = model.primitives.find((one) => one.id === object.userData.primitiveId)?.native?.code > 0;
  return isMeasured || !radius ? radius : (outsideDiameterForDn(Math.round(radius * 2 * millimetre)) ?? radius * 2 * millimetre) / 2 / millimetre;
}

function nameOf({ lastModel: model }, { kind, object }) {
  const ref = treeItemRef(model, makeStageSelectionRefFromObject(object)), item = ref && [model.hierarchy.nodes, model.components || []].flat().find((one) => one.id === ref.id);
  return `${NAMES[kind][1]} ${item?.name || object.userData.nodeId || 'the part'}`;
}

function addMarker(tool, point, { renderer }) {
  const marker = new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3()]), new THREE.PointsMaterial({ color: COLOR, size: POINT_PIXELS * renderer.getPixelRatio(), sizeAttenuation: false, depthTest: false }));
  marker.position.copy(point);
  marker.renderOrder = 50;
  tool.group.add(marker);
}

// Large plant coordinates lose detail in 32 bits, so the line is stored from its first point.
function drawLine(tool, a, b, color) {
  const geometry = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), b.clone().sub(a)]);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, depthTest: false }));
  line.position.copy(a);
  line.renderOrder = 50;
  tool.group.add(line);
}

function clearMeasure(rendererState, tool) {
  tool.points = [];
  for (const child of [...tool.group.children]) {
    child.geometry?.dispose?.();
    child.material?.dispose?.();
    tool.group.remove(child);
  }
  render(rendererState);
}

function render(rendererState) {
  rendererState.frames.request();
}
