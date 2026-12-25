import { createStageClipState } from '../render/StagePreviewClipTools.js';
import { captureStagePreviewImage, showStagePreviewCameraView, stagePreviewCameraView } from '../render/StagePreviewSavedView.js';
import { setStagePreviewExplode, setStagePreviewProjection } from '../render/StageThreePreviewRenderer.js';
import { refFromKey, stageRefKey } from '../render/StagePreviewVisibilityTools.js';
import { keep, readKept } from '../files/FormerName.js';
import { fitReviewToModel } from '../review/ReviewFile.js';
import { mergeReviewItems } from '../review/ReviewItems.js';
import { labelsForKeys, reviewPartNames } from '../review/ReviewPartNames.js';
import { latestReviewOf, loadStoredReview, storeReview } from '../review/ReviewStore.js';

/**
 * Functionality: takes and shows saved views, and keeps the review of the open model in this browser.
 * Parameters: the shell handles, the tab's state and its api.
 * Outputs: the saved part of a review item; state.reviewItems, filled again when the same file is opened.
 * Fallback: a browser that keeps nothing is named in state.reviewKept.problem. The review can still be saved as a file.
 */

const AUTHOR_KEY = 'reviewAuthor'; // The name under the comments, kept for the next visit where the browser allows it.
export function storedReviewAuthor() { try { return readKept(AUTHOR_KEY) || ''; } catch { return ''; } }
export function storeReviewAuthor(name) { try { keep(AUTHOR_KEY, name); } catch { /* Kept for this visit only. */ } }
export function reviewTags(state) { return state.reviewItems.filter((item) => item.kind === 'tag'); }

// ready: what the browser holds has been read. earlier: a review of another file with the same name.
export function createReviewKept(items, before) { return { items, rev: '', ready: false, problem: '', earlier: null, queue: before?.queue || Promise.resolve() }; }

export function captureReviewView(state) {
  const { previewRenderer: preview, visibility, clip } = state, selected = state.selectedRefs.filter((ref) => ref.type !== 'root').map(stageRefKey);
  const canvas = preview.renderer.domElement;
  const view = { camera: stagePreviewCameraView(preview), aspect: canvas.width / Math.max(canvas.height, 1), projection: state.projectionMode, clip: { ...clip }, hiddenKeys: [...visibility.hiddenKeys], isolateKeys: [...visibility.isolateKeys], ...(visibility.seeThrough ? { seeThrough: true } : {}),
    selectedKeys: selected, colorBy: state.colorBy, explode: explodeOf(preview) };
  return { view, image: captureStagePreviewImage(preview), names: labelsForKeys(state.model, [...view.hiddenKeys, ...view.isolateKeys, ...selected]) };
}

function explodeOf(preview) { return { factor: preview.explodeFactor || 0, axis: preview.explodeAxis || 'radial' }; }

// Each of these steps draws the model, so only what differs is set.
// Returns how many of its parts are not here, because their file is not open.
export function showReviewView(view, handles, state, api) {
  const { labelOf } = reviewPartNames(state.model), [hidden, isolated, selected] = [view.hiddenKeys, view.isolateKeys, view.selectedKeys].map((keys) => keys.filter(labelOf));
  state.visibility = { hiddenKeys: new Set(hidden), isolateKeys: new Set(isolated), seeThrough: Boolean(view.seeThrough && isolated.length) };
  state.clip = { ...createStageClipState(), ...view.clip };
  const explode = explodeOf(state.previewRenderer);
  if (state.projectionMode !== view.projection) showProjection(view.projection, handles, state);
  if (explode.factor !== view.explode.factor || explode.axis !== view.explode.axis) showExplode(view.explode, handles, state.previewRenderer);
  if (state.colorBy !== view.colorBy) api.changeColorBy(view.colorBy);
  api.syncPreviewTools();
  showStagePreviewCameraView(state.previewRenderer, view.camera);
  api.applyPreviewSelection(selected.map(refFromKey));
  return view.hiddenKeys.length + view.isolateKeys.length + view.selectedKeys.length - hidden.length - isolated.length - selected.length;
}

export function showProjection(mode, handles, state) {
  state.projectionMode = mode; setStagePreviewProjection(state.previewRenderer, mode);
  handles.orthoToggleButton.classList.toggle('is-active', mode === 'orthographic');
}

function showExplode({ factor, axis }, handles, preview) {
  for (const button of handles.explodeAxisGroup.children) button.classList.toggle('is-active', button.dataset.explodeAxis === axis);
  handles.explodeSlider.value = factor * 100; preview.explodeAxis = axis; setStagePreviewExplode(preview, factor);
}

export async function restoreReview(state, refresh) {
  const kept = state.reviewKept, { fileHash, model, sourceFileName } = state;
  if (!fileHash || !model) return;
  try {
    await kept.queue; // The same file may be opened again before its last change is stored.
    const stored = await loadStoredReview(fileHash), earlier = stored ? null : await latestReviewOf(sourceFileName, fileHash);
    if (state.reviewKept !== kept) return; // Another file was opened meanwhile.
    const items = stored && fitReviewToModel(stored.items, stored.units, model).items;
    Object.assign(kept, { rev: stored?.rev || '', earlier, ready: true }); // Last, so what cannot be read is never written over.
    if (items) kept.items = addReviewItems(state, items);
  } catch (error) { if (state.reviewKept !== kept) return; kept.problem = error?.message || String(error); }
  refresh();
}

// Called on every redraw of the panels. Lists are never changed in place, so another list means another review.
export function keepReview(state, refresh) {
  const kept = state.reviewKept, items = state.reviewItems;
  if (!kept.ready || kept.items === items) return;
  kept.items = items;
  const record = { hash: state.fileHash, fileName: state.sourceFileName, units: state.model?.source?.units || '', items };
  kept.queue = kept.queue.then(() => storeReview(record, kept.rev)).then((stored) => {
    Object.assign(kept, { rev: stored.rev, problem: '' });
    if (!stored.others || state.reviewKept !== kept) return;
    addReviewItems(state, stored.others); // Another window had saved too. The redraw stores what both have.
    refresh();
  }).catch((error) => { kept.problem = error?.message || String(error); if (state.reviewKept === kept) refresh(); });
}

// Also into the undo steps: undoing something else must not take away what came from outside. Returns the added items.
function addReviewItems(state, added) {
  const lists = new Map(), add = (own) => { if (!lists.has(own)) lists.set(own, own.length ? mergeReviewItems(added, own).items : added); return lists.get(own); };
  for (const step of [...state.history.undo, ...state.history.redo]) step.reviewItems = add(step.reviewItems);
  state.reviewItems = add(state.reviewItems);
  return added;
}
