import { metresPerUnit } from '../render/StageUnits.js';

/**
 * Functionality: puts several opened files into one StageModel, each below a tree item of its own, and takes one out again.
 * Parameters: the model that is open, and the model and name of the file to add.
 * Outputs: a model whose files list says which part of it came from which file: { key, name, prefix, scale, source, nodes, components,
 * primitives }, the last three as [from, to].
 * Fallback: the first file keeps its ids, so selections, reviews and hidden parts stay as they are. The ids of the others get a prefix
 * made from the file name, so that they are the same in the next session, whatever else is open.
 * Units: everything is in the unit of the first file. scale is what the numbers of a file were multiplied by; it is 1 when a unit is not known.
 */

export const FILE_KIND = 'FILE', FIRST_KEY = 'file~first';
const LISTS = ['nodes', 'components', 'primitives'];

export function addToModel(current, model, name, currentName = '') {
  const first = current.files ? current : wrapFirst(current, currentName), mark = freeMark(name, first.files), prefix = `f${mark}~`, key = `file~${mark}`;
  const from = metresPerUnit(model.source?.units), to = metresPerUnit(current.source?.units), scale = from && to ? from / to : 1;
  const lists = listsOf(first), own = ownCopies(model, { prefix, key, scale }), file = { key, name, prefix, scale, source: model.source || {} };
  own.nodes.unshift(fileNode(file, own, first.hierarchy.rootId));
  for (const list of LISTS) file[list] = [lists[list].length, lists[list].length + own[list].length];
  return {
    ...build(first, Object.fromEntries(LISTS.map((list) => [list, [...lists[list], ...own[list]]])), [...first.files, file]),
    assemblies: [...(first.assemblies || []), ...(model.assemblies || []).map((one) => ({ ...one, id: prefix + one.id, nodeId: one.nodeId ? prefix + one.nodeId : key, bboxWorld: scaled(one.bboxWorld, scale) }))],
    diagnostics: { ...first.diagnostics, messages: [...(first.diagnostics?.messages || []), ...(model.diagnostics?.messages || [])] },
  };
}

// The first file cannot be taken out: the others are in its unit, and the review belongs to it. Alone again, it is as it was opened.
export function removeFromModel(combined, key) {
  const gone = combined.files?.find((file) => file.key === key && file.prefix);
  if (!gone) return combined;
  if (combined.files.length === 2) return modelOfFile(combined, combined.files[0]);
  const lists = listsOf(combined), less = (list) => gone[list][1] - gone[list][0];
  const files = combined.files.filter((file) => file !== gone).map((file) => (file.nodes[0] < gone.nodes[0] ? file : { ...file, ...Object.fromEntries(LISTS.map((list) => [list, file[list].map((at) => at - less(list))])) }));
  const rest = build(combined, Object.fromEntries(LISTS.map((list) => [list, lists[list].filter((_, i) => i < gone[list][0] || i >= gone[list][1])])), files);
  return { ...rest, assemblies: combined.assemblies.filter((one) => !one.id.startsWith(gone.prefix)) };
}

// The model of one file as it was opened, with its own ids and unit, and with what enrichment has added since.
export function modelOfFile(combined, file) {
  const { files, ...model } = combined, { prefix, key, scale } = file, { rootId } = combined.hierarchy, lists = listsOf(combined), back = 1 / scale;
  const bare = (id) => (id === key ? rootId : id && id.slice(prefix.length)), [nodes, components, primitives] = LISTS.map((list) => lists[list].slice(...file[list]));
  const own = { ...model, source: file.source, assemblies: (combined.assemblies || []).filter((one) => fileOfId(combined, one.id) === file) };
  if (!prefix) return { ...own, hierarchy: { ...combined.hierarchy, nodes: nodes.slice(1).map((node) => (node.parentId === key ? { ...node, parentId: rootId } : node)) }, components: components.map((one) => (one.nodeId === key ? { ...one, nodeId: rootId } : one)), primitives: primitives.map((one) => (one.nodeId === key ? { ...one, nodeId: rootId } : one)) };
  return {
    ...own, assemblies: own.assemblies.map((one) => ({ ...one, id: bare(one.id), nodeId: bare(one.nodeId), bboxWorld: scaled(one.bboxWorld, back) })),
    hierarchy: { ...combined.hierarchy, nodes: nodes.slice(1).map((node) => ({ ...node, id: bare(node.id), parentId: bare(node.parentId), ...listed(node, bare), ...boxed(node, back) })) },
    components: components.map((one) => ({ ...one, id: bare(one.id), nodeId: bare(one.nodeId), ...listed(one, bare), ...boxed(one, back) })),
    primitives: primitives.map(({ fileScale, ...one }) => ({ ...one, id: bare(one.id), nodeId: bare(one.nodeId), componentId: bare(one.componentId), ...(one.transform ? { transform: { ...one.transform, ...boxed(one.transform, back) } } : {}), ...boxed(one, back) })),
  };
}

// The file that an item came from, by its id. null for the root and for a model of one file.
export function fileOfId(model, id) {
  if (!model?.files || !id || id === model.hierarchy.rootId) return null;
  return model.files.find((file) => file.key === id) || model.files.findLast((file) => id.startsWith(file.prefix));
}

// The box of all shapes of a file, in the unit of the whole.
export function boxOfFile(combined, file) {
  let box = null;
  for (const { transform } of combined.primitives.slice(...file.primitives)) {
    const own = transform?.bboxWorld;
    if (own) box = box ? box.map((value, i) => (i < 3 ? Math.min(value, own[i]) : Math.max(value, own[i]))) : [...own];
  }
  return box;
}

// The free space between two boxes; 0 when they touch.
export function gapBetween(a, b) { return Math.hypot(...[0, 1, 2].map((i) => Math.max(a[i] - b[i + 3], b[i] - a[i + 3], 0))); }

function wrapFirst(model, name) {
  const lists = listsOf(model), { rootId } = model.hierarchy, ids = new Set(lists.nodes.map((node) => node.id)), file = { key: FIRST_KEY, name, prefix: '', scale: 1, source: model.source || {} };
  const belowFile = (items, field) => items.map((one) => (ids.has(one[field]) ? one : { ...one, [field]: FIRST_KEY }));
  const own = { nodes: belowFile(lists.nodes, 'parentId'), components: belowFile(lists.components, 'nodeId'), primitives: belowFile(lists.primitives, 'nodeId') };
  own.nodes.unshift(fileNode(file, own, rootId));
  for (const list of LISTS) file[list] = [0, own[list].length];
  return build(model, own, [file]);
}

function ownCopies(model, { prefix, key, scale }) {
  const lists = listsOf(model), ids = new Set(lists.nodes.map((node) => node.id)), mark = (id) => id && prefix + id, below = (id) => (ids.has(id) ? prefix + id : key);
  return {
    nodes: lists.nodes.map((node) => ({ ...node, id: mark(node.id), parentId: below(node.parentId), ...listed(node, mark), ...boxed(node, scale) })),
    components: lists.components.map((one) => ({ ...one, id: mark(one.id), nodeId: below(one.nodeId), ...listed(one, mark), ...boxed(one, scale) })),
    // A shape is still made from the numbers of its file. fileScale says how much larger it is drawn.
    primitives: lists.primitives.map((one) => ({ ...one, id: mark(one.id), nodeId: below(one.nodeId), componentId: mark(one.componentId), ...(one.transform ? { transform: { ...one.transform, ...boxed(one.transform, scale) } } : {}), ...boxed(one, scale), ...(scale === 1 ? {} : { fileScale: scale }) })),
  };
}

function listed(one, idOf) { return Object.fromEntries(['primitiveIds', 'componentIds'].filter((list) => one[list]).map((list) => [list, one[list].map(idOf)])); }
function boxed(one, scale) { return one.bboxWorld && scale !== 1 ? { bboxWorld: scaled(one.bboxWorld, scale) } : {}; }
function scaled(box, scale) { return Array.isArray(box) && scale !== 1 ? box.map((value) => value * scale) : box; }
function fileNode({ key, name, source }, { nodes, primitives }, parentId) {
  return { id: key, parentId, name, path: name, kind: FILE_KIND, primitiveIds: [], componentIds: [], attributes: { FILE: name, UNITS: source.units || 'not stated', ITEMS: nodes.length, SHAPES: primitives.length } };
}
function build(model, { nodes, components, primitives }, files) { return { ...model, hierarchy: { ...model.hierarchy, nodes }, components, primitives, files }; }
function listsOf(model) { return { nodes: model.hierarchy?.nodes || [], components: model.components || [], primitives: model.primitives || [] }; }

function freeMark(name, files) {
  let hash = 0x811c9dc5;
  for (const letter of name) hash = Math.imul(hash ^ letter.codePointAt(0), 0x01000193) >>> 0;
  const mark = hash.toString(36);
  for (let again = 1; ; again += 1) { const own = again === 1 ? mark : `${mark}-${again}`; if (!files.some((file) => file.prefix === `f${own}~`)) return own; }
}
