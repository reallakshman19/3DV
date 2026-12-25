import { REVIEW_FILTERS, REVIEW_SEVERITIES, REVIEW_STATUSES, filterReviewItems, reviewByline, reviewCounts, reviewStatus } from '../review/ReviewItems.js';
import { shownName } from '../review/ReviewPartNames.js';

/**
 * Functionality: the Review panel: saved views and tags with their status and comments.
 * Parameters: the panel element and the tab's state.
 * Outputs: markup whose data attributes JsonViewerReviewActions.js reads.
 * Fallback: without items a hint says how to start. Rows of unchanged items are kept, so their pictures are not decoded again.
 */

const rowsByPanel = new WeakMap();

export function renderReviewPanel(target, state) {
  // The panel can be drawn anew while the user types. Leaving the field first stores what is in it.
  const field = target.contains(document.activeElement) ? document.activeElement : null, typed = field?.value, cursor = [field?.selectionStart, field?.selectionEnd];
  field?.blur();
  const head = document.createElement('div'), list = document.createElement('div'), rows = rowsByPanel.get(target) || new Map(), next = new Map();
  head.innerHTML = headMarkup(state);
  list.className = 'json-viewer-review-list';
  const shown = filterReviewItems(state.reviewItems, state.reviewFilter);
  for (const item of shown) {
    const active = item.id === state.reviewActiveId, old = rows.get(item.id);
    const row = old && old.item === item && old.active === active ? old : { item, active, element: itemRow(item, active, state) };
    next.set(item.id, row); list.append(row.element);
  }
  if (!shown.length) list.innerHTML = `<div class="json-viewer-empty-state">${state.reviewItems.length ? 'No items with this status.' : 'Nothing saved yet. Set up a view and press Save view, or create a tag on a part.'}</div>`;
  rowsByPanel.set(target, next);
  target.replaceChildren(head, list);
  const again = field?.dataset.reviewFocus && target.querySelector(`[data-review-focus="${CSS.escape(field.dataset.reviewFocus)}"]`);
  if (!again) return;
  again.focus({ preventScroll: true });
  if (typed && again.value === typed.trim()) again.value = typed; // Titles are stored without spaces at the end, but the next word may follow.
  if (Number.isInteger(cursor[0])) again.setSelectionRange(...cursor);
}

function headMarkup(state) {
  const { reviewItems: items, reviewFilter, reviewAuthor, reviewKept: kept, tagDraft, tagCapture, model } = state, { total, tags, open } = reviewCounts(items);
  const none = items.length ? '' : 'disabled', unloaded = model ? '' : 'disabled';
  return `
    <h2 class="json-viewer-panel-title">Review</h2>
    <div class="json-viewer-tool-card">
      <div class="json-viewer-card-title">${total - tags} view${total - tags === 1 ? '' : 's'}, ${tags} tag${tags === 1 ? '' : 's'}, ${open} open</div>
      <div class="json-viewer-muted">${esc(keptText(state))}</div>
      <div class="json-viewer-panel-actions">
        ${action('review-save-view', 'Save view', unloaded, 'is-primary')}${action('tag-create', tagCapture?.active ? 'Cancel tag' : 'Create tag', unloaded)}
        ${action('review-prev', '‹ Previous', none)}${action('review-next', 'Next ›', none)}
      </div>
      <div class="json-viewer-review-fields">
        <label>Show<select data-review-filter data-review-focus="filter">${options(REVIEW_FILTERS, reviewFilter)}</select></label>
        <label>Your name<input type="text" data-review-author data-review-focus="author" maxlength="60" placeholder="for comments" value="${esc(reviewAuthor)}"></label>
      </div>
      <div class="json-viewer-panel-actions">
        ${action('review-report', 'Report', none)}${action('review-export', 'Save review file', none)}${action('review-import', 'Open review file', unloaded)}
      </div>
      <div class="json-viewer-panel-actions">
        ${action('tag-import', 'Import Navisworks XML', unloaded)}${action('tag-export', 'Export Navisworks XML', none)}
        ${tags ? action('tag-hide-all', 'Hide tag labels') + action('tag-show-all', 'Show tag labels') : ''}
      </div>
    </div>
    ${kept.earlier ? earlierCard(kept.earlier) : ''}
    ${tagDraft ? draftForm(tagDraft) : tagCapture?.active ? `<div class="json-viewer-tag-hint is-active">${tagCapture.anchor ? 'Point set. Click where the label shall stand.' : 'Click the point on the model that the tag is about.'}</div>` : ''}`;
}

function keptText({ reviewKept: kept, model, fileHash }) {
  if (!model) return 'Open a model first.';
  if (kept.problem) return `This browser does not keep the review (${kept.problem}). Save a review file before you close the page.`;
  return fileHash ? 'Kept in this browser for this file. Nothing is uploaded.' : 'The sample is not kept.';
}

function earlierCard(earlier) {
  const count = earlier.items.length;
  return `<div class="json-viewer-tool-card"><div class="json-viewer-card-title">Review of an earlier ${esc(earlier.fileName)}</div>
    <div class="json-viewer-muted">${count} item${count === 1 ? '' : 's'}, last changed ${esc(reviewByline({ at: earlier.savedAt }))}. This file has other contents.</div>
    <div class="json-viewer-panel-actions">${action('review-earlier', 'Bring them over')}</div></div>`;
}

function draftForm(draft) {
  return `
    <form class="json-viewer-tag-draft" data-tag-draft-form>
      <label>Text<textarea data-tag-draft-text data-review-focus="draft" rows="3">${esc(draft.text ?? '')}</textarea></label>
      <label>Severity<select data-tag-draft-severity>${options(REVIEW_SEVERITIES, draft.severity || 'info')}</select></label>
      <div class="json-viewer-panel-actions"><button type="submit" class="json-viewer-mini-btn">Save tag</button>${action('tag-cancel-draft', 'Cancel')}</div>
    </form>`;
}

function itemRow(item, active, state) {
  const row = document.createElement('article'), status = reviewStatus(item), remarks = item.comments.filter((comment) => comment.text).length;
  row.className = `json-viewer-review-item status-${status}${item.kind === 'tag' ? ` severity-${item.severity}` : ''}${active ? ' is-active' : ''}`;
  row.dataset.reviewItem = item.id;
  row.innerHTML = `
    <button type="button" class="json-viewer-review-open" data-review-go data-review-focus="go-${esc(item.id)}" title="Show this view">
      ${item.image ? `<img src="${esc(item.image)}" alt="" loading="lazy" decoding="async">` : '<span class="json-viewer-review-noimage">No picture</span>'}
      <span class="json-viewer-review-text"><b>${item.no}. ${esc(item.text)}</b>
        <span><i class="json-viewer-review-status">${REVIEW_STATUSES[status]}</i> ${item.kind === 'tag' ? `Tag${item.hidden ? ', label hidden' : ''}` : 'View'}${remarks ? `, ${remarks} comment${remarks === 1 ? '' : 's'}` : ''}</span>
        <span>${esc(reviewByline(item))}</span></span>
    </button>${active ? itemDetails(item, status, state) : ''}`;
  return row;
}

function itemDetails(item, status, { reviewComment, model }) {
  const history = item.comments.map((comment) => `<li><span>${esc(reviewByline(comment))}</span>${comment.status ? `<em>Status set to ${REVIEW_STATUSES[comment.status]}</em>` : ''}${comment.text ? `<p>${esc(comment.text)}</p>` : ''}</li>`).join('');
  return `
    <div class="json-viewer-review-details">
      <label>Title<input type="text" data-review-title data-review-focus="title" value="${esc(item.text)}"></label>
      <div class="json-viewer-review-fields">
        <label>Status<select data-review-status data-review-focus="status">${options(REVIEW_STATUSES, status)}</select></label>
        ${item.kind === 'tag' ? `<label>Severity<select data-review-severity data-review-focus="severity">${options(REVIEW_SEVERITIES, item.severity)}</select></label>` : ''}
      </div>
      ${item.refName ? `<div class="json-viewer-muted">Part: ${esc(shownName(model, item.refName))}${item.ref ? '' : ' (not in this model)'}</div>` : ''}
      ${history ? `<ul class="json-viewer-review-history">${history}</ul>` : ''}
      <form data-review-comment-form>
        <label>Comment<textarea rows="2" data-review-comment data-review-focus="comment">${esc(reviewComment)}</textarea></label>
        <div class="json-viewer-panel-actions"><button type="submit" class="json-viewer-mini-btn">Add comment</button>
          ${action('review-update-view', 'Take view again')}${item.kind === 'tag' ? action('review-toggle-label', item.hidden ? 'Show label' : 'Hide label') : ''}${action('review-delete', 'Delete')}</div>
      </form>
    </div>`;
}

function action(name, label, attributes = '', extra = '') { return `<button type="button" class="json-viewer-mini-btn ${extra}" data-action="${name}" data-review-focus="${name}" ${attributes}>${label}</button>`; }
function options(entries, chosen) { return Object.entries(entries).map(([value, label]) => `<option value="${value}"${value === chosen ? ' selected' : ''}>${label}</option>`).join(''); }
function esc(value) { return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
