import { RvmTagXmlStore } from '../../rvm/RvmTagXmlStore.js';
import { viewAxes } from '../render/StageCameraMath.js';
import { metresPerUnit } from '../render/StageUnits.js';
import { reviewId, reviewStatus } from '../review/ReviewItems.js';

/**
 * Functionality: bridges the tags of a review to the RVM viewer Navis XML
 * exchange format, with their camera and status. Parameters: tags, source identity and model units.
 * Outputs: Navis-style <exchange> XML or imported canvas tag records. The 3D
 * anchor, bounds and object link use the same rltag fields as RvmTagCoordinateBridge.
 * Fallback: imported tags without 3D positions are placed at the origin so the
 * tag remains visible and editable. Unreadable XML throws, for the caller to report.
 * The format holds one text for each tag, so further comments are only in the review file.
 */

const EXPORT_USER = 'PCF_GLB_Viewer_Conv', FIELD_OF_VIEW = Math.PI / 4;

export function serializeJsonViewerTags(tags, sourceName, units) {
  const store = new RvmTagXmlStore(null, `json-viewer-export-${Date.now()}`);
  for (const tag of tags || []) store.createTag(toRvmTag(tag, sourceName, units));
  return addStageTagData(store.exportToXml(), tags || []);
}

export function parseJsonViewerTags(xmlText, modelUnits) {
  const store = new RvmTagXmlStore(null, `json-viewer-import-${Date.now()}`);
  return store.importFromXml(String(xmlText || '')).map((tag) => fromRvmTag(tag, modelUnits));
}

// The shared store writes only 2D redline positions, so add the 3D data that its importer reads back.
function addStageTagData(xml, tags) {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  Array.from(doc.getElementsByTagName('rltag')).forEach((element, index) => {
    const tag = tags[index];
    const anchor = point(tag.anchor);
    const labelPoint = point(tag.labelPoint) || anchor;
    element.setAttribute('tagid', tag.id);
    element.setAttribute('severity', tag.severity || 'info');
    if (refId(tag.ref)) element.setAttribute('canonicalObjectId', refId(tag.ref));
    if (!anchor) return;
    for (const existing of element.querySelectorAll('pos3d, bounds')) existing.remove();
    element.setAttribute('labelpoint', `${labelPoint.x} ${labelPoint.y} ${labelPoint.z}`);
    const box = child(doc, child(doc, element, 'bounds'), 'box3f');
    appendPosition(doc, child(doc, box, 'min'), (axis) => Math.min(anchor[axis], labelPoint[axis]));
    appendPosition(doc, child(doc, box, 'max'), (axis) => Math.max(anchor[axis], labelPoint[axis]));
    appendPosition(doc, child(doc, element, 'pos3d'), (axis) => anchor[axis]);
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n${new XMLSerializer().serializeToString(doc.documentElement)}`;
}

function child(doc, parent, name) {
  return parent.appendChild(doc.createElement(name));
}

function appendPosition(doc, parent, valueFor) {
  const position = child(doc, parent, 'pos3f');
  for (const axis of ['x', 'y', 'z']) position.setAttribute(axis, String(valueFor(axis)));
}

function toRvmTag(tag, sourceName, units) {
  const anchor = point(tag.anchor) || { x: 0, y: 0, z: 0 };
  const labelPoint = point(tag.labelPoint) || anchor;
  const colour = severityColour(tag.severity), made = new Date(tag.at);
  const createdDate = Number.isNaN(made.getTime()) ? null : { year: made.getFullYear(), month: made.getMonth() + 1, day: made.getDate(), hour: made.getHours(), minute: made.getMinutes(), second: made.getSeconds() };
  return {
    id: tag.id || `TAG-${Date.now()}`,
    text: tag.text || '',
    severity: tag.severity || 'info',
    canonicalObjectId: refId(tag.ref),
    sourceObjectId: refId(tag.ref),
    anchorType: tag.ref?.type || 'point',
    worldPosition: anchor,
    cameraState: tag.view ? cameraState(tag.view.camera) : null,
    navis: {
      ...(tag.view ? { cameraAttrs: cameraAttributes(tag.view) } : {}),
      format: 'navisworks-exchange-12.0',
      rootAttrs: { filename: sourceName || 'stage-json-viewer', ...(units ? { units } : {}) },
      comment: { status: reviewStatus(tag), user: tag.by || EXPORT_USER, body: tag.text || '', createdDate },
      redline: { colour, pos1: screenPoint(anchor), pos2: screenPoint(labelPoint) },
    },
  };
}

function fromRvmTag(tag, modelUnits) {
  const scale = unitScale(tag.navis?.rootAttrs?.units, modelUnits);
  const saved = point(tag.worldPosition) || point(tag.navis?.redline?.pos3d);
  const anchor = saved ? scaled(saved, scale) : { x: 0, y: 0, z: 0 };
  const [x, y, z] = String(tag.navis?.redline?.attrs?.labelpoint || '').trim().split(/\s+/);
  const label = z === undefined ? null : point({ x, y, z }), comment = tag.navis?.comment, day = comment?.createdDate;
  const made = day ? new Date(day.year, day.month - 1, day.day, day.hour || 0, day.minute || 0, day.second || 0) : new Date(NaN);
  return {
    id: tag.id || reviewId('tag'),
    text: tag.text || tag.navis?.comment?.body || 'Imported tag',
    severity: tag.severity || 'info',
    ref: refFromTag(tag),
    anchor,
    labelPoint: label ? scaled(label, scale) : offsetLabel(anchor),
    hasPosition: Boolean(saved),
    view: savedView(tag, anchor, scale),
    status: String(comment?.status || '').toLowerCase(),
    by: comment?.user && comment.user !== EXPORT_USER ? comment.user : '',
    ...(Number.isNaN(made.getTime()) ? {} : { at: made.toISOString() }),
  };
}

function cameraState({ yaw, pitch, radius, target }) {
  const { back } = viewAxes(yaw, pitch), [x, y, z] = target.map((value, axis) => value + back[axis] * radius);
  return { position: { x, y, z }, forward: { x: -back[0], y: -back[1], z: -back[2] } };
}

function cameraAttributes({ camera, projection }) {
  const height = projection === 'orthographic' ? 2 * camera.radius * Math.tan(FIELD_OF_VIEW / 2) : FIELD_OF_VIEW;
  return { projection: projection === 'orthographic' ? 'ortho' : 'persp', near: String(camera.radius / 1000), far: String(camera.radius * 20), height: String(height) };
}

// The camera of the XML as a saved view that looks at the depth of the tag. Files without a camera state the origin.
function savedView(tag, anchor, scale) {
  const { position, rotationQuaternion: q } = tag.cameraState || {}, eye = point(position);
  if (!eye || !q || !Object.values(eye).some(Boolean)) return null;
  const from = scaled(eye, scale), back = [2 * (q.a * q.c + q.b * q.d), 2 * (q.b * q.c - q.a * q.d), 1 - 2 * (q.a * q.a + q.b * q.b)];
  const depth = (from.x - anchor.x) * back[0] + (from.y - anchor.y) * back[1] + (from.z - anchor.z) * back[2];
  if (!(depth > 0)) return null;
  const camera = { yaw: Math.hypot(back[0], back[1]) > 1e-6 ? Math.atan2(back[1], back[0]) : -Math.PI / 2, pitch: Math.asin(Math.min(Math.max(back[2], -1), 1)), radius: depth, target: [from.x - back[0] * depth, from.y - back[1] * depth, from.z - back[2] * depth] };
  return { camera, projection: tag.navis?.cameraAttrs?.projection === 'ortho' ? 'orthographic' : 'perspective', clip: {}, hiddenKeys: [], isolateKeys: [], selectedKeys: refFromTag(tag) ? [refId(refFromTag(tag))] : [], colorBy: 'default', explode: { factor: 0, axis: 'radial' } };
}

function refId(ref) {
  return ref?.type && ref?.id ? `${ref.type}:${ref.id}` : '';
}

function refFromTag(tag) {
  const raw = tag.canonicalObjectId || tag.sourceObjectId || '';
  const [type, ...idParts] = String(raw).split(':');
  const id = idParts.join(':');
  return type && id ? { type, id } : null;
}

function severityColour(severity) {
  if (severity === 'high') return { red: 1, green: 0, blue: 0 };
  if (severity === 'warning') return { red: 1, green: 0.75, blue: 0 };
  return { red: 0, green: 0.45, blue: 1 };
}

function screenPoint(worldPoint) {
  const x = Number(worldPoint?.x), y = Number(worldPoint?.y);
  return { x: Number.isFinite(x) ? x : 0, y: Number.isFinite(y) ? y : 0 };
}

function unitScale(fileUnits, modelUnits) {
  const from = metresPerUnit(fileUnits), to = metresPerUnit(modelUnits);
  return from && to ? from / to : 1;
}

function scaled(value, factor) {
  return { x: value.x * factor, y: value.y * factor, z: value.z * factor };
}

function offsetLabel(anchor) {
  return { x: anchor.x + 1, y: anchor.y + 1, z: anchor.z + 1 };
}

function point(value) {
  const out = { x: Number(value?.x), y: Number(value?.y), z: Number(value?.z) };
  return Object.values(out).every(Number.isFinite) ? out : null;
}
