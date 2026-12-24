/**
 * Functionality: the value of a part for the Color By modes that show a size, a class or a design condition.
 * Parameters: the mode, the part's node, its enriched record and the UXML document of the model.
 * Outputs: a number or text per part, and legend groups: one per value, or six ranges where there are more numbers.
 * Fallback: null for a part whose source does not state the value; it goes to the grey group.
 */

import { TYPE_MAP, numeric } from '../export/JsonViewerUxmlGeometry.js';
import { dnForOutsideDiameter } from './StageJsonEnrichmentEngine.js';
import { routePartsOf } from '../uxml/UxmlToStagedTree.js';

// One hue, dark for low and light for high, checked as an ordered ramp against the dark canvas.
const RAMP = [0x1757ac, 0x2370cd, 0x338ced, 0x6aabf1, 0x9dc8f7, 0xcce3fd];

export const VALUE_MODES = Object.freeze({
  size: { title: 'Pipe size', none: 'No size stated', label: (span) => `DN ${span}`, read: (part) => part.sizes.get(part.primitiveId) ?? part.sizes.get(part.node?.id) ?? positive(part.enriched?.nominalBoreMm) ?? positive(part.node?.attributes?.ABORE) },
  pipingClass: { title: 'Piping class', none: 'No class stated', text: true, read: ({ enriched, node }) => enriched?.pipingClass || classOf(node) },
  designTemperature: { title: 'Design temperature', none: 'Not stated', label: (span) => `${span} °C`, read: ({ enriched }) => numeric(enriched?.designTemperatureC) },
  designPressure: { title: 'Design pressure', none: 'Not stated', label: (span) => `${span} MPa`, read: ({ enriched }) => numeric(enriched?.designPressureMpa) },
});

function positive(value) { const n = numeric(value); return n > 0 ? n : null; }
// PSPE names the class of a pipe. SPRE names a part of a class: /CLASS/PART. A support's SPRE names the support standard.
function classOf(node) {
  if (!node || TYPE_MAP[String(node.kind).toUpperCase()] === 'SUPPORT') return null;
  const { PSPE, SPRE } = node.attributes || {};
  return String(PSPE || '').replace(/^\//, '') || /^\/([^/]+)\/./.exec(String(SPRE || ''))?.[1] || null;
}

// Nominal size per tree node of the model (per source item without one), and per shape for an RVM, whose straight pipes have no item of their own.
export function sizesFromUxml(doc, model = null) {
  const sizes = new Map(), shapes = new Map((doc?.sources || []).flatMap((source) => source.items || []).map((item) => [item.id, item.attributes?.SOURCE_SHAPE_IDS]));
  for (const segment of doc?.segments || []) {
    const size = positive(segment.bore) ?? dnForOutsideDiameter(segment.diameter), id = segment.meta?.sourceStageNodeId;
    if (size) for (const key of [id, ...String(shapes.get(id) || '').split(' ')]) if (key && !sizes.has(key)) sizes.set(key, size);
  }
  if (!doc || !model) return sizes;
  const { sourceIdOf } = routePartsOf(doc, model), { nodes } = model.hierarchy, ofNodes = nodes.map((node) => [node.id, sizes.get(sourceIdOf(node))]);
  for (const [id, size] of ofNodes) if (size) sizes.set(id, size); else sizes.delete(id);
  return sizes;
}

// groups: [{ value, refs }]. Gives each its label and colour, lowest first. merge(from, to) is called for values that share a range.
export function orderValueGroups(mode, groups, merge) {
  const { label } = VALUE_MODES[mode], known = groups.filter((group) => group.value !== null).sort((a, b) => a.value - b.value);
  const perRange = known.length / Math.min(known.length, RAMP.length), rows = [];
  known.forEach((group, index) => {
    const range = Math.floor(index / perRange + 1e-9), row = rows[range];
    if (!row) { rows[range] = Object.assign(group, { last: group.value }); return; }
    row.refs.push(...group.refs); row.last = group.value; merge(group, row);
  });
  rows.forEach((row, index) => {
    row.label = label(row.last === row.value ? row.value : `${row.value} to ${row.last}`);
    row.color = RAMP[rows.length === 1 ? 3 : Math.round((index * (RAMP.length - 1)) / (rows.length - 1))];
  });
  return [...rows, ...groups.filter((group) => group.value === null)];
}
