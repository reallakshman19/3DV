import * as THREE from 'three';
import { formatStageDistance, metresPerUnit } from './StageUnits.js';
import { ancestorKeys, stageModelTree } from './StageModelTree.js';
import { partBox } from './StagePartTree.js';
import { makeStageSelectionRefFromObject } from './StagePreviewPicking.js';
import { collectObjectsForRef, refFromKey, stageRefKey } from './StagePreviewVisibilityTools.js';
import { treeItemRef } from '../ui/JsonViewerSelection.js';

/**
 * Functionality: measures what is drawn: the size and place of a selection, the way between two points, and the item at a point.
 * Parameters: renderer state, StageModel and the selected refs; or two points in model units.
 * Outputs: rows of text for the Properties panel and the Measure readout, in mm. E, N and U are the X, Y and Z of the model.
 * Fallback: no rows for a selection without shapes. Unknown units are shown as they are, without a unit name.
 */

export function selectionExtentGroups(rendererState, model, refs) {
  const each = refs.map((ref) => boxOf(collectObjectsForRef(rendererState, model, ref))), all = each.reduce((sum, box) => sum.union(box), new THREE.Box3());
  if (all.isEmpty()) return [];
  const { mm, unit } = millimetres(model?.source?.units), text = (vector) => axes(vector, mm);
  const size = all.getSize(new THREE.Vector3()), groups = [{
    title: `Size of the ${refs.length > 1 ? `${refs.length} selected items` : 'selection'}${unit}`,
    rows: [['length E, N, U', text(size)], ['diagonal', number(size.length(), mm)], ['centre', text(all.getCenter(new THREE.Vector3()))], ['from', text(all.min)], ['to', text(all.max)]],
  }];
  if (refs.length === 2 && each.every((box) => !box.isEmpty())) {
    const [a, b] = each.map((box) => box.getCenter(new THREE.Vector3())), way = b.clone().sub(a);
    const gap = new THREE.Vector3(...['x', 'y', 'z'].map((axis) => Math.max(each[1].min[axis] - each[0].max[axis], each[0].min[axis] - each[1].max[axis], 0)));
    groups.push({ title: `Between the two selected items${unit}`, rows: [['centre to centre', number(way.length(), mm)], ['change E, N, U', text(way)], ['clear gap E, N, U', text(gap)]] });
  }
  return groups;
}

// The box of an item as [minX..maxZ], or null without shapes.
export function stageRefBox(rendererState, model, ref) {
  const box = ref ? boxOf(collectObjectsForRef(rendererState, model, ref)) : new THREE.Box3();
  return box.isEmpty() ? null : [...box.min.toArray(), ...box.max.toArray()];
}

// The item at a point. bounds is the box of the part the point was set on, if it is known: the item whose box is most like it
// counts. Without it, that is the item of the smallest shape around the point.
export function stageItemAt(rendererState, model, [x, y, z], bounds = null) {
  const reach = 0.002 / (metresPerUnit(model?.source?.units) || 0.001), place = new THREE.Vector3(x, y, z), tree = stageModelTree(model), items = new Map();
  for (const object of rendererState.rootGroup.children) {
    const box = boxOf([object]), ref = makeStageSelectionRefFromObject(object);
    if (!ref || box.isEmpty() || box.distanceToPoint(place) > reach) continue;
    const item = treeItemRef(model, ref), size = box.getSize(new THREE.Vector3()), key = stageRefKey(item);
    items.set(key, Math.min(items.get(key) ?? Infinity, size.x * size.y * size.z));
    if (bounds) for (const parent of ancestorKeys(tree, key)) if (!parent.startsWith('root:')) items.set(parent, Infinity);
  }
  const unlike = (key) => stageRefBox(rendererState, model, refFromKey(key)).reduce((sum, value, i) => sum + Math.abs(value - bounds[i]), 0);
  const best = [...items].map(([key, size]) => [key, bounds ? unlike(key) : size]).reduce((least, next) => (next[1] < least[1] ? next : least), ['', Infinity]);
  return best[0] ? refFromKey(best[0]) : null;
}

export function measureText(from, to, units) {
  const { mm, unit } = millimetres(units), way = to.clone().sub(from);
  return `Distance: ${formatStageDistance(way.length(), units)} | ${axes(way, mm)} | in plan ${number(Math.hypot(way.x, way.y), mm)}${unit ? ' mm' : ''}`;
}

// Two pipes, from betweenLines of StageLineDistance.js.
export function linesText({ distance, clear, isParallel }, pipes, units) {
  const { mm, unit } = millimetres(units), text = (value) => `${number(value, mm)}${unit ? ' mm' : ''}`;
  return `${isParallel ? 'Side by side, centre lines' : 'Shortest way between the centre lines'} ${text(distance)}${isParallel ? ' apart' : ''}${clear === null ? '' : `, ${text(clear)} clear (OD ${number(pipes[0].radius * 2, mm)} and ${text(pipes[1].radius * 2)})`}`;
}

function millimetres(units) { const metres = metresPerUnit(units); return { mm: metres ? metres * 1000 : 1, unit: metres ? ', in mm' : '' }; }
function number(value, mm) { const rounded = Math.round(value * mm * 10) / 10; return String(rounded === 0 ? 0 : rounded); }
function axes(vector, mm) { return `E ${number(vector.x, mm)}, N ${number(vector.y, mm)}, U ${number(vector.z, mm)}`; }

// The box of the points themselves, at the place of the part in the model: Explode only moves it on the screen.
function boxOf(objects) {
  const sum = new THREE.Box3();
  for (const object of objects) sum.union(partBox(object));
  return sum;
}
