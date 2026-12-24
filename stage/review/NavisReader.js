import { metresPerUnit } from '../render/StageUnits.js';
import { FIELD_OF_VIEW, cameraFromNavis, depthOf, isTilted, pointFromRedline } from './NavisCamera.js';

/**
 * Functionality: reads the viewpoints of a Navisworks exchange XML, also those in folders, as views and tags.
 * Parameters: a parsed XML document and the units of the open model.
 * Outputs: { rows, notes }. A row is { guid, kind, text, by, at, severity, comments: [{ by, at, text, status }], view, anchor,
 * labelPoint, bounds, ref }. notes counts what could not be taken over.
 * Fallback: a file without units is taken to be in those of the model. A tag without a 3D point is placed on the line of sight.
 * Files that this viewer saved earlier have more attributes on a tag; they are read as well.
 */

const OLD_USER = 'PCF_GLB_Viewer_Conv';

export function readNavisReview(doc, modelUnits) {
  const from = metresPerUnit(doc.documentElement.getAttribute('units')), to = metresPerUnit(modelUnits), scale = from && to ? from / to : 1;
  const notes = { unplaced: 0, drawings: 0, clips: 0, tilted: 0, animations: 0 }, views = [];
  const collect = (parent) => { for (const child of parent?.children || []) if (child.localName === 'view') views.push(child); else if (child.localName === 'viewfolder') collect(child); else if (child.localName === 'animation') notes.animations += 1; };
  collect(at(doc.documentElement, 'viewpoints'));
  return { rows: views.flatMap((view, index) => readView(view, index, scale, notes)), notes };
}

function readView(element, index, scale, notes) {
  const guid = element.getAttribute('guid') || `${index + 1} ${element.getAttribute('name')}`, name = element.getAttribute('name') || `View ${index + 1}`, lens = readLens(element, scale);
  const comments = [...(at(element, 'comments')?.children || [])].map(readComment), marks = [...(at(element, 'redlines')?.children || [])], tags = marks.filter((mark) => mark.localName === 'rltag');
  if (lens && isTilted(lens.rotation)) notes.tilted += 1;
  notes.drawings += marks.length - tags.length;
  const clip = readClip(at(element, 'clipplaneset'), scale, notes);
  if (!tags.length) return [{ guid, kind: 'view', text: name, comments, view: lens && viewFrom(lens, lens.focal, clip) }];
  const titles = new Set(tags.map((tag) => tag.getAttribute('commentid')));
  return tags.map((tag, i) => {
    const title = comments.find((comment) => comment.id === tag.getAttribute('commentid')) || (tags.length === 1 ? comments[0] : null);
    const others = i === 0 ? comments.filter((comment) => comment !== title && !titles.has(comment.id)) : []; // Comments on the view go to its first tag.
    return { guid: tags.length > 1 && i > 0 ? `${guid}:RL-${i + 1}` : guid, kind: 'tag', text: title?.text || name, comments: title ? [title, ...others] : others, ...readTag(tag, lens, clip, scale, notes) };
  });
}

function readTag(tag, lens, clip, scale, notes) {
  let anchor = point(at(tag, 'pos3d/pos3f'), scale), depth = anchor && lens ? depthOf(anchor, lens.eye, lens.rotation) : lens?.focal;
  if (!(depth > 0) && lens) depth = lens.focal;
  const place = (mark, shift = 0) => { const p = at(tag, `${mark}/pos2f`); return lens && p ? pointFromRedline({ x: number(p, 'x') + shift, y: number(p, 'y') + shift }, depth, lens.eye, lens.rotation, lens.parallel) : null; };
  if (!anchor) { notes.unplaced += 1; anchor = place('pos1') || [0, 0, 0]; }
  const [mark, label] = ['pos1', 'pos2'].map((name) => at(tag, `${name}/pos2f`)), oldLabel = (tag.getAttribute('labelpoint') || '').trim().split(/\s+/).map(Number);
  // One click for both is common. Then the label is moved off the point, by a tenth of the height of the view.
  const step = lens?.parallel ? lens.height / 10 : 0.08, together = mark && label && Math.hypot(number(mark, 'x') - number(label, 'x'), number(mark, 'y') - number(label, 'y')) < step / 4;
  const labelPoint = oldLabel.length === 3 && oldLabel.every(Number.isFinite) ? oldLabel.map((value) => value * scale) : place('pos2', together ? step : 0) || anchor;
  const low = point(at(tag, 'bounds/box3f/min/pos3f'), scale), high = point(at(tag, 'bounds/box3f/max/pos3f'), scale), [type, ...id] = (tag.getAttribute('canonicalObjectId') || '').split(':');
  return { severity: tag.getAttribute('severity') || severityOf(at(tag, 'colour')), anchor: record(anchor), labelPoint: record(labelPoint), view: lens && viewFrom(lens, depth, clip),
    bounds: low && high && oldLabel.length !== 3 ? [...low, ...high] : null, ref: type && id.length ? { type, id: id.join(':') } : null };
}

function readLens(element, scale) {
  const camera = at(element, 'viewpoint/camera'), eye = point(at(camera, 'position/pos3f'), scale), turn = at(camera, 'rotation/quaternion');
  if (!eye || !turn) return null;
  const rotation = Object.fromEntries(['a', 'b', 'c', 'd'].map((key) => [key, number(turn, key)])), length = Math.hypot(...Object.values(rotation));
  if (!(length > 0)) return null;
  for (const key of Object.keys(rotation)) rotation[key] /= length;
  const parallel = camera.getAttribute('projection') === 'ortho', focal = number(at(element, 'viewpoint'), 'focal') * scale;
  return { eye, rotation, parallel, height: number(camera, 'height') * (parallel ? scale : 1), aspect: number(camera, 'aspect'), focal: focal > 0 ? focal : 10 * scale };
}

// The size of a parallel view is its height. In this viewer that follows from the distance to the point looked at.
function viewFrom({ eye, rotation, parallel, height, aspect }, depth, clip) {
  const camera = cameraFromNavis(eye, rotation, depth);
  if (parallel && height > 0) camera.radius = height / 2 / Math.tan(FIELD_OF_VIEW / 2);
  return { camera, projection: parallel ? 'orthographic' : 'perspective', ...(aspect > 0 ? { aspect } : {}), clip, hiddenKeys: [], isolateKeys: [], selectedKeys: [], colorBy: 'default', explode: { factor: 0, axis: 'radial' } };
}

function readClip(element, scale, notes) {
  const off = { mode: 'off', axis: 'x', percent: 50, inverted: false, box: null, marginMm: 0, source: 'off' };
  if (element?.getAttribute('enabled') !== '1') return off;
  const box = [at(element, 'box/box3f/min/pos3f'), at(element, 'box/box3f/max/pos3f')].flatMap((corner) => point(corner, scale) || []), turn = at(element, 'box-rotation/rotation/quaternion');
  const straight = !turn || Math.abs(Math.abs(number(turn, 'd')) - 1) < 1e-6;
  if (element.getAttribute('mode') === 'box' && straight && box.length === 6 && [0, 1, 2].every((axis) => box[axis] < box[axis + 3])) return { ...off, mode: 'box', box, source: 'Navisworks box' };
  notes.clips += 1; // Clip planes and turned boxes have no counterpart here.
  return off;
}

function readComment(element) {
  const user = at(element, 'user')?.textContent.trim() || '', date = at(element, 'createddate/date'), [year, month, day, hour, minute, second] = ['year', 'month', 'day', 'hour', 'minute', 'second'].map((name) => number(date, name));
  const time = date ? new Date(year, month - 1, day, hour, minute, second) : new Date(NaN);
  return { id: element.getAttribute('id'), by: user === OLD_USER ? '' : user, at: Number.isNaN(time.getTime()) ? '' : time.toISOString(), text: at(element, 'body')?.textContent.trim() || '', status: (element.getAttribute('status') || '').toLowerCase() };
}

// Navisworks marks are red unless someone chose another colour, so pure red says nothing about the severity.
function severityOf(colour) {
  const [red, green] = [number(colour, 'red'), number(colour, 'green')];
  if (red >= 0.75 && red < 0.98 && green < 0.25) return 'high';
  return red >= 0.75 && green >= 0.5 ? 'warning' : 'info';
}

function at(parent, path) { return path.split('/').reduce((element, name) => [...(element?.children || [])].find((child) => child.localName === name) || null, parent); }
function point(element, scale) { const values = element ? ['x', 'y', 'z'].map((axis) => Number(element.getAttribute(axis) || NaN) * scale) : []; return values.length === 3 && values.every(Number.isFinite) ? values : null; }
function number(element, name) { const value = Number(element?.getAttribute(name) || 0); return Number.isFinite(value) ? value : 0; }
function record([x, y, z]) { return { x, y, z }; }
