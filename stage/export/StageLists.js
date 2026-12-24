import { enrichmentStatus } from '../render/StageEnrichmentLookup.js';

/**
 * Functionality: the parts, supports and lines of a model as tables.
 * Parameters: parts from StageParts.js, and whether the model states its unit.
 * Outputs: { columns, rows } for each list. Sizes are DN, lengths and coordinates mm; E, N and U are the X, Y and Z of the model.
 * Fallback: an empty cell for what neither the source nor the enrichment states. Nothing is guessed.
 */

const SUPPORT = 'Support', OTHER = 'Other', COUNTED = [['Elbows', 'Elbow'], ['Tees and olets', 'Tee / olet'], ['Reducers', 'Reducer'], ['Flanges', 'Flange'], ['Gaskets', 'Gasket'], ['Valves', 'Valve'], ['Instruments', 'Instrument'], ['Supports', SUPPORT], ['Other parts', OTHER]];

export function partRows(parts, unitKnown) {
  const rows = parts.filter((part) => part.type !== SUPPORT).map((part) => {
    const { enriched: e, stated } = part;
    return [part.name, part.type, part.kind, part.ref, part.lineNo, part.lineName, part.branch, part.size, part.size2, round(part.length), classOf(part), e.pressureRating, e.schedule, e.wallThicknessMm, stated.MATERIAL || e.material, e.componentWeightKg, ...place(part.centre)];
  });
  return { columns: ['Name', 'Type', 'Source type', 'Reference', 'Line number', 'Line name', 'Branch', 'Size DN', 'Second size DN', 'Length mm', 'Piping class', 'Rating', 'Schedule', 'Wall mm', 'Material', 'Weight kg', ...placeNames('Centre', unitKnown)], rows };
}

export function supportRows(parts, unitKnown) {
  const rows = parts.filter((part) => part.type === SUPPORT).map((part) => {
    const a = part.node?.attributes || {}, { restraint, row, host } = part.support;
    const kinds = restraint?.kind && restraint.kind !== 'UNKNOWN' ? [restraint, ...(restraint.additionalRestraints || [])].map((one) => [one.kind, one.direction].filter(Boolean).join(' ')) : [];
    return [part.name, a.SUPPORT_TAG, part.ref, row?.kind || a.SUPPORT_KIND || a.SUPPORT_TYPE, stateText(a.DTXR), list(kinds), row?.gapMm, part.lineNo, part.lineName, part.branch, host?.size || part.size, host?.name, host?.type, ...place(part.point || part.centre)];
  });
  return { columns: ['Name', 'Support tag', 'Reference', 'Support type', 'Description', 'Restraints at this point', 'Gap mm', 'Line number', 'Line name', 'Branch', 'Pipe size DN', 'On part', 'Part type', ...placeNames('', unitKnown)], rows };
}

// One row per line number. Lines without one are told apart by their name.
export function lineRows(parts) {
  const lines = new Map();
  for (const part of parts) {
    const key = part.lineNo ? `no:${part.lineNo}` : part.lineName && `name:${part.lineName}`;
    if (key) lines.set(key, [...(lines.get(key) || []), part]);
  }
  const rows = [...lines.values()].map((own) => {
    const e = (read) => list(own.map((part) => read(part.enriched, part))), sizes = [...new Set(own.filter((part) => part.type !== SUPPORT && part.size).map((part) => part.size))].sort((a, b) => a - b), length = (some) => round(some.reduce((sum, part) => sum + (part.length || 0), 0) / 1000, 3);
    const pipes = own.filter((part) => part.type === 'Pipe'), states = new Set(own.map((part) => enrichmentStatus(Object.keys(part.enriched).length ? part.enriched : null)));
    return [own[0].lineNo, list(own.map((part) => part.lineName)), new Set(own.map((part) => part.branch).filter(Boolean)).size, sizes.join('; '), list(own.filter((part) => part.type !== SUPPORT).map(classOf)), length(pipes), length(own), pipes.length, ...COUNTED.map(([, type]) => own.filter((part) => part.type === type).length),
      e((r, part) => r.designTemperatureC ?? part.stated.DESTEMP), e((r, part) => (r.designPressure ? `${r.designPressure}${/[a-z]/i.test(r.designPressure) || !r.designPressureUnit ? '' : ` ${r.designPressureUnit}`}` : part.stated.DESPRESS)), e((r) => r.operatingTemperatureC), e((r) => r.fluidService),
      e((r, part) => r.insulationThicknessMm ?? part.stated['INSULATION-THICKNESS']), ['conflict', 'missing', 'partial', 'full', 'none'].filter((state) => states.has(state)).map((state) => ENRICHMENT_STATUS[state])[0]];
  }).sort((a, b) => Number(!a[0]) - Number(!b[0]) || `${a[0] || a[1]}`.localeCompare(`${b[0] || b[1]}`, 'en', { numeric: true }));
  return { columns: ['Line number', 'Line names', 'Branches', 'Sizes DN', 'Piping class', 'Straight pipe m', 'Length with fittings m', 'Pipes', ...COUNTED.map(([title]) => title), 'Design temperature C', 'Design pressure', 'Operating temperature C', 'Fluid', 'Insulation mm', 'Line list check'], rows };
}

export const ENRICHMENT_STATUS = { conflict: 'Conflict', missing: 'No line list match', partial: 'Needs review', full: 'Resolved', none: 'Not enriched' };
function classOf({ enriched, stated }) { return enriched.pipingClass || stated['PIPING-CLASS'] || ''; }
function stateText(value) { return /^(-+|unset)?$/i.test(String(value ?? '').trim()) ? '' : String(value).trim(); }
function list(values) { return [...new Set(values.filter((value) => value !== null && value !== undefined && value !== ''))].join('; '); }
function round(value, digits = 1) { return Number.isFinite(value) ? Number(value.toFixed(digits)) : ''; }
function place(point) { return point ? point.map((value) => round(value)) : ['', '', '']; }
function placeNames(what, unitKnown) { return ['E', 'N', 'U'].map((axis) => `${what ? `${what} ` : ''}${axis}${unitKnown ? ' mm' : ''}`); }
