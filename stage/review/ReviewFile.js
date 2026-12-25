import { isFormerSchema } from '../files/FormerName.js';
import { metresPerUnit } from '../render/StageUnits.js';
import { REVIEW_SEVERITIES, REVIEW_STATUSES, reviewId } from './ReviewItems.js';
import { fitReviewItemToModel } from './ReviewPartNames.js';

/**
 * Functionality: writes and reads the review file, with which a review is handed to someone else.
 * Parameters: review items and { fileName, hash, units } of the model they were made on; or the text of a review file.
 * Outputs: JSON text; or { source, items } with only known fields, so a file from elsewhere cannot bring in anything else.
 * Fallback: a file that is no review throws, for the caller to report. An item without a readable camera has no view.
 */

export const REVIEW_SCHEMA = 'plant-viewer-review/v1';
export const REVIEW_FILE_NAME = /\.review\.json$/i;
const KEY = /^(?:root|node|component|primitive):./, IMAGE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function serializeReview(items, source, now = new Date()) {
  return JSON.stringify({ schema: REVIEW_SCHEMA, savedAt: now.toISOString(), source, items }, null, 1);
}

export function parseReview(text) {
  let data;
  try { data = JSON.parse(text); } catch { throw new Error('it is not JSON'); }
  if (data?.schema !== REVIEW_SCHEMA && !isFormerSchema(data?.schema, REVIEW_SCHEMA)) throw new Error(/^[\w-]+-review\//.test(data?.schema) ? `its version ${data.schema} is not known here` : 'it is not a review file');
  const source = data.source || {};
  return { source: { fileName: words(source.fileName), hash: words(source.hash), units: words(source.units) }, items: list(data.items).filter((item) => item && typeof item === 'object').map(readItem) };
}

// Puts items made on another model, or in other units, onto this one.
export function fitReviewToModel(items, units, model) {
  const from = metresPerUnit(units), to = metresPerUnit(model?.source?.units), factor = from && to ? from / to : 1;
  let missing = 0;
  const fitted = items.map((item) => { const result = fitReviewItemToModel(factor === 1 ? item : scaleItem(item, factor), model); missing += result.missing; return result.item; });
  return { items: fitted, missing };
}

function scaleItem(item, factor) {
  const point = (value) => value && { x: value.x * factor, y: value.y * factor, z: value.z * factor };
  const view = item.view && { ...item.view, camera: { ...item.view.camera, radius: item.view.camera.radius * factor, target: item.view.camera.target.map((value) => value * factor) },
    clip: { ...item.view.clip, box: item.view.clip.box && item.view.clip.box.map((value) => value * factor) } };
  return { ...item, anchor: point(item.anchor), labelPoint: point(item.labelPoint), view };
}

function readItem(item) {
  const at = time(item.at), names = Object.fromEntries(Object.entries(item.names || {}).filter(([key, name]) => KEY.test(key) && typeof name === 'string'));
  const anchor = readPoint(item.anchor), ref = item.ref && KEY.test(`${item.ref.type}:${item.ref.id}`) ? { type: item.ref.type, id: words(item.ref.id) } : null;
  return { id: words(item.id) || reviewId('item'), no: Number.isInteger(item.no) && item.no > 0 ? item.no : 0, kind: item.kind === 'tag' && anchor ? 'tag' : 'view', text: words(item.text),
    severity: Object.hasOwn(REVIEW_SEVERITIES, item.severity) ? item.severity : 'info', by: words(item.by), at, changedAt: time(item.changedAt || at), comments: list(item.comments).map(readComment).sort((a, b) => a.at.localeCompare(b.at)),
    view: readView(item.view), image: IMAGE.test(item.image) ? item.image : '', names, ref, refName: words(item.refName), anchor, labelPoint: readPoint(item.labelPoint) || anchor, hidden: Boolean(item.hidden) };
}

function readComment(comment) {
  return { id: words(comment?.id) || reviewId('comment'), by: words(comment?.by), at: time(comment?.at), text: words(comment?.text), status: Object.hasOwn(REVIEW_STATUSES, comment?.status) ? comment.status : '' };
}

function readView(view) {
  const { yaw, pitch, radius, target } = view?.camera || {}, numbers = [yaw, pitch, radius, ...list(target)];
  if (numbers.length !== 6 || !numbers.every(Number.isFinite) || radius <= 0) return null;
  const keys = (value) => list(value).filter((key) => typeof key === 'string' && KEY.test(key)), clip = view.clip || {}, box = list(clip.box);
  return { camera: { yaw, pitch, radius, target }, ...(number(view.aspect, 0) > 0 ? { aspect: view.aspect } : {}), projection: view.projection === 'orthographic' ? 'orthographic' : 'perspective',
    clip: { mode: ['box', 'plane'].includes(clip.mode) ? clip.mode : 'off', axis: ['x', 'y', 'z'].includes(clip.axis) ? clip.axis : 'x', percent: number(clip.percent, 50), inverted: Boolean(clip.inverted),
      box: box.length === 6 && box.every(Number.isFinite) ? box : null, marginMm: number(clip.marginMm, 0), source: words(clip.source) || 'off' },
    hiddenKeys: keys(view.hiddenKeys), isolateKeys: keys(view.isolateKeys), ...(view.seeThrough === true ? { seeThrough: true } : {}), selectedKeys: keys(view.selectedKeys), colorBy: words(view.colorBy) || 'default',
    explode: { factor: number(view.explode?.factor, 0), axis: ['x', 'y', 'z'].includes(view.explode?.axis) ? view.explode.axis : 'radial' } };
}

function readPoint(point) {
  const { x, y, z } = point || {};
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}
function list(value) { return Array.isArray(value) ? value : []; }
function words(value) { return typeof value === 'string' ? value : ''; }
function number(value, otherwise) { return Number.isFinite(value) ? value : otherwise; }
function time(value) { const at = new Date(value); return typeof value === 'string' && !Number.isNaN(at.getTime()) ? at.toISOString() : new Date(0).toISOString(); }
