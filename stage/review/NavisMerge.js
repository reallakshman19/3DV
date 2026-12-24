import { navisGuid } from './NavisWriter.js';
import { REVIEW_STATUSES, createReviewItem, reviewId, reviewStatus } from './ReviewItems.js';

/**
 * Functionality: brings what was read from a Navisworks XML into a review.
 * Parameters: the items there are, the rows of NavisReader.js, and partOf(row), which gives { ref, refName, names } for a tag.
 * Outputs: { items, added, updated }. An item is known again by its guid. Then new comments and another status are taken over;
 * its title and view stay.
 * Fallback: New is what Navisworks gives every new comment, so it never sets back the status of an item.
 */

export function mergeNavisRows(current, rows, partOf, now = new Date()) {
  const items = [...current];
  let added = 0, updated = 0;
  for (const row of rows) {
    const id = `${row.kind}-${row.guid}`, guid = navisGuid(id), index = items.findIndex((item) => navisGuid(item.id) === guid);
    const known = items[index] || newItem(items, row, id, partOf, now), remarks = row.comments.filter((comment) => comment.text && !isTitle(comment, row) && !hasComment(known, comment));
    const changed = row.comments.filter(({ status }) => Object.hasOwn(REVIEW_STATUSES, status) && status !== 'new' && status !== reviewStatus(known)).sort(byTime).at(-1)?.status;
    const comments = [...known.comments, ...remarks.map(({ by, at, text }) => entry({ by, at: at || now.toISOString(), text }))].sort(byTime);
    if (changed) comments.push(entry({ status: changed, at: now.toISOString() })); // Who changed it, and when, is not in the file.
    if (index < 0) { items.push({ ...known, comments }); added += 1; }
    else if (remarks.length || changed) { items[index] = { ...known, comments, changedAt: now.toISOString() }; updated += 1; }
  }
  return { items, added, updated };
}

function newItem(items, row, id, partOf, now) {
  const { comments: [title], kind, text, view, anchor, labelPoint, severity } = row, { ref = null, refName = '', names = {} } = kind === 'tag' ? partOf(row) || {} : {};
  return createReviewItem(items, { id, kind, text, view: view && { ...view, selectedKeys: ref ? [`${ref.type}:${ref.id}`] : [] }, names, by: title?.by || '', ...(title?.at ? { at: title.at } : {}),
    ...(kind === 'tag' ? { anchor, labelPoint, ref, refName, severity } : {}) }, now);
}

function isTitle(comment, row) { return comment === row.comments[0] && comment.text === row.text; }
// The file keeps whole seconds.
function hasComment(item, { by, at, text }) { return item.comments.some((own) => own.text === text && own.by === by && (!at || own.at.slice(0, 19) === at.slice(0, 19))); }
function entry(values) { return { id: reviewId('comment'), by: '', at: '', text: '', status: '', ...values }; }
function byTime(a, b) { return a.at.localeCompare(b.at); }
