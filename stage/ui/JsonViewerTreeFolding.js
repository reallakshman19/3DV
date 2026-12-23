/**
 * Functionality: folds and unfolds the branches of the Stage JSON component tree.
 * Parameters: the tree element and the set of folded row keys ("node:<id>"), which the tab state holds as treeFolded.
 * Outputs: rows below a folded one are put away by class; the set is changed in place.
 * Fallback: a search or a filter shows its rows whether or not they are folded away.
 */

const OPEN_ROWS = 100; // A file opens unfolded as deep as this many rows allow.

// The rows to fold when a file opens: every branch at the deepest level at which at most OPEN_ROWS rows show.
export function foldsOnOpening(rootId, { byParent, componentByNode }) {
  let level = byParent.get(rootId) || [], shown = 1 + level.length;
  while (level.length) {
    const next = level.flatMap((node) => byParent.get(node.id) || []);
    shown += next.length + level.reduce((sum, node) => sum + (componentByNode.get(node.id)?.length || 0), 0);
    if (shown > OPEN_ROWS) break;
    level = next;
  }
  const folded = new Set();
  for (; level.length; level = level.flatMap((node) => byParent.get(node.id) || [])) for (const node of level) if (byParent.has(node.id) || componentByNode.has(node.id)) folded.add(`node:${node.id}`);
  return folded;
}

// Puts the rows below folded ones away. They stay in the list, so that search, All and ticking a branch still reach them.
export function applyFolds(target, folded) {
  let below = Infinity, top = null;
  for (const item of target.querySelectorAll('.json-viewer-tree-item')) {
    const depth = treeRowDepth(item), row = item.querySelector('.json-viewer-tree-row');
    if (depth <= below) { below = Infinity; top = null; }
    item.classList.toggle('is-folded-away', Boolean(top));
    item.classList.remove('has-selected-below');
    if (top && row.classList.contains('is-selected')) top.classList.add('has-selected-below');
    if (!item.querySelector('button.json-viewer-tree-fold')) continue;
    const isFolded = folded.has(item.dataset.rowKey);
    row.setAttribute('aria-expanded', String(!isFolded));
    if (isFolded && !top) { below = depth; top = item; }
  }
}

export function treeRowDepth(item) { return Number(item.style.getPropertyValue('--json-tree-depth')) || 0; }
export function rowKey(element) { return element.closest('.json-viewer-tree-item').dataset.rowKey; }

// Folds or unfolds one row. withBelow does the same to every branch below it.
export function foldHierarchyRow(target, item, folded, fold = !folded.has(item.dataset.rowKey), withBelow = false) {
  const depth = treeRowDepth(item);
  for (let next = item; next && (next === item || (withBelow && treeRowDepth(next) > depth)); next = next.nextElementSibling) {
    if (!next.querySelector('button.json-viewer-tree-fold')) continue;
    if (fold) folded.add(next.dataset.rowKey); else folded.delete(next.dataset.rowKey);
  }
  applyFolds(target, folded);
}

// Folds all branches below the root row, or unfolds everything.
export function foldAllHierarchyRows(target, folded, fold) {
  folded.clear();
  if (fold) for (const button of target.querySelectorAll('button.json-viewer-tree-fold')) if (treeRowDepth(button.parentElement) > 0) folded.add(rowKey(button));
  applyFolds(target, folded);
}

// Arrow keys: up and down go to the row before or after, right unfolds or goes in, left folds or goes out.
function moveInHierarchy(target, row, key, folded) {
  const item = row.closest('.json-viewer-tree-item'), depth = treeRowDepth(item), isList = target.matches('.is-filtered, .is-searched');
  const canFold = !isList && item.querySelector('button.json-viewer-tree-fold'), isFolded = folded.has(item.dataset.rowKey);
  if (canFold && key === (isFolded ? 'ArrowRight' : 'ArrowLeft')) { foldHierarchyRow(target, item, folded); return true; }
  if (isList && (key === 'ArrowLeft' || key === 'ArrowRight')) return false;
  if (key === 'ArrowRight' && !canFold) return true;
  const back = key === 'ArrowUp' || key === 'ArrowLeft';
  let next = item;
  do next = back ? next.previousElementSibling : next.nextElementSibling; while (next && (!next.offsetParent || (key === 'ArrowLeft' && treeRowDepth(next) >= depth)));
  next?.querySelector('.json-viewer-tree-row').focus();
  return true;
}

export function onTreeArrowKey(event, target, folded) {
  if (!event.key.startsWith('Arrow') || event.ctrlKey || event.altKey || event.metaKey || !event.target.matches('.json-viewer-tree-row')) return;
  if (moveInHierarchy(target, event.target, event.key, folded)) event.preventDefault();
}
