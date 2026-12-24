import * as THREE from 'three';
import { buildThreeObjectsFromGraphicIR } from '../../vendor/graphic-mapping/three-adapter.js';
import { compileSupportGraphicIR } from '../../vendor/graphic-mapping/supports.js';
import { drawnDiameter } from '../parser/PipeSizes.js';

// Draws the UXML documents over the models: its route as lines, its restraints as symbols. Helpers only, never picked.
const FAMILY = Object.freeze({ REST: 'REST', GUIDE: 'GUIDE', LINESTOP: 'LINE_STOP', ANCHOR: 'ANCHOR', SPRING: 'SPRING_CAN', RESTRAINT: 'AXIS_RESTRAINT' });
const Z_UP = [0, 0, 1], ROUTE_COLOR = 0xff3df2;

export function showStageUxmlOverlay(rendererState, docs, { route = false, restraints = false } = {}) {
  clearStageUxmlOverlay(rendererState);
  if (!rendererState?.scene || !docs.length || (!route && !restraints)) return { lines: 0, symbols: 0, notDrawn: 0 };
  const group = new THREE.Group(), scale = { mm: 1, m: 0.001 }[rendererState.lastModel?.source?.units] ?? 1;
  group.name = 'STAGE_UXML_OVERLAY'; group.userData = { ignoreBounds: true, stageUxmlHelper: true };
  const counts = { lines: 0, symbols: 0, notDrawn: 0 };
  for (const doc of docs) {
    const anchors = new Map(doc.anchors.map((a) => [a.id, a.point]));
    if (route) group.add(routeLines(doc, anchors, counts));
    if (restraints) group.add(...restraintMeshes(doc, anchors, counts));
  }
  group.scale.setScalar(scale);
  rendererState.uxmlGroup = group; rendererState.scene.add(group);
  return counts;
}

export function clearStageUxmlOverlay(rendererState) {
  const group = rendererState?.uxmlGroup;
  if (!group) return;
  group.removeFromParent();
  group.traverse((object) => { object.geometry?.dispose(); object.material?.dispose(); });
  rendererState.uxmlGroup = null;
}

function routeLines(doc, anchors, counts) {
  const positions = [];
  for (const s of doc.segments) {
    const points = pathOf(s, anchors.get(s.startAnchorId), anchors.get(s.endAnchorId));
    for (let i = 0; i + 1 < points.length; i += 1) positions.push(...points[i], ...points[i + 1]);
    if (points.length) counts.lines += 1;
  }
  const lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: ROUTE_COLOR, depthTest: false }));
  // Large plant coordinates lose detail in 32-bit buffers, so the lines are stored around their first point.
  const origin = positions.slice(0, 3);
  lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions.map((v, i) => v - origin[i % 3]), 3));
  lines.position.set(...(origin.length ? origin : [0, 0, 0])); lines.renderOrder = 5;
  return lines;
}

function pathOf(segment, a, b) {
  if (!a || !b) return [];
  const start = [a.x, a.y, a.z], end = [b.x, b.y, b.z], arc = segment.meta?.arc;
  if (!arc?.centerMm || !arc.normal || !arc.sweepRad) return [start, end];
  const centre = new THREE.Vector3(...arc.centerMm), normal = new THREE.Vector3(...arc.normal).normalize(), from = new THREE.Vector3(...start).sub(centre), steps = 12;
  return [start, ...Array.from({ length: steps - 1 }, (_, i) => from.clone().applyAxisAngle(normal, (arc.sweepRad * (i + 1)) / steps).add(centre).toArray()), end];
}

function restraintMeshes(doc, anchors, counts) {
  const byComponent = new Map(doc.segments.map((s) => [s.componentId, s])), drawn = [];
  for (const support of doc.supports) {
    const at = anchors.get(support.supportAnchorId), hosts = support.hostCandidates || [], host = byComponent.get((hosts.find((h) => h.confidence !== 'TOPOLOGY_INFERRED') || hosts[0])?.componentId);
    const a = anchors.get(host?.startAnchorId), b = anchors.get(host?.endAnchorId);
    [support.restraint, ...(support.restraint?.additionalRestraints || [])].forEach((row, slotIndex) => {
      const family = FAMILY[row?.kind];
      if (!at || !family || !a || !b) { counts.notDrawn += 1; return; }
      const direction = String(row.direction || ''), record = { id: support.id, family, gapMm: row.gap ?? undefined, ...(family === 'AXIS_RESTRAINT' ? { axis: direction.replace(/^[+-]/, ''), sign: /^[+-]/.exec(direction)?.[0] || '' } : {}) };
      drawn.push(compileSupportGraphicIR(record, { point: [at.x, at.y, at.z], tangent: [b.x - a.x, b.y - a.y, b.z - a.z], odMm: drawnDiameter(host.diameter, host.bore) || 100, worldUp: Z_UP, slotIndex }));
      counts.symbols += 1;
    });
  }
  return mergeByColor(drawn);
}

// One mesh per colour and symbol block: thousands of single meshes would slow the view down.
function mergeByColor(items) {
  const meshes = [];
  const origin = items[0]?.centerMm || [0, 0, 0], byColor = new Map(), matrix = new THREE.Matrix4(), toOrigin = new THREE.Matrix4().makeTranslation(-origin[0], -origin[1], -origin[2]);
  const root = buildThreeObjectsFromGraphicIR(THREE, items, { sceneScale: 1 });
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (!object.isMesh) return;
    const part = object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone();
    part.applyMatrix4(matrix.multiplyMatrices(toOrigin, object.matrixWorld));
    const color = object.material.color.getHex();
    if (!byColor.has(color)) byColor.set(color, []);
    byColor.get(color).push(part);
  });
  for (const [color, parts] of byColor) {
    const geometry = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) {
      const all = new Float32Array(parts.reduce((n, part) => n + part.attributes[name].array.length, 0));
      let offset = 0; for (const part of parts) { all.set(part.attributes[name].array, offset); offset += part.attributes[name].array.length; }
      geometry.setAttribute(name, new THREE.BufferAttribute(all, 3));
    }
    parts.forEach((part) => part.dispose());
    const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.12, side: THREE.DoubleSide }));
    mesh.position.set(...origin); meshes.push(mesh);
  }
  root.traverse((object) => object.geometry?.dispose());
  return meshes;
}
