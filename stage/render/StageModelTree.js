/**
 * Functionality: parent/child lookup across a StageModel's root, nodes, components and primitives.
 * Parameters: a StageModel. Keys are "type:id", as produced by stageRefKey.
 * Outputs: { parent, children } maps, built once per model.
 * Fallback: a missing model gives empty maps.
 */

const trees = new WeakMap();
const EMPTY_TREE = Object.freeze({ parent: new Map(), children: new Map() });

export function stageModelTree(model) {
  if (!model) return EMPTY_TREE;
  if (!trees.has(model)) trees.set(model, buildTree(model));
  return trees.get(model);
}

// Nearest first. A broken file could contain a parent loop, so each key is visited once.
export function ancestorKeys(tree, key) {
  const found = new Set();
  for (let next = tree.parent.get(key); next && next !== key && !found.has(next); next = tree.parent.get(next)) found.add(next);
  return [...found];
}

export function hasAncestorIn(tree, key, keys) {
  return keys.size > 0 && ancestorKeys(tree, key).some((ancestor) => keys.has(ancestor));
}

// Takes one item out of the branches in keys that cover it, by listing everything beside it instead.
export function excludeFromAncestors(tree, key, keys) {
  const path = [key, ...ancestorKeys(tree, key)];
  const top = path.findLastIndex((step, index) => index > 0 && keys.has(step));
  if (top < 1) return;
  for (let i = top; i > 0; i -= 1) {
    keys.delete(path[i]);
    for (const child of tree.children.get(path[i])) if (child !== path[i - 1]) keys.add(child);
  }
  keys.delete(key);
}

function buildTree(model) {
  const parent = new Map(), children = new Map();
  const nodes = model.hierarchy?.nodes || [], components = model.components || [];
  const root = `root:${model.hierarchy?.rootId || 'node-root'}`;
  const nodeIds = new Set(nodes.map((node) => node.id)), componentIds = new Set(components.map((component) => component.id));
  const nodeKey = (id) => (nodeIds.has(id) ? `node:${id}` : root);
  const link = (key, parentKey) => {
    parent.set(key, parentKey);
    if (!children.has(parentKey)) children.set(parentKey, []);
    children.get(parentKey).push(key);
  };
  for (const node of nodes) link(`node:${node.id}`, nodeKey(node.parentId));
  for (const component of components) link(`component:${component.id}`, nodeKey(component.nodeId));
  for (const primitive of model.primitives || []) link(`primitive:${primitive.id}`, componentIds.has(primitive.componentId) ? `component:${primitive.componentId}` : nodeKey(primitive.nodeId));
  return { parent, children };
}
