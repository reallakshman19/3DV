import { fitStagePreviewCamera } from '../render/StagePreviewCameraControls.js';
import { fitStagePreviewToSelection } from '../render/StageThreePreviewRenderer.js';
import { metresPerUnit } from '../render/StageUnits.js';
import { fitReviewToModel, parseReview, serializeReview } from '../review/ReviewFile.js';
import { REVIEW_FILTERS, REVIEW_STATUSES, addReviewComment, changeReviewItem, createReviewItem, filterReviewItems, mergeReviewItems, reviewStatus } from '../review/ReviewItems.js';
import { labelsForKeys } from '../review/ReviewPartNames.js';
import { buildReviewReport } from '../review/ReviewReport.js';
import { stageRefKey } from '../render/StagePreviewVisibilityTools.js';
import { captureReviewView, reviewTags, showReviewView, storeReviewAuthor } from './JsonViewerReviewSession.js';
import { treeItemRef } from './JsonViewerSelection.js';
import { parseJsonViewerTags, serializeJsonViewerTags } from './JsonViewerTagXml.js';

/**
 * Functionality: what the buttons and fields for saved views and tags do.
 * Parameters: shell handles, the tab's state and its api.
 * Outputs: run(action), which is true when the action was one of these, and handlers for clicks, input and forms in the panel.
 * Fallback: a command that needs a model or an item says so in the status line.
 */

const NEEDS_MODEL = new Set(['review-save-view', 'review-import', 'tag-create', 'tag-import']);
const NEEDS_ITEMS = new Set(['review-report', 'review-export', 'tag-export']);

export function createReviewActions(handles, state, api) {
  const say = (text) => { state.statusText = text; api.updateStatus(); return true; };
  const active = () => state.reviewItems.find((item) => item.id === state.reviewActiveId);
  const activate = (id) => { if (state.reviewActiveId !== id) state.reviewComment = ''; state.reviewActiveId = id; };
  const setItems = (items, text) => { api.recordUndo(); state.reviewItems = items; state.statusText = text; api.syncPreviewTools(); api.renderSidePanels(); };
  const change = (item, values, text) => setItems(changeReviewItem(state.reviewItems, item.id, values), text);
  const fileStem = () => (state.sourceFileName || 'model').replace(/\.[^.]+$/, '');
  const focus = (selector) => { const field = handles.reviewPanel.querySelector(selector); field?.focus(); field?.select?.(); };

  const COMMANDS = {
    'review-save-view': saveView,
    'review-prev': () => step(-1),
    'review-next': () => step(1),
    'review-update-view': () => withActive((item) => { const { view, image, names } = captureReviewView(state); change(item, { view, image, names: { ...names, ...refNames(item.ref) } }, `View of item ${item.no} taken again`); }),
    'review-toggle-label': () => withActive((item) => setItems(state.reviewItems.map((other) => (other === item ? { ...item, hidden: !item.hidden } : other)), item.hidden ? 'Label shown' : 'Label hidden')),
    'review-delete': () => withActive((item) => setItems(state.reviewItems.filter((other) => other !== item), `Deleted item ${item.no}. Undo brings it back`)),
    'review-report': saveReport,
    'review-export': exportReview,
    'review-import': () => handles.reviewFileInput.click(),
    'review-earlier': bringEarlier,
    'tag-view': () => { showPanel(); api.renderSidePanels(); },
    'tag-create': () => startTag(),
    'tag-cancel-draft': () => { state.tagDraft = null; api.syncPreviewTools(); api.renderSidePanels(); },
    'tag-hide-all': () => hideLabels(true),
    'tag-show-all': () => hideLabels(false),
    'tag-import': () => handles.tagFileInput.click(),
    'tag-export': exportTags,
  };
  function run(action) {
    if (!COMMANDS[action]) return false;
    if (NEEDS_MODEL.has(action) && !state.previewRenderer) return say('Review: open a model first');
    if (NEEDS_ITEMS.has(action) && !state.reviewItems.length) return say('Review: nothing saved yet');
    COMMANDS[action]();
    return true;
  }
  function withActive(command) { const item = active(); if (item) command(item); else say('Review: choose an item in the list first'); }
  function showPanel() { api.setPanel('review'); handles.shell.classList.remove('is-right-collapsed'); }
  function refNames(ref) { return ref ? labelsForKeys(state.model, [stageRefKey(ref)]) : {}; }

  function saveView() {
    const item = createReviewItem(state.reviewItems, { kind: 'view', by: state.reviewAuthor, ...captureReviewView(state) });
    item.text = item.view.selectedKeys.length === 1 ? item.names[item.view.selectedKeys[0]] || `View ${item.no}` : `View ${item.no}`;
    activate(item.id); state.reviewFilter = 'all'; showPanel();
    setItems([...state.reviewItems, item], `Saved view ${item.no}`);
    focus('[data-review-title]');
  }
  function go(item) {
    activate(item.id); showPanel(); api.recordUndo();
    if (item.view) showReviewView(item.view, handles, state, api);
    else if (item.ref) { api.applyPreviewSelection([item.ref], item.ref); fitStagePreviewToSelection(state.previewRenderer, state.model, item.ref); }
    else if (item.anchor) fitStagePreviewCamera(state.previewRenderer, [boxAround(item.anchor)]);
    say(`Item ${item.no}: ${item.text}`);
    if (!item.view) api.renderSidePanels();
    handles.reviewPanel.querySelector('.json-viewer-review-item.is-active')?.scrollIntoView({ block: 'nearest' });
  }
  function step(way) {
    const items = filterReviewItems(state.reviewItems, state.reviewFilter), from = active()?.no ?? (way > 0 ? 0 : Infinity);
    const next = way > 0 ? items.find((item) => item.no > from) : items.findLast((item) => item.no < from);
    if (next) go(next); else say(items.length ? `Review: that was the ${way > 0 ? 'last' : 'first'} item` : 'Review: no items to show');
  }
  // One metre to each side, for a tag that has neither a view nor a part.
  function boxAround({ x, y, z }) { const reach = 1 / (metresPerUnit(state.model?.source?.units) || 0.001); return [x - reach, y - reach, z - reach, x + reach, y + reach, z + reach]; }

  // ref is set when a tree row starts the tag; otherwise the tag is about the part under the first click.
  function startTag(ref = null) {
    state.tagCapture = state.tagCapture.active && !ref ? { active: false, anchor: null } : { active: true, anchor: null, ref };
    state.tagDraft = null; showPanel(); state.statusText = state.tagCapture.active ? 'Tag: click the point it is about' : 'Tag cancelled';
    api.syncPreviewTools(); api.renderSidePanels();
  }
  function canvasClick(hit) {
    if (!state.tagCapture.active) return;
    const { anchor, ref } = state.tagCapture;
    if (!anchor && !hit.point) { say('Tag: click directly on the model'); return; }
    if (!anchor) { state.tagCapture = { active: true, anchor: hit.point, ref: ref || (hit.ref && treeItemRef(state.model, hit.ref)) }; state.statusText = 'Tag: click where the label shall stand'; api.renderSidePanels(); return; }
    const labelPoint = hit.point || hit.pointAtDepthOf(anchor); if (!labelPoint) return;
    state.tagDraft = { anchor, labelPoint, ref }; state.tagCapture = { active: false, anchor: null }; state.statusText = 'Tag: write its text';
    api.syncPreviewTools(); api.renderSidePanels(); focus('[data-tag-draft-text]');
  }
  function saveTag() {
    const { anchor, labelPoint, ref, severity = 'info' } = state.tagDraft, refName = Object.values(refNames(ref))[0] || '';
    const item = createReviewItem(state.reviewItems, { kind: 'tag', by: state.reviewAuthor, text: state.tagDraft.text?.trim() || refName || 'Tag', severity, ref, refName, anchor, labelPoint });
    api.recordUndo(); state.tagDraft = null; activate(item.id); state.reviewFilter = 'all';
    state.reviewItems = [...state.reviewItems, item]; api.syncPreviewTools(); // The label is drawn first, so the picture shows it.
    const { view, image, names } = captureReviewView(state);
    state.reviewItems = state.reviewItems.map((other) => (other === item ? { ...item, view, image, names: { ...names, ...refNames(ref) } } : other));
    state.statusText = `Saved tag ${item.no}`; api.renderSidePanels();
  }
  function hideLabels(hidden) { setItems(state.reviewItems.map((item) => (item.kind === 'tag' && item.hidden !== hidden ? { ...item, hidden } : item)), hidden ? 'Tag labels hidden' : 'Tag labels shown'); }

  function addItems(incoming, units, from) {
    const { items: fitted, missing } = fitReviewToModel(incoming, units, state.model), { items, added, updated } = mergeReviewItems(state.reviewItems, fitted);
    showPanel(); setItems(items, `${from}: ${added} added, ${updated} updated${missing ? `. ${missing} part${missing === 1 ? '' : 's'} not in this model` : ''}`);
  }
  async function importReview(file) {
    if (!state.previewRenderer) return say(`${file.name} is a review: open its model first, then this file`);
    let review; try { review = parseReview(await file.text()); } catch (error) { return say(`Review not opened: ${file.name}, ${error.message}`); }
    const other = review.source.hash && state.fileHash && review.source.hash !== state.fileHash;
    return addItems(review.items, review.source.units, `Review from ${file.name}${other ? `, made on another file (${review.source.fileName})` : ''}`);
  }
  function bringEarlier() { const { earlier } = state.reviewKept; state.reviewKept.earlier = null; addItems(earlier.items, earlier.units, 'Earlier review'); }
  function exportReview() {
    api.downloadBlob(`${fileStem()}.review.json`, serializeReview(state.reviewItems, { fileName: state.sourceFileName, hash: state.fileHash, units: state.model?.source?.units || '' }), 'application/json');
    say(`Saved a review file with ${state.reviewItems.length} items`);
  }
  function saveReport() {
    const items = filterReviewItems(state.reviewItems, state.reviewFilter), note = state.reviewFilter === 'all' ? '' : `Only these are shown: ${REVIEW_FILTERS[state.reviewFilter]}.`;
    api.downloadBlob(`${fileStem()}-review.html`, buildReviewReport(items, { fileName: state.sourceFileName, units: state.model?.source?.units, by: state.reviewAuthor, note }), 'text/html');
    say(`Saved a report with ${items.length} items`);
  }

  function exportTags() {
    const tags = reviewTags(state), views = state.reviewItems.length - tags.length;
    api.downloadBlob('json-viewer-tags.xml', serializeJsonViewerTags(tags, state.sourceFileName, state.model?.source?.units), 'application/xml');
    say(`Exported ${tags.length} tags${views ? `. ${views} saved views without a tag are only in the review file` : ''}`);
  }
  async function importTags(file) {
    let tags; try { tags = parseJsonViewerTags(await file.text(), state.model?.source?.units); } catch { return say(`Tag import failed: ${file.name} is not a readable tag XML file`); }
    const unplaced = tags.filter((tag) => !tag.hasPosition).length;
    const items = [...state.reviewItems]; let added = 0, changed = 0;
    for (const { hasPosition, status, ...tag } of tags) {
      let index = items.findIndex((item) => item.id === tag.id);
      if (index < 0) { index = items.push(createReviewItem(items, { ...tag, kind: 'tag', names: refNames(tag.ref), refName: Object.values(refNames(tag.ref))[0] || '' })) - 1; added += 1; }
      if (!Object.hasOwn(REVIEW_STATUSES, status) || status === reviewStatus(items[index])) continue;
      if (index < state.reviewItems.length) changed += 1;
      [items[index]] = addReviewComment([items[index]], tag.id, { status, by: tag.by });
    }
    showPanel(); setItems(items, `Tags from ${file.name}: ${added} added, ${changed} with another status${unplaced ? `, ${unplaced} without a 3D position placed at the origin` : ''}`);
  }

  // Clicks, input and forms inside the panel. Each is true when it was for the review.
  function click(target) {
    if (target.closest('[data-review-tag-tools]')) { state.reviewTagTools = !state.reviewTagTools; return true; }
    const item = target.closest('[data-review-go]') && state.reviewItems.find(({ id }) => id === target.closest('[data-review-item]').dataset.reviewItem);
    if (item) go(item);
    return Boolean(item);
  }
  function input(event) {
    const { target } = event, field = target.dataset || {}, done = event.type === 'change', item = active();
    if ('tagDraftText' in field || 'tagDraftSeverity' in field) { if (state.tagDraft) state.tagDraft['tagDraftText' in field ? 'text' : 'severity'] = target.value; return true; }
    if ('reviewComment' in field) { state.reviewComment = target.value; return true; }
    if ('reviewAuthor' in field) { storeReviewAuthor(state.reviewAuthor = target.value.trim()); return true; }
    if ('reviewFilter' in field) { if (done) { state.reviewFilter = target.value; api.renderSidePanels(); } return true; }
    if ('reviewStatus' in field) { if (done && item) setItems(addReviewComment(state.reviewItems, item.id, { status: target.value, by: state.reviewAuthor }), `Item ${item.no}: ${REVIEW_STATUSES[target.value]}`); return true; }
    if ('reviewSeverity' in field) { if (done && item) change(item, { severity: target.value }, `Item ${item.no}: severity changed`); return true; }
    if ('reviewTitle' in field) { if (done && item && target.value.trim() && target.value.trim() !== item.text) change(item, { text: target.value.trim() }, `Item ${item.no} renamed`); return true; }
    return false;
  }
  function submit(form) {
    if ('tagDraftForm' in form.dataset) { if (state.tagDraft) saveTag(); return true; }
    if (!('reviewCommentForm' in form.dataset)) return false;
    const text = state.reviewComment.trim(), item = active();
    if (!text || !item) return say('Review: write a comment first');
    state.reviewComment = ''; setItems(addReviewComment(state.reviewItems, item.id, { text, by: state.reviewAuthor }), `Comment added to item ${item.no}`);
    return true;
  }
  return { run, click, input, submit, canvasClick, startTag, importReview, importTags };
}
