import { branchNameForNode, lineKeyForBranch } from '../render/StageEnrichmentLookup.js';
import { partKind } from '../render/StageColorBy.js';
import { VALUE_MODES } from '../render/StageColorByValue.js';
import { dnForOutsideDiameter } from '../parser/PipeSizes.js';
import { metresPerUnit } from '../render/StageUnits.js';
import { statedAttributes } from '../uxml/StatedProperties.js';
import { withElbows } from '../uxml/PipingElbows.js';
import { routePartsOf } from '../uxml/UxmlToStagedTree.js';
import { sourcePoint } from './JsonViewerUxmlGeometry.js';
import { lineFor } from './JsonViewerUxmlExport.js';

/**
 * Functionality: the parts of a model as a take-off counts them, with what the source, the UXML and the enrichment say of each.
 * Parameters: StageModel, its UXML document or null, the enrichment settings that say where a branch name has its line number,
 * and boxOf(key), which gives the drawn box [minX..maxZ] of an item, or null.
 * Outputs: { key, node, enriched, name, type, kind, ref, lineNo, lineName, branch, size, size2, length, stated, centre, point,
 * support }. key is that of a tree item, or of a shape for a straight pipe drawn in its branch. size is a DN. length is along
 * the pipe, centre is that of the shapes and point is the place the source states, all in mm. support: { restraint, row, host }.
 * Fallback: null or '' for what is not stated. Coordinates stay in model units when the unit is not known.
 */

export function stageParts(model, uxml, enrichment, boxOf = () => null) {
  const nodes = model.hierarchy?.nodes || [], byId = new Map(nodes.map((node) => [node.id, node])), found = new Map(), componentsById = new Map((model.components || []).map((component) => [component.id, component]));
  const add = (key, node, component = null) => { if (!found.has(key)) found.set(key, { key, node, component, shapes: [] }); return found.get(key); };
  for (const node of nodes) if (partKind(null, node, byId).isPart) add(`node:${node.id}`, node);
  for (const shape of model.primitives || []) {
    const component = componentsById.get(shape.componentId), { node } = partKind(component, byId.get(shape.nodeId), byId);
    // A shape in the branch itself is a straight pipe. Other shapes belong to the part they are in.
    add(component ? `component:${component.id}` : node && !isBranch(node) ? `node:${node.id}` : `primitive:${shape.id}`, node, component).shapes.push(shape);
  }
  // A tree node may only hold a component, which is the part then.
  const holders = new Set([...found.values()].map((part) => part.component?.nodeId)), mm = (metresPerUnit(model.source?.units) || 0.001) * 1000, route = routeOf(uxml, model);
  const parts = [...found.values()].filter((part) => part.component || part.shapes.length || !holders.has(part.node.id)).map((part) => describePart(part, { byId, route, mm, enrichment, boxOf }));
  const partOfSegment = new Map(parts.flatMap((part) => part.legs.flatMap((leg) => [leg.componentId, ...(leg.meta?.replaces || [])].map((id) => [id, part]))));
  for (const part of parts) if (part.type === 'Support') part.support = supportOf(part, route, partOfSegment);
  return parts;
}

function describePart({ key, node, component, shapes }, { byId, route, mm, enrichment, boxOf }) {
  const [type] = partKind(component, node, byId).group, attributes = node?.attributes || {}, enriched = component?.enrichedAttributes || node?.enrichedAttributes || {}, single = key.startsWith('primitive:');
  const legs = [...new Set([...(single ? [] : route.legsOfNode(node)), ...shapes.flatMap((shape) => route.legsOfShape(shape.id))])], branchLegs = legs.filter(isBranchLeg), run = legs.filter((leg) => !isBranchLeg(leg));
  const branchNode = ancestorBranch(node, byId), branch = branchNode || attributes.OWNER ? branchNameForNode(node, byId) : '';
  const size = run.map(sizeOf).find(Boolean) ?? VALUE_MODES.size.read({ sizes: new Map(), node, enriched }), size2 = legs.map((leg) => leg.meta?.sourceOutletBoreMm).find(Boolean) ?? branchLegs.map(sizeOf).find(Boolean) ?? null;
  const box = boxOf(key), point = scaled(sourcePoint(attributes.POS), mm);
  return { key, node, enriched, type, legs, branch, name: component?.name || (single ? legs[0]?.meta?.sourceName || `Shape of ${node?.name || 'the model'}` : node?.name || node?.id || ''),
    kind: component?.semanticType || (single ? '' : attributes.TYPE || node?.kind || ''), ref: String(attributes.REF || attributes.UXML_NAME || ''),
    lineNo: enriched.lineNo || (branch && lineKeyForBranch(branch, enrichment)) || '', lineName: branch ? lineFor(branchNode || { name: branch }, node) : '',
    size, size2: size2 === size ? null : size2, length: run.length && type !== 'Tee / olet' ? run.reduce((sum, leg) => sum + leg.lengthMm, 0) : null, stated: node ? statedAttributes(node, byId) : {},
    centre: (box && scaled([0, 1, 2].map((axis) => (box[axis] + box[axis + 3]) / 2), mm)) || run[0]?.middle || point, point };
}

// The rows and the restraint the source states at a support, and the part it stands on. A UXML from elsewhere has all supports
// in one branch of their own; then the line is that of the part.
function supportOf(part, route, partOfSegment) {
  const { support, row = null } = route.supportOfNode(part.node), host = (support?.hostCandidates || []).map((candidate) => partOfSegment.get(candidate.componentId)).find(Boolean) || null;
  if (host && !row) for (const field of ['lineNo', 'lineName', 'branch']) part[field] = host[field];
  return { restraint: support?.restraint || null, row, host };
}

function isBranch(node) { return node?.kind === 'BRANCH'; }
function ancestorBranch(node, byId) { for (let up = node, hops = 0; up && hops < 64; up = byId.get(up.parentId), hops += 1) if (isBranch(up)) return up; return null; }
function isBranchLeg(leg) { return leg.meta?.teePortRole === 'BP'; }
function sizeOf(leg) { return Number(leg.bore) > 0 ? Number(leg.bore) : dnForOutsideDiameter(leg.diameter) ?? null; }
function scaled(point, mm) { return point && point.map((value) => value * mm); }

// The segments of the route, found by the tree node or the shape they were made from.
function routeOf(uxml, model) {
  const doc = uxml && withElbows(uxml);
  const legs = new Map(), shapes = new Map(), supports = new Map(), points = new Map((doc?.anchors || []).map(({ id, point }) => [id, [point.x, point.y, point.z]])), { sourceIdOf, ownerOf } = routePartsOf(doc, model);
  for (const segment of doc?.segments || []) {
    const a = points.get(segment.startAnchorId), b = points.get(segment.endAnchorId), owner = ownerOf(segment);
    // An elbow is as long as its arc: the length our own UXML states for it is the way between its ends. Anything else is as long as that way.
    const { arc, bendRadiusMm } = segment.meta || {}, leg = { ...segment, lengthMm: arc?.sweepRad > 0 && bendRadiusMm > 0 ? arc.sweepRad * bendRadiusMm : segment.length > 0 && segment.lengthUnit === 'MM' ? segment.length : a && b ? Math.hypot(...a.map((value, i) => value - b[i])) : 0, middle: a && b ? a.map((value, i) => (value + b[i]) / 2) : null };
    legs.set(owner, [...(legs.get(owner) || []), leg]);
  }
  for (const item of (doc?.sources || []).flatMap((source) => source.items || [])) for (const shape of String(item.attributes?.SOURCE_SHAPE_IDS || '').split(' ')) if (shape) shapes.set(shape, legs.get(item.id) || []);
  for (const support of doc?.supports || []) { supports.set(support.name || support.id, { support }); for (const row of support.meta?.sourceRows || []) supports.set(row.sourceNodeId, { support, row }); }
  return { legsOfNode: (node) => legs.get(sourceIdOf(node)) || [], legsOfShape: (id) => shapes.get(id) || [], supportOfNode: (node) => supports.get(sourceIdOf(node)) || supports.get(node?.attributes?.UXML_NAME || node?.name) || {} };
}
