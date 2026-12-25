import { buildJsonViewerUxml } from '../export/JsonViewerUxmlExport.js';
import { TYPE_MAP, distance, sourcePoint, text, upper } from '../export/JsonViewerUxmlGeometry.js';
import { supportRow } from '../export/JsonViewerUxmlSupports.js';
import { fillBores, statedAttributes } from './StatedProperties.js';
import { problems, readAxes } from '../../vendor/uxml-axes/uxml-axes.mjs';

// Repairs that two source references agree on. All others need the user's choice in the UXML Repair dialog.
export const STATED_REPAIRS = Object.freeze(['exactJoins', 'teePorts', 'oletJunctions', 'supportPreservingOlets']);
const ROWS = Object.freeze({
  REST: () => ({ kind: 'REST', frame: 'GLOBAL', direction: 'Z', unilateral: true }),
  GUIDE: () => ({ kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false }),
  LINESTOP: () => ({ kind: 'LINESTOP', frame: 'PIPE', direction: 'AXIAL', unilateral: false }),
  ANCHOR: () => ({ kind: 'ANCHOR', frame: 'GLOBAL', direction: null, unilateral: false }),
  SPRING: () => ({ kind: 'SPRING', frame: 'GLOBAL', direction: 'Z', unilateral: false }),
});
const NOT_UNDERSTOOD = () => ({ kind: 'UNKNOWN', frame: 'GLOBAL', direction: null, unilateral: false });
const point = (p) => ({ x: p[0], y: p[1], z: p[2] });

// source: a StageModel whose nodes carry kind, APOS, LPOS, POS and BPOS. Returns the UXML document and what was left out.
export function buildUxmlDocument(source, fileName, options = {}) {
  const exportOptions = { withoutText: true, arcToleranceMm: options.arcToleranceMm, toleranceMm: options.toleranceMm, supportToleranceMm: options.supportToleranceMm };
  const plan = buildJsonViewerUxml(source, fileName, { ...exportOptions, previewRepair: true }).repairPlan;
  const stated = STATED_REPAIRS.flatMap((group) => plan[group]).filter((row) => !row.blocked).map((row) => row.id);
  const result = buildJsonViewerUxml(source, fileName, { ...exportOptions, repairSelection: [...new Set([...stated, ...(options.repairSelection || [])])] });
  const doc = toFileDocument(result.graph, source, options);
  const faults = problems(doc);
  if (faults.length) throw new Error(`The UXML breaks the axes contract: ${faults.slice(0, 5).join('; ')}`);
  return { doc, fileName: result.fileName, audit: result.audit, summary: result.summary, statedRepairs: stated.length };
}

function toFileDocument(graph, source, options) {
  const doc = structuredClone(graph), anchors = new Map(graph.anchors.map((a) => [a.id, a])), incident = new Map();
  const nodes = new Map(source.hierarchy.nodes.map((n) => [n.id, n])), components = new Map(doc.components.map((c) => [c.id, c]));
  for (const segment of doc.segments) {
    const a = anchors.get(segment.startAnchorId), b = anchors.get(segment.endAnchorId), component = components.get(segment.componentId);
    segment.length = distance(a.point, b.point); segment.lengthUnit = 'MM'; segment.bore = segment.meta.sourceNominalBoreMm ?? null;
    const stated = statedAttributes(nodes.get(segment.meta.sourceStageNodeId), nodes);
    segment.material ??= stated.MATERIAL ?? null;
    Object.assign(component, { name: segment.meta.sourceName, bore: segment.bore, material: segment.material, rawAttributes: stated, segmentIds: [segment.id], anchorIds: [a.id, b.id], portIds: [] });
    for (const id of [a.id, b.id]) incident.set(id, [...(incident.get(id) || []), segment]);
  }
  fillBores(doc, source.hierarchy.nodes);
  for (const port of doc.ports) { port.point = point(anchors.get(port.anchorId).point); components.get(port.componentId).portIds.push(port.id); }
  for (const anchor of doc.anchors) anchor.point = point(anchor.point);
  doc.supports = [...graph.supports.map((s) => supportRecord(s.id, s.supportAnchorId, anchors.get(s.supportAnchorId).meta.sourceSupportRows, incident.get(s.supportAnchorId), anchors)), ...looseSupports(doc, graph, nodes)];
  Object.assign(doc.sources[0], { model: source.source, rootId: source.hierarchy.rootId, items: source.hierarchy.nodes.map(sourceItem) });
  doc.otherSections = {};
  Object.assign(doc.header, { source: `3D Plant Viewer: ${source.source.kind}`, purpose: 'Pipe route, sizes and supports from the source file. Not checked for engineering use.' });
  if (doc.header.topologyRepair) Object.assign(doc.header.topologyRepair, { userApproved: Boolean(options.repairSelection), statedBySource: STATED_REPAIRS });
  if (options.joins) doc.header.joinedEnds = options.joins;
  for (const left of options.notExported || []) doc.lossContract.push({ id: `NOT_EXPORTED:${doc.lossContract.length + 1}`, severity: 'WARNING', code: 'NOT_EXPORTED', sourceId: left.nodeId, message: `${left.name || 'Shapes'}: ${left.reason}`, details: { count: left.count || 1 } });
  return doc;
}

function supportRecord(id, anchorId, rows = [], hosts = [], anchors) {
  const pipes = hosts.filter((s) => s.type === 'PIPE'), along = (s) => { const a = anchors.get(s.startAnchorId).point, b = anchors.get(s.endAnchorId).point; return b.map((v, i) => (v - a[i]) / distance(a, b)); };
  const straight = pipes.length > 0 && pipes.every((s) => Math.abs(along(s).reduce((sum, v, i) => sum + v * along(pipes[0])[i], 0)) > 0.999998);
  const hostCandidates = [...pipes, ...hosts.filter((s) => s.type !== 'PIPE')].map((s, index) => ({
    componentId: s.componentId, stationMm: s.startAnchorId === anchorId ? 0 : distance(anchors.get(s.startAnchorId).point, anchors.get(s.endAnchorId).point),
    confidence: straight && index === 0 ? 'EXACT_SOURCE' : 'TOPOLOGY_INFERRED',
  }));
  return { id, componentId: `PLANT_SUP:${id}`, supportAnchorId: anchorId, hostCandidates, restraint: contractRows(rows, straight), meta: { sourceRows: rows } };
}

// One row per different stated type. A type that is missing or not in the contract is kept as "not understood".
function contractRows(rows, hostKnown) {
  const list = [];
  for (const row of rows) {
    const kind = upper(row.kind).replace(/^(STOP|LINE STOP)$/, 'LINESTOP'), make = ROWS[kind];
    const usable = make && (hostKnown || make().frame === 'GLOBAL');
    const made = { ...(usable ? make() : NOT_UNDERSTOOD()), gap: row.gapMm ?? null, ...(usable ? {} : { sourceKind: text(row.kind) }) };
    if (!list.some((other) => JSON.stringify(other) === JSON.stringify(made))) list.push(made);
  }
  list.sort((a, b) => (a.kind === 'UNKNOWN') - (b.kind === 'UNKNOWN'));
  const [first = { ...NOT_UNDERSTOOD(), gap: null }, ...others] = list;
  return { ...first, additionalRestraints: others };
}

// Supports that touch no exported pipe keep their place in the file, without a host.
function looseSupports(doc, graph, nodes) {
  const hosted = new Set(graph.supports.map((s) => s.supportAnchorId)), placed = new Set(graph.anchors.filter((a) => hosted.has(a.id)).flatMap((a) => (a.meta.sourceSupportRows || []).map((row) => row.sourceNodeId)));
  return graph.diagnostics.filter((d) => d.code === 'SUPPORT_HOST_UNRESOLVED' && nodes.has(d.sourceNodeId)).flatMap((d) => {
    const a = nodes.get(d.sourceNodeId).attributes || {}, at = ['SUPPORT_COORD', 'SUPPORTCOORD', 'POS'].map((key) => sourcePoint(a[key])).find(Boolean);
    if (!at || placed.has(d.sourceNodeId)) return [];
    placed.add(d.sourceNodeId);
    const id = `SUP:LOOSE:${d.sourceNodeId}`, anchorId = `LOOSE:${d.sourceNodeId}`;
    doc.anchors.push({ id: anchorId, componentId: `PLANT_SUP:${id}`, role: 'SUPPORT_POINT', point: point(at), meta: { sourceStageNodeIds: [d.sourceNodeId] } });
    return [supportRecord(id, anchorId, [supportRow(nodes.get(d.sourceNodeId), a, (code, message) => doc.diagnostics.push({ ...d, id: `${d.id}:KIND`, code, message }))], [], new Map())];
  });
}

function sourceItem(node) {
  const { id, parentId, name, kind, attributes, enrichedAttributes, sourceId, diagnostics } = node;
  return { id, parentId, name, type: kind, attributes: attributes || {}, ...(enrichedAttributes ? { enrichedAttributes } : {}), ...(sourceId ? { sourceId } : {}), ...(diagnostics?.length ? { diagnostics } : {}) };
}

// The source model a document was made from, for UXML Repair. Null when another app made the file.
export function sourceModelOf(doc) {
  const [source] = doc.sources;
  if (!source?.items || !source.model) return null;
  const nodes = source.items.map(({ type, ...item }) => ({ ...item, kind: type, componentIds: [], primitiveIds: [] }));
  return { schema: 'RvmStageModel.v1', source: source.model, hierarchy: { rootId: source.rootId, nodes }, primitives: [], components: [], diagnostics: { messages: [] } };
}

// Checks a document that came from a file. UxmlReading.js has mended its header, so nothing here throws.
export function checkUxmlDocument(doc) {
  const axes = readAxes(doc), notes = axes.warning ? [axes.warning] : [];
  if (!doc.segments.length && !doc.supports.length) notes.push('UXML_HAS_NO_ROUTE: the file holds no segments and no supports');
  return { axes, notes: [...notes, ...(axes.stated ? problems(doc) : []).map((p) => `NOT_UNDERSTOOD: ${p}`)] };
}
