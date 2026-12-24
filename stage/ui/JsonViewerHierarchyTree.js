import { enrichmentStatus, hasBlockedDiagnostic } from '../render/StageEnrichmentLookup.js';
import { createHiddenTest, stageRefKey } from '../render/StagePreviewVisibilityTools.js';
import { treeItemRef } from './JsonViewerSelection.js';
import { applyFolds, foldsOnOpening, rowKey, treeRowDepth } from './JsonViewerTreeFolding.js';

/**
 * Renders the Stage JSON component tree.
 * Parameters: target element, StageModel, selected ref, and optional visibility/tag/filter state.
 * Outputs: DOM rows with selection, visibility, and tagging action data attributes.
 * Fallback: empty state is rendered when no staged model is loaded.
 */

const STATUS_DOTS = {
  conflict: ['is-conflict', 'Enrichment conflict'],
  missing: ['is-missing', 'No enrichment match'],
  partial: ['is-partial', 'Partial enrichment match'],
  full: ['is-full', 'Full enrichment match'],
};

function row(type, id, label, depth, selectedRef, meta, title, viewState, enrichedAttributes, { parentName = '', hasBelow = false } = {}) {
  const ref = { type, id };
  const key = `${type}:${id}`;
  const tagged = viewState.tagKeySet.has(key);
  const hidden = viewState.isHidden(ref);
  if (!passesFilter(type, key, hidden, tagged, selectedRef, viewState)) return null;
  const item = document.createElement('div');
  item.className = `json-viewer-tree-item${hidden ? ' is-hidden-row' : ''}${tagged ? ' is-tagged-row' : ''}`;
  item.style.setProperty('--json-tree-depth', String(depth));
  item.dataset.rowKey = key; item.dataset.rowKind = type; item.dataset.rowHidden = String(hidden); item.dataset.rowTagged = String(tagged);
  const checkbox = document.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.className = 'json-viewer-tree-checkbox';
  checkbox.checked = isSelectedKey(key, selectedRef, viewState);
  checkbox.dataset.checkType = type;
  checkbox.dataset.checkId = id;
  checkbox.setAttribute('aria-label', `Select ${label}`);

  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'json-viewer-tree-row';
  node.dataset.refType = type; node.dataset.refId = id;
  node.setAttribute('role', 'treeitem'); node.setAttribute('aria-label', label); node.title = title && title !== label ? `${label}\n${title}` : label;
  if (isSelected(type, id, selectedRef, viewState)) node.classList.add('is-selected');
  else if (viewState.partOwnerKeys.has(key)) node.classList.add('has-selected-part');
  const name = document.createElement('span'); name.className = 'json-viewer-tree-name'; name.append(...nameParts(label, parentName));
  const badge = document.createElement('span'); badge.className = 'json-viewer-tree-badge'; badge.textContent = meta ?? type;
  const states = document.createElement('span'); states.className = 'json-viewer-tree-states';
  if (tagged) states.append(chip('TAG')); if (hidden) states.append(chip('HID'));
  
  if (enrichedAttributes) {
    const dot = document.createElement('span');
    dot.className = 'json-viewer-tree-enrich-dot';
    const [dotClass, dotTitle] = STATUS_DOTS[enrichmentStatus(enrichedAttributes)];
    dot.classList.add(dotClass);
    dot.title = hasBlockedDiagnostic(enrichedAttributes) ? `${enrichedAttributes.diagnostics.length} engineering issue(s); select to inspect` : dotTitle;
    states.append(dot);
  }

  node.append(name, states, badge);
  const actions = document.createElement('span'); actions.className = 'json-viewer-tree-actions';
  actions.append(actionButton(hidden ? 'Show' : 'Hide', type, id, 'visibility', label), actionButton('Tag', type, id, 'tag', label));
  item.append(foldButton(hasBelow), checkbox, node, actions);
  return item;
}

// E3D names repeat every parent: "PANEL 1 of FRMWORK 2 of STRUCTURE /X" below "FRMWORK 2 of STRUCTURE /X".
// The repeated end gets its own span, which the style sheet leaves out where the parent's row is in view.
function nameParts(label, parentName) {
  const own = parentName && label.endsWith(parentName) ? /^(.*\S)\s+of\s+(?:[A-Z]+\s+)?$/.exec(label.slice(0, -parentName.length))?.[1] : '';
  if (!own) return [label];
  const rest = document.createElement('span'); rest.className = 'json-viewer-tree-of'; rest.textContent = label.slice(own.length);
  return [own, rest];
}

// A row with nothing below gets an empty box of the same width. The arrow keys fold too, so Tab passes the button by.
function foldButton(hasBelow) {
  const button = document.createElement(hasBelow ? 'button' : 'span');
  button.className = 'json-viewer-tree-fold';
  if (hasBelow) { button.type = 'button'; button.tabIndex = -1; button.title = 'Fold or unfold (with Alt: everything below too)'; }
  return button;
}

function countText(shapes, children, weak = '') {
  return [shapes && `P:${shapes}`, children && `C:${children}`, weak].filter(Boolean).join(' ');
}

function actionButton(text, type, id, action, label) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `json-viewer-tree-action json-viewer-tree-${action}`;
  button.title = text; button.setAttribute('aria-label', `${text} ${label}`);
  if (action === 'visibility') {
    button.dataset.visibilityToggleType = type;
    button.dataset.visibilityToggleId = id;
    button.setAttribute('aria-pressed', text === 'Show' ? 'true' : 'false');
  } else {
    button.dataset.tagRowType = type;
    button.dataset.tagRowId = id;
  }
  return button;
}

function chip(text) {
  const span = document.createElement('span');
  span.className = 'json-viewer-tree-state';
  span.textContent = text;
  return span;
}

function childrenByParent(nodes, rootId) {
  const map = new Map();
  for (const node of nodes) {
    const parent = node.parentId || rootId || 'node-root';
    if (!map.has(parent)) map.set(parent, []);
    map.get(parent).push(node);
  }
  return map;
}

function primitiveCounts(primitives) {
  const map = new Map();
  for (const primitive of primitives || []) map.set(primitive.nodeId, (map.get(primitive.nodeId) || 0) + 1);
  return map;
}

function isWeak(node) {
  return (node.diagnostics || []).some((item) => String(item.code || '').includes('WEAK')) || /^CNTB_\d+$/i.test(node.name || '');
}

function renderNodeRows(fragment, node, context, selectedRef, depth, viewState) {
  const childCount = context.byParent.get(node.id)?.length || 0;
  const primCount = context.primitiveByNode.get(node.id) || 0;
  const weak = isWeak(node) ? 'weak' : '';
  appendRow(fragment, row('node', node.id, node.name || node.id, depth, selectedRef, countText(primCount, childCount, weak), node.path || '', viewState, node.enrichedAttributes, { parentName: context.nameById.get(node.parentId), hasBelow: childCount > 0 || context.componentByNode.has(node.id) }));
  for (const component of context.componentByNode.get(node.id) || []) {
    const label = component.name || component.semanticType || component.id;
    appendRow(fragment, row('component', component.id, label, depth + 1, selectedRef, component.semanticType || 'component', component.id, viewState, component.enrichedAttributes));
  }
  for (const child of context.byParent.get(node.id) || []) renderNodeRows(fragment, child, context, selectedRef, depth + 1, viewState);
}

export function renderHierarchyTree(target, model, selectedRef, state) {
  const viewState = { ...state, partOwnerKeys: partOwnerKeys(model, state), isHidden: createHiddenTest(state?.visibility, model), tagKeySet: tagKeys(state) };
  const focused = document.activeElement?.matches?.('.json-viewer-tree-row') && target.contains(document.activeElement) ? rowKey(document.activeElement) : '';
  target.replaceChildren();
  target.classList.toggle('is-filtered', (state?.componentFilter || 'all') !== 'all');
  if (!model) {
    const empty = document.createElement('div'); empty.className = 'json-viewer-empty-state'; empty.textContent = 'No staged model loaded'; target.appendChild(empty); return;
  }
  const nodes = Array.isArray(model.hierarchy?.nodes) ? model.hierarchy.nodes : [];
  const components = Array.isArray(model.components) ? model.components : [];
  const rootId = model.hierarchy?.rootId || 'node-root';
  const byParent = childrenByParent(nodes, rootId);
  const componentByNode = new Map();
  for (const component of components) {
    if (!componentByNode.has(component.nodeId)) componentByNode.set(component.nodeId, []);
    componentByNode.get(component.nodeId).push(component);
  }
  const context = { byParent, componentByNode, nameById: new Map(nodes.map((node) => [node.id, node.name || ''])), primitiveByNode: primitiveCounts(model.primitives) };
  const fragment = document.createDocumentFragment();
  appendRow(fragment, row('root', rootId, rootId, 0, selectedRef, countText(context.primitiveByNode.get(rootId), byParent.get(rootId)?.length), rootId, viewState, null, { hasBelow: byParent.has(rootId) }));
  for (const node of byParent.get(rootId) || []) renderNodeRows(fragment, node, context, selectedRef, 1, viewState);
  if (fragment.childNodes.length === 0 && components.length) for (const component of components) appendRow(fragment, row('component', component.id, component.name || component.id, 1, selectedRef, component.semanticType || 'component', component.id, viewState, component.enrichedAttributes));
  target.appendChild(fragment.childNodes.length ? fragment : emptyForFilter());
  state.treeFolded ??= foldsOnOpening(rootId, context);
  applyFolds(target, state.treeFolded);
  if (focused) [...target.children].find((item) => item.dataset.rowKey === focused)?.querySelector('.json-viewer-tree-row').focus({ preventScroll: true });
}

// Shows only the rows whose name, kind or state contains the search text.
export function filterHierarchyRows(target, searchText) {
  const query = searchText.trim().toLowerCase();
  target.classList.toggle('is-searched', Boolean(query));
  for (const item of target.querySelectorAll('.json-viewer-tree-item')) item.style.display = !query || item.querySelector('.json-viewer-tree-row').textContent.toLowerCase().includes(query) ? '' : 'none';
}

// Unfolds the branches above an item's row and scrolls to it. Returns false when the search or a filter leaves that row out.
export function revealHierarchyRow(target, ref, folded) {
  const row = [...target.querySelectorAll('.json-viewer-tree-row')].find((item) => item.dataset.refType === ref.type && item.dataset.refId === ref.id);
  if (row) {
    let item = row.closest('.json-viewer-tree-item'), depth = treeRowDepth(item);
    for (; item && depth > 0; item = item.previousElementSibling) if (treeRowDepth(item) < depth) { depth = treeRowDepth(item); folded.delete(item.dataset.rowKey); }
    applyFolds(target, folded);
  }
  if (!row?.offsetParent) return false;
  // Scroll only the list: scrollIntoView would also move the page behind the viewer.
  const box = target.getBoundingClientRect(), rowBox = row.getBoundingClientRect();
  target.scrollTop += rowBox.top + rowBox.height / 2 - box.top - box.height / 2;
  return true;
}

function partOwnerKeys(model, state) {
  return new Set((state?.selectedRefs || []).filter((ref) => ref.type === 'primitive').map((ref) => stageRefKey(treeItemRef(model, ref))));
}

function appendRow(fragment, item) {
  if (item) fragment.appendChild(item);
}

function emptyForFilter() {
  const empty = document.createElement('div');
  empty.className = 'json-viewer-empty-state';
  empty.textContent = 'No component rows match the active filter';
  return empty;
}

function tagKeys(viewState) {
  return new Set((viewState?.reviewItems || []).map((tag) => tag.ref?.type && tag.ref?.id ? `${tag.ref.type}:${tag.ref.id}` : '').filter(Boolean));
}

function passesFilter(type, key, hidden, tagged, selectedRef, viewState) {
  const filter = viewState?.componentFilter || 'all';
  if (filter === 'components') return type === 'component';
  if (filter === 'hidden') return hidden;
  if (filter === 'tagged') return tagged;
  if (filter === 'selected') return isSelectedKey(key, selectedRef, viewState);
  return true;
}

function isSelected(type, id, selectedRef, viewState) {
  return isSelectedKey(`${type}:${id}`, selectedRef, viewState);
}

function isSelectedKey(key, selectedRef, viewState) {
  return key === `${selectedRef?.type}:${selectedRef?.id}` || viewState?.selectedKeys?.has?.(key);
}
