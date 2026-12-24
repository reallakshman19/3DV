/**
 * Functionality: the rows of the component tree as plain data, top to bottom, and the list of them that shows.
 * Parameters: a StageModel; the folded row keys ("node:<id>"); a test for a filter or a search.
 * Outputs: rows { key, type, id, label, meta, title, parentName, item, depth, hasBelow, end }. The rows below row i are those from
 * i + 1 up to, but not including, end.
 * Fallback: a model without a hierarchy gives its root and its components.
 */

const OPEN_ROWS = 100; // A file opens unfolded as deep as this many rows allow.
const known = new WeakMap(); // A model does not change its hierarchy once it is loaded.

export function treeRowsOf(model) {
  if (!known.has(model)) known.set(model, buildRows(model));
  return known.get(model);
}

// The rows to fold when a file opens: every branch at the deepest level at which at most OPEN_ROWS rows show.
export function foldsOnOpening({ rows }) {
  const perDepth = [];
  for (const { depth } of rows) perDepth[depth] = (perDepth[depth] || 0) + 1;
  let level = 1, shown = (perDepth[0] || 0) + (perDepth[1] || 0);
  while (perDepth[level + 1] && shown + perDepth[level + 1] <= OPEN_ROWS) { level += 1; shown += perDepth[level]; }
  return new Set(rows.filter((row) => row.hasBelow && row.depth >= level).map((row) => row.key));
}

// Leaves out what lies below a folded row.
export function unfoldedRows(rows, folded) {
  const shown = [];
  for (let i = 0; i < rows.length; i = folded.has(rows[i].key) ? rows[i].end : i + 1) shown.push(rows[i]);
  return shown;
}

function buildRows(model) {
  const nodes = model.hierarchy?.nodes || [], components = model.components || [], rootId = model.hierarchy?.rootId || 'node-root', rows = [];
  const children = groupBy(nodes, (node) => node.parentId || rootId), parts = groupBy(components, (component) => component.nodeId), names = new Map(nodes.map((node) => [node.id, node.name || '']));
  const shapes = new Map(); for (const { nodeId } of model.primitives || []) shapes.set(nodeId, (shapes.get(nodeId) || 0) + 1);
  const add = (type, item, label, meta, title, depth, parentName = '') => { const row = { key: `${type}:${item.id}`, type, id: item.id, label, meta, title, parentName, item, depth, hasBelow: false, end: rows.length + 1 }; rows.push(row); return row; };
  const root = add('root', { id: rootId }, rootId, countText(shapes.get(rootId), children.get(rootId)?.length), rootId, 0);
  // Its own stack instead of recursion, so that a very deep file does not overflow. Each node is visited once, even in a parent loop.
  const seen = new Set(), stack = [...(children.get(rootId) || [])].reverse().map((node) => ({ node, depth: 1 }));
  while (stack.length) {
    const { node, depth, open } = stack.pop();
    if (open !== undefined) { rows[open].end = rows.length; rows[open].hasBelow = rows.length > open + 1; continue; }
    if (seen.has(node.id)) continue;
    seen.add(node.id); stack.push({ open: rows.length });
    add('node', node, node.name || node.id, countText(shapes.get(node.id), children.get(node.id)?.length, isWeak(node) ? 'weak' : ''), node.path || '', depth, names.get(node.parentId));
    for (const component of parts.get(node.id) || []) addComponent(add, component, depth + 1);
    for (const child of [...(children.get(node.id) || [])].reverse()) stack.push({ node: child, depth: depth + 1 });
  }
  if (rows.length === 1) for (const component of components) addComponent(add, component, 1);
  root.end = rows.length; root.hasBelow = rows.length > 1;
  return { rows, at: new Map(rows.map((row, i) => [row.key, i])) };
}

function addComponent(add, component, depth) { add('component', component, component.name || component.semanticType || component.id, component.semanticType || 'component', component.id, depth); }
function countText(shapes, children, weak = '') { return [shapes && `P:${shapes}`, children && `C:${children}`, weak].filter(Boolean).join(' '); }
function isWeak(node) { return (node.diagnostics || []).some((item) => String(item.code || '').includes('WEAK')) || /^CNTB_\d+$/i.test(node.name || ''); }
function groupBy(items, keyOf) {
  const groups = new Map();
  for (const item of items) { const key = keyOf(item), group = groups.get(key); if (group) group.push(item); else groups.set(key, [item]); }
  return groups;
}
