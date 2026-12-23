import { RvmTagXmlStore } from '../../rvm/RvmTagXmlStore.js';
import { metresPerUnit } from '../render/StageUnits.js';

/**
 * Functionality: bridges JSON-viewer tag records to the RVM viewer Navis XML
 * exchange format. Parameters: canvas tag records, source identity and model units.
 * Outputs: Navis-style <exchange> XML or imported canvas tag records. The 3D
 * anchor, bounds and object link use the same rltag fields as RvmTagCoordinateBridge.
 * Fallback: imported tags without 3D positions are placed at the origin so the
 * tag remains visible and editable. Unreadable XML throws, for the caller to report.
 */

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
  const colour = severityColour(tag.severity);
  return {
    id: tag.id || `TAG-${Date.now()}`,
    text: tag.text || '',
    severity: tag.severity || 'info',
    canonicalObjectId: refId(tag.ref),
    sourceObjectId: refId(tag.ref),
    anchorType: tag.ref?.type || 'point',
    worldPosition: anchor,
    cameraState: tag.cameraState || null,
    navis: {
      format: 'navisworks-exchange-12.0',
      rootAttrs: { filename: sourceName || 'stage-json-viewer', ...(units ? { units } : {}) },
      comment: { status: 'new', user: 'PCF_GLB_Viewer_Conv', body: tag.text || '' },
      redline: { colour, pos1: screenPoint(anchor), pos2: screenPoint(labelPoint) },
    },
  };
}

function fromRvmTag(tag, modelUnits) {
  const scale = unitScale(tag.navis?.rootAttrs?.units, modelUnits);
  const saved = point(tag.worldPosition) || point(tag.navis?.redline?.pos3d);
  const anchor = saved ? scaled(saved, scale) : { x: 0, y: 0, z: 0 };
  const [x, y, z] = String(tag.navis?.redline?.attrs?.labelpoint || '').trim().split(/\s+/);
  const label = z === undefined ? null : point({ x, y, z });
  return {
    id: tag.id || `tag-${Date.now()}`,
    text: tag.text || tag.navis?.comment?.body || 'Imported tag',
    severity: tag.severity || 'info',
    ref: refFromTag(tag),
    anchor,
    labelPoint: label ? scaled(label, scale) : offsetLabel(anchor),
    hasPosition: Boolean(saved),
    cameraState: tag.cameraState || null,
    navis: tag.navis || null,
  };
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
