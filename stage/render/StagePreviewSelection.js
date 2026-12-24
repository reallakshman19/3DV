import * as THREE from 'three';
import { hasAncestorIn, stageModelTree } from './StageModelTree.js';
import { touchStagePreviewBatches } from './StageDrawBatches.js';
import { shownPartBox } from './StagePartTree.js';
import { createSelectionBox } from './StagePreviewGeometry.js';
import { collectObjectsForRef, stageRefKey } from './StagePreviewVisibilityTools.js';

/**
 * Functionality: marks the selected parts by recolouring them and outlining each selected item.
 * Parameters: renderer state, StageModel and selection refs.
 * Outputs: updated materials in rootGroup and outline boxes in selectionGroup. The caller draws.
 * Fallback: the root is not marked, because it stands for the whole model and is selected on load.
 */

const SELECTED_COLOR = 0x22c55e;
const SELECTED_GLOW = 0x0f5a2b;
const SELECTED_OVER_COLORS = 0xffffff; // With Color By on, green already means something.
const SELECTED_OVER_COLORS_GLOW = 0x666666;
const MAX_OUTLINES = 50; // Beyond this the colour alone reads better than a mesh of boxes.

export function markStagePreviewSelection(rendererState, model, refs) {
  clearStagePreviewSelection(rendererState);
  const tree = stageModelTree(model);
  const parts = refs.filter((ref) => ref.type !== 'root');
  const keys = new Set(parts.map(stageRefKey));
  // Ticking a branch selects its children too, so mark only the topmost items.
  const topRefs = parts.filter((ref) => !hasAncestorIn(tree, stageRefKey(ref), keys));
  for (const ref of topRefs) {
    const objects = collectObjectsForRef(rendererState, model, ref);
    for (const object of objects) recolor(rendererState, object);
    if (topRefs.length <= MAX_OUTLINES) outline(rendererState, objects.filter((object) => object.visible));
  }
}

export function clearStagePreviewSelection(rendererState) {
  for (const { object, color } of rendererState.markedObjects) {
    object.material.color.setHex(color);
    object.material.emissive?.setHex(0);
    object.userData.marked = false;
  }
  rendererState.markedObjects = [];
  touchStagePreviewBatches(rendererState);
}

function recolor(rendererState, object) {
  if (object.userData.marked) return;
  object.userData.marked = true;
  rendererState.markedObjects.push({ object, color: object.material.color.getHex() });
  object.material.color.setHex(rendererState.partColors ? SELECTED_OVER_COLORS : SELECTED_COLOR);
  object.material.emissive?.setHex(rendererState.partColors ? SELECTED_OVER_COLORS_GLOW : SELECTED_GLOW);
}

function outline(rendererState, objects) {
  const bounds = new THREE.Box3();
  for (const object of objects) bounds.union(shownPartBox(object));
  if (bounds.isEmpty()) return;
  const box = createSelectionBox([...bounds.min.toArray(), ...bounds.max.toArray()]);
  box.material.depthTest = false; // Stays visible behind other parts.
  box.renderOrder = 1;
  rendererState.selectionGroup.add(box);
}
