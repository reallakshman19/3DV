import * as THREE from 'three';
import { formatStageDistance, metresPerUnit } from './StageUnits.js';
import { collectObjectsForRef } from './StagePreviewVisibilityTools.js';

/**
 * Functionality: measures what is drawn: the size and place of a selection, and the way between two points.
 * Parameters: renderer state, StageModel and the selected refs; or two points in model units.
 * Outputs: rows of text for the Properties panel and the Measure readout, in mm. E, N and U are the X, Y and Z of the model.
 * Fallback: no rows for a selection without shapes. Unknown units are shown as they are, without a unit name.
 */

const boxes = new WeakMap(); // The shapes never change after they are drawn, so each is measured once.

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

export function measureText(from, to, units) {
  const { mm, unit } = millimetres(units), way = to.clone().sub(from);
  return `Distance: ${formatStageDistance(way.length(), units)} | ${axes(way, mm)} | in plan ${number(Math.hypot(way.x, way.y), mm)}${unit ? ' mm' : ''}`;
}

function millimetres(units) { const metres = metresPerUnit(units); return { mm: metres ? metres * 1000 : 1, unit: metres ? ', in mm' : '' }; }
function number(value, mm) { const rounded = Math.round(value * mm * 10) / 10; return String(rounded === 0 ? 0 : rounded); }
function axes(vector, mm) { return `E ${number(vector.x, mm)}, N ${number(vector.y, mm)}, U ${number(vector.z, mm)}`; }

// The box of the points themselves, at the place of the part in the model: Explode only moves it on the screen.
function boxOf(objects) {
  const sum = new THREE.Box3();
  for (const object of objects) {
    if (!boxes.has(object)) {
      const shift = object.userData.originalPosition ? object.userData.originalPosition.clone().sub(object.position) : new THREE.Vector3();
      boxes.set(object, new THREE.Box3().setFromObject(object, true).translate(shift));
    }
    sum.union(boxes.get(object));
  }
  return sum;
}
