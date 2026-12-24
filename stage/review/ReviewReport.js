import { metresPerUnit } from '../render/StageUnits.js';
import { REVIEW_SEVERITIES, REVIEW_STATUSES, reviewByline, reviewCounts, reviewStatus } from './ReviewItems.js';

/**
 * Functionality: writes a review as one HTML page that opens without this program and prints well.
 * Parameters: the items to show, and { fileName, units, by, note } for the head of the page.
 * Outputs: HTML text. The pictures are inside it, and it loads nothing.
 * Fallback: an item without a picture or place says so with words or leaves the line out.
 */

const STYLE = `
:root { color-scheme: light; } * { box-sizing: border-box; }
body { max-width: 960px; margin: 0 auto; padding: 28px 24px 48px; background: #fff; color: #1b2733; font: 14px/1.5 system-ui, "Segoe UI", Arial, sans-serif; }
h1 { margin: 0 0 4px; font-size: 24px; } h2 { margin: 0; font-size: 17px; overflow-wrap: anywhere; } p { margin: 4px 0; } .muted { color: #56657a; overflow-wrap: anywhere; }
table { width: 100%; margin: 18px 0 28px; border-collapse: collapse; font-size: 13px; } th, td { padding: 6px 8px; border-bottom: 1px solid #d5dde6; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
th { color: #56657a; font-weight: 600; } td:first-child, td:nth-child(3), td:nth-child(4) { white-space: nowrap; } a { color: #14509b; }
article { margin: 0 0 26px; padding: 16px; border: 1px solid #d5dde6; border-radius: 8px; break-inside: avoid; } article img { display: block; width: 100%; margin: 10px 0; border-radius: 4px; }
.status { display: inline-block; padding: 1px 8px; border: 1px solid currentColor; border-radius: 10px; font-size: 12px; font-weight: 600; }
.new { color: #a34700; } .active { color: #14509b; } .approved, .resolved { color: #1d6b38; } ul { margin: 8px 0 0; padding: 0; list-style: none; } li { padding: 6px 0; border-top: 1px solid #e5eaf0; white-space: pre-wrap; overflow-wrap: anywhere; }
@media print { body { padding: 0; } a { color: inherit; text-decoration: none; } }`;

export function buildReviewReport(items, { fileName = '', units = '', by = '', note = '' } = {}, now = new Date()) {
  const { total, open, byStatus } = reviewCounts(items), title = `Review of ${fileName || 'a model'}`;
  const counts = Object.entries(REVIEW_STATUSES).map(([status, label]) => `${byStatus[status]} ${label}`).join(', ');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${STYLE}</style></head>
<body><h1>${esc(title)}</h1>
<p class="muted">${esc(reviewByline({ by, at: now.toISOString() }))}</p>
<p>${total} item${total === 1 ? '' : 's'}, ${open} open (${counts}).${note ? ` ${esc(note)}` : ''}</p>
<table><thead><tr><th>No.</th><th>Item</th><th>Status</th><th>Severity</th><th>Comments</th></tr></thead><tbody>
${items.map(indexRow).join('\n')}
</tbody></table>
${items.map((item) => article(item, units)).join('\n')}
</body></html>
`;
}

function indexRow(item) {
  return `<tr><td>${item.no}</td><td><a href="#item-${item.no}">${esc(item.text)}</a></td><td>${statusMark(reviewStatus(item))}</td><td>${severityText(item)}</td><td>${remarks(item).length}</td></tr>`;
}

function article(item, units) {
  const place = item.anchor || targetOf(item.view), placeText = place ? `${item.anchor ? 'At' : 'Looks at'} ${reviewPlaceText(place, units)}` : '';
  return `<article id="item-${item.no}"><h2>${item.no}. ${esc(item.text)}</h2>
<p>${statusMark(reviewStatus(item))} <span class="muted">${esc([severityText(item), reviewByline(item)].filter(Boolean).join(' · '))}</span></p>
${item.refName ? `<p class="muted">Part: ${esc(item.refName)}</p>` : ''}${placeText ? `<p class="muted">${esc(placeText)}</p>` : ''}
${item.image ? `<img src="${esc(item.image)}" alt="View of item ${item.no}">` : '<p class="muted">No picture.</p>'}
${item.comments.length ? `<ul>${item.comments.map(historyEntry).join('')}</ul>` : ''}</article>`;
}

function historyEntry(comment) {
  const change = comment.status ? `Status set to ${REVIEW_STATUSES[comment.status]}` : '';
  return `<li><span class="muted">${esc(reviewByline(comment))}</span>\n${esc([change, comment.text].filter(Boolean).join('. '))}</li>`;
}

export function reviewPlaceText(point, units) {
  const metres = metresPerUnit(units), scale = metres ? metres * 1000 : 1;
  return `E ${(point.x * scale).toFixed(0)}, N ${(point.y * scale).toFixed(0)}, U ${(point.z * scale).toFixed(0)}${metres ? ' mm' : ''}`;
}

function remarks(item) { return item.comments.filter((comment) => comment.text); }
function severityText(item) { return item.kind === 'tag' ? REVIEW_SEVERITIES[item.severity] : ''; }
function statusMark(status) { return `<span class="status ${status}">${REVIEW_STATUSES[status]}</span>`; }
function targetOf(view) { return view ? { x: view.camera.target[0], y: view.camera.target[1], z: view.camera.target[2] } : null; }
function esc(value) { return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
