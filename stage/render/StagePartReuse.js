import { disposeNode } from './StagePreviewDisposal.js';
import { setSeeThrough } from './StagePreviewSeeThrough.js';

/**
 * Functionality: keeps the drawn parts that stay the same when the model is shown again, as when a file is added or closed, or when
 * the quality of a branch changes. Making a part is most of the work of showing a large model.
 * Parameters: renderer state, the entries of the new render plan, and the shapes by their id.
 * Outputs: Map from the id of a shape to its object, as it was before any colour, hiding or explosion. The other objects are disposed.
 * Fallback: a part of which anything differs that its shape is made from is made anew.
 */

export function keepSameParts({ rootGroup }, entries, primitiveById) {
  const kept = new Map(), wanted = new Map(rootGroup.children.length ? entries.filter((entry) => entry.primitiveId).map((entry) => [entry.primitiveId, entry]) : []);
  for (const object of rootGroup.children) {
    const { primitiveId, madeFrom, baseColor, originalPosition } = object.userData, entry = wanted.get(primitiveId);
    object.parent = null;
    if (!entry || kept.has(primitiveId) || !partMadeFrom(entry, primitiveById.get(primitiveId)).every((value, i) => value === madeFrom[i])) { disposeNode(object); continue; }
    object.material.color.setHex(baseColor); object.position.copy(originalPosition); object.visible = true;
    object.userData.marked = false; setSeeThrough(object, false);
    kept.set(primitiveId, object);
  }
  rootGroup.children.length = 0; // At once, because taking them out one by one searches the whole list each time.
  return kept;
}

export function partMadeFrom(entry, primitive) { return [primitive?.transform || primitive, primitive?.fileScale, entry.renderKind, entry.output, entry.quality, entry.diagnosticOnly]; }
