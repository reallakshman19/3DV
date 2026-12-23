import { searchJsonIndex } from '../render/StagePreviewObjectSearch.js';

/**
 * Functionality: Find dialog for the Stage JSON viewer.
 * Parameters: the search index and a callback receiving { action, ref }.
 * Outputs: a dialog shared by all viewer mounts, rebound to the caller on every open.
 * Fallback: an empty index or no match shows a short note instead of rows.
 */

const DIALOG_ID = 'json-viewer-search-dialog';
const ROW_ACTIONS = [['fit', 'Fit', 'Select and fit'], ['isolate', 'Isolate', 'Isolate object'], ['hide', 'Hide', 'Hide object'], ['copy', 'Copy ID', 'Copy ID']];

export function openSearch(searchIndex, onSelect) {
  const dialog = document.getElementById(DIALOG_ID) || buildDialog();
  dialog._index = searchIndex;
  dialog._onSelect = onSelect;
  dialog.setAttribute('aria-hidden', 'false');
  renderResults(dialog);
  dialog.querySelector('[data-jvs-query]').focus();
}

export function closeSearch() {
  document.getElementById(DIALOG_ID)?.setAttribute('aria-hidden', 'true');
}

function buildDialog() {
  const dialog = document.createElement('div');
  dialog.id = DIALOG_ID;
  dialog.className = 'json-viewer-search-dialog';
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-label', 'Find objects');
  dialog.innerHTML = `
    <div class="json-viewer-search-header">
      <input type="text" data-jvs-query placeholder="Find by ID or name" aria-label="Find by ID or name" class="json-viewer-search-input">
      <select data-jvs-type aria-label="Object type" class="json-viewer-search-select">
        <option value="all">All types</option>
        <option value="node">Nodes</option>
        <option value="component">Components</option>
      </select>
      <button type="button" data-jvs-close aria-label="Close" class="json-viewer-search-close">×</button>
    </div>
    <div class="json-viewer-search-results" data-jvs-results></div>`;
  document.body.appendChild(dialog);

  dialog.querySelector('[data-jvs-close]').addEventListener('click', closeSearch);
  dialog.querySelector('[data-jvs-query]').addEventListener('input', () => renderResults(dialog));
  dialog.querySelector('[data-jvs-type]').addEventListener('change', () => renderResults(dialog));
  dialog.addEventListener('click', (event) => runRowAction(dialog, event.target.closest('[data-result-action]')));
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.stopPropagation(); closeSearch(); }
    if (event.key === 'Enter' && event.target.matches('[data-jvs-query]')) runRowAction(dialog, dialog.querySelector('[data-result-action="fit"]'));
  });
  return dialog;
}

function runRowAction(dialog, button) {
  if (!button) return;
  dialog._onSelect?.({ action: button.dataset.resultAction, ref: { type: button.dataset.refType, id: button.dataset.refId } });
}

function renderResults(dialog) {
  const query = dialog.querySelector('[data-jvs-query]').value;
  const type = dialog.querySelector('[data-jvs-type]').value;
  const { results, total } = searchJsonIndex(dialog._index, query, type);
  const rows = results.map(resultRow);
  if (!total) rows.push(note('No objects found.'));
  if (total > results.length) rows.unshift(note(`Showing the first ${results.length} of ${total} matches. Type more to narrow the list.`));
  const container = dialog.querySelector('[data-jvs-results]');
  container.replaceChildren(...rows);
  container.scrollTop = 0;
}

function resultRow(result) {
  const row = document.createElement('div');
  row.className = 'json-viewer-search-row';
  const label = span('json-viewer-search-label', result.label);
  label.title = result.label;
  const actions = document.createElement('div');
  actions.className = 'json-viewer-search-actions';
  for (const [action, text, title] of ROW_ACTIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = text;
    button.title = title;
    Object.assign(button.dataset, { resultAction: action, refType: result.ref.type, refId: result.ref.id });
    actions.appendChild(button);
  }
  row.append(span('json-viewer-search-kind', result.kind), label, actions);
  return row;
}

function note(text) {
  const element = document.createElement('div');
  element.className = 'json-viewer-search-note';
  element.textContent = text;
  return element;
}

function span(className, text) {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}
