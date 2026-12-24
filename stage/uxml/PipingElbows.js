import { circularElbow } from '../export/JsonViewerUxmlGeometry.js';

/**
 * Functionality: the route of a UXML as it is drawn and listed. The piping form states an elbow by three points, its two ends EP1
 * and EP2 and its corner CP, without a segment. Its pipes run on to the corner. Here the elbow gets a segment, and the pipes end at it.
 * Parameters: a UXML document. It is not changed.
 * Outputs: the document itself when it has no such elbow, else a copy with other segments and anchors. A pipe that only stood for
 * the way from an end to the corner is left out; meta.replaces of the elbow names it.
 * Fallback: an elbow without all three points stays out. A pipe that does not run through an end of the elbow keeps its length.
 */

const AT_CORNER_MM = 0.1, IN_LINE_MM = 1;

export function withElbows(doc) {
  const own = new Set(doc.segments.map((segment) => segment.componentId)), bare = new Map(doc.components.filter((one) => (one.normalizedType || one.type) === 'ELBOW' && !own.has(one.id)).map((one) => [one.id, { component: one, ids: {} }]));
  if (!bare.size) return doc;
  for (const { id, componentId, role, point } of doc.anchors) if (point && bare.has(componentId)) { const elbow = bare.get(componentId); elbow[role] = [point.x, point.y, point.z]; elbow.ids[role] = id; }
  const elbows = [...bare.values()].filter((one) => one.EP1 && one.EP2 && one.CP && far(one.EP1, one.CP) > IN_LINE_MM && far(one.EP2, one.CP) > IN_LINE_MM), cornersAt = new Map();
  for (const elbow of elbows) { const key = Math.round(elbow.CP[0]); cornersAt.set(key, [...(cornersAt.get(key) || []), elbow]); }
  const near = (p) => [-1, 0, 1].flatMap((step) => cornersAt.get(Math.round(p[0]) + step) || []).filter(({ CP }) => far(CP, p) <= AT_CORNER_MM);

  const places = new Map(doc.anchors.map((a) => [a.id, a.point])), portAnchor = new Map(doc.ports.map((p) => [p.id, p.anchorId])), anchors = [...doc.anchors], pipes = [], before = new Map(), replaces = new Map();
  for (const segment of doc.segments) {
    const ids = [segment.startAnchorId ?? portAnchor.get(segment.startPortId), segment.endAnchorId ?? portAnchor.get(segment.endPortId)], ends = ids.map((id) => places.get(id)).map((p) => p && [p.x, p.y, p.z]);
    const cuts = /^PIPE/.test(segment.type || '') && ends[0] && ends[1] ? ends.map((end, i) => cutAt(near(end), end, ends[1 - i])) : [], length = cuts.length ? far(...ends) : 0, left = length - cuts.reduce((sum, cut) => sum + (cut ? far(cut.point, cut.elbow.CP) : 0), 0);
    if (!cuts.some(Boolean) || left < -IN_LINE_MM) { pipes.push(segment); continue; }
    for (const cut of cuts) if (cut?.role === 'EP1') before.set(segment.id, [...(before.get(segment.id) || []), cut.elbow]);
    if (left <= IN_LINE_MM) { const { elbow } = cuts.find(Boolean); replaces.set(elbow, [...(replaces.get(elbow) || []), segment.componentId]); pipes.push({ ...segment, gone: true }); continue; }
    const [startAnchorId, endAnchorId] = cuts.map((cut, i) => { if (!cut) return ids[i]; const id = `${segment.id}:AT_ELBOW_${i + 1}`; anchors.push({ id, componentId: segment.componentId, role: '', point: point(cut.point) }); return id; });
    pipes.push({ ...segment, startAnchorId, endAnchorId, length: left, lengthUnit: 'MM' });
  }

  // Each elbow follows the pipe that comes to its first end, as it does in the line.
  const added = new Set(), segments = [], add = (elbow) => { if (!added.has(elbow)) { added.add(elbow); segments.push(segmentOf(elbow, replaces.get(elbow) || [])); } };
  for (const pipe of pipes) { if (!pipe.gone) segments.push(pipe); (before.get(pipe.id) || []).forEach(add); }
  elbows.forEach(add);
  return { ...doc, segments, anchors };
}

// The end of the elbow that the pipe runs through on its way to the corner.
function cutAt(elbows, end, other) {
  const length = far(end, other);
  if (length <= IN_LINE_MM) return null;
  for (const elbow of elbows) for (const role of ['EP1', 'EP2']) {
    const way = far(elbow[role], elbow.CP), onPipe = end.map((v, i) => v + ((other[i] - v) * way) / length);
    if (way <= length + IN_LINE_MM && far(onPipe, elbow[role]) <= IN_LINE_MM) return { elbow, role, point: elbow[role] };
  }
  return null;
}

function segmentOf({ component, ids, EP1, EP2, CP }, replaces) {
  const arc = circularElbow(EP1, CP, EP2, IN_LINE_MM);
  return { id: `${component.id}:SEG`, componentId: component.id, type: 'ELBOW', startAnchorId: ids.EP1, endAnchorId: ids.EP2, bore: component.bore ?? null, diameter: component.derived?.engineeringGeometry?.odMm ?? null,
    length: arc ? arc.bendRadiusMm * arc.arc.sweepRad : far(EP1, EP2), lengthUnit: 'MM', meta: { sourceCornerMm: CP, replaces } };
}

function far(a, b) { return Math.hypot(...a.map((v, i) => v - b[i])); }
function point([x, y, z]) { return { x, y, z }; }
