import { valuesOfAttribute, knownName } from '../search/AttributeIndex.js';
import { TESTS, describeSearch, isComplete, needsValue, searchAttributes } from '../search/AttributeSearch.js';
import { deleteSearch, saveSearch, savedSearches } from '../search/SavedSearches.js';

/**
 * Functionality: the Find dialog of the Stage JSON viewer: text, conditions on attributes, and searches saved under a name.
 * Parameters: the index of AttributeIndex.js and a callback receiving { action, refs, what }.
 * Outputs: a dialog shared by all viewer mounts, rebound to the caller on every open. What was searched last stays in it.
 * Fallback: an empty index or no match shows a short note instead of rows.
 */

const DIALOG_ID = 'json-viewer-search-dialog', MOST_ROWS = 500;
const ROW_ACTIONS = [['fit', 'Fit', 'Select and fit'], ['isolate', 'Isolate', 'Isolate object'], ['hide', 'Hide', 'Hide object'], ['copy', 'Copy ID', 'Copy ID']];
const ALL_ACTIONS = [['select', 'Select all', 'Select everything that was found, and fit'], ['isolate', 'Show only these', 'Hide everything else'], ['see-through', 'See through the rest', 'Draw everything else see-through'], ['hide', 'Hide', 'Hide everything that was found']];

export function openSearch(index, onSelect) {
  const dialog = document.getElementById(DIALOG_ID) || buildDialog();
  Object.assign(dialog, { _index: index, _onSelect: onSelect });
  dialog.setAttribute('aria-hidden', 'false');
  part(dialog, 'names').replaceChildren(...index.names.map((name) => option(name)));
  for (const row of rowsOf(dialog)) offerValues(dialog, row);
  listSaved(dialog, part(dialog, 'saved').value);
  renderResults(dialog);
  part(dialog, 'query').focus();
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
    <div class="json-viewer-search-conditions">
      <datalist id="jvs-names" data-jvs-names></datalist>
      <div data-jvs-conditions></div>
      <div class="json-viewer-search-tools">
        <button type="button" data-jvs-add>+ Attribute condition</button>
        <select data-jvs-any aria-label="How the conditions are combined" hidden><option value="">All conditions</option><option value="any">Any condition</option></select>
        <span class="json-viewer-search-saved">
          <select data-jvs-saved aria-label="Saved searches"></select>
          <input type="text" data-jvs-name maxlength="60" placeholder="Name to save it" aria-label="Name to save this search under">
          <button type="button" data-jvs-save>Save</button>
          <button type="button" data-jvs-delete>Delete</button>
        </span>
      </div>
    </div>
    <div class="json-viewer-search-all" data-jvs-all></div>
    <div class="json-viewer-search-results" data-jvs-results></div>`;
  document.body.appendChild(dialog);
  dialog.addEventListener('input', (event) => onInput(dialog, event.target));
  dialog.addEventListener('click', (event) => onClick(dialog, event.target));
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { event.stopPropagation(); closeSearch(); }
    if (event.key !== 'Enter') return;
    if (event.target.matches('[data-jvs-query]')) runAction(dialog, dialog.querySelector('[data-result-action="fit"]'));
    if (event.target.matches('[data-jvs-name]')) save(dialog);
  });
  return dialog;
}

function onInput(dialog, target) {
  if (target.matches('[data-jvs-name]')) return;
  if (target.matches('[data-jvs-saved]')) { showSaved(dialog, target.value); return; }
  const row = target.closest('[data-jvs-condition]');
  if (row && target.matches('[data-condition="name"]')) offerValues(dialog, row);
  if (row) row.querySelector('[data-condition="value"]').hidden = !needsValue(row.querySelector('[data-condition="test"]').value);
  renderResults(dialog);
}

function onClick(dialog, target) {
  if (target.closest('[data-jvs-close]')) return closeSearch();
  if (target.closest('[data-jvs-add]')) { const row = addCondition(dialog); renderResults(dialog); return row.querySelector('[data-condition="name"]').focus(); }
  if (target.closest('[data-condition-remove]')) { target.closest('[data-jvs-condition]').remove(); return renderResults(dialog); }
  if (target.closest('[data-jvs-save]')) return save(dialog);
  if (target.closest('[data-jvs-delete]')) { const { value } = part(dialog, 'saved'); if (value) { deleteSearch(value); part(dialog, 'name').value = ''; listSaved(dialog, ''); } return undefined; }
  return runAction(dialog, target.closest('[data-result-action]'));
}

// One item, or all that were found.
function runAction(dialog, button) {
  if (!button) return;
  const { resultAction: action, refType: type, refId: id } = button.dataset, { items, search } = dialog._found;
  if (type) { dialog._onSelect?.({ action, refs: [{ type, id }], what: `${type} ${id}` }); return; }
  const by = describeSearch(search);
  dialog._onSelect?.({ action, refs: items.map((item) => item.ref), what: `${count(items.length)}${by ? `: ${by}` : ''}` });
}

// What is in the fields now.
function readSearch(dialog) {
  return { text: part(dialog, 'query').value, type: part(dialog, 'type').value, any: Boolean(part(dialog, 'any').value),
    conditions: rowsOf(dialog).map((row) => Object.fromEntries([...row.querySelectorAll('[data-condition]')].map((field) => [field.dataset.condition, field.value]))) };
}

function addCondition(dialog, { name = '', test = 'has', value = '' } = {}) {
  const row = document.createElement('div'), values = document.createElement('datalist');
  row.className = 'json-viewer-search-condition';
  row.dataset.jvsCondition = '';
  values.id = `jvs-values-${dialog._rows = (dialog._rows || 0) + 1}`;
  const tests = document.createElement('select');
  tests.append(...Object.entries(TESTS).map(([key, label]) => option(key, label)));
  Object.assign(tests, { value: test }); tests.dataset.condition = 'test'; tests.setAttribute('aria-label', 'Condition');
  const remove = document.createElement('button');
  Object.assign(remove, { type: 'button', textContent: '×' }); remove.dataset.conditionRemove = ''; remove.setAttribute('aria-label', 'Remove this condition');
  row.append(field('name', name, 'Any attribute', 'jvs-names'), tests, field('value', value, 'Value', values.id), remove, values);
  row.querySelector('[data-condition="value"]').hidden = !needsValue(test);
  part(dialog, 'conditions').append(row);
  offerValues(dialog, row);
  return row;
}

// Suggests the values that the attribute has in this model.
function offerValues(dialog, row) {
  const name = knownName(dialog._index, row.querySelector('[data-condition="name"]').value);
  row.querySelector('datalist').replaceChildren(...(name ? valuesOfAttribute(dialog._index, name) : []).map(([value, times]) => option(value, `${times}×`)));
}

function save(dialog) {
  const name = part(dialog, 'name').value.trim() || part(dialog, 'saved').value, search = readSearch(dialog);
  if (!name) { part(dialog, 'name').focus(); return; }
  const kept = saveSearch(name, { ...search, conditions: search.conditions.filter(isComplete) });
  listSaved(dialog, kept ? name : '');
  part(dialog, 'name').value = '';
  if (!kept) part(dialog, 'results').prepend(note('This browser does not keep searches.'));
}

function showSaved(dialog, name) {
  const search = savedSearches().find((one) => one.name === name);
  part(dialog, 'delete').disabled = !search;
  if (!search) return;
  part(dialog, 'query').value = search.text; part(dialog, 'any').value = search.any ? 'any' : '';
  part(dialog, 'type').value = ['node', 'component'].includes(search.type) ? search.type : 'all';
  part(dialog, 'conditions').replaceChildren();
  for (const condition of search.conditions) addCondition(dialog, condition);
  renderResults(dialog);
}

function listSaved(dialog, chosen) {
  const list = part(dialog, 'saved'), searches = savedSearches();
  list.replaceChildren(option('', searches.length ? 'Saved searches' : 'No saved searches'), ...searches.map(({ name }) => option(name, name)));
  list.value = searches.some(({ name }) => name === chosen) ? chosen : '';
  list.disabled = !searches.length; part(dialog, 'delete').disabled = !list.value;
}

function renderResults(dialog) {
  const search = readSearch(dialog), { items, notes, used } = searchAttributes(dialog._index, search), narrowed = used > 0 || Boolean(search.text.trim());
  dialog._found = { items, search };
  part(dialog, 'any').hidden = search.conditions.length < 2;
  const all = part(dialog, 'all');
  all.hidden = !narrowed || !items.length;
  all.replaceChildren(span('json-viewer-search-count', count(items.length)), actionsFor(ALL_ACTIONS));
  const rows = items.slice(0, MOST_ROWS).map(resultRow);
  if (items.length > MOST_ROWS) rows.unshift(note(`Showing the first ${MOST_ROWS} of ${items.length} matches. The buttons above take all of them.`));
  if (!items.length) rows.push(note('No objects found.'));
  const container = part(dialog, 'results');
  container.replaceChildren(...notes.map(note), ...rows);
  container.scrollTop = 0;
}

function resultRow(result) {
  const row = document.createElement('div'), label = span('json-viewer-search-label', result.label), hits = result.hits.join(', ');
  row.className = 'json-viewer-search-row';
  label.title = hits ? `${result.label}\n${hits}` : result.label;
  if (hits) label.append(span('json-viewer-search-hits', hits));
  row.append(span('json-viewer-search-kind', result.kind), label, actionsFor(ROW_ACTIONS, result.ref));
  return row;
}

function actionsFor(list, ref = null) {
  const actions = document.createElement('div');
  actions.className = 'json-viewer-search-actions';
  for (const [action, text, title] of list) {
    const button = document.createElement('button');
    Object.assign(button, { type: 'button', textContent: text, title });
    Object.assign(button.dataset, { resultAction: action, ...(ref ? { refType: ref.type, refId: ref.id } : {}) });
    actions.appendChild(button);
  }
  return actions;
}

function part(dialog, name) { return dialog.querySelector(`[data-jvs-${name}]`); }
function rowsOf(dialog) { return [...dialog.querySelectorAll('[data-jvs-condition]')]; }
function count(number) { return `${number} item${number === 1 ? '' : 's'}`; }

function field(key, value, placeholder, list) {
  const input = document.createElement('input');
  Object.assign(input, { type: 'text', value, placeholder, autocomplete: 'off' });
  input.dataset.condition = key; input.setAttribute('list', list); input.setAttribute('aria-label', key === 'name' ? 'Attribute' : 'Value');
  return input;
}

function option(value, label = '') {
  const element = document.createElement('option');
  element.value = value;
  if (label) element.textContent = label;
  return element;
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
