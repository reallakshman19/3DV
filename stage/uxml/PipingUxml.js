// The same route in the other uxml-topology-v1 form, "piping-adapter/v1", which UXML to CII reads. There each part has its own
// end points and named ports that say which part they meet, and an elbow is a corner that the pipes on both sides run up to.
// Sizes, walls, weights and process values are only those that the document states. Nothing is added from a table.
const RUN_ROLES = Object.freeze({ TEE: ['TEE_RUN_IN', 'TEE_RUN_OUT'], RIGID: ['RIGID_END_1', 'RIGID_END_2'] });
const rolesOf = (type) => RUN_ROLES[type] || [`${type}_END_1`, `${type}_END_2`];
const NEAR_MM = 0.5;
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((sum, v, i) => sum + v * b[i], 0), size = (a) => Math.sqrt(dot(a, a)), unit = (a) => a.map((v) => v / size(a));
const list = (p) => (Array.isArray(p) ? p : [p.x, p.y, p.z]), point = (p) => ({ x: p[0], y: p[1], z: p[2] });

export const isPipingDocument = (doc) => doc?.adapter?.schema === 'piping-adapter/v1';

export function toPipingDocument(doc) {
  if (isPipingDocument(doc)) return doc;
  const out = { components: [], anchors: [], ports: [], segments: [], supports: [] }, diagnostics = [...doc.diagnostics];
  const at = new Map(doc.anchors.map((a) => [a.id, list(a.point)])), source = new Map(doc.components.map((c) => [c.id, c])), pipes = new Map(), meeting = new Map(), tees = new Map(), standing = new Map(), parts = new Map();
  const say = (component, code, message) => diagnostics.push({ id: `PIPING:${code}:${component.id}`, severity: 'WARNING', code, message, sourceNodeId: component.meta.sourceStageNodeId, sourceName: component.name });
  const push = (map, key, value) => (map.get(key) || map.set(key, []).get(key)).push(value);

  function addPart(segment, type, more = {}) {
    const from = source.get(segment.componentId) || {}, bore = segment.bore ?? null, meta = { ...segment.meta };
    const part = {
      id: segment.id, type, normalizedType: type, name: from.name || meta.sourceName || segment.id, pipelineRef: from.pipelineRef || '', sourceRefs: from.sourceRefs || [], bore, branchBore: null, boreUnit: 'MM', material: segment.material ?? null,
      rawAttributes: { ...from.rawAttributes }, derived: { bore, engineeringGeometry: { odMm: segment.diameter ?? null, wallThicknessMm: segment.thickness ?? null } }, anchorIds: [], portIds: [], segmentIds: [], confidence: 'EXACT_SOURCE', meta, ...more,
    };
    out.components.push(part); parts.set(part.id, part);
    return part;
  }
  function addAnchor(part, role, position) {
    const anchor = { id: `${part.id}:${role}`, componentId: part.id, role, point: point(position), confidence: 'EXACT_SOURCE' };
    out.anchors.push(anchor); part.anchorIds.push(anchor.id);
    return anchor;
  }
  // node: the shared point of the document that this port stands on. Ports on one node meet each other.
  function addPort(part, anchor, role, bore, node) {
    const port = { id: `${part.id}:${role}`, componentId: part.id, anchorId: anchor.id, role, bore: bore ?? null, connectsTo: 'ENDPOINT', maxDegree: 1 };
    out.ports.push(port); part.portIds.push(port.id);
    if (node) push(meeting, node, { port, pipelineRef: part.pipelineRef });
    return port;
  }
  function addAxis(part, type, from, to) {
    const axis = { id: `${part.id}:SEG`, componentId: part.id, type, startAnchorId: from.id, endAnchorId: to.id, bore: part.bore, diameter: part.derived.engineeringGeometry.odMm, length: size(sub(list(to.point), list(from.point))), lengthUnit: 'MM' };
    out.segments.push(axis); part.segmentIds.push(axis.id);
  }
  function addPipe(segment, id, from, to, more) {
    const pipe = addPart(segment, 'PIPE', { id, ...more }), { odMm, wallThicknessMm } = pipe.derived.engineeringGeometry, stated = (sourceValue) => ({ sourceValue, unit: 'mm', source: 'the source file of the model' });
    if (odMm) pipe.rawAttributes['CATALOGUE-FIELD-SOURCES'] = JSON.stringify({ odMm: stated(odMm), ...(wallThicknessMm ? { wallThicknessMm: stated(wallThicknessMm) } : {}) });
    const ends = [from, to].map((node, i) => addAnchor(pipe, `EP${i + 1}`, at.get(node))), ports = ends.map((anchor, i) => addPort(pipe, anchor, `PIPE_END_${i + 1}`, pipe.bore, [from, to][i]));
    pipes.set(id, { pipe, ends, ports, nodes: [from, to] });
    return pipes.get(id);
  }

  const elbows = [], olets = [];
  for (const segment of doc.segments.map((one) => (one.meta ? one : { ...one, meta: {} }))) {
    const { type, startAnchorId: from, endAnchorId: to, meta } = segment;
    if (type === 'PIPE') addPipe(segment, segment.id, from, to);
    else if (type === 'ELBOW') elbows.push(segment);
    else if (type === 'TEE') push(tees, meta.sourceStageNodeId || segment.componentId, segment);
    else if (type === 'OLET') {
      const part = addPart(segment, 'OLET', { branchBore: segment.bore ?? null }), tap = addAnchor(part, 'CP', at.get(from)), branch = addAnchor(part, 'BP', at.get(to));
      addPort(part, tap, 'OLET_HEADER_TAP', segment.bore); addPort(part, branch, 'OLET_BRANCH_OUT', segment.bore, to);
      olets.push({ part, tap, branch, node: from });
    } else {
      const part = addPart(segment, type === 'RIGID' ? 'UNKNOWN' : type), ends = [{ node: from, od: segment.diameter, bore: segment.bore }, { node: to, od: meta.outletOdMm ?? segment.diameter, bore: meta.sourceOutletBoreMm ?? segment.bore }];
      if (type === 'REDUCER') { // End 1 is the large end.
        if ((ends[1].od || 0) > (ends[0].od || 0) || (!ends[0].od && ends[1].bore > ends[0].bore)) ends.reverse();
        part.bore = ends[0].bore ?? null;
        Object.assign(part.derived, { bore: part.bore, outletBore: ends[1].bore ?? null });
        Object.assign(part.derived.engineeringGeometry, { odMm: ends[0].od ?? null, reducerSmallOdMm: ends[1].od ?? null });
      }
      const anchors = ends.map((end, i) => addAnchor(part, `EP${i + 1}`, at.get(end.node)));
      ends.forEach((end, i) => addPort(part, anchors[i], rolesOf(type)[i], end.bore, end.node));
      addAxis(part, `${type}_AXIS`, ...anchors);
    }
  }

  for (const legs of tees.values()) {
    const leg = Object.fromEntries(legs.map((segment) => [segment.meta.teePortRole, segment])), run = leg.EP1 || leg.EP2 || legs[0], shared = [run.startAnchorId, run.endAnchorId].find((id) => legs.every((s) => s.startAnchorId === id || s.endAnchorId === id));
    const part = addPart(run, 'TEE', { branchBore: leg.BP?.bore ?? null }), outer = (segment) => (segment.startAnchorId === shared ? segment.endAnchorId : segment.startAnchorId);
    part.meta.sourceSegmentIds = legs.map((segment) => segment.id);
    Object.assign(part.derived, { branchBore: part.branchBore }); Object.assign(part.derived.engineeringGeometry, { branchOdMm: leg.BP?.diameter ?? null, branchWallThicknessMm: leg.BP?.thickness ?? null });
    addAnchor(part, 'CP', at.get(shared));
    const ends = ['EP1', 'EP2'].filter((role) => leg[role]).map((role, i) => { const node = outer(leg[role]), anchor = addAnchor(part, role, at.get(node)); addPort(part, anchor, rolesOf('TEE')[i], leg[role].bore, node); return anchor; });
    if (ends.length === 2) addAxis(part, 'TEE_MAIN_RUN', ...ends);
    if (leg.BP) addPort(part, addAnchor(part, 'BP', at.get(outer(leg.BP))), 'TEE_BRANCH_OUT', leg.BP.bore, outer(leg.BP));
    else say(part, 'PIPING_TEE_WITHOUT_BRANCH', 'The branch end of this tee is not stated.');
  }

  const pipeAt = new Map();
  for (const entry of pipes.values()) entry.nodes.forEach((node, end) => push(pipeAt, node, { entry, end }));
  const isMeetingOf = (node) => meeting.get(node)?.length || 0;
  for (const segment of elbows) {
    const part = addPart(segment, 'ELBOW'), corner = segment.meta.sourceCornerMm, nodes = [segment.startAnchorId, segment.endAnchorId];
    if (segment.meta.bendRadiusMm) part.rawAttributes['BEND-RADIUS-MM'] = segment.meta.bendRadiusMm;
    addAnchor(part, 'EP1', at.get(nodes[0])); addAnchor(part, 'EP2', at.get(nodes[1]));
    if (!corner) { say(part, 'PIPING_ELBOW_WITHOUT_CORNER', 'The corner of this elbow is not known, so no pipe is joined to it.'); continue; }
    addAnchor(part, 'CP', corner);
    const cornerNode = `${segment.id}:CP`;
    at.set(cornerNode, corner);
    nodes.forEach((node, i) => {
      const [only, ...more] = pipeAt.get(node) || [], other = only && at.get(only.entry.nodes[1 - only.end]), way = only && sub(at.get(node), other), ahead = only && sub(corner, other);
      const inLine = only && !more.length && isMeetingOf(node) === 1 && only.entry.nodes[only.end] === node && dot(way, ahead) > 0 && size(sub(ahead, way.map((v) => (v * dot(way, ahead)) / dot(way, way)))) <= NEAR_MM;
      if (inLine) { // The pipe itself runs up to the corner.
        const { entry, end } = only, port = entry.ports[end];
        entry.ends[end].point = point(corner); entry.nodes[end] = cornerNode;
        meeting.set(node, meeting.get(node).filter((m) => m.port !== port)); push(meeting, cornerNode, { port, pipelineRef: entry.pipe.pipelineRef });
        push(standing, node, entry);
      } else addPipe(segment, `${segment.id}:LEG${i + 1}`, ...(i ? [cornerNode, node] : [node, cornerNode]), { name: `${part.name}, the leg to its corner`, meta: { ...segment.meta, partOf: segment.id } });
    });
  }
  for (const entry of pipes.values()) { addAxis(entry.pipe, 'PIPE_AXIS', ...entry.ends); for (const node of entry.nodes) push(standing, node, entry); }
  // An olet leg starts in the middle of its header pipe. The tap is where it leaves the surface of that pipe, never past the end of it.
  for (const { part, tap, branch, node } of olets) {
    const start = at.get(node), way = sub(list(branch.point), start), from = ({ ends }) => unit(sub(list((size(sub(list(ends[0].point), start)) < size(sub(list(ends[1].point), start)) ? ends[1] : ends[0]).point), start));
    const [header] = (standing.get(node) || []).map((entry) => ({ axis: from(entry), od: entry.pipe.derived.engineeringGeometry.odMm })).filter((h) => h.od).sort((a, b) => dot(way, b.axis) - dot(way, a.axis));
    if (header) {
      const { axis, od } = header, along = dot(way, axis), share = Math.min(od / 2 / (size(sub(way, axis.map((v) => v * along))) || 1), 1), inside = Math.max(0, 1e-6 - along * share);
      tap.point = point(start.map((v, i) => v + way[i] * share + axis[i] * inside));
    } else say(part, 'PIPING_OLET_TAP_IN_THE_MIDDLE', 'The size of the header pipe is not stated, so the tap is given in the middle of that pipe.');
    addAxis(part, 'OLET_BRANCH', tap, branch);
  }

  for (const all of meeting.values()) {
    const groups = all.length > 2 ? [...new Set(all.map((m) => m.pipelineRef))].map((ref) => all.filter((m) => m.pipelineRef === ref)) : [all];
    for (const group of groups) {
      if (group.length === 2) { group[0].port.connectsTo = group[1].port.id; group[1].port.connectsTo = group[0].port.id; }
      else if (all.length > 1) for (const { port } of group) say(parts.get(port.componentId), 'PIPING_JOINT_NOT_CLEAR', `${all.length} parts meet at one point, so this end is left open.`);
    }
  }

  for (const support of doc.supports) {
    const rows = support.meta?.sourceRows || [], centre = at.get(support.supportAnchorId), known = new Map((support.hostCandidates || []).map((host) => [host.componentId, host.confidence]));
    const part = { id: support.componentId, type: 'SUPPORT', normalizedType: 'SUPPORT', name: rows[0]?.name || support.id, pipelineRef: '', sourceRefs: rows.map((row) => row.sourceNodeId), rawAttributes: {}, anchorIds: [], portIds: [], segmentIds: [], confidence: 'EXACT_SOURCE', meta: {} };
    out.components.push(part);
    const anchor = addAnchor(part, 'SUPPORT_POINT', centre), hosts = [...new Set(standing.get(support.supportAnchorId) || [])];
    out.supports.push({ ...support, supportAnchorId: anchor.id, supportKind: support.restraint?.kind || 'UNKNOWN', hostCandidates: hosts.map(({ pipe, ends }) => ({ componentId: pipe.id, segmentId: pipe.segmentIds[0], stationMm: size(sub(centre, list(ends[0].point))), confidence: known.get(pipe.id) || 'TOPOLOGY_INFERRED' })) });
  }

  const lines = new Map(), { topologyRepair, joinedEnds, ...header } = doc.header || {};
  for (const axis of out.segments) push(lines, parts.get(axis.componentId).pipelineRef, axis.id);
  return {
    schemaVersion: doc.schemaVersion, profile: doc.profile, header: { ...header, ...(doc.assumed?.length ? { readWith: doc.assumed } : {}), purpose: 'Piping route with separate end points for each part, for UXML to CII. Not checked for engineering use.' }, units: doc.units,
    adapter: { schema: 'piping-adapter/v1', importSessionId: '', idNamespace: doc.adapter?.idNamespace || 'plant-stage', datasetVersions: {} },
    sources: doc.sources.map(({ items, rootId, ...rest }) => rest), mappings: [], ...out,
    pipelines: doc.pipelines.map((line) => ({ ...line, segmentIds: lines.get(line.pipelineRef ?? line.id) || [] })),
    topologyHints: [], rayEvidence: [], lossContract: doc.lossContract, diagnostics, otherSections: {},
  };
}
