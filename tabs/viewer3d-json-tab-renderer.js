import { validateRvmStageModel, normalizeRenderQuality, RVM_STAGE_SCHEMA } from '../stage/contracts/RvmStageModelContract.js';
import { createSampleRvmStageModelV1 } from '../stage/samples/sample-rvm-stage-model-v1.js';
import { buildStageRenderPlan, STAGE_RENDER_PLAN_SCHEMA, validateStageRenderPlan } from '../stage/render/StageRenderPlan.js';
import { createRvmBinaryWorkerJob, createStageJsonWorkerJob } from '../stage/worker/StageWorkerJob.js';
import { buildStageColoring } from '../stage/render/StageColorBy.js';
import { captureEnrichedRecords } from '../stage/render/StageEnrichmentLookup.js';
import { renderColorLegend } from '../stage/ui/JsonViewerColorLegend.js';
import { createStageWorkerClient, disposeStageWorkerClient, runStageWorkerClientJob } from '../stage/worker/StageWorkerClient.js';
import { createStageThreePreviewRenderer, renderStagePreview, disposeStageThreePreviewRenderer, fitStagePreviewToRenderPlan, fitStagePreviewToSelection, resetStagePreview, updateStagePreviewSelection, setStagePreviewSelectionCallback, setStagePreviewBoxSelectCallback, setStagePreviewHoverCallback, setStagePreviewMeasureCallback, setStagePreviewCanvasClickCallback, requestStagePreviewRender, setStagePreviewColors, setStagePreviewExplode, setStagePreviewProjection } from '../stage/render/StageThreePreviewRenderer.js';
import { activeStagePreviewView, setStagePreviewCameraMode, setStagePreviewView, stepStagePreviewCameraHistory } from '../stage/render/StagePreviewCameraControls.js';
import { setStagePreviewMarqueeActive } from '../stage/render/StagePreviewMarqueeZoom.js';
import { setStagePreviewBoxSelectActive } from '../stage/render/StagePreviewBoxSelect.js';
import { setStagePreviewMeasureActive } from '../stage/render/StagePreviewMeasureTool.js';
import { applyStagePreviewVisibility, createStageVisibilityState, hiddenVisibilityRows, stageRefKey, visibilityStats } from '../stage/render/StagePreviewVisibilityTools.js';
import { applyStagePreviewClip, clipSummary, createStageClipState } from '../stage/render/StagePreviewClipTools.js';
import { renderStagePreviewTags, tagOverlaySummary } from '../stage/render/StagePreviewTagTools.js';
import { createJsonViewerShell } from '../stage/ui/JsonViewerShell.js';
import { filterHierarchyRows, renderHierarchyTree, revealHierarchyRow } from '../stage/ui/JsonViewerHierarchyTree.js';
import { addToSelection, toggleSelection, treeItemRef, treeItemRefs } from '../stage/ui/JsonViewerSelection.js';
import { STAGE_WORKER_FAILURE_ID, STAGE_WORKER_PREFLIGHT_ID, createRvmUiDiagnostics } from '../stage/ui/JsonViewerDiagnostics.js';
import { renderProperties } from '../stage/ui/JsonViewerPropertiesPanel.js';
import { renderEngDataPanel } from '../stage/ui/JsonViewerEngDataPanel.js';
import { renderJsonViewerDataHealth } from '../stage/ui/JsonViewerDataHealth.js';
import { renderDiagnostics } from '../stage/ui/JsonViewerDiagnosticsPanel.js';
import { renderClipPanel, renderHiddenList } from '../stage/ui/JsonViewerToolsPanels.js';
import { renderReviewPanel } from '../stage/ui/JsonViewerReviewPanel.js';
import { createReviewKept, keepReview, restoreReview, reviewTags, showProjection, storedReviewAuthor } from '../stage/ui/JsonViewerReviewSession.js';
import { renderDrawerContent } from '../stage/ui/JsonViewerBottomDrawer.js';
import { createJsonViewerInteractionController } from '../stage/ui/JsonViewerInteractionController.js';
import { createJsonViewerHistory, pushJsonViewerUndo, undoJsonViewerState, redoJsonViewerState } from '../stage/ui/JsonViewerUndoHistory.js';
import { createJsonViewerEnrichmentState, renderJsonViewerEnrichmentPanel } from '../stage/ui/JsonViewerEnrichmentPanel.js';
import { classifyRvmWorkerResult } from '../stage/ui/RvmUiHandoff.js';
import { buildStageModelDownload, countStageModel, deriveRvmStageUiSummary } from '../stage/ui/RvmStageModelUiSummary.js';
import { buildRvmConverterJsonPayload } from '../stage/export/RvmConverterJsonExport.js';
import { buildJsonViewerSelectionPayload } from '../stage/export/JsonViewerSelectionExport.js';
import { openConverterJsonDialog } from '../stage/ui/JsonViewerConverterJsonDialog.js';
import { readUxmlBytes } from '../stage/uxml/UxmlPackage.js';
import { runJsonViewerUxmlAction } from '../stage/ui/JsonViewerUxmlActions.js';
import { showJsonViewerUxmlRepair } from '../stage/ui/JsonViewerUxmlRepairDialog.js';
import { showStageUxmlOverlay } from '../stage/render/StageUxmlOverlay.js';
import { selectionExtentGroups } from '../stage/render/StagePreviewExtents.js';
import { runJsonViewerGlbExport } from '../stage/ui/JsonViewerGlbAction.js';
import { loadedText, readAttributeText, withNotes } from '../stage/ui/JsonViewerFileOpen.js';
import { closeModelFile } from '../stage/ui/JsonViewerModelFiles.js';
import { fileInHand, sizesOfFiles, uxmlDocuments } from '../stage/files/FileParts.js';

const SAMPLE_SOURCE_NAME = 'sample-rvm-stage-model-v1.js';
const WORKER_URL = new URL('../stage/worker/stage-worker.js', import.meta.url);

function diagnosticCount(state) { const model = state.model?.diagnostics?.messages?.length || 0; const plan = state.renderPlan?.diagnostics?.length || 0; return model + plan + state.validationErrors.length + state.previewDiagnostics.length + state.workerDiagnostics.length; }
function defaultSelection(model) { return model ? { type: 'root', id: model.hierarchy?.rootId || 'node-root' } : null; }
function updateRenderPlan(state) { state.renderPlan = state.model ? buildStageRenderPlan(state.model, state.renderQuality, { qualityOverrides: state.qualityOverrides }) : null; }
function shouldShowZoneDensitySelector(model) {
  const nodeCount = model?.hierarchy?.nodes?.length || 0;
  const componentCount = model?.components?.length || 0;
  const primitiveCount = model?.primitives?.length || 0;
  return primitiveCount > 1500 || nodeCount > 50 || componentCount > 10000;
}
function activatePanel(panel, handles, state) {
  state.activePanel = panel;
  for (const [name, tab, body] of [
    ['properties', handles.propertiesTab, handles.propertiesPanel],
    ['engdata', handles.engDataTab, handles.engDataPanel],
    ['review', handles.reviewTab, handles.reviewPanel],
    ['clip', handles.clipTab, handles.clipPanel],
    ['diagnostics', handles.diagnosticsTab, handles.diagnosticsPanel],
  ]) {
    tab.classList.toggle('is-active', panel === name);
    body.hidden = panel !== name;
  }
}
function ensureWorkerClient(handles, state) { if (!state.workerClient) state.workerClient = createStageWorkerClient({ workerUrl: WORKER_URL, onMessage: (message) => handleWorkerMessage(message, handles, state) }); return state.workerClient; }
function disposeWorkerClient(state) { disposeStageWorkerClient(state.workerClient); state.workerClient = null; }
function disposePreview(state) { disposeStageThreePreviewRenderer(state.previewRenderer); state.previewRenderer = null; }
function previewDiagnostic(error) { return { severity: 'error', code: 'STAGE_PREVIEW_RENDER_FAILED', message: error?.message || String(error) }; }
function clearUxml(state) { state.added = []; state.uxml = null; state.uxmlKind = ''; state.uxmlNotes = []; state.uxmlRepair = null; }
function clearLoadedModel(state, sourceName = '') { clearUxml(state); state.model = null; state.renderPlan = null; state.selectedRef = null; state.selectedRefs = []; state.sourceFileName = sourceName; state.validationErrors = []; state.previewDiagnostics = []; }

function previewText() { return ''; }

function handleWorkerMessage(message, handles, state) {
  const payload = message?.payload || {};
  if (message?.type === 'STAGE_WORKER_START' && payload.jobId && payload.jobId !== state.activeJobId) return;
  addWorkerMessageDiagnostic(message, state);
  
  if (message?.type === 'STAGE_WORKER_PROGRESS') {
    state.statusText = `${payload.phase || 'worker'}: ${payload.message || ''}`;
    if (handles.progressBar) {
      handles.progressBar.style.display = '';
      handles.progressBar.value = payload.percent || 0;
    }
  } else {
    state.statusText = (message?.type || 'STAGE_WORKER_MESSAGE').replace('STAGE_WORKER_', '');
    if (['STAGE_WORKER_END', 'STAGE_WORKER_PACKAGE_READY', 'STAGE_WORKER_ERROR'].includes(message?.type)) {
      if (handles.progressBar) handles.progressBar.style.display = 'none';
    }
  }
  updateStatus(handles, state);
}

function workerMessageDiagnostic(message) { const payload = message?.payload || {}; return { severity: message?.type === 'STAGE_WORKER_ERROR' ? 'error' : 'info', code: message?.type || 'STAGE_WORKER_MESSAGE', message: payload.message || payload.phase || payload.code || message?.type || 'worker message' }; }
function workerMessageKey(message) { const payload = message?.payload || {}; return [message?.type || '', payload.jobId || '', payload.phase || '', payload.code || '', payload.message || '', payload.percent ?? ''].join('|'); }
function addWorkerMessageDiagnostic(message, state) { const key = workerMessageKey(message); if (state.workerDiagnosticKeys.has(key)) return; state.workerDiagnosticKeys.add(key); state.workerDiagnostics.push(workerMessageDiagnostic(message)); }
function appendWorkerMessages(result, state) { for (const message of result?.messages || []) addWorkerMessageDiagnostic(message, state); }
function ensurePreviewRenderer(handles, state) {
  if (!state.previewRenderer) {
    state.previewRenderer = createStageThreePreviewRenderer(handles.canvasHost);
    state.previewRenderer.onCameraUpdate = (camera) => syncCanvasHUD(handles, state.previewRenderer, camera);
    setStagePreviewProjection(state.previewRenderer, state.projectionMode);
    setStagePreviewSelectionCallback(state.previewRenderer, (picked) => selectPicked(picked, handles, state));
    setStagePreviewBoxSelectCallback(state.previewRenderer, (refs, additive) => selectBoxed(refs, additive, handles, state));
    setStagePreviewHoverCallback(state.previewRenderer, (point) => updateHoverCoords(handles, point));
    setStagePreviewMeasureCallback(state.previewRenderer, (text) => { handles.measureReadout.hidden = false; handles.measureReadout.textContent = text; });
    setStagePreviewCanvasClickCallback(state.previewRenderer, (hit) => state.controller?.handleTagCanvasClick(hit));
  }
  return state.previewRenderer;
}

function updateHoverCoords(handles, point) {
  handles.coordText.textContent = point ? `XYZ: ${point.x.toFixed(1)}, ${point.y.toFixed(1)}, ${point.z.toFixed(1)}` : 'XYZ: —';
}

function syncCanvasHUD(handles, preview, camera) {
  if (handles.shell.dataset.rustCadActive) return;
  handles.updateAxisHud(camera);
  handles.setActiveView(activeStagePreviewView(preview));
}

function renderPreview(handles, state) {
  if (handles.shell.dataset.rustCadActive) return;
  const message = previewText(state.renderPlan, state.model); handles.canvasHost.classList.toggle('has-model', Boolean(state.model)); handles.canvasMessage.textContent = message; handles.canvasMessage.hidden = !message;
  if (!state.model || !state.renderPlan) { disposePreview(state); return syncColors(handles, state); }
  try { const preview = ensurePreviewRenderer(handles, state); preview.selectedRef = state.selectedRef; preview.selectedRefs = state.selectedRefs || []; preview.forceFit = state.previewFitPending || preview.forceFit; renderStagePreview(preview, state.model, state.renderPlan); syncColors(handles, state); syncUxmlOverlay(handles, state); syncPreviewTools(preview, state); applyToolState(handles, state); state.previewFitPending = false; state.previewDiagnostics = []; }
  catch (error) { disposePreview(state); state.previewDiagnostics = [previewDiagnostic(error)]; state.activePanel = 'diagnostics'; handles.canvasMessage.hidden = false; handles.canvasMessage.textContent = 'Preview renderer failed'; }
}

function syncPreviewTools(preview, state) {
  state.visibilityStats = applyStagePreviewVisibility(preview, state.model, state.visibility);
  state.clipResult = applyStagePreviewClip(preview, state.clip);
  renderStagePreviewTags(preview, reviewTags(state), state.tagDraft);
  updateStagePreviewSelection(preview, state.model); // Redraws, and outlines only what is still visible.
}

function renderEvidencePanels(handles, state) {
  if (handles.shell.dataset.rustCadActive) return;
  const summary = deriveRvmStageUiSummary(state.model, state.workerDiagnostics);
  renderSummary(handles.summaryPanel, summary, state.model);
  renderCoverage(handles.coveragePanel, summary.coverage, state.model);
  handles.downloadButton.disabled = !state.model;
  for (const button of [handles.exportUxmlButton, handles.exportUxmlGzButton, handles.exportUxmlzButton, handles.exportCiiUxmlButton, handles.validateUxmlButton, handles.uxmlRouteButton, handles.uxmlRestraintsButton]) button.disabled = !uxmlDocuments(state).length;
  handles.repairUxmlButton.disabled = ![state, ...state.added].some(({ uxml, uxmlKind }) => uxml && uxmlKind === 'staged-json');
}

function renderSummary(target, summary, model) {
  target.replaceChildren();
  const title = document.createElement('h2'); title.className = 'json-viewer-panel-title'; title.textContent = 'StageModel Summary';
  const grid = document.createElement('dl'); grid.className = 'json-viewer-summary-grid';
  for (const [key, value] of [['fileName', summary.source.fileName || '—'], ['kind', summary.source.kind || '—'], ['attAvailable', summary.source.attAvailable], ['schema', model?.schema || RVM_STAGE_SCHEMA], ['nodes', summary.counts.hierarchyNodes], ['primitives', summary.counts.totalPrimitives], ['decoded', summary.counts.decodedPrimitives], ['unsupported', summary.counts.unsupportedPrimitives], ['failed', summary.counts.failedPrimitives], ['parserComplete', summary.parser.parserComplete], ['visualParityClaimed', summary.parser.visualParityClaimed]]) addPair(grid, key, value);
  target.append(title, grid);
}

function renderCoverage(target, rows, model) {
  target.replaceChildren(); const title = document.createElement('h2'); title.className = 'json-viewer-panel-title'; title.textContent = 'Primitive Code Coverage';
  const table = document.createElement('table'); table.className = 'json-viewer-coverage-table'; const body = document.createElement('tbody');
  const header = document.createElement('tr'); for (const text of ['Code', 'Kind', 'Status', 'Count']) { const th = document.createElement('th'); th.textContent = text; header.appendChild(th); } table.appendChild(header);
  for (const row of rows) { const tr = document.createElement('tr'); for (const value of [row.code, row.kind, row.status, row.count]) { const td = document.createElement('td'); td.textContent = String(value); tr.appendChild(td); } body.appendChild(tr); }
  table.appendChild(body); target.append(title, table); renderJsonViewerDataHealth(target, model);
}

function addPair(grid, key, value) { const dt = document.createElement('dt'); const dd = document.createElement('dd'); dt.textContent = key; dd.textContent = String(value); grid.append(dt, dd); }

function updateStatus(handles, state) {
  if (handles.shell.dataset.rustCadActive) return;
  const model = state.model, summary = { counts: countStageModel(model) };
  handles.statusText.textContent = state.statusText; handles.schemaText.textContent = `schema: ${model?.schema || RVM_STAGE_SCHEMA}`; handles.sourceText.textContent = `source: ${model?.files?.map((file) => file.name).join(', ') || state.sourceFileName || model?.source?.fileName || '—'}`;
  handles.nodeText.textContent = `nodes: ${summary.counts.hierarchyNodes}`; handles.componentText.textContent = `components: ${model?.components?.length || 0}`; handles.primitiveText.textContent = `primitives: ${summary.counts.totalPrimitives}`;
  handles.decodedText.textContent = `decoded: ${summary.counts.decodedPrimitives}`; handles.unsupportedText.textContent = `unsupported: ${summary.counts.unsupportedPrimitives}`; handles.failedText.textContent = `failed: ${summary.counts.failedPrimitives}`;
  handles.diagnosticsText.textContent = `diagnostics: ${diagnosticCount(state)}`; handles.qualityText.textContent = `quality: ${state.renderQuality}`; handles.planEntryText.textContent = `plan entries: ${state.renderPlan?.summary?.totalEntries || 0}`; handles.planDiagnosticText.textContent = `render diagnostic: ${state.renderPlan?.summary?.diagnosticOnly || 0}`;
  if (handles.qualitySelect && handles.qualitySelect.value !== state.renderQuality) handles.qualitySelect.value = state.renderQuality;
  handles.selectedText.textContent = state.selectedRefs?.length > 1 ? `selected: ${state.selectedRefs.length}` : state.selectedRef ? `selected: ${state.selectedRef.type} ${state.selectedRef.id}` : 'selected: none';
  handles.objectsText.textContent = `objects: ${(state.renderPlan?.entries || []).filter((entry) => entry.output !== 'hidden').length}`;
  const stats = state.visibilityStats || visibilityStats(state.previewRenderer);
  handles.visibleText.textContent = `visible: ${stats.visible || 0}/${stats.total || 0}`;
  handles.hiddenText.textContent = `hidden: ${stats.hidden || 0}`; handles.seeThroughButton.classList.toggle('is-active', state.visibility.seeThrough);
  handles.clipText.textContent = state.clipResult?.summary || clipSummary(state.clip);
  handles.tagText.textContent = `tags: ${tagOverlaySummary(reviewTags(state), state.tagDraft)}`;
  handles.unitsText.textContent = `units: ${model?.source?.units || 'mm'}`;
}

// Draws or clears the UXML lines and symbols to match the two buttons.
function syncUxmlOverlay(handles, state) {
  handles.uxmlRouteButton.classList.toggle('is-active', state.uxmlOverlay.route);
  handles.uxmlRestraintsButton.classList.toggle('is-active', state.uxmlOverlay.restraints);
  return state.previewRenderer ? showStageUxmlOverlay(state.previewRenderer, uxmlDocuments(state), state.uxmlOverlay) : null;
}
function toggleUxmlOverlay(what, handles, state) {
  if (!uxmlDocuments(state).length) { state.statusText = 'UXML: open a UXML, staged JSON or RVM file with pipes first'; return updateStatus(handles, state); }
  state.uxmlOverlay[what] = !state.uxmlOverlay[what];
  const drawn = syncUxmlOverlay(handles, state);
  if (!state.uxmlOverlay[what]) state.statusText = `UXML ${what}: off`;
  else state.statusText = what === 'route' ? `UXML route: ${drawn.lines} segments` : `UXML restraints: ${drawn.symbols} shown, ${drawn.notDrawn} without a stated type or pipe`;
  requestStagePreviewRender(state.previewRenderer); updateStatus(handles, state);
}

function acceptModel(model, sourceName, state, statusText = `Loaded ${sourceName}`) {
  const validation = validateRvmStageModel(model); state.sourceFileName = sourceName; state.previewDiagnostics = []; state.previewFitPending = true; state.treeFolded = null;
  if (!validation.valid) return rejectModel(validation.errors, state); delete model.files; /* A saved model of several files opens as one. */ state.model = model; state.selectedRef = defaultSelection(model); state.selectedRefs = state.selectedRef ? [state.selectedRef] : []; state.validationErrors = []; state.activePanel = 'properties'; state.statusText = statusText; 
  import('../stage/render/StagePreviewObjectSearch.js').then(m => { if (state.model === model) state.searchIndex = m.buildJsonSearchIndex(model); });
  return true;
}
function rejectModel(errors, state) { clearLoadedModel(state); state.validationErrors = errors; state.activePanel = 'diagnostics'; state.statusText = 'Invalid staged model'; return false; }
function renderSidePanels(handles, state) {
  if (handles.shell.dataset.rustCadActive) return;
  renderHierarchyTree(handles.hierarchyList, state.model, state.selectedRef, state);
  filterHierarchyRows(handles.hierarchyList, handles.treeFilterInput.value);
  renderProperties(handles.propertiesPanel, state.model, state.selectedRef, state.previewRenderer ? selectionExtentGroups(state.previewRenderer, state.model, selectionRefs(state)) : []);
  renderEngDataPanel(handles.engDataPanel, state.model, state.selectedRef);
  keepReview(state, () => renderSidePanels(handles, state)); renderReviewPanel(handles.reviewPanel, state);
  renderClipPanel(handles.clipPanel, state.clip, state.clipResult);
  renderDiagnostics(handles.diagnosticsPanel, state.model?.diagnostics, state.validationErrors, state.renderPlan?.diagnostics || [], state.workerDiagnostics);
  renderHiddenList(handles.hiddenList, hiddenVisibilityRows(state.model, state.visibility));
  renderJsonViewerEnrichmentPanel(handles.enrichmentPanel, state.model, state.selectedRef, state.enrichment);
  for (const button of handles.shell.querySelectorAll('[data-component-filter]')) button.classList.toggle('is-active', button.dataset.componentFilter === state.componentFilter);
  renderDrawerContent(handles.bottomDrawerContent, state);
  updateStatus(handles, state); activatePanel(state.activePanel, handles, state);
}
function renderAll(handles, state) { renderEvidencePanels(handles, state); renderPreview(handles, state); renderSidePanels(handles, state); }
// reveal is the ref whose tree row should be scrolled into view, for selections made outside the tree.
function applyPreviewSelection(refs, handles, state, reveal = null) {
  state.selectedRefs = refs; state.selectedRef = refs[0] || null;
  state.selectedKeys = new Set(refs.map(stageRefKey));
  if (state.previewRenderer) { Object.assign(state.previewRenderer, { selectedRef: state.selectedRef, selectedRefs: state.selectedRefs }); updateStagePreviewSelection(state.previewRenderer, state.model); }
  state.statusText = refs.length > 1 ? `Selected ${refs.length} items` : refs.length ? `Selected ${refs[0].type} ${refs[0].id}` : 'Selection cleared';
  renderSidePanels(handles, state);
  if (reveal && !revealHierarchyRow(handles.hierarchyList, treeItemRef(state.model, reveal), state.treeFolded)) { state.statusText += ' (not in the current tree search or filter)'; updateStatus(handles, state); }
}
// A 3D click selects the item the part belongs to; Alt-click selects the part itself.
function selectPicked({ additive, partOnly, ...picked }, handles, state) {
  if (state.measureActive) return;
  const ref = partOnly ? picked : treeItemRef(state.model, picked);
  applyPreviewSelection(additive ? toggleSelection(state.model, selectionRefs(state), ref) : [ref], handles, state, ref);
}
function selectBoxed(refs, additive, handles, state) {
  const items = treeItemRefs(state.model, refs);
  applyPreviewSelection(additive ? addToSelection(selectionRefs(state), items) : items, handles, state, items[0]);
}

async function applyWorkerResult(result, sourceName, handles, state, mode = 'stage-json') {
  appendWorkerMessages(result, state); if (!result?.ok) return applyWorkerFailure(result, handles, state, mode);
  Object.assign(state, { uxml: result.uxml || null, uxmlKind: result.uxmlKind || 'rvm', uxmlNotes: result.uxmlNotes || [], uxmlRepair: null });
  state.workerDiagnostics.push(...state.uxmlNotes);
  const handoff = mode === 'rvm-binary' ? classifyRvmWorkerResult(result) : null; const accepted = acceptModel(result.stageModel, sourceName, state, loadedText(result, handoff));
  
  if (accepted && !state.renderPlan && state.model && shouldShowZoneDensitySelector(state.model)) {
    const { showJsonViewerZoneDensitySelector } = await import('../stage/ui/JsonViewerZoneDensitySelector.js');
    const jobId = state.activeJobId;
    const selection = await showJsonViewerZoneDensitySelector(state.model, { defaultQuality: state.renderQuality, outsideQuality: 'light', selectedQuality: 'full' });
    if (state.activeJobId !== jobId) return;
    state.renderQuality = selection?.quality || state.renderQuality;
    state.qualityOverrides = selection?.qualityOverrides || {};
    state.zoneDensitySelection = selection?.selection || null;
  }
  
  updateRenderPlan(state);

  const planCheck = validateStageRenderPlan(state.renderPlan || result.renderPlan); if (accepted && planCheck.valid && result.renderPlan?.source?.quality === state.renderQuality) state.renderPlan = result.renderPlan;
  if (!planCheck.valid) state.workerDiagnostics.push({ severity: 'warning', code: 'STAGE_WORKER_RENDER_PLAN_FALLBACK', message: planCheck.errors.join('; ') }); if (handoff) state.workerDiagnostics.push(...createRvmUiDiagnostics(result)); renderAll(handles, state);
  if (accepted) restoreReview(state, () => { if (state.previewRenderer) syncPreviewTools(state.previewRenderer, state); renderSidePanels(handles, state); });
}
function applyWorkerFailure(result, handles, state, mode = 'stage-json') { appendWorkerMessages(result, state); clearLoadedModel(state, state.sourceFileName); state.validationErrors = result?.validationErrors || []; state.workerDiagnostics.push({ severity: 'error', code: result?.error?.code || 'STAGE_WORKER_FAILED', message: result?.error?.message || 'Stage worker failed' }); appendRvmDiagnostics(result, state, mode); state.activePanel = 'diagnostics'; state.statusText = mode === 'rvm-binary' ? classifyRvmWorkerResult(result).statusText : 'Worker rejected Stage JSON'; renderAll(handles, state); }
function appendRvmDiagnostics(result, state, mode) { if (mode !== 'rvm-binary') return; const context = result?.error?.context || {}; const items = [...(context.preflight?.errors || []), ...(context.preflight?.warnings || []), ...(context.warnings || [])]; for (const item of items) state.workerDiagnostics.push({ severity: 'warning', code: item.code || 'STAGE_RVM_PREFLIGHT_DETAIL', message: item.message || String(item) }); state.workerDiagnostics.push(...createRvmUiDiagnostics(result)); }

function runPreviewCommand(action, handles, state) { 
  if (!state.model || !state.renderPlan || !state.previewRenderer) { state.statusText = `${action} requested - no preview loaded`; return renderAll(handles, state); } 
  if (action === 'fit') { fitStagePreviewToRenderPlan(state.previewRenderer, state.renderPlan); state.statusText = 'Fit: whole model'; }
  if (action === 'reset') { resetStagePreview(state.previewRenderer); state.statusText = 'Preview camera reset'; }
  if (action === 'fit-selection') { const refs = selectionRefs(state); if (refs.length) fitStagePreviewToSelection(state.previewRenderer, state.model, refs); state.statusText = refs.length ? 'Fit applied to selection' : 'Fit Sel: select a row or object first'; }
  updateStatus(handles, state); 
}
function restoreHistory(direction, handles, state) { const enriched = state.enrichedRecords; const ok = direction === 'undo' ? undoJsonViewerState(state) : redoJsonViewerState(state); if (!ok) { state.statusText = `${direction}: no command`; return updateStatus(handles, state); } if (state.previewRenderer) { state.previewRenderer.selectedRef = state.selectedRef; state.previewRenderer.selectedRefs = state.selectedRefs || []; updateStagePreviewSelection(state.previewRenderer, state.model); syncPreviewTools(state.previewRenderer, state); } state.statusText = `${direction}: restored`; if (state.enrichedRecords === enriched) renderSidePanels(handles, state); else showEnrichmentChange(handles, state); }
function loadSample(handles, state) { try { resetToolState(state); state.workerDiagnostics = []; state.workerDiagnosticKeys = new Set(); state.activeJobId = ''; clearUxml(state); acceptModel(createSampleRvmStageModelV1(), SAMPLE_SOURCE_NAME, state); updateRenderPlan(state); } catch (error) { clearLoadedModel(state, SAMPLE_SOURCE_NAME); state.validationErrors = [`Sample load failed: ${error?.message || error}`]; state.activePanel = 'diagnostics'; state.statusText = 'Sample load failed'; } renderAll(handles, state); }
async function loadStageFile(file, handles, state) { resetForWorkerFile(state, file.name, `reading-file: ${file.name}`); renderAll(handles, state); const { opening } = state; handles.fileInput.value = '';
  let read; try { read = await stageJsonJob(file); } catch (error) { if (state.opening === opening) applyWorkerFailure({ error }, handles, state); return; }
  if (state.opening !== opening) return; // Another file was opened meanwhile.
  const { job, notes } = read; state.fileHash = job.fileHash; await runWorkerJob(job, handles, state, (result) => applyWorkerResult(withNotes(result, notes, file.name), file.name, handles, state)); }
// attFile is the attribute text (ATT) of the RVM, if the user has it.
async function loadRvmFile(file, handles, state, attFile = null) { resetForWorkerFile(state, file.name, `RVM binary selected: ${file.name}`); state.rvmFile = file; renderAll(handles, state); const job = await rvmJob(file, attFile); state.fileHash = job.fileHash; await runWorkerJob(job, handles, state, (result) => applyWorkerResult(result, file.name, handles, state, 'rvm-binary')); handles.rvmFileInput.value = ''; }
// A packed UXML is unpacked here, so the review of a model is found again whichever way the model is packed.
async function stageJsonJob(file) { const { text, notes } = await readUxmlBytes(await file.arrayBuffer()); return { notes, job: createStageJsonWorkerJob({ text, fileName: file.name, fileSize: file.size, fileHash: await hashStageJsonText(file, text) }) }; }
async function rvmJob(file, attFile) { const attText = attFile ? await readAttributeText(attFile) : ''; const arrayBuffer = await file.arrayBuffer(); return createRvmBinaryWorkerJob({ arrayBuffer, attText, fileName: file.name, fileSize: file.size, fileHash: await hashArrayBuffer(file, arrayBuffer, 'rvm-binary') }); }
// Reads a file to show next to the model that is open, which stays as it is.
async function readModel(file, attFile, handles, state) {
  const { job, notes } = /\.rvm$/i.test(file.name) ? { job: await rvmJob(file, attFile), notes: [] } : await stageJsonJob(file); state.activeJobId = job.jobId;
  const result = withNotes(await runStageWorkerClientJob(ensureWorkerClient(handles, state), job), notes, file.name), problems = result?.ok ? validateRvmStageModel(result.stageModel).errors : [];
  appendWorkerMessages(result, state); state.workerDiagnostics.push(...(result?.uxmlNotes || []));
  return problems.length ? { ok: false, error: { message: problems[0] } } : result;
}
function showModel(fit, handles, state) { state.previewFitPending = fit; state.searchIndex = null; updateRenderPlan(state); renderAll(handles, state); }
function loadQueryArtifact(handles, state) {
  const params = new URLSearchParams(window.location.search || '');
  const stageJson = params.get('stageJson') || params.get('uxml');
  const rvm = params.get('rvm');
  const target = stageJson || rvm;
  if (!target) return;
  const kind = rvm ? 'rvm-binary' : 'stage-json';
  const url = new URL(target, window.location.href);
  if (url.origin !== window.location.origin) { state.statusText = 'Query artifact blocked: cross-origin URL'; renderAll(handles, state); return; }
  state.statusText = `Loading query artifact: ${url.pathname.split('/').pop()}`;
  renderAll(handles, state);
  fetch(url.href)
    .then((response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then((payload) => {
      const name = decodeURIComponent(url.pathname.split('/').pop() || (kind === 'rvm-binary' ? 'query.rvm' : 'query-stage-model.json'));
      return (kind === 'rvm-binary' ? loadRvmFile : loadStageFile)({ name, size: payload.byteLength, arrayBuffer: async () => payload }, handles, state);
    })
    .catch((error) => {
      clearLoadedModel(state, url.pathname);
      state.validationErrors = [`Query artifact load failed: ${error?.message || error}`];
      state.activePanel = 'diagnostics';
      state.statusText = 'Query artifact load failed';
      renderAll(handles, state);
    });
}
function resetForWorkerFile(state, fileName, statusText) { disposeWorkerClient(state); state.rvmFile = null; resetToolState(state); clearLoadedModel(state, fileName); state.workerDiagnostics = []; state.workerDiagnosticKeys = new Set(); state.activePanel = 'diagnostics'; state.statusText = statusText; }
function resetToolState(state) { state.opening = {}; state.adding = null; state.history = createJsonViewerHistory(); state.enrichedRecords = null; state.enrichment.lastRun = null; state.visibility = createStageVisibilityState(); state.clip = createStageClipState(); state.clipResult = null; state.visibilityStats = { total: 0, visible: 0, hidden: 0 }; state.reviewItems = []; state.reviewKept = createReviewKept(state.reviewItems, state.reviewKept); state.reviewActiveId = ''; state.reviewComment = ''; state.reviewFilter = 'all'; state.fileHash = ''; state.tagDraft = null; state.tagCapture = { active: false, anchor: null }; state.componentFilter = 'all'; state.selectedKeys = new Set(); state.boxSelectActive = false; state.marqueeActive = false; state.measureActive = false; }
async function runWorkerJob(job, handles, state, applyResult) { state.activeJobId = job.jobId; try { const result = await runStageWorkerClientJob(ensureWorkerClient(handles, state), job); if (state.activeJobId === job.jobId) await applyResult(result); } catch (error) { if (state.activeJobId === job.jobId) applyWorkerFailure({ error: { code: 'STAGE_WORKER_CLIENT_ERROR', message: error?.message || String(error) } }, handles, state, job.kind); } }
async function hashStageJsonText(file, text) { return hashBytes(file, new TextEncoder().encode(text), 'stage-json'); }
async function hashArrayBuffer(file, arrayBuffer, kind) { return hashBytes(file, new Uint8Array(arrayBuffer), kind); }
async function hashBytes(file, bytes, kind) { const cryptoApi = globalThis.crypto?.subtle; if (!cryptoApi) return `sha256-${kind}-${file.name}-${file.size}-${bytes.byteLength}`; const digest = await cryptoApi.digest('SHA-256', bytes); return `sha256-${Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, '0')).join('')}`; }
function downloadStageModel(handles, state) { if (!state.model) return; const own = fileInHand(state), download = buildStageModelDownload(own.model, own.sourceFileName); const url = URL.createObjectURL(new Blob([download.text], { type: 'application/json' })); const a = document.createElement('a'); a.href = url; a.download = download.fileName; a.click(); URL.revokeObjectURL(url); state.statusText = `Downloaded ${download.fileName}`; updateStatus(handles, state); }
function downloadSelectionJson(handles, state, mode = 'element') { const own = fileInHand(state), payload = buildJsonViewerSelectionPayload(own.model, own.sourceFileName, selectionRefs(own), mode); downloadBlob(`json-viewer-selection-${mode}.json`, JSON.stringify(payload, null, 2), 'application/json'); state.statusText = `Exported ${payload.selected.length} ${mode} selection item(s)${own.leftOut ? `. ${own.leftOut} of another file left out` : ''}`; updateStatus(handles, state); }
// Converter export seed: accepts viewer handles/state, downloads a schema-stamped JSON payload, and reports a status-only fallback when no model is loaded.
function downloadConverterJson(handles, state) {
  if (!state.model) { state.statusText = 'Converter JSON unavailable: load a model first'; updateStatus(handles, state); return; }
  const own = fileInHand(state), refs = selectionRefs(own);
  const payload = buildRvmConverterJsonPayload({ model: own.model, sourceFileName: own.sourceFileName, selectedRefs: refs });
  openConverterJsonDialog(payload, (finalPayload, sideLoad) => {
    downloadBlob('rvm-converter-stage.json', JSON.stringify(finalPayload, null, 2), 'application/json');
    const candidates = finalPayload.rvmAttContext?.supportCandidates?.length || 0;
    const matched = sideLoad?.matchedRows || 0;
    state.statusText = `Exported converter JSON (${refs.length} selected ref${refs.length === 1 ? '' : 's'}, ${candidates} support candidate${candidates === 1 ? '' : 's'}, ${matched} side-load match${matched === 1 ? '' : 'es'})`;
    updateStatus(handles, state);
  });
}
// The WebGL buffer is cleared once a frame is presented, so draw immediately before reading it.
function downloadSnapshot(handles, state) { requestStagePreviewRender(state.previewRenderer); const dataUrl = state.previewRenderer?.renderer?.domElement?.toDataURL?.('image/png'); if (!dataUrl) { state.statusText = 'Snapshot unavailable'; return updateStatus(handles, state); } const a = document.createElement('a'); a.href = dataUrl; a.download = 'json-viewer-snapshot.png'; a.click(); state.statusText = 'Exported viewport snapshot'; updateStatus(handles, state); }
function downloadBlob(name, text, type) { const url = URL.createObjectURL(new Blob([text], { type })); const a = document.createElement('a'); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url); }
function selectionRefs(state) { return state.selectedRefs?.length ? state.selectedRefs : state.selectedRef ? [state.selectedRef] : []; }

const TOOL_ACTIONS = { 'tool-select': 'select', 'tool-orbit': 'orbit', 'tool-pan': 'pan' };
function setActiveTool(action, handles, state) {
  state.activeTool = TOOL_ACTIONS[action] || 'select';
  state.marqueeActive = false; state.measureActive = false; state.boxSelectActive = false;
  applyToolState(handles, state);
  state.statusText = `Tool: ${state.activeTool}`;
  updateStatus(handles, state);
}
function toggleMarquee(handles, state) {
  state.marqueeActive = !state.marqueeActive; state.measureActive = false; state.boxSelectActive = false;
  applyToolState(handles, state);
  state.statusText = state.marqueeActive ? 'Marquee Zoom: drag a window' : `Tool: ${state.activeTool}`;
  updateStatus(handles, state);
}
function toggleBoxSelect(handles, state) {
  state.boxSelectActive = !state.boxSelectActive; state.marqueeActive = false; state.measureActive = false;
  applyToolState(handles, state);
  state.statusText = state.boxSelectActive ? 'Box Select: drag a window' : `Tool: ${state.activeTool}`;
  updateStatus(handles, state);
}
function toggleMeasure(handles, state) {
  state.measureActive = !state.measureActive; state.marqueeActive = false; state.boxSelectActive = false;
  applyToolState(handles, state);
  handles.measureReadout.hidden = !state.measureActive; handles.measureReadout.textContent = state.measureActive ? 'Click two points. They snap to ends, centre lines and corners. Hold Shift for the surface' : '';
  state.statusText = state.measureActive ? 'Measure: select first point' : `Tool: ${state.activeTool}`;
  updateStatus(handles, state);
}
function cancelActiveModes(handles, state) {
  state.marqueeActive = false; state.measureActive = false; state.boxSelectActive = false; state.tagCapture = { active: false, anchor: null }; state.tagDraft = null;
  state.enrichment.open = false; handles.measureReadout.hidden = true; handles.measureReadout.textContent = '';
  if (state.previewRenderer) syncPreviewTools(state.previewRenderer, state);
  applyToolState(handles, state); state.statusText = 'Esc: active tools cancelled'; renderSidePanels(handles, state);
}
function applyToolState(handles, state) {
  const cameraMode = state.marqueeActive || state.measureActive || state.boxSelectActive ? 'select' : state.activeTool;
  if (state.previewRenderer) { setStagePreviewCameraMode(state.previewRenderer, cameraMode); setStagePreviewMarqueeActive(state.previewRenderer, state.marqueeActive); setStagePreviewBoxSelectActive(state.previewRenderer, state.boxSelectActive); setStagePreviewMeasureActive(state.previewRenderer, state.measureActive); }
  for (const [button, tool] of [[handles.selectToolButton, 'select'], [handles.orbitToolButton, 'orbit'], [handles.panToolButton, 'pan']]) button.classList.toggle('is-active', !state.marqueeActive && !state.measureActive && !state.boxSelectActive && state.activeTool === tool);
  handles.boxSelectButton.classList.toggle('is-active', state.boxSelectActive);
  handles.marqueeZoomButton.classList.toggle('is-active', state.marqueeActive);
  handles.measureToolButton.classList.toggle('is-active', state.measureActive);
}
function applyViewPreset(action, handles, state) {
  if (!state.previewRenderer) return;
  const view = action.replace('view-', '');
  setStagePreviewView(state.previewRenderer, view);
  state.statusText = `View: ${view}`;
  updateStatus(handles, state);
}

export function renderViewer3DJson(root) {
  const handles = createJsonViewerShell(root);
  const state = { added: [], uxml: null, uxmlKind: '', uxmlNotes: [], uxmlRepair: null, uxmlOverlay: { route: false, restraints: false }, model: null, renderPlan: null, previewRenderer: null, workerClient: null, previewDiagnostics: [], workerDiagnostics: [], workerDiagnosticKeys: new Set(), previewFitPending: false, activeJobId: '', sourceFileName: '', selectedRef: null, selectedRefs: [], validationErrors: [], renderQuality: 'full', qualityOverrides: {}, zoneDensitySelection: null, activePanel: 'properties', statusText: 'Ready', activeTool: 'select', marqueeActive: false, measureActive: false, boxSelectActive: false, projectionMode: 'perspective', reviewAuthor: storedReviewAuthor(), searchIndex: [], colorBy: 'default', coloring: null, enrichment: createJsonViewerEnrichmentState() };
  resetToolState(state);
  const api = {
    renderSidePanels: () => renderSidePanels(handles, state),
    syncPreviewTools: () => { if (state.previewRenderer) syncPreviewTools(state.previewRenderer, state); },
    updateStatus: () => updateStatus(handles, state),
    setPanel: (panel) => { state.activePanel = panel; },
    loadStageFile: (file) => loadStageFile(file, handles, state),
    loadRvmFile: (file, attFile) => loadRvmFile(file, handles, state, attFile),
    readModel: (file, attFile) => readModel(file, attFile, handles, state),
    showModel: (fit) => showModel(fit, handles, state),
    closeFile: (key) => closeModelFile(key, state, api),
    importReview: (file) => state.controller.importReview(file),
    downloadBlob,
    loadSample: () => loadSample(handles, state),
    downloadStageModel: () => downloadStageModel(handles, state),
    downloadSelectionJson: (mode) => downloadSelectionJson(handles, state, mode),
    downloadConverterJson: () => downloadConverterJson(handles, state),
    downloadUxml: (form = 'export') => runJsonViewerUxmlAction(fileInHand(state, true), form, downloadBlob, () => updateStatus(handles, state)),
    downloadCiiUxml: () => runJsonViewerUxmlAction(fileInHand(state, true), 'cii', downloadBlob, () => updateStatus(handles, state)),
    validateUxml: () => runJsonViewerUxmlAction(fileInHand(state, true), 'audit', downloadBlob, () => updateStatus(handles, state)),
    repairUxml: () => showJsonViewerUxmlRepair(fileInHand(state, true), () => { syncUxmlOverlay(handles, state); updateStatus(handles, state); }),
    toggleUxmlOverlay: (what) => toggleUxmlOverlay(what, handles, state),
    downloadSnapshot: () => downloadSnapshot(handles, state),
    downloadGlb: () => runJsonViewerGlbExport(state, downloadBlob, () => updateStatus(handles, state)),
    recordUndo: () => pushJsonViewerUndo(state),
    restoreHistory: (direction) => restoreHistory(direction, handles, state),
    runPreviewCommand: (action) => runPreviewCommand(action, handles, state),
    setActiveTool: (action) => setActiveTool(action, handles, state),
    toggleBoxSelect: () => toggleBoxSelect(handles, state),
    toggleMarquee: () => toggleMarquee(handles, state),
    toggleMeasure: () => toggleMeasure(handles, state),
    toggleOrtho: () => { 
      if (!state.previewRenderer) return; 
      showProjection(state.projectionMode === 'orthographic' ? 'perspective' : 'orthographic', handles, state);
      state.statusText = `Projection: ${state.projectionMode}`; updateStatus(handles, state);
    },
    openSearch: () => { import('../stage/ui/JsonViewerFindActions.js').then((find) => find.openFind(state, api)); },
    reindexSearch: () => {
      import('../stage/render/StagePreviewObjectSearch.js').then(m => {
        state.searchIndex = m.buildJsonSearchIndex(state.model);
        state.statusText = 'Re-indexed search';
        updateStatus(handles, state);
      });
    },
    cancelActiveModes: () => cancelActiveModes(handles, state),
    applyViewPreset: (action) => applyViewPreset(action, handles, state),
    applyPreviewSelection: (refs, reveal) => applyPreviewSelection(refs, handles, state, reveal),
    changeQuality: (quality) => { state.renderQuality = quality; updateRenderPlan(state); renderAll(handles, state); },
    applyQualityOverrides: () => { updateRenderPlan(state); renderAll(handles, state); },
    changeColorBy: (colorBy) => { state.colorBy = colorBy; syncColors(handles, state); state.statusText = state.coloring ? `Color by: ${state.coloring.title}` : 'Color by: default'; updateStatus(handles, state); },
    syncColors: () => { if (state.colorBy === 'lineNo') syncColors(handles, state); },
    selectColorGroup: (index) => { const { label, refs } = state.coloring.groups[index]; applyPreviewSelection(refs, handles, state, refs[0]); state.statusText = `Selected ${label}: ${refs.length} items`; updateStatus(handles, state); },
    setExplode: (factor) => { if (!state.previewRenderer) return; setStagePreviewExplode(state.previewRenderer, factor); },
    setExplodeAxis: (axis) => { 
      if (!state.previewRenderer) return; 
      state.previewRenderer.explodeAxis = axis; 
      setStagePreviewExplode(state.previewRenderer, state.previewRenderer.explodeFactor || 0); 
    },
    resetExplode: () => { if (!state.previewRenderer) return; setStagePreviewExplode(state.previewRenderer, 0); if (handles.explodeSlider) handles.explodeSlider.value = 0; },
    stepViewHistory: (direction) => { if (!state.previewRenderer) return; const moved = stepStagePreviewCameraHistory(state.previewRenderer, direction); state.statusText = moved ? `View: ${direction === 'prev' ? 'previous' : 'next'}` : `View: no ${direction === 'prev' ? 'earlier' : 'later'} view`; updateStatus(handles, state); },
    applyEnrichment: () => applyEnrichment(handles, state, api),
  };
  state.controller = createJsonViewerInteractionController(handles, state, api);
  handles.qualitySelect.value = state.renderQuality; const cleanup = state.controller.wireEvents(); renderAll(handles, state); loadQueryArtifact(handles, state);
  const restoreStage = () => { renderAll(handles, state); };
  handles.shell.addEventListener('rust-cad-mode-ended', restoreStage);
  return () => { handles.shell.dispatchEvent(new Event('rust-cad-dispose')); handles.shell.removeEventListener('rust-cad-mode-ended', restoreStage); cleanup(); handles.disposeToolbarOverflow(); import('../stage/ui/JsonViewerSearchDialog.js').then((m) => m.closeSearch()); disposeWorkerClient(state); disposePreview(state); };
}

function applyEnrichment(handles, state, api) {
  const model = state.model;
  if (!model) return;
  import('../stage/render/StageJsonEnrichmentEngine.js').then((engine) => {
    if (state.model !== model) return;
    const enrichedMap = engine.runJsonViewerEnrichment(model, state.enrichment);
    state.enrichedRecords ||= captureEnrichedRecords(model);
    api.recordUndo();
    for (const node of model.hierarchy?.nodes || []) if (enrichedMap.has(node.id)) node.enrichedAttributes = enrichedMap.get(node.id);
    for (const component of model.components || []) if (enrichedMap.has(component.nodeId)) component.enrichedAttributes = enrichedMap.get(component.nodeId);
    state.enrichment.lastRun = new Date().toLocaleString();
    state.enrichedRecords = captureEnrichedRecords(model, state.enrichment.lastRun);
    const { full, partial, conflict, missing, total } = engine.summarizeEnrichmentCoverage(enrichedMap);
    const unitMissing = [...enrichedMap.values()].some((record) => record.missing.includes('designPressureUnit'));
    state.statusText = `Enriched ${total} items: ${full} resolved, ${partial} to review, ${conflict} in conflict, ${missing} without a line list match${unitMissing ? '. Pressure unit not stated: set it in Import Masters' : ''}`;
    showEnrichmentChange(handles, state);
  }).catch((error) => { state.statusText = `Enrichment failed: ${error.message}`; updateStatus(handles, state); });
}
// Enrichment does not change the geometry, so the parts are recoloured rather than rebuilt.
function showEnrichmentChange(handles, state) { renderEvidencePanels(handles, state); syncColors(handles, state); renderSidePanels(handles, state); }
function syncColors(handles, state) {
  if (handles.shell.dataset.rustCadActive) return;
  state.coloring = buildStageColoring(state.model, state.renderPlan, state.colorBy, state.enrichment, state.colorBy === 'size' ? sizesOfFiles(state) : null);
  handles.colorBySelect.value = state.colorBy;
  renderColorLegend(handles.colorLegend, state.coloring);
  if (!state.previewRenderer) return;
  setStagePreviewColors(state.previewRenderer, state.coloring?.colors || null);
  updateStagePreviewSelection(state.previewRenderer, state.model);
}
