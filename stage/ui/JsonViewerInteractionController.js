import { fitStagePreviewToSelection } from '../render/StageThreePreviewRenderer.js';
import { clipSummary, createNextClipState } from '../render/StagePreviewClipTools.js';
import { createHiddenTest, createNextVisibilityState, refFromKey } from '../render/StagePreviewVisibilityTools.js';
import { filterHierarchyRows } from './JsonViewerHierarchyTree.js';
import { foldAllHierarchyRows, foldHierarchyRow, onTreeArrowKey, treeRowDepth } from './JsonViewerTreeFolding.js';
import { addToSelection, removeFromSelection, toggleSelection } from './JsonViewerSelection.js';
import { parseJsonViewerTags, serializeJsonViewerTags } from './JsonViewerTagXml.js';
import { updateJsonViewerEnrichmentTokens } from './JsonViewerEnrichmentPanel.js';
import { updateClipPanel } from './JsonViewerToolsPanels.js';
import { attachJsonViewerContextMenu } from './JsonViewerContextMenu.js';
import { openModelFiles } from './JsonViewerFileOpen.js';
import { startPanelResize, togglePanel } from './JsonViewerPanelResize.js';
import { closeShortcutList, isTyping, shortcutAction, toggleShortcutList } from './JsonViewerShortcuts.js';
import { VIEW_PRESETS } from '../render/StageCameraMath.js';
import { parseSelectedGeometryMasterFile } from '../../enrichment/selected-geometry-master-parser.js';

/**
 * Wires Stage JSON viewer commands to renderer state.
 * Parameters: shell handles, mutable tab state, and bound renderer callbacks.
 * Outputs: cleanup and canvas tag-capture handlers used by the tab renderer.
 * Fallback: commands with no loaded model update status instead of throwing.
 */

const TOOL_ACTIONS = { 'tool-select': 'select', 'tool-orbit': 'orbit', 'tool-pan': 'pan' };
const VISIBILITY_ACTIONS = { 'hide-selection': 'hide', 'unhide-selection': 'unhide', 'isolate-selection': 'isolate', 'show-all': 'show-all' };
const CLIP_ACTIONS = new Set(['clip-box-selection', 'clip-box-model', 'clip-plane', 'clip-clear', 'clip-margin-less', 'clip-margin-more']);

export function createJsonViewerInteractionController(handles, state, api) {
  let clipEditInput = null; // The clip control being edited: one drag or typed number is one undo step.
  const onToolbarClick = (event) => {
    const explodeBtn = event.target?.closest?.('[data-explode-axis]');
    if (explodeBtn) {
       const axis = explodeBtn.dataset.explodeAxis;
       handles.explodeAxisGroup.querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.explodeAxis === axis));
       api.setExplodeAxis(axis);
       return;
    }
    const action = event.target?.closest?.('[data-action]')?.dataset?.action; if (action) runAction(action, event);
  };
  const runAction = (action, event = null) => {
    if (action === 'open-stage-json') return handles.fileInput.click();
    if (action === 'open-rvm') return handles.rvmFileInput.click();
    if (action === 'download-stage-model' || action === 'export-stage') return api.downloadStageModel();
    if (action === 'export-selection' || action === 'export-selection-element') return api.downloadSelectionJson('element');
    if (action === 'export-selection-node') return api.downloadSelectionJson('node');
    if (action === 'export-converter-json') return api.downloadConverterJson();
    if (action === 'export-uxml') return api.downloadUxml();
    if (action === 'export-cii-uxml') return api.downloadCiiUxml();
    if (action === 'validate-uxml') return api.validateUxml();
    if (action === 'repair-uxml') return api.repairUxml();
    if (action === 'show-uxml-route' || action === 'show-uxml-restraints') return api.toggleUxmlOverlay(action === 'show-uxml-route' ? 'route' : 'restraints');
    if (action === 'export-snapshot') return api.downloadSnapshot();
    if (action === 'export-glb') return api.downloadGlb();
    if (action === 'show-shortcuts') return toggleShortcutList(handles.shell);
    if (action === 'undo' || action === 'redo') return api.restoreHistory(action);
    if (action === 'load-sample') return api.loadSample();
    if (action === 'show-diagnostics') return setPanel('diagnostics', api);
    if (action === 'clear-selection') return clearSelection(state, api);
    if (action === 'toggle-left-panel' || action === 'toggle-right-panel') return togglePanel(handles, action);
    if (action.startsWith('enrich-')) return handleEnrichmentAction(action, state, api);
    if (applyVisibilityAction(action, state, api)) return;
    if (CLIP_ACTIONS.has(action)) return applyClipAction(action, state, api);
    if (handleTagAction(action, handles, state, api)) return;
    if (action === 'tree-fold-all' || action === 'tree-unfold-all') return foldAll(action === 'tree-fold-all', handles, state, api);
    if (action.startsWith('multi-select-')) {
      const mode = action.replace('multi-select-', '');
      if (mode === 'all') {
        const visibleCheckboxes = Array.from(handles.hierarchyList.querySelectorAll('.json-viewer-tree-checkbox')).filter(cb => cb.closest('.json-viewer-tree-item').style.display !== 'none');
        return api.applyPreviewSelection(visibleCheckboxes.map((cb) => ({ type: cb.dataset.checkType, id: cb.dataset.checkId })));
      }
      if (mode === 'clear') return clearSelection(state, api);
      if (!state.selectedKeys?.size) return;
      if (mode === 'fit') return api.runPreviewCommand('fit-selection');
      applyVisibilityAction(mode === 'hide' ? 'hide-selection' : 'unhide-selection', state, api);
      return;
    }
    if (action === 'apply-quality') {
      const q = handles.qualityOverrideSelect.value;
      if (q === 'hidden') {
        if (state.selectedKeys?.size) applyVisibilityAction('hide-selection', state, api);
      } else {
        if (!state.selectedKeys?.size) return;
        state.selectedKeys.forEach(key => {
          const [type, id] = key.split(':');
          state.qualityOverrides = state.qualityOverrides || {};
          state.qualityOverrides[`${type}:${id}`] = q;
        });
        api.applyQualityOverrides();
      }
      return;
    }
    if (action === 'toggle-drawer') {
      const drawer = handles.bottomDrawer;
      const isCollapsed = drawer.classList.contains('is-collapsed');
      drawer.classList.toggle('is-collapsed', !isCollapsed);
      event.target.innerHTML = isCollapsed ? '▼' : '▲';
      return;
    }
    if (action === 'search-open') return api.openSearch();
    if (action === 'search-reindex') return api.reindexSearch();
    if (action === 'fit' || action === 'reset' || action === 'fit-selection') return api.runPreviewCommand(action);
    if (TOOL_ACTIONS[action]) return api.setActiveTool(action);
    if (action === 'tool-box-select') return api.toggleBoxSelect();
    if (action === 'tool-marquee') return api.toggleMarquee();
    if (action === 'tool-measure') return api.toggleMeasure();
    if (action === 'toggle-ortho') return api.toggleOrtho();
    if (VIEW_PRESETS[action.replace('view-', '')]) return api.applyViewPreset(action);
    if (action === 'view-prev') return api.stepViewHistory('prev');
    if (action === 'view-next') return api.stepViewHistory('next');
    if (action === 'explode-reset') return api.resetExplode();
  };
  const onNavInput = (event) => {
    if (event.target.dataset.action === 'explode-factor') {
      api.setExplode(event.target.value / 100);
    }
  };
  const onFileChange = (event) => { const file = event.target.files?.[0]; if (file) api.loadStageFile(file); };
  const onRvmFileChange = (event) => { openModelFiles(event.target.files, state, api); event.target.value = ''; };
  const onTagFileChange = (event) => { const file = event.target.files?.[0]; if (file) importTagsFile(file, handles, state, api); handles.tagFileInput.value = ''; };
  const onQualityChange = () => api.changeQuality(handles.qualitySelect.value);
  const onColorByChange = () => api.changeColorBy(handles.colorBySelect.value);
  const onTreeClick = (event) => {
    const fold = event.target.closest?.('button.json-viewer-tree-fold');
    if (fold) return foldHierarchyRow(handles.hierarchyList, fold.parentElement, state.treeFolded, undefined, event.altKey);
    const toggle = event.target.closest?.('[data-visibility-toggle-type]');
    if (toggle) return toggleObjectVisibility(state, { type: toggle.dataset.visibilityToggleType, id: toggle.dataset.visibilityToggleId }, api);
    const tagRow = event.target.closest?.('[data-tag-row-type]');
    if (tagRow) return startTagCapture(state, api, { type: tagRow.dataset.tagRowType, id: tagRow.dataset.tagRowId });
    const row = event.target.closest?.('[data-ref-type][data-ref-id]'); if (!row) return;
    const ref = { type: row.dataset.refType, id: row.dataset.refId };
    // Ctrl-click builds up a selection, so keep the view still.
    if (event.ctrlKey || event.metaKey) return api.applyPreviewSelection(toggleSelection(state.model, selectionRefs(state), ref));
    api.applyPreviewSelection([ref]);
    if (state.previewRenderer) fitStagePreviewToSelection(state.previewRenderer, state.model, ref);
  };
  const onTreeChange = (event) => {
    const cb = event.target.closest('.json-viewer-tree-checkbox'); if (!cb) return;
    const ref = { type: cb.dataset.checkType, id: cb.dataset.checkId };
    const current = Array.from(state.selectedKeys, refFromKey);
    if (!cb.checked) return api.applyPreviewSelection(removeFromSelection(state.model, current, ref));
    // Ticking a branch ticks the rows below it too.
    const item = cb.closest('.json-viewer-tree-item'), depth = treeRowDepth(item), refs = [ref];
    for (let next = item.nextElementSibling; next && treeRowDepth(next) > depth; next = next.nextElementSibling) {
      const { checkType, checkId } = next.querySelector('.json-viewer-tree-checkbox').dataset;
      refs.push({ type: checkType, id: checkId });
    }
    api.applyPreviewSelection(addToSelection(current, refs));
  };
  const onTreeKeyDown = (event) => onTreeArrowKey(event, handles.hierarchyList, state.treeFolded);
  const onTreeFilter = () => filterHierarchyRows(handles.hierarchyList, handles.treeFilterInput.value);
  const onShellClick = (event) => {
    const filter = event.target?.closest?.('[data-component-filter]')?.dataset?.componentFilter;
    if (filter) { state.componentFilter = filter; api.renderSidePanels(); }
    const tab = event.target?.closest?.('[data-enrich-tab]')?.dataset?.enrichTab;
    if (tab) { state.enrichment.activeTab = tab; api.renderSidePanels(); return; }
    const colorGroup = event.target?.closest?.('[data-color-group]')?.dataset?.colorGroup;
    if (colorGroup) return api.selectColorGroup(Number(colorGroup));
    // Only route actions that are NOT inside the toolbar or navRow (those already have dedicated listeners)
    // This routes viewcube, panel-collapse, enrichment panel and other canvas-area buttons
    if (event.target?.closest?.('.json-viewer-toolbar') || event.target?.closest?.('.json-viewer-command-ribbon')) return;
    const action = event.target?.closest?.('[data-action]')?.dataset?.action;
    if (action) onToolbarClick(event);
  };
  const onShellInput = (event) => {
    const input = event.target?.closest?.('[data-enrich-input]'); if (!input) return;
    const key = input.dataset.enrichInput; const numeric = input.type === 'number';
    if (numeric && input.value === '') return;
    state.enrichment[key] = numeric ? Number(input.value) : input.value;
    // Refresh only the derived table: rebuilding the panel would drop focus after each keystroke.
    api.syncColors();
    updateJsonViewerEnrichmentTokens(handles.enrichmentPanel, state.model, state.selectedRef, state.enrichment);
  };
  const onShellChange = (event) => {
    const input = event.target?.closest?.('[data-enrich-master]'); if (!input) return;
    importEnrichmentMaster(input, state, api).catch((error) => status(`Master import failed: ${error?.message || error}`, state, api));
  };
  const onHiddenClick = (event) => {
    const row = event.target?.closest?.('[data-restore-ref-type]'); if (!row) return;
    const { restoreRefType: type, restoreRefId: id } = row.dataset;
    changeVisibility(type === 'isolate' ? 'clear-isolate' : 'unhide', { type, id }, `Shown ${row.textContent}`, state, api);
  };
  const onRightClick = (event) => {
    const panel = event.target?.dataset?.panel; if (panel) return setPanel(panel, api);
    const axis = event.target?.closest?.('[data-clip-axis]')?.dataset?.clipAxis; 
    if (axis) { 
      state.clip = createNextClipState(state.clip, 'axis', { value: axis }); 
      if (state.clip.mode === 'plane') applyClipAction('clip-plane', state, api);
      else api.syncPreviewTools();
      return;
    }
    const focusId = event.target?.closest?.('[data-tag-focus]')?.dataset?.tagFocus; if (focusId) return focusTag(focusId, state, api);
    const toggleId = event.target?.closest?.('[data-tag-toggle]')?.dataset?.tagToggle; if (toggleId) return toggleTagVisibility(toggleId, state, api);
    const deleteId = event.target?.closest?.('[data-tag-delete]')?.dataset?.tagDelete; if (deleteId) return deleteTag(deleteId, state, api);
    const action = event.target?.closest?.('[data-action]')?.dataset?.action; if (action) { event.stopPropagation(); onToolbarClick(event); }
  };
  const onRightInput = (event) => {
    const target = event.target;
    if (target?.matches?.('[data-tag-draft-text], [data-tag-draft-severity]')) return keepTagDraftInput(target, state);
    const isPercent = target?.matches?.('[data-clip-percent], [data-clip-percent-number]'), isMargin = target?.matches?.('[data-clip-margin]');
    if (!isPercent && !isMargin && !target?.matches?.('[data-clip-invert]')) return;
    if (event.type === 'change') { clipEditInput = null; return; }
    if ((isPercent || isMargin) && target.value === '') return;
    if (clipEditInput !== target) { api.recordUndo(); clipEditInput = target; }
    if (isMargin) return showClip(createNextClipState(state.clip, 'margin', { value: target.value }), handles, state, api);
    editClipPlane(isPercent ? 'percent' : 'invert', isPercent ? target.value : target.checked, handles, state, api);
  };
  const onRightSubmit = (event) => { const form = event.target?.closest?.('[data-tag-draft-form]'); if (form) { event.preventDefault(); saveTagDraft(form, state, api); } };
  const onDrop = (event) => { event.preventDefault(); openModelFiles(event.dataTransfer?.files, state, api); };
  const onDragOver = (event) => event.preventDefault();
  const onKeyDown = (event) => {
    if (event.key === 'Escape' && !closeShortcutList(handles.shell)) api.cancelActiveModes();
    if (isTyping(event.target)) return;
    if (event.ctrlKey && event.key.toLowerCase() === 'z') api.restoreHistory('undo');
    if (event.ctrlKey && event.key.toLowerCase() === 'y') api.restoreHistory('redo');
    const action = shortcutAction(event);
    if (action) { event.preventDefault(); runAction(action); }
  };
  const onShellPointerDown = (event) => startPanelResize(event, handles);
  const attachMenu = () => attachJsonViewerContextMenu(handles, state, api, runAction);
  return { wireEvents: () => { const unwire = wire(handles, { onToolbarClick, onNavInput, onFileChange, onRvmFileChange, onTagFileChange, onQualityChange, onColorByChange, onTreeClick, onTreeChange, onTreeKeyDown, onTreeFilter, onShellClick, onShellInput, onShellChange, onShellPointerDown, onHiddenClick, onRightClick, onRightInput, onRightSubmit, onDrop, onDragOver, onKeyDown }), closeMenu = attachMenu(); return () => { closeMenu(); unwire(); }; }, handleTagCanvasClick: (hit) => handleTagCanvasClick(hit, state, api) };
}

function wire(handles, events) {
  handles.toolbar.addEventListener('click', events.onToolbarClick); handles.navRow.addEventListener('click', events.onToolbarClick); handles.navRow.addEventListener('input', events.onNavInput); handles.fileInput.addEventListener('change', events.onFileChange); handles.rvmFileInput.addEventListener('change', events.onRvmFileChange); handles.tagFileInput.addEventListener('change', events.onTagFileChange); handles.qualitySelect.addEventListener('change', events.onQualityChange); handles.colorBySelect?.addEventListener('change', events.onColorByChange); handles.hierarchyList.addEventListener('click', events.onTreeClick); handles.hierarchyList.addEventListener('change', events.onTreeChange); handles.hierarchyList.addEventListener('keydown', events.onTreeKeyDown); handles.hiddenList.addEventListener('click', events.onHiddenClick); handles.treeFilterInput.addEventListener('input', events.onTreeFilter); handles.shell.addEventListener('click', events.onShellClick); handles.shell.addEventListener('input', events.onShellInput); handles.shell.addEventListener('change', events.onShellChange); handles.shell.addEventListener('pointerdown', events.onShellPointerDown); handles.rightPanel.addEventListener('click', events.onRightClick); handles.rightPanel.addEventListener('input', events.onRightInput); handles.rightPanel.addEventListener('change', events.onRightInput); handles.rightPanel.addEventListener('submit', events.onRightSubmit); handles.shell.addEventListener('drop', events.onDrop); handles.shell.addEventListener('dragover', events.onDragOver); document.addEventListener('keydown', events.onKeyDown);
  return () => { handles.toolbar.removeEventListener('click', events.onToolbarClick); handles.navRow.removeEventListener('click', events.onToolbarClick); handles.navRow.removeEventListener('input', events.onNavInput); handles.fileInput.removeEventListener('change', events.onFileChange); handles.rvmFileInput.removeEventListener('change', events.onRvmFileChange); handles.tagFileInput.removeEventListener('change', events.onTagFileChange); handles.qualitySelect.removeEventListener('change', events.onQualityChange); handles.colorBySelect?.removeEventListener('change', events.onColorByChange); handles.hierarchyList.removeEventListener('click', events.onTreeClick); handles.hierarchyList.removeEventListener('change', events.onTreeChange); handles.hierarchyList.removeEventListener('keydown', events.onTreeKeyDown); handles.hiddenList.removeEventListener('click', events.onHiddenClick); handles.treeFilterInput.removeEventListener('input', events.onTreeFilter); handles.shell.removeEventListener('click', events.onShellClick); handles.shell.removeEventListener('input', events.onShellInput); handles.shell.removeEventListener('change', events.onShellChange); handles.shell.removeEventListener('pointerdown', events.onShellPointerDown); handles.rightPanel.removeEventListener('click', events.onRightClick); handles.rightPanel.removeEventListener('input', events.onRightInput); handles.rightPanel.removeEventListener('change', events.onRightInput); handles.rightPanel.removeEventListener('submit', events.onRightSubmit); handles.shell.removeEventListener('drop', events.onDrop); handles.shell.removeEventListener('dragover', events.onDragOver); document.removeEventListener('keydown', events.onKeyDown); };
}

function foldAll(fold, handles, state, api) {
  if (!state.model) return status('Fold: load a model first', state, api);
  if (handles.hierarchyList.matches('.is-filtered, .is-searched')) return status('Fold: clear the search and choose All first', state, api);
  foldAllHierarchyRows(handles.hierarchyList, state.treeFolded, fold);
  status(fold ? 'Tree folded' : 'Tree unfolded', state, api);
}
function setPanel(panel, api) { api.setPanel(panel); api.renderSidePanels(); }
function clearSelection(state, api) { api.recordUndo(); api.applyPreviewSelection([]); }
function applyVisibilityAction(action, state, api) { const command = VISIBILITY_ACTIONS[action]; if (!command) return false; if (!state.model) return status('Visibility: load a model first', state, api); const refs = selectionRefs(state); if (command !== 'show-all' && !refs.length) return status('Visibility: select a row or object first', state, api); changeVisibility(command, refs, command === 'show-all' ? 'Visibility: show all' : `Visibility: ${command} ${refs.length === 1 ? `${refs[0].type} ${refs[0].id}` : `${refs.length} selected items`}`, state, api); return true; }
function selectionRefs(state) { return state.selectedRefs?.length ? state.selectedRefs : state.selectedRef ? [state.selectedRef] : []; }
function toggleObjectVisibility(state, ref, api) { const hidden = createHiddenTest(state.visibility, state.model)(ref); changeVisibility(hidden ? 'unhide' : 'hide', ref, `${hidden ? 'Unhidden' : 'Hidden'} ${ref.type} ${ref.id}`, state, api); }
function changeVisibility(command, refs, statusText, state, api) { api.recordUndo(); state.visibility = createNextVisibilityState(state.visibility, command, refs, state.model); state.statusText = statusText; api.syncPreviewTools(); api.renderSidePanels(); }
function applyClipAction(action, state, api) { if (action === 'clip-box-selection' && !selectionRefs(state).length) return status('Clip: select a row or object first', state, api); if (action.startsWith('clip-margin') && state.clip.mode !== 'box') return status('Clip: set a clip box first', state, api); api.recordUndo(); const command = action === 'clip-clear' ? 'clear' : action.replace('clip-', ''); state.clip = createNextClipState(state.clip, command, { rendererState: state.previewRenderer, model: state.model, selectedRefs: selectionRefs(state) }); state.activePanel = 'clip'; state.statusText = state.clip.mode === 'off' ? 'Clip: off' : clipSummary(state.clip); api.syncPreviewTools(); api.renderSidePanels(); }
function editClipPlane(field, value, handles, state, api) { showClip(createNextClipState(createNextClipState(state.clip, field, { value }), 'plane'), handles, state, api); }
function showClip(clip, handles, state, api) { state.clip = clip; state.statusText = clipSummary(state.clip); api.syncPreviewTools(); updateClipPanel(handles.clipPanel, state.clip, state.clipResult); api.updateStatus(); }
function keepTagDraftInput(input, state) { if (!state.tagDraft) return; if (input.matches('[data-tag-draft-text]')) state.tagDraft.text = input.value; else state.tagDraft.severity = input.value; }
// ref is set when a tree row starts the tag; otherwise the tag links to the object under the anchor click.
function startTagCapture(state, api, ref = null) { state.tagCapture = state.tagCapture.active && !ref ? { active: false, anchor: null } : { active: true, anchor: null, ref }; state.tagDraft = state.tagCapture.active ? state.tagDraft : null; state.activePanel = 'tags'; state.statusText = state.tagCapture.active ? 'Tag: click anchor point' : 'Tag creation cancelled'; api.renderSidePanels(); }
function handleTagCanvasClick(hit, state, api) { if (!state.tagCapture.active) return; const { anchor, ref } = state.tagCapture; if (!anchor && !hit.point) return status('Tag: click directly on model geometry', state, api); state.activePanel = 'tags'; if (!anchor) { state.tagCapture = { active: true, anchor: hit.point, ref: ref || hit.ref }; state.statusText = 'Tag: anchor set, click label point'; } else { const labelPoint = hit.point || hit.pointAtDepthOf(anchor); if (!labelPoint) return; state.tagDraft = { anchor, labelPoint, ref }; state.tagCapture = { active: false, anchor: null }; state.statusText = 'Tag: draft ready'; } api.syncPreviewTools(); api.renderSidePanels(); }
function saveTagDraft(form, state, api) { if (!state.tagDraft) return; api.recordUndo(); const text = form.querySelector('[data-tag-draft-text]')?.value || 'Manual tag'; const severity = form.querySelector('[data-tag-draft-severity]')?.value || 'info'; state.tags = [...state.tags, { id: `tag-${Date.now()}`, text, severity, ref: state.tagDraft.ref || state.selectedRef, anchor: state.tagDraft.anchor, labelPoint: state.tagDraft.labelPoint }]; state.tagDraft = null; state.statusText = `Tag saved: ${text}`; api.syncPreviewTools(); api.renderSidePanels(); }
function handleTagAction(action, handles, state, api) { if (action === 'tag-create') { startTagCapture(state, api); return true; } if (action === 'tag-view') { state.activePanel = 'tags'; api.renderSidePanels(); return true; } if (action === 'tag-hide-all' || action === 'tag-show-all') { setAllTagsHidden(action === 'tag-hide-all', state, api); return true; } if (action === 'tag-import') { handles.tagFileInput.click(); return true; } if (action === 'tag-export') { exportTags(state, api); return true; } if (action === 'tag-cancel-draft') { state.tagDraft = null; api.renderSidePanels(); return true; } return false; }
function exportTags(state, api) { const xml = serializeJsonViewerTags(state.tags, state.sourceFileName || state.model?.source?.fileName, state.model?.source?.units); const url = URL.createObjectURL(new Blob([xml], { type: 'application/xml' })); const a = document.createElement('a'); a.href = url; a.download = 'json-viewer-tags.xml'; a.click(); URL.revokeObjectURL(url); state.statusText = `Exported ${state.tags.length} tag(s)`; api.updateStatus(); }
async function importTagsFile(file, handles, state, api) { if (!file) return; let imported; try { imported = parseJsonViewerTags(await file.text(), state.model?.source?.units); } catch (error) { return status(`Tag import failed: ${file.name} is not a readable tag XML file`, state, api); } api.recordUndo(); const importedIds = new Set(imported.map((tag) => tag.id)); const unplaced = imported.filter((tag) => !tag.hasPosition).length; state.tags = [...state.tags.filter((tag) => !importedIds.has(tag.id)), ...imported]; state.activePanel = 'tags'; state.statusText = `Imported ${imported.length} tag(s) from ${file.name}${unplaced ? `, ${unplaced} without a 3D position placed at the origin` : ''}`; api.syncPreviewTools(); api.renderSidePanels(); }
function focusTag(id, state, api) { const tag = state.tags.find((item) => item.id === id); if (!tag) return; if (tag.ref) { api.applyPreviewSelection([tag.ref], tag.ref); if (state.previewRenderer) fitStagePreviewToSelection(state.previewRenderer, state.model, tag.ref); } status(`Focused tag: ${tag.text || tag.id}`, state, api); }
function toggleTagVisibility(id, state, api) { api.recordUndo(); state.tags = state.tags.map((tag) => tag.id === id ? { ...tag, hidden: !tag.hidden } : tag); api.syncPreviewTools(); api.renderSidePanels(); }
function setAllTagsHidden(hidden, state, api) { api.recordUndo(); state.tags = state.tags.map((tag) => ({ ...tag, hidden })); state.statusText = hidden ? 'Tags hidden' : 'Tags shown'; api.syncPreviewTools(); api.renderSidePanels(); }
function deleteTag(id, state, api) { api.recordUndo(); state.tags = state.tags.filter((tag) => tag.id !== id); state.statusText = `Deleted tag ${id}`; api.syncPreviewTools(); api.renderSidePanels(); }
function status(text, state, api) { state.statusText = text; api.updateStatus(); return true; }

function handleEnrichmentAction(action, state, api) {
  if (action === 'enrich-open') state.enrichment.open = true;
  if (action === 'enrich-close') state.enrichment.open = false;
  if (action === 'enrich-fullscreen') state.enrichment.fullscreen = !state.enrichment.fullscreen;
  if (action === 'enrich-run') api.applyEnrichment();
  if (action === 'enrich-populate') {
    // One-click populate: run headless XML->CII enrichment when a line list is
    // loaded, otherwise open the workflow on the master import tab.
    if (Array.isArray(state.enrichment.masters?.lineList) && state.enrichment.masters.lineList.length) {
      api.applyEnrichment();
    } else {
      state.enrichment.open = true;
      state.enrichment.activeTab = 'masters';
      state.statusText = 'Populate attributes: import the master line list (and optional piping class / material / weight masters) first';
    }
  }
  if (action === 'enrich-export-config') exportEnrichmentConfig(state);
  api.renderSidePanels();
  return true;
}

async function importEnrichmentMaster(input, state, api) {
  const file = input.files?.[0];
  if (!file) return;
  const kind = input.dataset.enrichMaster;
  const parsed = await parseSelectedGeometryMasterFile(file, kind);
  state.enrichment.masters = { ...(state.enrichment.masters || {}), [kind]: parsed.rows };
  state.enrichment.masterFiles = { ...(state.enrichment.masterFiles || {}), [kind]: { fileName: parsed.fileName, format: parsed.format, rows: parsed.rows.length } };
  state.statusText = `${kind}: ${parsed.rows.length} row(s) loaded`;
  input.value = '';
  api.renderSidePanels();
}

function exportEnrichmentConfig(state) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(state.enrichment, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'selected-geometry-enrichment-config.json'; a.click();
  URL.revokeObjectURL(url);
}
