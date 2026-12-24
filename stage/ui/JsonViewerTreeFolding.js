import { treeRowsOf } from './JsonViewerTreeRows.js';

/**
 * Functionality: folds and unfolds the branches of the Stage JSON component tree, and moves through it with the arrow keys.
 * Parameters: the tree element, which renderHierarchyTree gave its treeView, and the set of folded row keys ("node:<id>"), which
 * the tab state holds as treeFolded.
 * Outputs: the set is changed in place and the list follows it.
 * Fallback: a search or a filter shows its rows whether or not they are folded away.
 */

// Folds or unfolds one row. withBelow does the same to every branch below it.
export function foldHierarchyRow(target, key, folded, fold = !folded.has(key), withBelow = false) {
  const { rows, at } = treeRowsOf(target.treeView.model), first = at.get(key);
  if (first === undefined) return;
  for (let i = first; i < (withBelow ? rows[first].end : first + 1); i += 1) {
    if (!rows[i].hasBelow) continue;
    if (fold) folded.add(rows[i].key); else folded.delete(rows[i].key);
  }
  target.treeView.refresh();
}

// Folds all branches below the root row, or unfolds everything.
export function foldAllHierarchyRows(target, folded, fold) {
  folded.clear();
  if (fold) for (const row of treeRowsOf(target.treeView.model).rows) if (row.hasBelow && row.depth > 0) folded.add(row.key);
  target.treeView.refresh();
}

// The rows that match the search and the filter, folded away or not.
export function listedHierarchyRows(target) { return target.treeView?.listed || []; }

// A row and those below it that match the filter.
export function hierarchyRowsFrom(target, key) {
  const { rows, at } = treeRowsOf(target.treeView.model), first = at.get(key);
  return first === undefined ? [] : rows.slice(first, rows[first].end).filter((row, i) => i === 0 || target.treeView.passes(row));
}

export function rowKey(element) { return element.closest('.json-viewer-tree-item')?.dataset.rowKey || ''; }

// Arrow keys: up and down go to the row before or after, right unfolds or goes in, left folds or goes out.
export function onTreeArrowKey(event, target, folded) {
  const view = target.treeView;
  if (!view?.model || !event.key.startsWith('Arrow') || event.ctrlKey || event.altKey || event.metaKey || !(event.target === target || event.target.matches('.json-viewer-tree-row'))) return;
  const key = event.target === target ? view.list.focusKey() : rowKey(event.target), rows = view.list.rows(), at = view.list.indexOf(key), row = rows[at];
  if (!row || (view.isList && (event.key === 'ArrowLeft' || event.key === 'ArrowRight'))) return;
  event.preventDefault();
  const canFold = !view.isList && row.hasBelow;
  if (canFold && event.key === (folded.has(key) ? 'ArrowRight' : 'ArrowLeft')) return void foldHierarchyRow(target, key, folded);
  if (event.key === 'ArrowRight' && !canFold) return;
  let next = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? at - 1 : at + 1;
  if (event.key === 'ArrowLeft') while (next >= 0 && rows[next].depth >= row.depth) next -= 1;
  if (!rows[next]) return;
  view.list.scrollTo(rows[next].key, false);
  view.list.focus(rows[next].key);
}
