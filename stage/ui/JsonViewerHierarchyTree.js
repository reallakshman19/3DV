import { FILE_KIND, FIRST_KEY } from '../files/CombinedModel.js';
import { enrichmentStatus, hasBlockedDiagnostic } from '../render/StageEnrichmentLookup.js';
import { stageModelTree } from '../render/StageModelTree.js';
import { createHiddenTest, stageRefKey } from '../render/StagePreviewVisibilityTools.js';
import { createRowWindow } from './JsonViewerRowWindow.js';
import { treeItemRef } from './JsonViewerSelection.js';
import { foldsOnOpening, treeRowsOf, unfoldedRows } from './JsonViewerTreeRows.js';

/**
 * Renders the Stage JSON component tree.
 * Parameters: target element, StageModel, selected ref, and optional visibility/tag/filter state.
 * Outputs: DOM rows with selection, visibility, and tagging action data attributes, for the rows in view only. target.treeView
 * holds { model, list, listed, isList, passes, refresh } for folding, the arrow keys and All.
 * Fallback: empty state is rendered when no staged model is loaded.
 */

const STATUS_DOTS = {
  conflict: ['is-conflict', 'Enrichment conflict'],
  missing: ['is-missing', 'No enrichment match'],
  partial: ['is-partial', 'Partial enrichment match'],
  full: ['is-full', 'Full enrichment match'],
};

export function renderHierarchyTree(target, model, selectedRef, state) {
  const view = target.treeView ||= { search: '' }, filter = state?.componentFilter || 'all', selectedKeys = state?.selectedKeys || new Set();
  if (!model) { Object.assign(view, { model: null, listed: [] }); show(target, view, emptyState('No staged model loaded')); return; }
  if (view.model !== model) view.list?.reset();
  const tagKeySet = tagKeys(state), isHidden = createHiddenTest(state?.visibility, model), selectedKey = stageRefKey(selectedRef);
  const isSelected = (key) => key === selectedKey || selectedKeys.has(key);
  state.treeFolded ??= foldsOnOpening(treeRowsOf(model));
  Object.assign(view, {
    model, folded: state.treeFolded, filter, isSelected, isTagged: (key) => tagKeySet.has(key), isHidden, partOwnerKeys: partOwnerKeys(model, state), aboveSelected: aboveSelected(model, selectedKeys, selectedKey),
    passes: { components: (row) => row.type === 'component', hidden: (row) => isHidden(row), tagged: (row) => tagKeySet.has(row.key), selected: (row) => isSelected(row.key) }[filter] || (() => true),
    refresh: () => refresh(target, view),
  });
  view.refresh();
}

// Shows only the rows whose name, kind or state contains the search text.
export function filterHierarchyRows(target, searchText) {
  const view = target.treeView, query = searchText.trim().toLowerCase();
  if (!view || view.search === query) return;
  view.search = query;
  if (view.model) view.refresh();
}

// Unfolds the branches above an item's row and scrolls to it. Returns false when the search or a filter leaves that row out.
export function revealHierarchyRow(target, ref, folded) {
  const view = target.treeView, key = stageRefKey(ref);
  if (!view?.model) return false;
  if (!view.isList) {
    const { rows, at } = treeRowsOf(view.model), wasFolded = folded.size;
    for (let i = at.get(key), depth = rows[i]?.depth; i > 0 && depth > 0; i -= 1) if (rows[i].depth < depth) { depth = rows[i].depth; folded.delete(rows[i].key); }
    if (folded.size !== wasFolded) view.refresh();
  }
  return view.list.scrollTo(key);
}

function refresh(target, view) {
  const { rows } = treeRowsOf(view.model), { search, filter, passes } = view;
  view.isList = Boolean(search) || filter !== 'all';
  target.classList.toggle('is-filtered', filter !== 'all');
  target.classList.toggle('is-searched', Boolean(search));
  view.listed = view.isList ? rows.filter((row) => passes(row) && matches(row, view)) : rows;
  show(target, view, view.listed.length ? null : emptyState('No component rows match the active filter'));
}

function show(target, view, empty) {
  view.list ||= createRowWindow(target, (row) => rowElement(row, view));
  view.list.setRows(view.model ? (view.isList ? view.listed : unfoldedRows(view.listed, view.folded)) : []);
  if (empty) target.append(empty);
}

function matches(row, { search, isTagged, isHidden }) {
  row.text ||= `${row.label}\n${row.meta}`.toLowerCase();
  return !search || row.text.includes(search) || ('tag'.includes(search) && isTagged(row.key)) || ('hid'.includes(search) && isHidden(row));
}

function rowElement(row, view) {
  const { key, type, id, label, meta, title, item: { enrichedAttributes, kind } } = row, hidden = view.isHidden(row), tagged = view.isTagged(key), selected = view.isSelected(key), isFolded = view.folded.has(key);
  const item = document.createElement('div');
  item.className = `json-viewer-tree-item${hidden ? ' is-hidden-row' : ''}${tagged ? ' is-tagged-row' : ''}${isFolded && view.aboveSelected.has(key) ? ' has-selected-below' : ''}${kind === FILE_KIND ? ' is-file-row' : ''}`;
  item.style.setProperty('--json-tree-depth', String(row.depth));
  Object.assign(item.dataset, { rowKey: key, rowKind: type, rowHidden: String(hidden), rowTagged: String(tagged) });
  const checkbox = document.createElement('input');
  Object.assign(checkbox, { type: 'checkbox', className: 'json-viewer-tree-checkbox', checked: selected });
  Object.assign(checkbox.dataset, { checkType: type, checkId: id });
  checkbox.setAttribute('aria-label', `Select ${label}`);

  const node = document.createElement('button');
  Object.assign(node, { type: 'button', className: `json-viewer-tree-row${selected ? ' is-selected' : view.partOwnerKeys.has(key) ? ' has-selected-part' : ''}`, title: title && title !== label ? `${label}\n${title}` : label });
  Object.assign(node.dataset, { refType: type, refId: id });
  node.setAttribute('role', 'treeitem'); node.setAttribute('aria-label', label); node.setAttribute('aria-level', String(row.depth + 1));
  if (row.hasBelow) node.setAttribute('aria-expanded', String(!isFolded));
  const name = document.createElement('span'); name.className = 'json-viewer-tree-name'; name.append(...nameParts(label, row.parentName));
  const badge = document.createElement('span'); badge.className = 'json-viewer-tree-badge'; badge.textContent = meta;
  const states = document.createElement('span'); states.className = 'json-viewer-tree-states';
  if (tagged) states.append(chip('TAG'));
  if (hidden) states.append(chip('HID'));
  if (enrichedAttributes) {
    const dot = document.createElement('span'), [dotClass, dotTitle] = STATUS_DOTS[enrichmentStatus(enrichedAttributes)];
    dot.className = `json-viewer-tree-enrich-dot ${dotClass}`;
    dot.title = hasBlockedDiagnostic(enrichedAttributes) ? `${enrichedAttributes.diagnostics.length} engineering issue(s); select to inspect` : dotTitle;
    states.append(dot);
  }
  node.append(name, states, badge);
  const actions = document.createElement('span'); actions.className = 'json-viewer-tree-actions';
  if (kind === FILE_KIND && id !== FIRST_KEY && view.model.files) actions.append(actionButton('Close', type, id, 'close', label));
  actions.append(actionButton(hidden ? 'Show' : 'Hide', type, id, 'visibility', label), actionButton('Tag', type, id, 'tag', label));
  item.append(foldButton(row.hasBelow), checkbox, node, actions);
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

function actionButton(text, type, id, action, label) {
  const button = document.createElement('button');
  Object.assign(button, { type: 'button', className: `json-viewer-tree-action json-viewer-tree-${action}`, title: text });
  button.setAttribute('aria-label', `${text} ${label}`);
  if (action === 'visibility') {
    Object.assign(button.dataset, { visibilityToggleType: type, visibilityToggleId: id });
    button.setAttribute('aria-pressed', text === 'Show' ? 'true' : 'false');
  } else if (action === 'close') button.dataset.closeFile = id;
  else Object.assign(button.dataset, { tagRowType: type, tagRowId: id });
  return button;
}

function chip(text) { const span = document.createElement('span'); span.className = 'json-viewer-tree-state'; span.textContent = text; return span; }
function emptyState(text) { const empty = document.createElement('div'); empty.className = 'json-viewer-empty-state'; empty.textContent = text; return empty; }

function partOwnerKeys(model, state) {
  return new Set((state?.selectedRefs || []).filter((ref) => ref.type === 'primitive').map((ref) => stageRefKey(treeItemRef(model, ref))));
}

// Every row that has something selected below it.
function aboveSelected(model, selectedKeys, selectedKey) {
  const { parent } = stageModelTree(model), above = new Set();
  for (const key of new Set([...selectedKeys, selectedKey])) for (let next = parent.get(key); next && !above.has(next); next = parent.get(next)) above.add(next);
  return above;
}

function tagKeys(state) {
  return new Set((state?.reviewItems || []).map((tag) => stageRefKey(tag.ref)).filter(Boolean));
}
