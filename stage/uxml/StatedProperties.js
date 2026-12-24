import { numeric, text, upper } from '../export/JsonViewerUxmlGeometry.js';

// Values the source states for a part, but not on the part itself: the bore of a branch leg stands on the branch that
// leaves there, the bore of a straight pipe on its neighbours, and design values on the line. Nothing is calculated.
const LINE_VALUES = Object.freeze(['DESTEMP', 'DESPRESS', 'TESTPRESS', 'TEMP', 'PRES', 'TPRESS', 'INSULTHK', 'INSUTYPE']);
const NOT_SET = /^(-|unset|nulref|=0\/0|-100000(\.0+)?\s*[a-z]*|0(\.0+)?\s*[a-z]*)?$/i;
const isSet = (value) => value !== undefined && value !== null && typeof value !== 'object' && !NOT_SET.test(text(value));
const plain = (name) => text(name).replace(/^BRANCH\s+(?=\/)/i, '').replace(/^\//, '');
const attributesOf = (node) => node?.attributes || {};
const isBranch = (node) => ['BRAN', 'BRANCH'].includes(upper(node.kind || attributesOf(node).TYPE));
const isLeg = (segment) => segment.type === 'OLET' || segment.meta.teePortRole === 'BP';

// part id -> { bore, branch } for tees and olets: the bore at the end of the one branch that names the part there.
export function connectedBranches(nodes) {
  const branches = new Map(), found = new Map();
  for (const node of nodes) if (isBranch(node)) { const key = plain(attributesOf(node).NAME || node.name); branches.set(key, branches.has(key) ? null : node); }
  for (const node of nodes) {
    const a = attributesOf(node), branch = isSet(a.CREF) && branches.get(plain(a.CREF));
    if (!branch) continue;
    const b = attributesOf(branch), names = [a.REF, a.NAME, node.name].filter(isSet).map(plain);
    const sides = ['H', 'T'].filter((side) => isSet(b[`${side}REF`]) && names.includes(plain(b[`${side}REF`])));
    const bore = sides.length === 1 ? numeric(b[`${sides[0]}BOR`]) : null;
    if (bore > 0) found.set(node.id, { bore, branch: plain(b.NAME || branch.name) });
  }
  return found;
}

// Gives a bore to the segments that have none. Each one says where it came from. Two neighbours that differ give none.
export function fillBores(doc, nodes) {
  const byId = new Map(nodes.map((node) => [node.id, node])), branches = connectedBranches(nodes), at = new Map(), components = new Map(doc.components.map((c) => [c.id, c]));
  const put = (segment, bore, source) => { segment.bore = bore; segment.meta.boreSource = source; components.get(segment.componentId).bore = bore; };
  for (const segment of doc.segments) {
    for (const id of [segment.startAnchorId, segment.endAnchorId]) at.set(id, [...(at.get(id) || []), segment]);
    const source = segment.bore && attributesOf(byId.get(segment.meta.sourceStageNodeId)).BORE_SOURCE; // The staged JSON reader has filled this one in.
    if (source) segment.meta.boreSource = source;
    const stated = isLeg(segment) && !segment.bore && branches.get(segment.meta.sourceStageNodeId);
    if (stated) put(segment, stated.bore, `the branch that leaves here, ${stated.branch}`);
  }
  // A leg starts in the middle of the pipe it stands on, so it says nothing about that pipe, nor the pipe about the leg.
  const boreAt = (segment, id) => (segment.startAnchorId === id ? (isLeg(segment) ? null : segment.bore) : isLeg(segment) ? segment.bore : numeric(attributesOf(byId.get(segment.meta.sourceStageNodeId)).LBORE) || segment.bore);
  const differ = new Set();
  let open = doc.segments.filter((segment) => !segment.bore && segment.type !== 'REDUCER');
  for (let count = -1; count !== open.length;) {
    count = open.length;
    const found = open.map((segment) => [...new Set((isLeg(segment) ? [segment.endAnchorId] : [segment.startAnchorId, segment.endAnchorId]).flatMap((id) => at.get(id).filter((other) => other !== segment).map((other) => boreAt(other, id))).filter((bore) => bore > 0))]);
    open.forEach((segment, i) => { if (found[i].length === 1) put(segment, found[i][0], 'the part it touches'); else if (found[i].length) differ.add(segment); });
    open = open.filter((segment) => !segment.bore);
  }
  for (const segment of open.filter((s) => differ.has(s))) doc.diagnostics.push({ id: `BORE:${segment.id}`, severity: 'WARNING', code: 'BORE_NEIGHBOURS_DIFFER', message: 'The two neighbours of this part state different bores, so it has none.', sourceNodeId: segment.meta.sourceStageNodeId, sourceName: segment.meta.sourceName });
}

// What the source states about each part, under the names other tools read where the unit is known, else under its own name as text.
export function statedAttributes(node, byId) {
  const a = attributesOf(node), out = {}, line = {};
  for (let up = node; up; up = byId.get(up.parentId)) for (const key of [...LINE_VALUES, 'PSPE', 'ISPE']) if (line[key] === undefined && isSet(attributesOf(up)[key])) line[key] = attributesOf(up)[key];
  const material = [a['MATERIAL-NAME'], a.MATERIAL_NAME, a.MATERIAL, a.MTXX].find(isSet), insulation = /^[\d.]+\s*mm$/i.test(text(a.INSU)) ? numeric(a.INSU) : null;
  const specification = line.PSPE ?? /^\/([^/]+)\/[^/]+$/.exec(text(a.SPRE))?.[1];
  if (material) out.MATERIAL = text(material);
  if (specification) out['PIPING-CLASS'] = plain(specification);
  if (insulation > 0) out['INSULATION-THICKNESS'] = insulation;
  if (line.ISPE !== undefined) out['INSULATION-SPEC'] = plain(line.ISPE);
  for (const key of LINE_VALUES) if (line[key] !== undefined) out[key] = text(line[key]);
  return out;
}
