import { makeStageSelectionRefFromObject, pickStagePreviewObject, pickStagePreviewPoint } from '../render/StagePreviewPicking.js';
import { metresPerUnit } from '../render/StageUnits.js';
import { treeItemRef } from './JsonViewerSelection.js';
import { stageRefKey } from '../render/StagePreviewVisibilityTools.js';

/**
 * Functionality: the menu of a right-click in the 3D view. A right-drag still orbits.
 * Parameters: shell handles, viewer state, the tab's api and a function that runs a toolbar action.
 * Outputs: selects the item under the pointer, shows its menu, and returns a cleanup function.
 * Fallback: entries that need an item or a point are off when there is none under the pointer.
 */

const DRAG_PIXELS = 6;
const ENTRIES = [
  ['fit-selection', 'Fit', 'item'], ['isolate-selection', 'Show only this', 'item'], ['see-through', 'See through the rest', 'item'], ['hide-selection', 'Hide', 'item'], ['show-all', 'Show all', ''], ['clip-box-selection', 'Clip box around this', 'item'],
  ['-'], ['right-properties', 'Properties', 'item'], ['copy-name', 'Copy name', 'item'], ['copy-point', 'Copy coordinates of this point', 'point'],
  ['-'], ['clear-selection', 'Clear selection', 'item'],
];

export function attachJsonViewerContextMenu(handles, state, api, runAction) {
  const host = handles.canvasHost;
  let menu = null, start = null;
  const close = () => { menu?.remove(); menu = null; };
  const onDown = (event) => {
    if (!event.target.closest('.json-viewer-context-menu')) close();
    start = event.button === 2 && event.target.matches('.json-viewer-webgl-canvas') ? { x: event.clientX, y: event.clientY } : null;
  };
  const onUp = (event) => {
    if (handles.shell.dataset.rustCadActive) return;
    if (event.button !== 2 || !start || Math.hypot(event.clientX - start.x, event.clientY - start.y) > DRAG_PIXELS || !state.previewRenderer) return;
    start = null; open(event);
  };
  const onKey = (event) => { if (menu && event.key === 'Escape') { event.stopPropagation(); close(); } };
  function open(event) {
    const picked = makeStageSelectionRefFromObject(pickStagePreviewObject(state.previewRenderer, event.clientX, event.clientY)), point = pickStagePreviewPoint(state.previewRenderer, event.clientX, event.clientY);
    const ref = picked && treeItemRef(state.model, picked);
    if (ref && !state.selectedRefs.some((other) => stageRefKey(other) === stageRefKey(ref))) api.applyPreviewSelection([ref], ref);
    const has = { '': true, item: Boolean(ref), point: Boolean(point) }, box = host.getBoundingClientRect();
    menu = document.createElement('div');
    menu.className = 'json-viewer-context-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', 'Item menu');
    menu.append(...ENTRIES.map(([action, label, needs]) => (action === '-' ? document.createElement('hr') : entry(action, label, has[needs]))));
    menu.addEventListener('click', (click) => {
      click.stopPropagation();
      const action = click.target.closest('[data-menu-action]')?.dataset.menuAction;
      if (action) { close(); run(action, ref, point); }
    });
    host.append(menu);
    menu.style.left = `${Math.max(0, Math.min(event.clientX - box.left, box.width - menu.offsetWidth - 4))}px`;
    menu.style.top = `${Math.max(0, Math.min(event.clientY - box.top, box.height - menu.offsetHeight - 4))}px`;
    menu.querySelector('button:not(:disabled)')?.focus();
  }
  function run(action, ref, point) {
    if (handles.shell.dataset.rustCadActive) return;
    if (action === 'copy-name') return copy(nameOf(state.model, ref));
    if (action === 'copy-point') return copy(pointText(point, state.model?.source?.units));
    if (action === 'right-properties') { api.setPanel('properties'); handles.shell.classList.remove('is-right-collapsed'); return api.renderSidePanels(); }
    return runAction(action);
  }
  function copy(text) {
    const say = (words) => { state.statusText = words; api.updateStatus(); };
    Promise.resolve(navigator.clipboard?.writeText(text) ?? Promise.reject(new Error('no clipboard'))).then(() => say(`Copied: ${text}`), () => say(`Copy blocked by the browser: ${text}`));
  }
  host.addEventListener('pointerup', onUp); document.addEventListener('pointerdown', onDown, true); document.addEventListener('keydown', onKey, true);
  return () => { close(); host.removeEventListener('pointerup', onUp); document.removeEventListener('pointerdown', onDown, true); document.removeEventListener('keydown', onKey, true); };
}

function entry(action, label, usable) {
  const button = document.createElement('button');
  button.type = 'button'; button.setAttribute('role', 'menuitem'); button.textContent = label; button.dataset.menuAction = action; button.disabled = !usable;
  return button;
}
function nameOf(model, ref) {
  const list = { node: model.hierarchy.nodes, component: model.components, primitive: model.primitives }[ref.type] || [];
  return list.find((item) => item.id === ref.id)?.name || ref.id;
}
export function pointText(point, units) {
  const metres = metresPerUnit(units), scale = metres ? metres * 1000 : 1;
  return `E ${(point.x * scale).toFixed(1)} N ${(point.y * scale).toFixed(1)} U ${(point.z * scale).toFixed(1)}${metres ? ' mm' : ''}`;
}
