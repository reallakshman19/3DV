import { certainHost } from '../../vendor/uxml-axes/uxml-axes.mjs';
import { TYPE_MAP, distance, sourcePoint } from '../export/JsonViewerUxmlGeometry.js';
import { partNamer } from './PartNames.js';
import { withElbows } from './PipingElbows.js';

// Rebuilds the staged tree from a UXML document, so the existing shape builder can draw it.
// Points always come from the anchors. The source items give names, order and other attributes only.
const TYPES = Object.freeze({ PIPE: 'PIPE', ELBOW: 'ELBO', TEE: 'TEE', FLANGE: 'FLAN', VALVE: 'VALV', GASKET: 'GASK', REDUCER: 'REDU', OLET: 'OLET', RIGID: 'RIGID', SUPPORT: 'SUPPORT' });
const POINT_KEYS = ['APOS', 'LPOS', 'POS', 'BPOS'], KNOWN_KINDS = ['REST', 'GUIDE', 'LINESTOP', 'ANCHOR', 'SPRING'];

export function stagedTreeFromUxml(uxml) {
  const doc = withElbows(uxml);
  const items = doc.sources.flatMap((source) => source.items || []);
  const points = routePoints(doc), used = new Set();
  const roots = items.length ? treeOfItems(items.filter(stillThere(doc, points)), points, used, supportKinds(doc)) : [];
  const added = doc.segments.filter((s) => !used.has(ownerOf(s))), nameOf = partNamer([...items, ...doc.components, ...doc.supports].map((one) => one.name));
  return [...roots, ...treeOfSegments(doc, added, points, nameOf), ...(items.length ? [] : supportsOf(doc, nameOf))];
}

// Puts what the user enriched in the tab into the document before it is saved.
export function keepEnrichment(doc, model) {
  for (const [node, item] of itemsOfNodes(doc, model)) if (node.enrichedAttributes) item.enrichedAttributes = node.enrichedAttributes;
  return doc;
}

// [node, source item] for the nodes that have one. The nodes of an opened UXML are numbered anew, so there each is found by its
// name and that of its parent; where several share both, they follow each other in the same order.
function itemsOfNodes(doc, model) {
  const { nodes } = model.hierarchy, items = doc.sources.flatMap((source) => source.items || []), own = new Map(items.map((item) => [item.id, item]));
  if (nodes.every((node) => own.get(node.id)?.name === node.name)) return nodes.map((node) => [node, own.get(node.id)]);
  const named = (list) => { const byId = new Map(list.map((one) => [one.id, one])); return (one) => `${byId.get(one.parentId)?.name || ''}\n${one.name}`; }, nodeName = named(nodes), itemName = named(items), waiting = new Map();
  for (const item of items.filter(stillThere(doc, routePoints(doc)))) waiting.set(itemName(item), [...(waiting.get(itemName(item)) || []), item]);
  return nodes.flatMap((node) => { const item = waiting.get(nodeName(node))?.shift(); return item ? [[node, item]] : []; });
}

// Which part of the route a tree node stands for: sourceIdOf(node) is the ownerOf(segment) of its segments. Parts without a
// source item have the id of their component.
export function routePartsOf(uxml, model) {
  const doc = uxml && withElbows(uxml);
  const ids = new Map(doc ? itemsOfNodes(doc, model).map(([node, item]) => [node.id, item.id]) : []), owners = new Map((doc?.segments || []).map((segment) => [segment.componentId, ownerOf(segment)]));
  return { ownerOf, sourceIdOf: (node) => ids.get(node?.id) ?? owners.get(node?.attributes?.UXML_COMPONENT_ID) };
}

function ownerOf(segment) { return segment.meta?.sourceStageNodeId || segment.componentId || segment.id; }

// Ports of each part, from its segments: a tee is the segments around one centre, anything else is a chain with two free ends.
function routePoints(doc) {
  const anchor = new Map(doc.anchors.map((a) => [a.id, a.point])), portAnchor = new Map(doc.ports.map((p) => [p.id, p.anchorId])), parts = new Map(), sizeAt = new Map(), owners = new Map();
  // Some apps state the diameters on the component. That of a flange, a valve or an olet may be the one of its own body, so it is left out.
  const components = new Map(doc.components.map((c) => [c.id, c])), placeOf = new Map(doc.anchors.map((a) => [`${a.componentId} ${a.role}`, a.point]));
  const geometry = new Map(doc.components.map((c) => [c.id, /^(PIPE|ELBOW|TEE|REDUCER)$/.test(c.type) ? c.derived?.engineeringGeometry || {} : {}]));
  for (const s of doc.segments) {
    const a = s.startAnchorId ?? portAnchor.get(s.startPortId), b = s.endAnchorId ?? portAnchor.get(s.endPortId), owner = ownerOf(s);
    if (!anchor.get(a) || !anchor.get(b)) continue;
    if (!parts.has(owner)) parts.set(owner, []);
    parts.get(owner).push({ s, a, b, leg: s.meta?.teePortRole === 'BP' || /_BRANCH_LEG$/.test(s.type || '') });
    for (const id of [a, b]) sizeAt.set(id, [...(sizeAt.get(id) || []), { owner, bore: s.bore ?? null, od: s.diameter ?? null }]);
  }
  for (const [owner, list] of parts) {
    const first = list[0], sizeOf = (id, own) => (own?.bore ?? own?.diameter) ? { bore: own.bore ?? null, od: own.diameter ?? null } : sizeAt.get(id).find((x) => x.owner !== owner && (x.bore ?? x.od)) || {};
    const stated = geometry.get(first.s.componentId) || {}, row = { size: { bore: first.s.bore ?? null, od: first.s.diameter ?? stated.odMm ?? null }, outletOd: first.s.meta?.outletOdMm ?? stated.reducerSmallOdMm };
    if (/OLET/.test(first.s.type || '') && list.length === 1) { if (row.size.bore) row.size.od = null; row.POS = anchor.get(first.a); row.BPOS = anchor.get(first.b); row.legSize = sizeOf(first.b, first.s); }
    else {
      const centre = /^TEE/.test(first.s.type || '') && list.length > 1 ? [first.a, first.b].find((id) => list.every((x) => x.a === id || x.b === id)) : null;
      if (centre) {
        const ordered = first.s.meta?.sourceStageNodeId ? list : [...list].sort((x, y) => x.leg - y.leg), ports = ordered.map((x) => (x.a === centre ? x.b : x.a));
        row.POS = anchor.get(centre);
        ['APOS', 'LPOS', 'BPOS'].forEach((key, i) => { if (ports[i]) row[key] = anchor.get(ports[i]); });
        if (ports[2]) { const leg = sizeOf(ports[2], ordered[2].s); row.legSize = { ...leg, od: leg.od ?? stated.branchOdMm }; }
      } else {
        const uses = new Map(); for (const x of list) for (const id of [x.a, x.b]) uses.set(id, (uses.get(id) || 0) + 1);
        const start = list.find((x) => uses.get(x.a) === 1) || first, end = list.find((x) => uses.get(x.b) === 1) || list.at(-1);
        row.APOS = anchor.get(start.a); row.LPOS = anchor.get(end.b);
        // The piping form has a segment for the run only. The branch is two points of the component: its centre and its branch end.
        const { componentId } = first.s, branchEnd = /^TEE/.test(first.s.type || '') && placeOf.get(`${componentId} BP`);
        if (branchEnd) { row.BPOS = branchEnd; row.POS = placeOf.get(`${componentId} CP`); row.legSize = { bore: components.get(componentId)?.branchBore, od: stated.branchOdMm }; }
      }
    }
    const corner = first.s.meta?.sourceCornerMm;
    if (corner && row.APOS) { const c = { x: corner[0], y: corner[1], z: corner[2] }; if (Math.abs(gap(c, row.APOS) - gap(c, row.LPOS)) < 2) row.POS = c; }
    owners.set(owner, row);
  }
  return owners;
}
// A bore is written as a bore, an outside diameter as an outside diameter. Never one as the other.
function putSizes(attributes, row) {
  if (row.size?.bore && !Number.parseFloat(attributes.ABORE)) attributes.ABORE = `${row.size.bore}mm`;
  if (row.size?.od) attributes.OUTSIDE_DIAMETER_MM ??= row.size.od;
  if (row.outletOd) attributes.OUTLET_OD_MM ??= row.outletOd;
  if (row.legSize?.bore) attributes.BBORE ??= `${row.legSize.bore}mm`;
  if (row.legSize?.od) attributes.BRANCH_OD_MM ??= row.legSize.od;
}
function gap(a, b) { return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }

// A part with two end points, or a support with a point, that is no longer in the route was deleted by another app.
function stillThere(doc, points) {
  const supports = new Set(doc.supports.flatMap((s) => (s.meta?.sourceRows || []).map((row) => row.sourceNodeId)));
  return (item) => {
    const type = TYPE_MAP[String(item.type || '').toUpperCase()], a = item.attributes || {};
    if (type === 'SUPPORT') return !sourcePoint(a.POS) || supports.has(item.id);
    const start = sourcePoint(a.APOS), end = sourcePoint(a.LPOS);
    return !type || points.has(item.id) || !start || !end || distance(start, end) <= 0.001;
  };
}
// The type now in the file, for supports whose own source type is no longer among its rows.
function supportKinds(doc) {
  const kinds = new Map();
  for (const s of doc.supports) {
    const now = [s.restraint, ...(s.restraint?.additionalRestraints || [])].map((row) => row?.kind).filter((kind) => kind && kind !== 'UNKNOWN');
    for (const row of s.meta?.sourceRows || []) if (now.length && KNOWN_KINDS.includes(String(row.kind).toUpperCase()) && !now.includes(String(row.kind).toUpperCase())) kinds.set(row.sourceNodeId, now[0]);
  }
  return kinds;
}

function treeOfItems(items, points, used, kinds) {
  const made = new Map(items.map((item) => {
    const attributes = Object.fromEntries(Object.entries(item.attributes || {}).filter(([key]) => key !== 'bore').map(([key, value]) => [key, unpack(value)])), row = points.get(item.id);
    if (kinds.has(item.id)) attributes.SUPPORT_KIND = kinds.get(item.id);
    if (row) { used.add(item.id); for (const key of POINT_KEYS) if (row[key]) attributes[key] = row[key]; putSizes(attributes, row); }
    return [item.id, { id: item.sourceId || '', name: item.name, type: item.type, ...(item.attributes?.bore !== undefined ? { bore: item.attributes.bore } : {}), attributes, ...(item.enrichedAttributes ? { enrichedAttributes: item.enrichedAttributes } : {}), ...(item.diagnostics ? { diagnostics: item.diagnostics } : {}), children: [] }];
  }));
  const roots = [];
  for (const item of items) (made.get(item.parentId)?.children || roots).push(made.get(item.id));
  return roots;
}
function unpack(value) {
  if (typeof value !== 'string' || !/^[{[]/.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
}

// Parts without a source item: made by another app, or added there.
function treeOfSegments(doc, segments, points, nameOf) {
  const components = new Map(doc.components.map((c) => [c.id, c])), branches = new Map(), seen = new Set();
  for (const s of segments) {
    const owner = ownerOf(s); if (seen.has(owner)) continue; seen.add(owner);
    const row = points.get(owner), component = components.get(s.componentId) || {}, line = component.pipelineRef || s.meta?.sourceLineRef || 'No line name';
    if (!row) continue;
    const word = String(component.normalizedType || component.type || s.type || '').toUpperCase(), type = TYPES[word] || TYPES[word.split(/[-_]/)[0]] || (/OLET/.test(word) ? 'OLET' : /BEND/.test(word) ? 'ELBO' : 'RIGID');
    const attributes = { ...(component.rawAttributes || {}), TYPE: type, UXML_COMPONENT_ID: s.componentId };
    for (const key of POINT_KEYS) if (row[key]) attributes[key] = row[key];
    putSizes(attributes, row);
    if (!branches.has(line)) branches.set(line, { name: line, type: 'BRANCH', attributes: { NAME: line }, children: [] });
    const { name, attributes: named } = nameOf(component.name || `${type} ${s.componentId}`, type, row.size);
    branches.get(line).children.push({ name, type, attributes: { ...attributes, ...named } });
  }
  return [...branches.values()];
}

function supportsOf(doc, nameOf) {
  const anchor = new Map(doc.anchors.map((a) => [a.id, a.point]));
  const children = doc.supports.flatMap((s) => { const at = anchor.get(s.supportAnchorId) || s.point; if (!at) return []; let host = null; try { host = certainHost(s); } catch { host = null; } const { name, attributes: named } = nameOf(s.name || s.id, 'SUPPORT'); return [{ name, type: 'SUPPORT', attributes: { ...named, TYPE: 'ATTA', POS: at, SUPPORT_KIND: s.restraint?.kind || '', ...(host ? { HOST: host.componentId } : {}) } }]; });
  return children.length ? [{ name: 'Supports', type: 'BRANCH', attributes: {}, children }] : [];
}
