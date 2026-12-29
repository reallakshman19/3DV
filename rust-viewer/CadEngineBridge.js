import * as THREE from 'three';
import { RuntimeEvents } from '../contracts/runtime-events.js';
import { on } from '../core/event-bus.js';
import { isTyping, shortcutAction } from '../stage/ui/JsonViewerShortcuts.js';
import { RustThreeRenderer } from './RustThreeRenderer.js';

const attachedShells = new WeakSet();
const RUST_PRIMARY_EXTS = /\.(glb|gltf|fbx|rvm)$/i;
const RUST_ONLY_EXTS = /\.(glb|gltf|fbx)$/i;
const STAGE_OPEN_ACTIONS = new Set(['open-stage-json', 'open-rvm', 'load-sample']);
const SHARED_ACTIONS = new Set(['toggle-left-panel', 'toggle-right-panel']);
const RUST_ACTIONS = new Set([
  'tool-select', 'tool-orbit', 'tool-pan', 'fit', 'reset', 'fit-selection',
  'view-iso', 'view-top', 'view-front', 'view-side', 'view-ne', 'view-nw', 'view-sw',
  'view-prev', 'view-next', 'toggle-ortho', 'explode-reset', 'explode-factor',
  'clear-selection', 'hide-selection', 'unhide-selection', 'show-all', 'isolate-selection',
  'see-through', 'export-snapshot', 'tree-fold-all', 'tree-unfold-all', 'multi-select-all',
  'multi-select-clear', 'multi-select-fit', 'multi-select-hide', 'multi-select-show',
  'show-diagnostics', 'right-diagnostics', 'right-properties',
]);
const allowedAction = (a) => STAGE_OPEN_ACTIONS.has(a) || SHARED_ACTIONS.has(a) || RUST_ACTIONS.has(a);
const COMPANION_EXTS = /\.(att|attr|txt|bin)$/i;

const AXIS_DEFS = [
  { dir: new THREE.Vector3(1, 0, 0), label: 'X', color: '#f87171', negColor: '#7f3535' },
  { dir: new THREE.Vector3(0, 1, 0), label: 'Y', color: '#34d399', negColor: '#1a6b4a' },
  { dir: new THREE.Vector3(0, 0, 1), label: 'Z', color: '#60a5fa', negColor: '#2d527e' },
];

let installed = false;

export function installRustCadViewerBridge() {
  if (installed) return;
  installed = true;

  const tryAttach = () => {
    for (const shell of document.querySelectorAll('.json-viewer-shell')) {
      attachToShell(shell);
    }
  };

  on(RuntimeEvents.TAB_RENDERED, tryAttach);
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', tryAttach, { once: true });
  }
  tryAttach();
}

function attachToShell(shell) {
  if (!shell || attachedShells.has(shell)) return;
  const toolbar = shell.querySelector('.json-viewer-toolbar');
  const canvasHost = shell.querySelector('.json-viewer-canvas-host');
  if (!toolbar || !canvasHost) return;
  attachedShells.add(shell);

  const state = createBridgeState(shell, canvasHost);
  injectToolbarControls(toolbar, state);
  wireEvents(state);
}

function createBridgeState(shell, canvasHost) {
  return {
    shell,
    canvasHost,
    toolbar: shell.querySelector('.json-viewer-toolbar'),
    navRow: shell.querySelector('.json-viewer-command-ribbon'),
    canvasMessage: canvasHost.querySelector('.json-viewer-canvas-message'),
    axisCanvas: canvasHost.querySelector('.json-viewer-axis-canvas'),
    stageHierarchyList: shell.querySelector('.json-viewer-hierarchy-list'),
    rustHierarchyList: null,
    treeFilterInput: shell.querySelector('.json-viewer-tree-filter'),
    propertiesPanel: shell.querySelector('.json-viewer-properties-panel'),
    diagnosticsPanel: shell.querySelector('.json-viewer-diagnostics-panel'),
    summaryPanel: shell.querySelector('.json-viewer-summary-panel'),
    coveragePanel: shell.querySelector('.json-viewer-coverage-panel'),
    progressBar: shell.querySelector('.json-viewer-progress-bar'),
    statusText: shell.querySelector('.json-viewer-status-text'),
    explodeSlider: shell.querySelector('.json-viewer-explode-slider'),
    explodeAxisGroup: shell.querySelector('.json-viewer-explode-axis-group'),
    rustButton: null,
    rustInput: null,
    rustActive: false,
    renderer: null,
    worker: null,
    reqSeq: 0,
    loadGeneration: 0,
    propertyGeneration: 0,
    loading: false,
    pendingRequests: new Set(),
    disabledControls: new Map(),
    hiddenStageElements: new Map(),
    packed: null,
    sourceName: '',
    nodeById: new Map(),
    childrenByParent: new Map(),
    foldedNodes: new Set(),
    selectedNodeIds: new Set(),
    hiddenNodeIds: new Set(),
    seeThrough: false,
    activeTool: 'select',
    projectionMode: 'perspective',
    explodeAxis: 'radial',
    filterMode: 'all',
  };
}

function injectToolbarControls(toolbar, state) {
  const rustBtn = document.createElement('button');
  rustBtn.type = 'button';
  rustBtn.className = 'json-viewer-button';
  rustBtn.dataset.rustAction = 'open-rust-cad';
  rustBtn.textContent = 'Open GLB / FBX / RVM (Rust)';
  rustBtn.title = 'Load .glb, .gltf (+ .bin), .fbx, or .rvm (+ .att/.txt) via Rust/WASM CAD engine onto the 3D canvas';

  const rustInput = document.createElement('input');
  rustInput.type = 'file';
  rustInput.className = 'json-viewer-file-input';
  rustInput.accept = '.glb,.gltf,.fbx,.rvm,.att,.txt,.bin';
  rustInput.multiple = true;
  rustInput.hidden = true;
  rustInput.dataset.rustFileInput = 'true';

  const openRvmBtn = toolbar.querySelector('[data-action="open-rvm"]');
  if (openRvmBtn && openRvmBtn.nextSibling) {
    toolbar.insertBefore(rustInput, openRvmBtn.nextSibling);
    toolbar.insertBefore(rustBtn, rustInput);
  } else {
    toolbar.append(rustBtn, rustInput);
  }

  state.rustButton = rustBtn;
  state.rustInput = rustInput;
}

function wireEvents(state) {
  const { shell, rustButton, rustInput, treeFilterInput } = state;

  rustButton.addEventListener('click', () => rustInput.click());
  rustInput.addEventListener('change', (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length) openRustFiles(state, files);
  });

  // Intercept drag-and-drop only when .glb/.gltf/.fbx files are dropped.
  shell.addEventListener(
    'drop',
    (e) => {
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.some((f) => RUST_ONLY_EXTS.test(f.name))) {
        e.preventDefault();
        e.stopImmediatePropagation();
        openRustFiles(state, files);
      } else if ((state.rustActive || state.loading) && files.length) {
        deactivateRustMode(state);
      }
    },
    true
  );

  // Deactivate Rust overlay whenever the user switches back to Stage JSON / Sample / JS RVM.
  shell.addEventListener(
    'click',
    (e) => {
      const btn = e.target?.closest?.('[data-action]');
      if (!btn) return;
      const action = btn.dataset.action;
      if (action === 'load-sample') {
        if (state.rustActive || state.loading) deactivateRustMode(state);
        return;
      }
      if (!state.rustActive) return;
      if (STAGE_OPEN_ACTIONS.has(action) || SHARED_ACTIONS.has(action)) return;
      if (!allowedAction(action)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        setStatus(state, 'This command requires a Stage/UXML model.');
        return;
      }

      const handled = handleRustAction(state, action, e);
      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );

  for (const input of state.toolbar.querySelectorAll('input[type="file"]:not([data-rust-file-input])')) {
    input.addEventListener(
      'change',
      () => {
        if (state.rustActive || state.loading) deactivateRustMode(state);
      },
      true
    );
  }

  // Explode axis & slider handling in Rust mode.
  shell.addEventListener(
    'click',
    (e) => {
      if (!state.rustActive) return;
      const axisBtn = e.target?.closest?.('[data-explode-axis]');
      if (axisBtn) {
        e.preventDefault();
        e.stopImmediatePropagation();
        state.explodeAxis = axisBtn.dataset.explodeAxis || 'radial';
        state.explodeAxisGroup
          ?.querySelectorAll('button')
          .forEach((b) => b.classList.toggle('is-active', b.dataset.explodeAxis === state.explodeAxis));
        state.renderer?.setExplode(Number(state.explodeSlider?.value || 0), state.explodeAxis);
        return;
      }
      const filterChip = e.target?.closest?.('[data-component-filter]');
      if (filterChip && filterChip.dataset.componentFilter !== 'tagged') {
        e.preventDefault();
        e.stopImmediatePropagation();
        state.filterMode = filterChip.dataset.componentFilter || 'all';
        shell
          .querySelectorAll('[data-component-filter]')
          .forEach((b) => b.classList.toggle('is-active', b.dataset.componentFilter === state.filterMode));
        renderRustTree(state);
      }
    },
    true
  );

  shell.addEventListener(
    'input',
    (e) => {
      if (!state.rustActive) return;
      if (e.target === state.explodeSlider) {
        e.stopImmediatePropagation();
        state.renderer?.setExplode(Number(e.target.value || 0), state.explodeAxis);
      } else if (e.target === treeFilterInput) {
        e.stopImmediatePropagation();
        renderRustTree(state);
      }
    },
    true
  );

  const onKeyDown = (event) => {
    if (!state.rustActive || isTyping(event.target)) return;
    if (event.key === 'Escape' && !document.querySelector('dialog[open], .json-viewer-modal-dialog')) {
      handleRustAction(state, 'clear-selection', event);
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    const action = shortcutAction(event);
    if (action) {
      if (RUST_ACTIONS.has(action)) handleRustAction(state, action, event);
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  };
  document.addEventListener('keydown', onKeyDown, true);
  shell.addEventListener('rust-cad-dispose', () => {
    document.removeEventListener('keydown', onKeyDown, true);
    deactivateRustMode(state, false);
  }, { once: true });
}

function wireRustTreeEvents(state, rustHierarchyList) {
  // Tree click & checkbox handling on the isolated Rust hierarchy container.
  rustHierarchyList.addEventListener('click', (e) => {
    if (!state.rustActive) return;
    const foldBtn = e.target?.closest?.('[data-rust-fold]');
    if (foldBtn) {
      e.stopPropagation();
      const nid = Number(foldBtn.dataset.rustFold);
      if (state.foldedNodes.has(nid)) state.foldedNodes.delete(nid);
      else state.foldedNodes.add(nid);
      renderRustTree(state);
      return;
    }
    const visBtn = e.target?.closest?.('[data-rust-vis]');
    if (visBtn) {
      e.stopPropagation();
      const nid = Number(visBtn.dataset.rustVis);
      toggleNodeSubtreeVisibility(state, nid);
      return;
    }
    const row = e.target?.closest?.('[data-rust-node-id]');
    if (row) {
      e.stopPropagation();
      const nid = Number(row.dataset.rustNodeId);
      const additive = e.ctrlKey || e.metaKey || e.shiftKey;
      selectNode(state, nid, additive, !additive);
    }
  });

  rustHierarchyList.addEventListener('change', (e) => {
    if (!state.rustActive) return;
    const cb = e.target?.closest?.('[data-rust-check]');
    if (!cb) return;
    e.stopPropagation();
    const nid = Number(cb.dataset.rustCheck);
    if (cb.checked) {
      state.selectedNodeIds.add(nid);
    } else {
      state.selectedNodeIds.delete(nid);
    }
    applySelectionToScene(state, nid);
  });
}

function handleRustAction(state, action, event) {
  const { shell, renderer: r } = state;
  if (!r) return false;

  if (action === 'tool-select' || action === 'tool-orbit' || action === 'tool-pan') {
    state.activeTool = action.replace('tool-', '');
    r.setToolMode(state.activeTool);
    updateToolButtons(state);
    setStatus(state, `Rust CAD tool: ${state.activeTool}`);
    return true;
  }
  if (action === 'fit') {
    r.fitAll();
    setStatus(state, 'Fit: whole Rust model');
    return true;
  }
  if (action === 'reset') {
    r.fitAll('iso');
    setStatus(state, 'Rust CAD view reset');
    return true;
  }
  if (action === 'fit-selection') {
    const ok = r.fitSelection();
    setStatus(state, ok ? 'Fit applied to selection' : 'Fit Sel: select a node first');
    return true;
  }
  if (action.startsWith('view-')) {
    if (action === 'view-prev' || action === 'view-next') {
      const moved = r.stepHistory(action === 'view-prev' ? 'prev' : 'next');
      setStatus(state, moved ? `View: ${action.replace('view-', '')}` : 'View history edge');
      return true;
    }
    const preset = action.replace('view-', '');
    r.setViewPreset(preset);
    setStatus(state, `View: ${preset}`);
    return true;
  }
  if (action === 'toggle-ortho') {
    state.projectionMode =
      state.projectionMode === 'orthographic' ? 'perspective' : 'orthographic';
    r.setProjection(state.projectionMode);
    shell.querySelector('[data-action="toggle-ortho"]')?.classList.toggle('is-active', state.projectionMode === 'orthographic');
    setStatus(state, `Projection: ${state.projectionMode}`);
    return true;
  }
  if (action === 'explode-reset') {
    if (state.explodeSlider) state.explodeSlider.value = '0';
    r.setExplode(0, state.explodeAxis);
    setStatus(state, 'Explode reset');
    return true;
  }
  if (action === 'clear-selection') {
    state.selectedNodeIds.clear();
    applySelectionToScene(state, null);
    setStatus(state, 'Selection cleared');
    return true;
  }
  if (action === 'hide-selection') {
    for (const nid of state.selectedNodeIds) {
      collectSubtreeIds(state, nid).forEach((id) => state.hiddenNodeIds.add(id));
    }
    r.setHiddenNodes(state.hiddenNodeIds);
    renderRustTree(state);
    updateVisibilityChips(state);
    setStatus(state, 'Hidden selected nodes');
    return true;
  }
  if (action === 'unhide-selection') {
    for (const nid of state.selectedNodeIds) {
      collectSubtreeIds(state, nid).forEach((id) => state.hiddenNodeIds.delete(id));
    }
    r.setHiddenNodes(state.hiddenNodeIds);
    renderRustTree(state);
    updateVisibilityChips(state);
    setStatus(state, 'Unhidden selected nodes');
    return true;
  }
  if (action === 'show-all') {
    state.hiddenNodeIds.clear();
    state.seeThrough = false;
    r.setHiddenNodes(state.hiddenNodeIds);
    r.setSeeThrough(false);
    shell.querySelector('[data-action="see-through"]')?.classList.remove('is-active');
    renderRustTree(state);
    updateVisibilityChips(state);
    setStatus(state, 'Showing all Rust nodes');
    return true;
  }
  if (action === 'isolate-selection') {
    if (!state.selectedNodeIds.size) return true;
    const keep = new Set();
    for (const nid of state.selectedNodeIds) {
      collectSubtreeIds(state, nid).forEach((id) => keep.add(id));
    }
    state.hiddenNodeIds.clear();
    for (const n of state.packed?.nodes || []) {
      if (!keep.has(n.id)) state.hiddenNodeIds.add(n.id);
    }
    r.setHiddenNodes(state.hiddenNodeIds);
    renderRustTree(state);
    updateVisibilityChips(state);
    setStatus(state, 'Isolated selection');
    return true;
  }
  if (action === 'see-through') {
    state.seeThrough = !state.seeThrough;
    r.setSeeThrough(state.seeThrough);
    shell.querySelector('[data-action="see-through"]')?.classList.toggle('is-active', state.seeThrough);
    setStatus(state, state.seeThrough ? 'See-through active' : 'See-through off');
    return true;
  }
  if (action === 'export-snapshot') {
    const dataUrl = r.captureSnapshotDataUrl();
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${(state.sourceName || 'rust-cad').replace(/\.[^.]+$/, '')}-snapshot.png`;
    a.click();
    setStatus(state, 'Exported viewport snapshot');
    return true;
  }
  if (action === 'tree-fold-all' || action === 'tree-unfold-all') {
    state.foldedNodes.clear();
    if (action === 'tree-fold-all') {
      for (const [pid, kids] of state.childrenByParent.entries()) {
        if (kids.length > 0 && pid !== null) state.foldedNodes.add(pid);
      }
    }
    renderRustTree(state);
    return true;
  }
  if (action === 'multi-select-all') {
    for (const n of state.packed?.nodes || []) state.selectedNodeIds.add(n.id);
    applySelectionToScene(state, null);
    return true;
  }
  if (action === 'multi-select-clear') {
    state.selectedNodeIds.clear();
    applySelectionToScene(state, null);
    return true;
  }
  if (action === 'multi-select-fit') {
    r.fitSelection();
    return true;
  }
  if (action === 'multi-select-hide') {
    return handleRustAction(state, 'hide-selection', event);
  }
  if (action === 'multi-select-show') {
    return handleRustAction(state, 'unhide-selection', event);
  }
  if (action === 'show-diagnostics' || action === 'right-diagnostics') {
    activateRightTab(state, 'diagnostics');
    return true;
  }
  if (action === 'right-properties') {
    activateRightTab(state, 'properties');
    return true;
  }

  return false;
}

function ensureWorker(state) {
  if (!state.worker) {
    state.worker = new Worker(new URL('./cadEngineWorker.js', import.meta.url), {
      type: 'module',
    });
  }
  return state.worker;
}

function runWorkerRequest(state, payload, transfer = []) {
  const worker = ensureWorker(state);
  const requestId = ++state.reqSeq;
  return new Promise((resolve, reject) => {
    const onMessage = (e) => {
      const data = e.data || {};
      if (data.requestId !== requestId) return;
      cleanup();
      if (data.type === 'error') reject(new Error(data.message || 'WASM engine error'));
      else resolve(data);
    };
    const onError = (e) => {
      cleanup();
      reject(new Error(e.message || 'CAD engine worker failed'));
    };
    const cancel = () => { cleanup(); reject(new Error('CAD request cancelled')); };
    state.pendingRequests.add(cancel);
    const cleanup = () => {
      state.pendingRequests.delete(cancel);
      worker.removeEventListener('message', onMessage);
      worker.removeEventListener('error', onError);
    };
    worker.addEventListener('message', onMessage);
    worker.addEventListener('error', onError);
    try { worker.postMessage({ ...payload, requestId }, transfer); } catch (err) { cleanup(); reject(err); }
  });
}

function terminateWorker(state) {
  for (const cancel of [...state.pendingRequests]) cancel();
  state.worker?.terminate();
  state.worker = null;
}

async function openRustFiles(state, files) {
  const generation = ++state.loadGeneration;
  ++state.propertyGeneration;
  terminateWorker(state);
  state.loading = true;
  const primaries = files.filter((f) => RUST_PRIMARY_EXTS.test(f.name));
  const primary = primaries[0];
  const current = () => generation === state.loadGeneration && state.shell.isConnected;
  try {
    if (primaries.length !== 1) throw new Error('Select one GLB, glTF, FBX or RVM model with its companion files.');
    const companions = files.filter((f) => f !== primary);
    if (companions.some((f) => !COMPANION_EXTS.test(f.name))) throw new Error('Unsupported companion file.');
    setProgress(state, 20, `Rust WASM: decoding ${primary.name}...`);
    const [primaryBuffer, companionBuffers] = await Promise.all([
      primary.arrayBuffer(),
      Promise.all(companions.map(async (f) => ({ name: f.name, buffer: await f.arrayBuffer() }))),
    ]);
    if (!current()) return;
    const result = await runWorkerRequest(state, {
      type: 'load', primaryName: primary.name, primaryBuffer, companions: companionBuffers,
      options: { tessellation_tolerance: 0.005, recenter_to_origin: true, include_obstructions: true, include_insulation: true },
    }, [primaryBuffer, ...companionBuffers.map((c) => c.buffer)]);
    if (!current()) return;
    activateRustMode(state, primary.name, result);
  } catch (err) {
    if (!current()) return;
    // Never present a failed import (or stale Stage data) as the requested model.
    deactivateRustMode(state);
    setStatus(state, `Rust CAD error: ${err?.message || err}`);
  } finally {
    if (current()) {
      state.loading = false;
      setProgress(state, 0, '');
    }
  }
}

function setRustControls(state, active) {
  if (active) {
    for (const control of state.shell.querySelectorAll('button[data-action],select,input[data-action]')) {
      const action = control.dataset.action;
      if (allowedAction(action) || control === state.rustInput) continue;
      if (!state.disabledControls.has(control)) state.disabledControls.set(control, control.disabled);
      control.disabled = true;
    }
    const tagged = state.shell.querySelector('[data-component-filter="tagged"]');
    if (tagged && !state.disabledControls.has(tagged)) {
      state.disabledControls.set(tagged, tagged.disabled); tagged.disabled = true;
    }
    for (const el of state.shell.querySelectorAll('.json-viewer-hidden-list,.json-viewer-color-legend,.json-viewer-enrichment-panel,.json-viewer-measure-readout,.json-viewer-bottom-drawer,.json-viewer-status-chip')) {
      if (el.matches('.json-viewer-status-chip') && !/^(clip:|tags:)/.test(el.textContent)) continue;
      if (!state.hiddenStageElements.has(el)) state.hiddenStageElements.set(el, el.hidden);
      el.hidden = true;
    }
  } else {
    for (const [control, disabled] of state.disabledControls) control.disabled = disabled;
    state.disabledControls.clear();
    for (const [el, hidden] of state.hiddenStageElements) el.hidden = hidden;
    state.hiddenStageElements.clear();
  }
}

function activateRustMode(state, sourceName, packed) {
  state.rustActive = true;
  state.shell.dataset.rustCadActive = 'true';
  state.sourceName = sourceName;
  state.packed = packed;
  state.selectedNodeIds.clear();
  state.hiddenNodeIds.clear();
  state.seeThrough = false;
  state.foldedNodes.clear();
  state.activeTool = 'select';
  state.filterMode = 'all';
  state.projectionMode = 'perspective';
  state.explodeAxis = 'radial';
  if (state.explodeSlider) state.explodeSlider.value = '0';
  if (state.treeFilterInput) state.treeFilterInput.value = '';
  state.shell.querySelectorAll('[data-component-filter]').forEach(b => b.classList.toggle('is-active', b.dataset.componentFilter === 'all'));
  state.explodeAxisGroup?.querySelectorAll('button').forEach(b => b.classList.toggle('is-active', b.dataset.explodeAxis === 'radial'));
  state.shell.querySelector('[data-action="see-through"]')?.classList.remove('is-active');
  state.shell.querySelector('[data-action="toggle-ortho"]')?.classList.remove('is-active');
  setRustControls(state, true);
  activateRightTab(state, 'properties');

  buildNodeIndex(state, packed.nodes || []);
  for (const [pid, kids] of state.childrenByParent.entries()) {
    if (pid !== null && kids.length > 0 && state.packed.nodes.length > 60) {
      state.foldedNodes.add(pid);
    }
  }

  if (!state.renderer) {
    state.renderer = new RustThreeRenderer(state.canvasHost, {
      onCameraUpdate: (cam) => syncHud(state, cam),
      onHover: (pt) => updateHoverChip(state, pt),
      onSelect: (nid, additive) => {
        if (nid === null) {
          if (!additive) {
            state.selectedNodeIds.clear();
            applySelectionToScene(state, null);
          }
          return;
        }
        selectNode(state, nid, additive, false);
      },
    });
  }

  if (state.stageHierarchyList && !state.rustHierarchyList) {
    const rustList = document.createElement('div');
    rustList.className = 'json-viewer-hierarchy-list';
    rustList.setAttribute('role', 'tree');
    rustList.setAttribute('aria-label', 'Rust CAD hierarchy');
    rustList.dataset.rustHierarchyList = 'true';
    rustList.tabIndex = -1;
    state.stageHierarchyList.insertAdjacentElement('afterend', rustList);
    wireRustTreeEvents(state, rustList);
    state.rustHierarchyList = rustList;
  }

  if (state.stageHierarchyList) {
    state.stageHierarchyList.classList.remove('json-viewer-hierarchy-list');
    state.stageHierarchyList.hidden = true;
  }
  if (state.rustHierarchyList) {
    state.rustHierarchyList.classList.add('json-viewer-hierarchy-list');
    state.rustHierarchyList.hidden = false;
  }

  state.canvasHost.classList.add('has-model');
  if (state.canvasMessage) {
    state.canvasMessage.textContent = '';
    state.canvasMessage.hidden = true;
  }
  state.renderer.setProjection(state.projectionMode);
  state.renderer.setToolMode(state.activeTool);
  state.renderer.loadPackedScene(packed);
  updateToolButtons(state);

  renderRustTree(state);
  renderRustSummaryAndDiagnostics(state);
  renderRustProperties(state, null, []);
  updateStatusChips(state);
  setProgress(state, 0, '');

  const s = packed.stats || {};
  setStatus(
    state,
    `Rust [${s.source_format || 'cad'}]: ${s.node_count || 0} nodes, ${s.instanced_triangles || 0} tris`
  );
  state.rustButton?.classList.add('is-primary');
}

function deactivateRustMode(state, restore = true) {
  const wasActive = state.rustActive;
  ++state.loadGeneration;
  ++state.propertyGeneration;
  state.loading = false;
  terminateWorker(state);
  setProgress(state, 0, '');
  if (!wasActive) return;
  state.rustActive = false;
  delete state.shell.dataset.rustCadActive;
  state.packed = null;
  state.selectedNodeIds.clear();
  state.hiddenNodeIds.clear();
  state.rustButton?.classList.remove('is-primary');
  if (state.rustHierarchyList) {
    state.rustHierarchyList.classList.remove('json-viewer-hierarchy-list');
    state.rustHierarchyList.hidden = true;
    state.rustHierarchyList.replaceChildren();
  }
  if (state.stageHierarchyList) {
    state.stageHierarchyList.classList.add('json-viewer-hierarchy-list');
    state.stageHierarchyList.hidden = false;
  }
  state.renderer?.dispose();
  state.renderer = null;
  setRustControls(state, false);
  if (restore && state.shell.isConnected) state.shell.dispatchEvent(new Event('rust-cad-mode-ended'));
}

function buildNodeIndex(state, nodes) {
  state.nodeById.clear();
  state.childrenByParent.clear();
  for (const n of nodes) {
    state.nodeById.set(n.id, n);
    const p = n.parent ?? null;
    if (!state.childrenByParent.has(p)) state.childrenByParent.set(p, []);
    state.childrenByParent.get(p).push(n);
  }
}

function collectSubtreeIds(state, rootId) {
  const out = [];
  const visited = new Set();
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop();
    if (visited.has(id)) continue;
    visited.add(id);
    out.push(id);
    for (const child of state.childrenByParent.get(id) || []) {
      stack.push(child.id);
    }
  }
  return out;
}

function toggleNodeSubtreeVisibility(state, nid) {
  const ids = collectSubtreeIds(state, nid);
  const currentlyHidden = state.hiddenNodeIds.has(nid);
  for (const id of ids) {
    if (currentlyHidden) state.hiddenNodeIds.delete(id);
    else state.hiddenNodeIds.add(id);
  }
  state.renderer?.setHiddenNodes(state.hiddenNodeIds);
  renderRustTree(state);
  updateVisibilityChips(state);
}

function selectNode(state, nid, additive, fit) {
  if (!additive) {
    state.selectedNodeIds.clear();
  }
  if (additive && state.selectedNodeIds.has(nid)) {
    state.selectedNodeIds.delete(nid);
  } else {
    state.selectedNodeIds.add(nid);
  }
  applySelectionToScene(state, nid, fit);
}

async function applySelectionToScene(state, focusId, fit = false) {
  const generation = ++state.propertyGeneration;
  const selected = new Set();
  for (const id of state.selectedNodeIds) for (const child of collectSubtreeIds(state, id)) selected.add(child);
  state.renderer?.setSelection(selected);
  if (fit && focusId !== null) state.renderer?.fitSelection();
  renderRustTree(state);
  updateStatusChips(state);

  const primaryId =
    focusId !== null && state.selectedNodeIds.has(focusId)
      ? focusId
      : [...state.selectedNodeIds][0] ?? null;
  if (primaryId === null) {
    renderRustProperties(state, null, []);
    return;
  }

  const node = state.nodeById.get(primaryId) || null;
  if (state.loading) { renderRustProperties(state, node, []); return; }
  try {
    const res = await runWorkerRequest(state, {
      type: 'get-properties',
      nodeId: primaryId,
    });
    if (!state.rustActive || generation !== state.propertyGeneration) return;
    renderRustProperties(state, node, res.properties || []);
  } catch {
    if (state.rustActive && generation === state.propertyGeneration) renderRustProperties(state, node, []);
  }
}

function renderRustTree(state) {
  const container = state.rustHierarchyList || state.stageHierarchyList;
  if (!container || !state.packed) return;
  container.replaceChildren();

  const query = (state.treeFilterInput?.value || '').trim().toLowerCase();
  const nodes = state.packed.nodes || [];
  const rows = [];

  if (query || state.filterMode !== 'all') {
    for (const n of nodes) {
      const hidden = state.hiddenNodeIds.has(n.id);
      const selected = state.selectedNodeIds.has(n.id);
      if (state.filterMode === 'hidden' && !hidden) continue;
      if (state.filterMode === 'selected' && !selected) continue;
      if (state.filterMode === 'components' && !n.has_mesh) continue;
      if (query && !n.name.toLowerCase().includes(query)) continue;
      rows.push({ node: n, depth: 0, hasKids: false });
    }
  } else {
    const stack = [...(state.childrenByParent.get(null) || [])].reverse().map(node => ({ node, depth: 0 }));
    while (stack.length) {
      const { node, depth } = stack.pop();
      const kids = state.childrenByParent.get(node.id) || [];
      rows.push({ node, depth, hasKids: kids.length > 0 });
      if (!state.foldedNodes.has(node.id)) {
        for (let i = kids.length - 1; i >= 0; i--) stack.push({ node: kids[i], depth: depth + 1 });
      }
    }
  }

  const limit = 2000;
  const slice = rows.slice(0, limit);
  const frag = document.createDocumentFragment();

  for (const { node, depth, hasKids } of slice) {
    const hidden = state.hiddenNodeIds.has(node.id);
    const selected = state.selectedNodeIds.has(node.id);
    const folded = state.foldedNodes.has(node.id);

    const item = document.createElement('div');
    item.className = `json-viewer-tree-item${hidden ? ' is-hidden-row' : ''}`;
    item.style.setProperty('--json-tree-depth', String(depth));

    const fold = document.createElement(hasKids ? 'button' : 'span');
    fold.className = 'json-viewer-tree-fold';
    if (hasKids) {
      fold.type = 'button';
      fold.tabIndex = -1;
      fold.dataset.rustFold = String(node.id);
    }

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'json-viewer-tree-checkbox';
    cb.checked = selected;
    cb.dataset.rustCheck = String(node.id);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `json-viewer-tree-row${selected ? ' is-selected' : ''}`;
    btn.dataset.rustNodeId = String(node.id);
    btn.title = node.name;
    if (hasKids) btn.setAttribute('aria-expanded', String(!folded));

    const nameSpan = document.createElement('span');
    nameSpan.className = 'json-viewer-tree-name';
    nameSpan.textContent = node.name;
    const badge = document.createElement('span');
    badge.className = 'json-viewer-tree-badge';
    badge.textContent = node.has_mesh ? 'mesh' : 'group';
    btn.append(nameSpan, badge);

    const actions = document.createElement('span');
    actions.className = 'json-viewer-tree-actions';
    const vis = document.createElement('button');
    vis.type = 'button';
    vis.className = 'json-viewer-tree-action json-viewer-tree-visibility';
    vis.dataset.rustVis = String(node.id);
    vis.title = hidden ? 'Show' : 'Hide';
    vis.setAttribute('aria-pressed', hidden ? 'true' : 'false');
    actions.appendChild(vis);

    item.append(fold, cb, btn, actions);
    frag.appendChild(item);
  }

  if (rows.length > limit) {
    const note = document.createElement('div');
    note.className = 'json-viewer-empty-state';
    note.textContent = `Showing first ${limit} of ${rows.length} nodes (use search to filter)`;
    frag.appendChild(note);
  }

  container.appendChild(frag);
}

function renderRustProperties(state, node, props) {
  const target = state.propertiesPanel;
  if (!target || !state.packed) return;
  target.replaceChildren();

  const title = document.createElement('h2');
  title.className = 'json-viewer-panel-title';
  title.textContent = 'Properties (Rust CAD)';
  target.appendChild(title);

  const stats = state.packed.stats || {};
  const origin = state.packed.worldOrigin || [0, 0, 0];

  if (!node) {
    target.appendChild(
      makePropertySection('Model', [
        ['source', state.sourceName],
        ['format', stats.source_format || '—'],
        ['nodes', stats.node_count ?? 0],
        ['meshes', stats.mesh_count ?? 0],
        ['materials', stats.material_count ?? 0],
        ['instances', stats.instance_count ?? 0],
        ['unique_triangles', stats.unique_triangles ?? 0],
        ['instanced_triangles', stats.instanced_triangles ?? 0],
        [
          'world_origin (m)',
          `${Number(origin[0]).toFixed(3)}, ${Number(origin[1]).toFixed(3)}, ${Number(origin[2]).toFixed(3)}`,
        ],
      ])
    );
    return;
  }

  const identityRows = [
    ['id', node.id],
    ['name', node.name],
    ['parent', node.parent ?? 'root'],
    ['has_mesh', node.has_mesh],
    ['property_count', node.property_count],
  ];
  const bounds = state.renderer?.nodeBounds(node.id);
  if (bounds) {
    const size = bounds.getSize(new THREE.Vector3());
    identityRows.push([
      'size (m)',
      `${size.x.toFixed(3)}, ${size.y.toFixed(3)}, ${size.z.toFixed(3)}`,
    ]);
  }
  target.appendChild(makePropertySection('Node Identity', identityRows));

  if (props.length) {
    const propRows = props.map((entry) => [
      entry.key,
      Array.isArray(entry.value) ? entry.value.join(', ') : String(entry.value),
    ]);
    target.appendChild(makePropertySection('CAD Attributes', propRows));
  }
}

function renderRustSummaryAndDiagnostics(state) {
  const s = state.packed?.stats || {};
  const origin = state.packed?.worldOrigin || [0, 0, 0];
  const formats = state.packed?.formats || ['glb', 'rvm', 'fbx'];

  if (state.summaryPanel) {
    state.summaryPanel.replaceChildren();
    const title = document.createElement('h2');
    title.className = 'json-viewer-panel-title';
    title.textContent = 'Rust CAD Engine Summary';
    const dl = document.createElement('dl');
    dl.className = 'json-viewer-summary-grid';
    for (const [k, v] of [
      ['fileName', state.sourceName],
      ['format', s.source_format || '—'],
      ['supportedFormats', formats.join(', ')],
      ['nodes', s.node_count ?? 0],
      ['uniqueMeshes', s.mesh_count ?? 0],
      ['gpuChunks', state.packed?.chunks?.length ?? 0],
      ['instances', s.instance_count ?? 0],
      ['uniqueTriangles', s.unique_triangles ?? 0],
      ['instancedTriangles', s.instanced_triangles ?? 0],
      ['materials', s.material_count ?? 0],
      ['properties', s.property_count ?? 0],
      ['worldOrigin (f64 m)', `${origin[0].toFixed(3)}, ${origin[1].toFixed(3)}, ${origin[2].toFixed(3)}`],
    ]) {
      const dt = document.createElement('dt');
      dt.textContent = k;
      const dd = document.createElement('dd');
      dd.textContent = String(v);
      dl.append(dt, dd);
    }
    state.summaryPanel.append(title, dl);
  }

  if (state.coveragePanel) {
    state.coveragePanel.replaceChildren();
    const title = document.createElement('h2');
    title.className = 'json-viewer-panel-title';
    title.textContent = 'WASM Pipeline Modules';
    const ul = document.createElement('ul');
    ul.className = 'json-viewer-diagnostics-list';
    for (const line of [
      `Engine formats active: ${formats.join(', ')}`,
      `Recentering: f64 world origin [${Array.from(origin, (v) => Number(v).toFixed(2)).join(', ')}] m`,
      `GPU chunks transferred from worker: ${state.packed?.chunks?.length ?? 0}`,
    ]) {
      const li = document.createElement('li');
      li.className = 'is-info';
      li.textContent = line;
      ul.appendChild(li);
    }
    state.coveragePanel.append(title, ul);
  }

  if (state.diagnosticsPanel) {
    state.diagnosticsPanel.replaceChildren();
    const title = document.createElement('h2');
    title.className = 'json-viewer-panel-title';
    title.textContent = 'Rust Engine Diagnostics';
    const msg = document.createElement('div');
    msg.className = 'json-viewer-empty-state';
    msg.textContent = `Loaded ${state.sourceName} via WASM (${s.source_format || 'cad'}) Geometry-only preview; not a Stage/UXML model. Textures, animation and unsupported format features are not certified.`;
    state.diagnosticsPanel.append(title, msg);
  }
}

function makePropertySection(headingText, rows) {
  const sec = document.createElement('section');
  sec.className = 'json-viewer-property-section';
  const h = document.createElement('h3');
  h.textContent = headingText;
  const table = document.createElement('table');
  table.className = 'json-viewer-property-table';
  const body = document.createElement('tbody');
  for (const [k, v] of rows) {
    const tr = document.createElement('tr');
    const th = document.createElement('th');
    th.scope = 'row';
    th.textContent = String(k);
    const td = document.createElement('td');
    td.textContent = String(v ?? '—');
    tr.append(th, td);
    body.appendChild(tr);
  }
  table.appendChild(body);
  sec.append(h, table);
  return sec;
}

function activateRightTab(state, name) {
  const tabs = state.shell.querySelectorAll('.json-viewer-right-tab');
  const panels = [
    ['properties', state.propertiesPanel],
    ['engdata', state.shell.querySelector('.json-viewer-engdata-panel')],
    ['review', state.shell.querySelector('.json-viewer-review-panel')],
    ['clip', state.shell.querySelector('.json-viewer-clip-panel')],
    ['diagnostics', state.diagnosticsPanel],
  ];
  tabs.forEach((t) => t.classList.toggle('is-active', t.dataset.panel === name));
  for (const [id, panel] of panels) {
    if (panel) panel.hidden = id !== name;
  }
}

function syncHud(state, camera) {
  if (state.axisCanvas && camera) {
    const ctx = state.axisCanvas.getContext('2d');
    const cx = 28;
    const cy = 28;
    const r = 20;
    ctx.clearRect(0, 0, 56, 56);
    ctx.strokeStyle = 'rgba(148,163,184,0.3)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx, cy - r);
    ctx.lineTo(cx, cy + r);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - r, cy);
    ctx.lineTo(cx + r, cy);
    ctx.stroke();

    const inv = camera.quaternion.clone().invert();
    const projected = AXIS_DEFS.map(({ dir, label, color, negColor }) => {
      const v = dir.clone().applyQuaternion(inv);
      return { x: v.x * r + cx, y: -v.y * r + cy, z: v.z, label, color, negColor };
    });
    const all = [
      ...projected.map((a) => ({ ...a, pos: false, dx: cx - (a.x - cx), dy: cy - (a.y - cy) })),
      ...projected.map((a) => ({ ...a, pos: true, dx: a.x, dy: a.y })),
    ].sort((a, b) => (a.pos ? a.z : -a.z) - (b.pos ? b.z : -b.z));

    for (const ax of all) {
      const col = ax.pos ? ax.color : ax.negColor;
      ctx.strokeStyle = col;
      ctx.lineWidth = ax.pos ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(ax.dx, ax.dy);
      ctx.stroke();
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(ax.dx, ax.dy, ax.pos ? 5 : 3, 0, Math.PI * 2);
      ctx.fill();
      if (ax.pos) {
        ctx.fillStyle = '#f0f8ff';
        ctx.font = 'bold 9px ui-monospace,Consolas,monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(ax.label, ax.dx + (ax.dx - cx) * 0.28, ax.dy + (ax.dy - cy) * 0.28);
      }
    }
  }

  const viewName = state.renderer?.activeViewName() || '';
  for (const btn of state.canvasHost.querySelectorAll('.json-viewer-viewcube-btn[data-action^="view-"]')) {
    btn.classList.toggle('is-active', btn.dataset.action === `view-${viewName}`);
  }
}

function updateToolButtons(state) {
  for (const tool of ['select', 'orbit', 'pan']) {
    state.shell
      .querySelector(`[data-action="tool-${tool}"]`)
      ?.classList.toggle('is-active', state.activeTool === tool);
  }
}

function updateStatusChips(state) {
  const chips = [...state.shell.querySelectorAll('.json-viewer-status-strip .json-viewer-status-chip')];
  const findChip = (prefix) => chips.find((c) => c.textContent.startsWith(prefix));
  const selChip = findChip('selected:');
  if (selChip) {
    selChip.textContent =
      state.selectedNodeIds.size > 1
        ? `selected: ${state.selectedNodeIds.size}`
        : state.selectedNodeIds.size === 1
        ? `selected: node ${[...state.selectedNodeIds][0]}`
        : 'selected: none';
  }
  updateVisibilityChips(state);
  const unitsChip = findChip('units:');
  if (unitsChip) unitsChip.textContent = 'units: m';
}

function updateVisibilityChips(state) {
  const chips = [...state.shell.querySelectorAll('.json-viewer-status-strip .json-viewer-status-chip')];
  const findChip = (prefix) => chips.find((c) => c.textContent.startsWith(prefix));
  const counts = state.renderer?.visibilityCounts() || { total: 0, visible: 0, hidden: 0 };
  const objChip = findChip('objects:');
  if (objChip) objChip.textContent = `objects: ${counts.total}`;
  const visChip = findChip('visible:');
  if (visChip) visChip.textContent = `visible: ${counts.visible}/${counts.total}`;
  const hidChip = findChip('hidden:');
  if (hidChip) hidChip.textContent = `hidden: ${counts.hidden}`;
}

function updateHoverChip(state, pt) {
  const chips = [...state.shell.querySelectorAll('.json-viewer-status-strip .json-viewer-status-chip')];
  const xyzChip = chips.find((c) => c.textContent.startsWith('XYZ:'));
  if (!xyzChip) return;
  const origin = state.packed?.worldOrigin || [0, 0, 0];
  xyzChip.textContent = pt
    ? `XYZ: ${(pt.x + origin[0]).toFixed(2)}, ${(pt.y + origin[1]).toFixed(2)}, ${(pt.z + origin[2]).toFixed(2)}`
    : 'XYZ: —';
}

function setStatus(state, text) {
  if (state.statusText) state.statusText.textContent = text;
}

function setProgress(state, percent, label) {
  if (state.progressBar) {
    if (percent > 0 && percent < 100) {
      state.progressBar.style.display = '';
      state.progressBar.value = percent;
    } else {
      state.progressBar.style.display = 'none';
    }
  }
  if (label) setStatus(state, label);
}
