import { ancestorKeys, excludeFromAncestors, hasAncestorIn, stageModelTree } from '../render/StageModelTree.js';
import { refFromKey, stageRefKey } from '../render/StagePreviewVisibilityTools.js';

/**
 * Functionality: works out the next selection from a click, a tick or a box drag.
 * Parameters: StageModel, the current selection refs, and the refs picked by the user.
 * Outputs: new arrays of unique { type, id } refs.
 * Fallback: refs that are not in the model tree are kept as they are.
 */

// A part has no tree row, so stand in the component or node that it belongs to.
export function treeItemRef(model, ref) {
  if (ref.type !== 'primitive') return ref;
  const owner = refFromKey(stageModelTree(model).parent.get(stageRefKey(ref)));
  return owner && owner.type !== 'root' ? owner : ref;
}

export function treeItemRefs(model, refs) {
  return toRefs(new Set(refs.map((ref) => stageRefKey(treeItemRef(model, ref)))));
}

// Ctrl-click: adds the item, or takes it out if it is already covered by the selection.
export function toggleSelection(model, current, ref) {
  const key = stageRefKey(ref);
  const keys = new Set(current.map(stageRefKey));
  if (keys.has(key) || hasSelectedBranch(model, key, keys)) return removeFromSelection(model, current, ref);
  return addToSelection(current, [ref]);
}

// The root stands for the whole model and is selected on load, so adding an item replaces it.
export function addToSelection(current, refs) {
  const kept = refs.some((ref) => ref.type === 'root') ? [] : current.filter((ref) => ref.type !== 'root');
  return toRefs(new Set([...kept, ...refs].map(stageRefKey)));
}

export function removeFromSelection(model, current, ref) {
  const tree = stageModelTree(model), key = stageRefKey(ref);
  const keys = new Set(current.map(stageRefKey));
  excludeFromAncestors(tree, key, keys);
  keys.delete(key);
  for (const other of keys) if (ancestorKeys(tree, other).includes(key)) keys.delete(other);
  return toRefs(keys);
}

function hasSelectedBranch(model, key, keys) {
  return hasAncestorIn(stageModelTree(model), key, new Set([...keys].filter((item) => !item.startsWith('root:'))));
}

function toRefs(keys) {
  return Array.from(keys, refFromKey).filter(Boolean);
}
