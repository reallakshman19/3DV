/**
 * Functionality: the keys of the 3D Plant Viewer and the list that shows them.
 * Parameters: a keyboard event, or the shell element that holds the list.
 * Outputs: the toolbar action a key stands for.
 * Fallback: an empty string for other keys, for keys held with Ctrl, Alt or Cmd, while the user types in a field, and
 * while a dialog is open.
 */

const SHORTCUTS = [
  ['Tools', [['s', 'tool-select', 'Select'], ['b', 'tool-box-select', 'Box select'], ['o', 'tool-orbit', 'Orbit'], ['p', 'tool-pan', 'Pan'], ['m', 'tool-measure', 'Measure'], ['w', 'tool-marquee', 'Zoom to a window']]],
  ['Views', [['h', 'fit', 'Fit all'], ['f', 'fit-selection', 'Fit the selection'], ['i', 'view-iso', 'Isometric'], ['x', 'view-top', 'Top'], ['y', 'view-front', 'Front'], ['z', 'view-side', 'Side'], ['v', 'toggle-ortho', 'Perspective or parallel']]],
  ['Views from a corner, as on a number pad', [['7', 'view-nw', 'North-west'], ['9', 'view-ne', 'North-east'], ['1', 'view-sw', 'South-west'], ['3', 'view-iso', 'South-east']]],
  ['Show', [['t', 'see-through', 'See through what is not selected']]],
  ['Review', [['k', 'review-save-view', 'Save this view'], [',', 'review-prev', 'Previous item'], ['.', 'review-next', 'Next item']]],
  ['Other', [['/', 'search-open', 'Find'], ['?', 'show-shortcuts', 'This list']]],
];
const FIXED = [['Esc', 'Stop the active tool'], ['Ctrl Z, Ctrl Y', 'Undo, redo'], ['Ctrl-click', 'Add or remove an item'], ['Alt-click', 'Select a single shape'], ['Right-click', 'Menu of an item'], ['Right-drag, middle-drag', 'Orbit, pan in any tool']];
const ACTIONS = new Map(SHORTCUTS.flatMap(([, rows]) => rows.map(([key, action]) => [key, action])));
const TYPING = 'input:not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea, select, [contenteditable="true"]';

export function isTyping(target) { return Boolean(target?.matches?.(TYPING)); }
export function shortcutAction(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || isTyping(event.target) || document.querySelector('dialog[open], .json-viewer-modal-dialog')) return '';
  return ACTIONS.get(event.key.toLowerCase()) || '';
}

export function closeShortcutList(shell) {
  const list = shell.querySelector('.json-viewer-shortcut-list');
  list?.remove();
  return Boolean(list);
}
export function toggleShortcutList(shell) {
  if (closeShortcutList(shell)) return;
  const list = document.createElement('div');
  list.className = 'json-viewer-shortcut-list';
  list.setAttribute('role', 'dialog'); list.setAttribute('aria-label', 'Keyboard shortcuts');
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'json-viewer-mini-btn'; close.textContent = 'Close'; close.dataset.action = 'show-shortcuts';
  list.append(...SHORTCUTS.map(([title, rows]) => section(title, rows.map(([key, , label]) => [key.toUpperCase(), label]))), section('Always', FIXED), close);
  shell.append(list);
  close.focus();
}
function section(title, rows) {
  const part = document.createElement('section'), heading = document.createElement('h3'), table = document.createElement('dl');
  heading.textContent = title;
  for (const [key, label] of rows) {
    const term = document.createElement('dt'), text = document.createElement('dd'), cap = document.createElement('kbd');
    cap.textContent = key; term.append(cap); text.textContent = label; table.append(term, text);
  }
  part.append(heading, table);
  return part;
}
