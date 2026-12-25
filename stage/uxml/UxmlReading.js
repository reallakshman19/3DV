import { AXES_VERSION, STORED, axesBlock, readAxes, toStored } from '../../vendor/uxml-axes/uxml-axes.mjs';
import { STRUCTURAL_VERSION, withMemberAttributes } from './StructuralUxml.js';

/**
 * Functionality: makes any version of UXML readable. The rest of the viewer reads the form of uxml-topology-v1, in mm with Z up. A file
 * of another version, or one that states its axes or units in another way, is brought into that form as far as it says enough.
 * Parameters: a document as UxmlFile.js took it from the text, the text, and what was odd in the text itself.
 * Outputs: the same document when it is a v1 file without a fault. Else a copy to show, with savedText, the text of the file, which Save
 * UXML gives back as it was, and assumed, one sentence for each thing that was assumed, converted or left out.
 * Fallback: it never refuses. Where a file does not say something, the v1 rule is used, and assumed says so.
 */

const VERSION = 'uxml-topology-v1';
const MM = Object.freeze({ mm: 1, millimetre: 1, millimeter: 1, millimetres: 1, millimeters: 1, cm: 10, m: 1000, metre: 1000, meter: 1000, metres: 1000, meters: 1000, in: 25.4, inch: 25.4, inches: 25.4, ft: 304.8, foot: 304.8, feet: 304.8 });
export const some = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const PLACE_KEYS = ['point', 'pointMm', 'position', 'coordinates', 'coords', 'xyz', 'location'];
const END_KEYS = [['startAnchorId', 'startPortId', 'startNodeId', 'fromAnchorId', 'fromPortId', 'fromNodeId', 'start', 'from', 'startPoint'], ['endAnchorId', 'endPortId', 'endNodeId', 'toAnchorId', 'toPortId', 'toNodeId', 'end', 'to', 'endPoint']];

export function asVersion1(doc, text, odd = []) {
  const assumed = [...odd], known = doc.schemaVersion === VERSION, old = doc.adapter?.schema !== 'piping-adapter/v1';
  if (!known && doc.schemaVersion !== STRUCTURAL_VERSION) assumed.push(`The file is ${doc.schemaVersion ? `"${doc.schemaVersion}"` : 'without a schema version'}. This viewer knows ${VERSION} and ${STRUCTURAL_VERSION}, so it reads what looks the same and leaves the rest`);
  let read = withPlaces(doc, assumed);
  if (!known) read = withMemberAttributes(withEnds(read, assumed, old));
  read = inStoredAxes(inMillimetres(read, assumed), assumed);
  return known && !assumed.length ? doc : { ...read, header: read.header || {}, savedText: text, assumed };
}

// A point as {x, y, z}, [x, y, z] or "x y z", with numbers written as numbers or as text.
function placeOf(value) {
  if (value === null || value === undefined) return null;
  const parts = typeof value === 'string' ? value.trim().split(/[\s,;]+/) : Array.isArray(value) ? value : typeof value === 'object' ? ['x', 'y', 'z'].map((key) => value[key] ?? value[key.toUpperCase()]) : [];
  const [x, y, z] = parts.map((part) => (part === null || part === '' ? NaN : Number(part)));
  return parts.length === 3 && [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}
function placeIn(item) { for (const key of PLACE_KEYS) { const place = placeOf(item[key]); if (place) return place; } return placeOf(item); }

function withPlaces(doc, assumed) {
  const fine = ({ point }) => point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z);
  if (doc.anchors.every(fine)) return doc;
  let read = 0; const anchors = doc.anchors.flatMap((anchor) => { if (fine(anchor)) return [anchor]; const point = placeIn(anchor); if (point) read += 1; return point ? [{ ...anchor, point }] : []; }), lost = doc.anchors.length - anchors.length;
  if (read) assumed.push(`${some(read, 'point is', 'points are')} written in another way than in v1, and read all the same`);
  if (lost) assumed.push(`Left out: ${some(lost, 'point', 'points')} without three numbers`);
  return { ...doc, anchors };
}

// The two ends of each segment, however the version names them: by the id of a point, port or node, or as a point. A part without
// a segment gets one between its two end points.
function withEnds(doc, assumed, makeSegments) {
  const anchors = [...doc.anchors], known = new Set(anchors.map((anchor) => anchor.id)), portAnchor = new Map(doc.ports.map((port) => [port.id, port.anchorId])), components = new Map(doc.components.map((one) => [one.id, one]));
  const add = (id, componentId, role, point) => { if (!known.has(id)) { known.add(id); anchors.push({ id, componentId, role, point }); } return id; };
  const others = new Map(Object.values(doc.otherSections).flatMap((rows) => (Array.isArray(rows) ? rows : [])).concat(doc.ports).filter((row) => row?.id !== undefined).map((row) => [row.id, row]));
  const endOf = (segment, end, id) => {
    for (const key of END_KEYS[end]) {
      const value = segment[key]; if (value === undefined || value === null || value === '') continue;
      if (typeof value === 'object') { const place = placeOf(value) || placeIn(value); if (place) return add(`${id}:END_${end + 1}`, segment.componentId, `EP${end + 1}`, place); if (known.has(value.anchorId ?? value.id)) return value.anchorId ?? value.id; continue; }
      if (known.has(value)) return value;
      if (known.has(portAnchor.get(value))) return portAnchor.get(value);
      const place = others.has(value) ? placeIn(others.get(value)) : placeOf(value); if (place) return add(others.has(value) ? value : `${id}:END_${end + 1}`, segment.componentId, `EP${end + 1}`, place);
    }
    const id2 = (Array.isArray(segment.anchorIds) ? segment.anchorIds : [])[end]; return known.has(id2) ? id2 : null;
  };
  const segments = []; let lost = 0;
  doc.segments.forEach((segment, i) => {
    const id = segment.id ?? `segment-${i + 1}`, own = { ...segment, id, componentId: segment.componentId ?? segment.component ?? id }, [startAnchorId, endAnchorId] = [0, 1].map((end) => endOf(own, end, id));
    if (startAnchorId === null || endAnchorId === null) { if (!/^SUPPORT/i.test(own.type || '')) lost += 1; return; } // A support is a point, and is read from Supports.
    const type = String(own.type || components.get(own.componentId)?.type || '').toUpperCase().replace(/_AXIS$/, '');
    segments.push({ ...own, type, startAnchorId, endAnchorId, meta: own.meta || {} });
  });
  if (lost) assumed.push(`Left out: ${some(lost, 'segment', 'segments')} without a start and an end that can be found`);
  const drawn = new Set(segments.map((segment) => segment.componentId)), ends = new Map(); let made = 0;
  for (const anchor of anchors) ends.set(anchor.componentId, [...(ends.get(anchor.componentId) || []), anchor]);
  for (const { id, type, bore, diameter, supportAnchorId } of makeSegments ? doc.components : []) {
    const word = String(type || '').toUpperCase(), all = ends.get(id) || [], role = (name) => all.find((anchor) => anchor.role === name), [a, b] = role('EP1') && role('EP2') ? [role('EP1'), role('EP2')] : all.length === 2 ? all : [];
    if (drawn.has(id) || !a || supportAnchorId || /SUPPORT/.test(word) || (/ELBOW/.test(word) && role('CP'))) continue;
    segments.push({ id: `${id}:SEG`, componentId: id, type: word, startAnchorId: a.id, endAnchorId: b.id, bore: bore ?? null, diameter: diameter ?? null, meta: {} }); made += 1;
  }
  if (made) assumed.push(`Drawn straight between their two end points: ${some(made, 'part', 'parts')} without a segment`);
  return { ...doc, anchors, segments };
}

function inMillimetres(doc, assumed) {
  const { units = {}, header } = doc, stated = header?.axes?.stored?.unit ?? units?.coordinates, factor = factorOf(stated, 'coordinates', assumed), sizes = factorOf(units?.bore ?? undefined, 'pipe sizes', assumed);
  if (factor === 1 && sizes === 1) return doc;
  const by = (value, times) => (Number.isFinite(value) ? value * times : value), point = (p) => p && { x: p.x * factor, y: p.y * factor, z: p.z * factor };
  const sized = (one) => ({ ...one, ...Object.fromEntries(['bore', 'branchBore', 'diameter', 'thickness'].filter((key) => key in one).map((key) => [key, by(one[key], sizes)])) });
  if (factor !== 1) assumed.push(`The coordinates are in ${stated}. They were converted to mm`);
  if (sizes !== 1) assumed.push(`The pipe sizes are in ${units.bore}. They were converted to mm`);
  return {
    ...doc, units: { ...units, coordinates: 'MM', length: 'MM', bore: 'MM' }, components: doc.components.map(sized), anchors: doc.anchors.map((one) => ({ ...one, point: point(one.point) })), supports: doc.supports.map((one) => (placeOf(one.point) ? { ...one, point: point(placeOf(one.point)) } : one)),
    segments: doc.segments.map((one) => ({ ...sized(one), length: by(one.length, MM[String(one.lengthUnit ?? units?.length ?? stated).toLowerCase()] ?? factor), lengthUnit: 'MM' })),
    ...(header?.axes?.stored ? { header: { ...header, axes: { ...header.axes, stored: { ...header.axes.stored, unit: STORED.unit } } } } : {}),
  };
}
function factorOf(unit, what, assumed) {
  if (unit === undefined || unit === null || unit === '') return 1;
  const factor = MM[String(unit).trim().toLowerCase()];
  if (!factor) assumed.push(`The unit of the ${what} is not known: "${unit}". They are read as mm`);
  return factor || 1;
}

// Header.axes as the contract uxml-axes/1 wants it. The numbers are turned only when the file says that Y is up.
function inStoredAxes(doc, assumed) {
  const axes = doc.header?.axes, { handedness, ...stored } = axes?.stored || {}, same = !axes || axes.version === AXES_VERSION || (axes.version === 'uxml-axes/2.1' && handedness === 'RIGHT_HANDED');
  const plain = same && axes ? { ...doc, header: { ...doc.header, axes: { ...axes, version: AXES_VERSION, ...(axes.stored ? { stored } : {}) } } } : doc;
  if (same) try { readAxes(plain); return plain; } catch (error) { assumed.push(axes ? `${error.message}. The coordinates are read as the file has them, unless said otherwise here` : 'The file was made from an InputXML and does not say which way is up. It is read as Z up, so check whether the model lies on its side'); }
  else assumed.push(handedness && handedness !== 'RIGHT_HANDED' ? `The axes are ${handedness}. The model may be drawn as its mirror image` : `The version of the axes is not known: "${axes.version ?? 'none'}"`);
  const up = String(stored.up ?? axes?.up ?? '').toUpperCase().replace(/^\+/, ''), from = /^[+]?[YZ]$/i.test(axes?.source?.up || '') ? `+${axes.source.up.slice(-1).toUpperCase()}` : '+Z';
  const header = { ...doc.header, axes: axesBlock(axes?.source?.format || 'UNKNOWN', from), axesInFile: axes ?? null };
  if (up === 'Y') { assumed.push('The file has Y up. The model was turned to Z up. Directions of supports are as the file has them'); return { ...turned(doc), header }; }
  if (up && up !== 'Z') assumed.push(`The file has ${stored.up ?? axes.up} up, which is not turned here. The model may lie on its side`);
  return { ...doc, header };
}
function turned(doc) {
  const point = (value) => { const place = placeOf(value); return place ? toStored(place, '+Y') : value; };
  const corner = (one) => { const place = placeOf(one.meta?.sourceCornerMm); if (!place) return one; const { x, y, z } = toStored(place, '+Y'); return { ...one, meta: { ...one.meta, sourceCornerMm: [x, y, z] } }; };
  return { ...doc, anchors: doc.anchors.map((one) => ({ ...one, point: point(one.point) })), supports: doc.supports.map((one) => (one.point ? { ...one, point: point(one.point) } : one)), segments: doc.segments.map(corner) };
}
