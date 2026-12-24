/**
 * Functionality: the items of a review: saved views, and tags, which are saved views with a marker on the model.
 * Parameters: lists of items. An item is { id, no, kind: 'view' | 'tag', text, severity, by, at, changedAt, comments, view,
 * image, names, ref, refName, anchor, labelPoint, hidden }. A comment is { id, by, at, text, status }: a change of status is an
 * entry too, so the list of comments is the history and the last status in it counts.
 * Outputs: new lists and items. Nothing is changed in place, so undo can keep the lists themselves.
 * Fallback: an item without a status entry is New.
 */

export const REVIEW_STATUSES = Object.freeze({ new: 'New', active: 'Active', approved: 'Approved', resolved: 'Resolved' }); // The four of Navisworks.
export const REVIEW_SEVERITIES = Object.freeze({ info: 'Info', warning: 'Warning', high: 'High' });
export const REVIEW_FILTERS = Object.freeze({ all: 'All items', open: 'Open: New and Active', ...REVIEW_STATUSES });

export function createReviewItem(items, values, now = new Date()) {
  const at = now.toISOString();
  return { id: reviewId(values.kind), no: nextNumber(items), kind: 'view', text: '', severity: 'info', by: '', at, changedAt: at, comments: [],
    view: null, image: '', names: {}, ref: null, refName: '', anchor: null, labelPoint: null, hidden: false, ...values };
}

export function changeReviewItem(items, id, change, now = new Date()) {
  return items.map((item) => (item.id === id ? { ...item, ...change, changedAt: now.toISOString() } : item));
}

export function addReviewComment(items, id, { text = '', status = '', by = '' }, now = new Date()) {
  return items.map((item) => (item.id === id ? { ...item, comments: [...item.comments, { id: reviewId('comment'), by, at: now.toISOString(), text, status }] } : item));
}

export function reviewStatus(item) {
  return item.comments.findLast((comment) => comment.status)?.status || 'new';
}

export function isOpenReviewItem(item) { return ['new', 'active'].includes(reviewStatus(item)); }

export function filterReviewItems(items, filter = 'all') {
  const shown = items.filter((item) => filter === 'all' || (filter === 'open' ? isOpenReviewItem(item) : reviewStatus(item) === filter));
  return shown.sort((a, b) => a.no - b.no);
}

export function reviewCounts(items) {
  const byStatus = Object.fromEntries(Object.keys(REVIEW_STATUSES).map((status) => [status, 0]));
  for (const item of items) byStatus[reviewStatus(item)] += 1;
  return { total: items.length, tags: items.filter((item) => item.kind === 'tag').length, open: byStatus.new + byStatus.active, byStatus };
}

// Brings two copies of a review together. Comments of both are kept. For the title, severity and view the later change counts.
export function mergeReviewItems(current, incoming) {
  const items = [...current];
  let added = 0, updated = 0;
  for (const item of incoming) {
    const index = items.findIndex((own) => own.id === item.id);
    if (index < 0) {
      const taken = !item.no || items.some((own) => own.no === item.no);
      items.push(taken ? { ...item, no: nextNumber(items) } : item);
      added += 1;
      continue;
    }
    const merged = mergeItem(items[index], item);
    if (merged === items[index]) continue;
    items[index] = merged;
    updated += 1;
  }
  return { items, added, updated };
}

function mergeItem(own, other) {
  const known = new Set(own.comments.map((comment) => comment.id)), fresh = other.comments.filter((comment) => !known.has(comment.id));
  const newer = other.changedAt > own.changedAt;
  if (!fresh.length && !newer) return own;
  const comments = [...own.comments, ...fresh].sort((a, b) => a.at.localeCompare(b.at));
  return newer ? { ...other, no: own.no, hidden: own.hidden, comments } : { ...own, comments };
}

export function reviewTimeText(iso) {
  const time = new Date(iso);
  return Number.isNaN(time.getTime()) ? '' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(time);
}

// 'Name, 24 Dec 2026, 10:15'. A name is optional.
export function reviewByline({ by, at }) { return [by, reviewTimeText(at)].filter(Boolean).join(', '); }

export function reviewId(kind = 'item') {
  return `${kind}-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`}`;
}

function nextNumber(items) { return items.reduce((highest, item) => Math.max(highest, item.no || 0), 0) + 1; }
