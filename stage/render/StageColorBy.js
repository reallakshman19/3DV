/**
 * Functionality: works out the colour of every drawn part for Color By, and the matching legend.
 * Parameters: StageModel, render plan, mode ('componentType', 'lineNo', 'status' or one of VALUE_MODES),
 * the enrichment settings that say where the line number sits in a branch name, and the UXML document or a Map of its sizes.
 * Outputs: { title, note, groups, colors }: groups are the legend rows with the tree items they
 * cover, colors maps render entry ids to hex numbers.
 * Fallback: null for 'default' or without a model; items that fit no group are grey.
 */

import { branchNameForNode, enrichmentStatus, lineKeyForBranch } from './StageEnrichmentLookup.js';
import { VALUE_MODES, orderValueGroups, sizesFromUxml } from './StageColorByValue.js';

const BLUE = 0x338ced, ORANGE = 0xe76624, AQUA = 0x00a888, YELLOW = 0xd28e05, MAGENTA = 0xe24d8b, GREEN = 0x0aac23, VIOLET = 0x9887ef, RED = 0xeb6263;
const LINE_COLORS = [BLUE, ORANGE, AQUA, YELLOW, MAGENTA, GREEN, VIOLET, RED];
const GREY = 0x94a3b8, DARK_GREY = 0x52606f;

// Similar hues (orange/red, aqua/magenta for colour-blind readers) go to parts with different shapes.
const TYPE_GROUPS = [
  ['Pipe', BLUE, ['PIPE', 'TUBI', 'TUBING', 'TUBE']],
  ['Elbow', AQUA, ['ELBO', 'ELBOW', 'BEND']],
  ['Tee / olet', GREEN, ['TEE', 'OLET']],
  ['Reducer', ORANGE, ['REDU', 'REDUCER']],
  ['Flange', YELLOW, ['FLAN', 'FLANGE', 'FBLI']],
  ['Gasket', MAGENTA, ['GASK', 'GASKET']],
  ['Valve', VIOLET, ['VALV', 'VALVE']],
  ['Instrument', RED, ['INST', 'INSTRUMENT']],
  ['Support', GREY, ['SUPPORT', 'ATTA', 'ATTACHMENT']],
];
const OTHER_TYPE = ['Other', DARK_GREY];
const TYPE_BY_KIND = new Map(TYPE_GROUPS.flatMap((group) => group[2].map((kind) => [kind, group])));

// Same colours as the dots in the tree.
const STATUS_GROUPS = {
  full: ['Resolved', 0x34d399],
  partial: ['Needs review', 0xfbbf24],
  conflict: ['Conflict', 0xf87171],
  missing: ['No line list match', GREY],
  none: ['Not enriched', DARK_GREY],
};
const NO_LINE = 'No line number';

export function buildStageColoring(model, renderPlan, mode, enrichment, uxml = null) {
  if (!model || !(VALUE_MODES[mode] || ['componentType', 'lineNo', 'status'].includes(mode))) return null;
  const sizes = mode !== 'size' ? new Map() : uxml instanceof Map ? uxml : sizesFromUxml(uxml, model);
  const nodesById = new Map((model.hierarchy?.nodes || []).map((node) => [node.id, node]));
  const componentsById = new Map((model.components || []).map((component) => [component.id, component]));
  const byOwner = new Map(), groups = new Map(), groupByEntry = new Map();

  for (const entry of renderPlan?.entries || []) {
    if (entry.output === 'hidden') continue;
    const component = componentsById.get(entry.componentId), node = nodesById.get(entry.nodeId);
    // A shape drawn in the branch itself is one of its straight pipes, so it stands alone.
    const owner = component || (isBranch(node) ? null : node);
    let group = owner && byOwner.get(owner);
    if (!group) {
      const [label, color, value] = describe(mode, component, node, nodesById, enrichment, { sizes, primitiveId: entry.primitiveId });
      if (!groups.has(label)) groups.set(label, { label, color, value, refs: [] });
      group = groups.get(label);
      if (owner) byOwner.set(owner, group);
      group.refs.push(component ? { type: 'component', id: component.id } : owner ? { type: 'node', id: node.id } : { type: 'primitive', id: entry.primitiveId });
    }
    groupByEntry.set(entry.id, group);
  }

  const merged = new Map();
  const rows = VALUE_MODES[mode]?.label ? orderValueGroups(mode, [...groups.values()], (from, to) => merged.set(from, to)) : orderGroups(mode, [...groups.values()]);
  return {
    title: VALUE_MODES[mode]?.title || { componentType: 'Type', lineNo: 'Line No.', status: 'Enrichment status' }[mode],
    note: noteFor(mode, rows),
    groups: rows,
    colors: new Map([...groupByEntry].map(([id, group]) => [id, (merged.get(group) || group).color])),
  };
}

function isBranch(node) { return node?.kind === 'BRANCH'; }
// The node or the nearest one above it that is a part. An RVM can hold a part's shapes in containers of their own.
function partNode(node, nodesById) {
  let part = node;
  while (part && !TYPE_BY_KIND.has(String(part.kind || '').toUpperCase()) && !isBranch(part)) part = nodesById.get(part.parentId);
  return part && !isBranch(part) ? part : node;
}

function describe(mode, component, ownNode, nodesById, enrichment, shape) {
  const { node, group } = partKind(component, ownNode, nodesById), enriched = component?.enrichedAttributes || node?.enrichedAttributes;
  if (VALUE_MODES[mode]) {
    const value = VALUE_MODES[mode].read({ enriched, node, ...shape }) ?? null;
    return [value === null ? VALUE_MODES[mode].none : String(value), GREY, value];
  }
  if (mode === 'status') return STATUS_GROUPS[enrichmentStatus(enriched)];
  if (mode === 'lineNo') return [enriched?.lineNo || (node && lineKeyForBranch(branchNameForNode(node, nodesById), enrichment)) || NO_LINE, GREY];
  return group;
}

// The part that a component, or a shape in this node, belongs to, and its type: [label, color]. isPart: the node itself is one.
export function partKind(component, ownNode, nodesById) {
  const node = partNode(ownNode, nodesById), byKind = (kind) => TYPE_BY_KIND.get(String(kind || '').toUpperCase());
  return { node, isPart: Boolean(byKind(ownNode?.kind)), group: isBranch(node) ? TYPE_GROUPS[0] : byKind(component?.semanticType) || byKind(node?.kind) || OTHER_TYPE };
}

function orderGroups(mode, groups) {
  if (mode !== 'lineNo' && !VALUE_MODES[mode]) {
    const order = (mode === 'status' ? Object.values(STATUS_GROUPS) : [...TYPE_GROUPS, OTHER_TYPE]).map(([label]) => label);
    return groups.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  }
  const none = VALUE_MODES[mode]?.none || NO_LINE;
  const lines = groups.filter((group) => group.label !== none).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  lines.forEach((group, index) => { group.color = LINE_COLORS[index % LINE_COLORS.length]; });
  return [...lines, ...groups.filter((group) => group.label === none)];
}

function noteFor(mode, groups) {
  if (mode === 'status' && groups.every((group) => group.label === STATUS_GROUPS.none[0])) return 'Nothing is enriched yet. Import a line list in E Work, then run it.';
  if (mode.startsWith('design') && groups.every((group) => group.value === null)) return `No values yet. Import a line list that states them${mode === 'designPressure' ? ' with their unit' : ''} in E Work, then run it.`;
  if ((mode === 'lineNo' || mode === 'pipingClass') && groups.length > LINE_COLORS.length) return `${groups.length} ${mode === 'lineNo' ? 'lines' : 'classes'} share ${LINE_COLORS.length} colours. Click one to select it.`;
  return 'Click a row to select its items.';
}
