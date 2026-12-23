/**
 * Functionality: works out the colour of every drawn part for Color By, and the matching legend.
 * Parameters: StageModel, render plan, mode ('componentType', 'lineNo' or 'status') and the
 * enrichment settings that say where the line number sits in a branch name.
 * Outputs: { title, note, groups, colors }: groups are the legend rows with the tree items they
 * cover, colors maps render entry ids to hex numbers.
 * Fallback: null for 'default' or without a model; items that fit no group are grey.
 */

import { branchNameForNode, enrichmentStatus, lineKeyForBranch } from './StageEnrichmentLookup.js';

const BLUE = 0x338ced, ORANGE = 0xe76624, AQUA = 0x00a888, YELLOW = 0xd28e05, MAGENTA = 0xe24d8b, GREEN = 0x0aac23, VIOLET = 0x9887ef, RED = 0xeb6263;
const LINE_COLORS = [BLUE, ORANGE, AQUA, YELLOW, MAGENTA, GREEN, VIOLET, RED];
const GREY = 0x94a3b8, DARK_GREY = 0x52606f;

// Similar hues (orange/red, aqua/magenta for colour-blind readers) go to parts with different shapes.
const TYPE_GROUPS = [
  ['Pipe', BLUE, ['PIPE', 'TUBI', 'TUBE']],
  ['Elbow', AQUA, ['ELBO', 'ELBOW', 'BEND']],
  ['Tee / olet', GREEN, ['TEE', 'OLET']],
  ['Reducer', ORANGE, ['REDU', 'REDUCER']],
  ['Flange', YELLOW, ['FLAN', 'FLANGE', 'FBLI']],
  ['Gasket', MAGENTA, ['GASK', 'GASKET']],
  ['Valve', VIOLET, ['VALV', 'VALVE']],
  ['Instrument', RED, ['INST', 'INSTRUMENT']],
  ['Support', GREY, ['SUPPORT', 'ATTA']],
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

export function buildStageColoring(model, renderPlan, mode, enrichment) {
  if (!model || !['componentType', 'lineNo', 'status'].includes(mode)) return null;
  const nodesById = new Map((model.hierarchy?.nodes || []).map((node) => [node.id, node]));
  const componentsById = new Map((model.components || []).map((component) => [component.id, component]));
  const byOwner = new Map(), groups = new Map(), groupByEntry = new Map();

  for (const entry of renderPlan?.entries || []) {
    if (entry.output === 'hidden') continue;
    const component = componentsById.get(entry.componentId), node = nodesById.get(entry.nodeId);
    const owner = component || node;
    let group = owner && byOwner.get(owner);
    if (!group) {
      const [label, color] = describe(mode, component, node, nodesById, enrichment);
      if (!groups.has(label)) groups.set(label, { label, color, refs: [] });
      group = groups.get(label);
      if (owner) byOwner.set(owner, group);
      group.refs.push(component ? { type: 'component', id: component.id } : node ? { type: 'node', id: node.id } : { type: 'primitive', id: entry.primitiveId });
    }
    groupByEntry.set(entry.id, group);
  }

  const rows = orderGroups(mode, [...groups.values()]);
  return {
    title: { componentType: 'Type', lineNo: 'Line No.', status: 'Enrichment status' }[mode],
    note: noteFor(mode, rows),
    groups: rows,
    colors: new Map([...groupByEntry].map(([id, group]) => [id, group.color])),
  };
}

function describe(mode, component, node, nodesById, enrichment) {
  const enriched = component?.enrichedAttributes || node?.enrichedAttributes;
  if (mode === 'status') return STATUS_GROUPS[enrichmentStatus(enriched)];
  if (mode === 'lineNo') return [enriched?.lineNo || (node && lineKeyForBranch(branchNameForNode(node, nodesById), enrichment)) || NO_LINE, GREY];
  return TYPE_BY_KIND.get(String(component?.semanticType || '').toUpperCase()) || TYPE_BY_KIND.get(String(node?.kind || '').toUpperCase()) || OTHER_TYPE;
}

function orderGroups(mode, groups) {
  if (mode !== 'lineNo') {
    const order = (mode === 'status' ? Object.values(STATUS_GROUPS) : [...TYPE_GROUPS, OTHER_TYPE]).map(([label]) => label);
    return groups.sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  }
  const lines = groups.filter((group) => group.label !== NO_LINE).sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true }));
  lines.forEach((group, index) => { group.color = LINE_COLORS[index % LINE_COLORS.length]; });
  return [...lines, ...groups.filter((group) => group.label === NO_LINE)];
}

function noteFor(mode, groups) {
  if (mode === 'status' && groups.every((group) => group.label === STATUS_GROUPS.none[0])) return 'Nothing is enriched yet. Import a line list in E Work, then run it.';
  if (mode === 'lineNo' && groups.length > LINE_COLORS.length) return `${groups.length} lines share ${LINE_COLORS.length} colours. Click one to select it.`;
  return 'Click a row to select its items.';
}
