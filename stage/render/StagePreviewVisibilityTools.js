import { ancestorKeys, hasAncestorIn, stageModelTree } from './StageModelTree.js';

/**
 * Stage JSON preview visibility helpers.
 * Parameters: renderer state, StageModel, selection refs, and a visibility state with hiddenKeys/isolateKeys sets.
 * Outputs: updated Three.js object visibility, row summaries, and display stats.
 * Fallback: missing renderer/model data returns empty objects and leaves geometry unchanged.
 */

export function createStageVisibilityState() {
  return { hiddenKeys: new Set(), isolateKeys: new Set() };
}

export function stageRefKey(ref) {
  if (!ref?.type || !ref?.id) return '';
  return `${ref.type}:${ref.id}`;
}

// refs may be one ref or an array, so a command applies to the whole selection in one step.
// Hiding an item covers everything below it, so hiddenKeys keeps only the topmost hidden items.
export function createNextVisibilityState(visibility, command, refs, model) {
  const next = { hiddenKeys: new Set(visibility?.hiddenKeys || []), isolateKeys: new Set(visibility?.isolateKeys || []) };
  const { hiddenKeys, isolateKeys } = next;
  const keys = (Array.isArray(refs) ? refs : [refs]).map(stageRefKey).filter(Boolean);
  const tree = stageModelTree(model);
  if (command === 'hide') {
    for (const key of keys) hiddenKeys.add(key);
    for (const key of hiddenKeys) if (hasAncestorIn(tree, key, hiddenKeys)) hiddenKeys.delete(key);
  }
  if (command === 'unhide') {
    for (const key of keys) {
      if (hasAncestorIn(tree, key, hiddenKeys)) splitHiddenAncestor(tree, key, hiddenKeys);
      hiddenKeys.delete(key);
      if (key.startsWith('root:')) isolateKeys.clear();
      else if (isolateKeys.size && !hasAncestorIn(tree, key, isolateKeys)) isolateKeys.add(key);
    }
    const shown = new Set(keys);
    for (const key of hiddenKeys) if (hasAncestorIn(tree, key, shown)) hiddenKeys.delete(key);
  }
  if (command === 'isolate' && keys.length) next.isolateKeys = new Set(keys);
  if (command === 'show-all') {
    hiddenKeys.clear();
    isolateKeys.clear();
  }
  if (command === 'clear-isolate') isolateKeys.clear();
  return next;
}

// To show one item inside a hidden branch, hide everything beside it instead of the branch itself.
function splitHiddenAncestor(tree, key, hiddenKeys) {
  const path = [key, ...ancestorKeys(tree, key)];
  const top = path.findIndex((step, index) => index > 0 && hiddenKeys.has(step));
  for (let i = top; i > 0; i -= 1) {
    hiddenKeys.delete(path[i]);
    for (const child of tree.children.get(path[i])) hiddenKeys.add(child);
  }
}

export function applyStagePreviewVisibility(rendererState, model, visibility) {
  if (!rendererState?.objectIndex) return visibilityStats(rendererState);
  const allObjects = collectAllObjects(rendererState);
  const isolating = Boolean(visibility?.isolateKeys?.size);
  const isolateSet = objectsForKeys(rendererState, model, visibility?.isolateKeys);
  const hiddenSet = objectsForKeys(rendererState, model, visibility?.hiddenKeys);
  for (const object of allObjects) {
    object.visible = !hiddenSet.has(object) && (!isolating || isolateSet.has(object));
  }
  return visibilityStats(rendererState);
}

export function collectObjectsForRef(rendererState, model, ref) {
  return collectObjectsForKey(rendererState, model, stageRefKey(ref));
}

export function collectObjectsForKey(rendererState, model, key) {
  if (!rendererState?.objectIndex || !key) return [];
  const { type, id } = refFromKey(key);
  if (type === 'root') return collectAllObjects(rendererState);
  if (type === 'primitive') return asArray(rendererState.objectIndex.primitiveId.get(id));
  if (type === 'component') return asArray(rendererState.objectIndex.componentId.get(id));
  if (type === 'node') return collectNodeObjects(rendererState, model, id);
  return [];
}

export function visibilityStats(rendererState) {
  const objects = collectAllObjects(rendererState);
  let visible = 0;
  for (const object of objects) if (object.visible !== false) visible += 1;
  return { total: objects.length, visible, hidden: Math.max(objects.length - visible, 0) };
}

export function hiddenVisibilityRows(model, visibility) {
  const isolated = visibility?.isolateKeys?.size || 0;
  const rows = isolated ? [{ key: 'isolate', ref: null, label: `Everything except ${isolated} isolated item${isolated === 1 ? '' : 's'}` }] : [];
  for (const key of visibility?.hiddenKeys || []) {
    const ref = refFromKey(key);
    rows.push({ key, ref, label: labelForRef(model, ref) });
  }
  return rows;
}

// Returns a test that is true for an item with nothing left to see because of Hide or Isolate.
export function createHiddenTest(visibility, model) {
  const hiddenKeys = visibility?.hiddenKeys || new Set(), isolateKeys = visibility?.isolateKeys || new Set();
  const tree = stageModelTree(model);
  const aboveIsolated = new Set([...isolateKeys].flatMap((key) => ancestorKeys(tree, key)));
  return (ref) => {
    const key = stageRefKey(ref);
    if (!key) return false;
    if (hiddenKeys.has(key) || hasAncestorIn(tree, key, hiddenKeys)) return true;
    return isolateKeys.size > 0 && !isolateKeys.has(key) && !aboveIsolated.has(key) && !hasAncestorIn(tree, key, isolateKeys);
  };
}

function objectsForKeys(rendererState, model, keys) {
  const objects = new Set();
  for (const key of keys || []) for (const object of collectObjectsForKey(rendererState, model, key)) objects.add(object);
  return objects;
}

function collectNodeObjects(rendererState, model, nodeId) {
  const ids = descendantNodeIds(model, nodeId);
  const objects = [];
  for (const id of ids) for (const object of asArray(rendererState.objectIndex.nodeId.get(id))) objects.push(object);
  return uniqueObjects(objects);
}

function descendantNodeIds(model, nodeId) {
  const { children } = stageModelTree(model);
  const keys = new Set([`node:${nodeId}`]);
  for (const key of keys) for (const child of children.get(key) || []) if (child.startsWith('node:')) keys.add(child);
  return Array.from(keys, (key) => key.slice('node:'.length));
}

function collectAllObjects(rendererState) {
  const values = [];
  rendererState?.rootGroup?.traverse?.((object) => {
    if (object?.userData?.stageRenderEntryId) values.push(object);
  });
  return uniqueObjects(values);
}

function asArray(value) {
  if (!value) return [];
  return Array.isArray(value) ? value.filter(Boolean) : [value].filter(Boolean);
}

function uniqueObjects(values) {
  return Array.from(new Set((values || []).filter(Boolean)));
}

function refFromKey(key) {
  const [type, ...rest] = String(key || '').split(':');
  const id = rest.join(':');
  return type && id ? { type, id } : null;
}

function itemForRef(model, ref) {
  if (!model || !ref) return null;
  if (ref.type === 'root') return { id: ref.id, name: ref.id };
  if (ref.type === 'node') return model.hierarchy?.nodes?.find((node) => node.id === ref.id) || null;
  if (ref.type === 'component') return model.components?.find((component) => component.id === ref.id) || null;
  if (ref.type === 'primitive') return model.primitives?.find((primitive) => primitive.id === ref.id) || null;
  return null;
}

function labelForRef(model, ref) {
  const item = itemForRef(model, ref);
  const label = item?.name || item?.semanticType || item?.kind || item?.renderKind || ref?.id || 'hidden item';
  const owner = ref?.type === 'primitive' && model?.hierarchy?.nodes?.find((node) => node.id === item?.nodeId);
  return owner ? `${label} of ${owner.name || owner.id}` : label;
}
