/**
 * Functionality: keeps a review on the right parts when the model is another export of the same plant. The ids of a model are
 * only counted up, so the same id can be another part in the next revision. Therefore each id is saved with its name.
 * Parameters: StageModel, and review items with names: { 'node:<id>': name }.
 * Outputs: the names of ids, and items whose ids are those of the given model.
 * Fallback: a part that is not in the model is dropped from the view and counted, unless it is of a file that was open as well. A tag
 * stays at its coordinates.
 */

const namesByModel = new WeakMap(), ADDED_FILE = /^\w+:(f[\w-]+~|file~)/;

export function reviewPartNames(model) {
  if (!model) return { labelOf: () => '', keyOf: () => '' };
  if (!namesByModel.has(model)) namesByModel.set(model, buildNames(model));
  return namesByModel.get(model);
}

export function labelsForKeys(model, keys) {
  const { labelOf } = reviewPartNames(model);
  return Object.fromEntries(keys.map((key) => [key, labelOf(key)]).filter(([, label]) => label));
}

// Returns the item itself when all its ids already are those of the model.
export function fitReviewItemToModel(item, model) {
  const { labelOf, keyOf } = reviewPartNames(model), names = {};
  let changed = false, missing = 0;
  const place = (key) => {
    const label = item.names[key], own = labelOf(key);
    const found = !label || label === own ? own && key : keyOf(label);
    if (found) names[found] = labelOf(found); else missing += 1;
    if (!found && !own && ADDED_FILE.test(key)) { names[key] = label; return key; } // It is there again once that file is added.
    changed ||= found !== key;
    return found;
  };
  const placeAll = (keys) => keys.map(place).filter(Boolean);
  const refKey = item.ref ? `${item.ref.type}:${item.ref.id}` : '', refFound = refKey ? place(refKey) : item.refName && keyOf(item.refName);
  const view = item.view && { ...item.view, hiddenKeys: placeAll(item.view.hiddenKeys), isolateKeys: placeAll(item.view.isolateKeys), selectedKeys: placeAll(item.view.selectedKeys) };
  if (!changed && Boolean(refKey) === Boolean(refFound)) return { item, missing };
  if (refFound) names[refFound] = labelOf(refFound); // Also for a part that an earlier model did not have.
  const split = refFound ? refFound.indexOf(':') : 0;
  return { item: { ...item, view, names, ref: refFound ? { type: refFound.slice(0, split), id: refFound.slice(split + 1) } : null }, missing };
}

// A part is known by its name, or by its path when several parts have that name.
// With several files open, those of the first are called as if it was alone. The others have the name of their file behind them.
function buildNames(model) {
  const labels = new Map(), keys = new Map(), { nodes = [], rootId } = model.hierarchy || {}, { components = [], primitives = [] } = model;
  if (!model.files) addNames({ nodes, components, primitives }, '', labels, keys);
  for (const file of model.files || []) addNames({ nodes: nodes.slice(...file.nodes), components: components.slice(...file.components), primitives: primitives.slice(...file.primitives) }, file.prefix && ` in ${file.name}`, labels, keys);
  if (rootId) { labels.set(`root:${rootId}`, 'whole model'); keys.set('whole model', `root:${rootId}`); }
  return { labelOf: (key) => labels.get(key) || '', keyOf: (label) => keys.get(label) || '' };
}

function addNames({ nodes, components, primitives }, behind, labels, keys) {
  const uses = new Map(), known = new Map();
  const add = (key, label, also) => { known.set(key, label); labels.set(key, label + behind); keys.set(label + behind, key); if (also && !keys.has(also + behind)) keys.set(also + behind, key); };
  for (const node of nodes) uses.set(node.name, (uses.get(node.name) || 0) + 1);
  const count = counter();
  for (const node of nodes) {
    const path = count(node.path || node.name || node.id);
    if (node.name && uses.get(node.name) === 1) add(`node:${node.id}`, node.name, path); else add(`node:${node.id}`, path);
  }
  const owner = (id) => known.get(`node:${id}`) || id;
  for (const component of components) add(`component:${component.id}`, count(`part ${component.name || ''} of ${owner(component.nodeId)}`));
  for (const primitive of primitives) add(`primitive:${primitive.id}`, count(`shape of ${owner(primitive.nodeId)}`));
}

function counter() {
  const seen = new Map();
  return (label) => { const times = (seen.get(label) || 0) + 1; seen.set(label, times); return times > 1 ? `${label} (${times})` : label; };
}
