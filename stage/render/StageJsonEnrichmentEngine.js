/**
 * Functionality: populates calculation-ready piping attributes onto Stage JSON
 * viewer hierarchy nodes by running the XML->CII(2019) branch resolvers
 * headlessly (no converter UI involved). Parameters: loaded StageModel and the
 * viewer enrichment state (regex config + imported line list / piping class /
 * material map / weight master rows). Outputs: Map of nodeId -> enriched
 * attribute record (wall thickness, corrosion, rating, P1/T1, fluid density &
 * phase, insulation thickness, component & pipe weights). Fallback: nodes
 * without a resolvable branch produce a record flagged needsReview/missing.
 */

import { buildSelectedGeometryWorkflowConfig } from '../../enrichment/selected-geometry-branch-workflow.js';
import { buildPipingClassIndex, normalizePipingClass } from '../../enrichment/line-rules/piping-class-resolver.js';
import { resolveBranchProcessData } from '../../enrichment/line-rules/branch-process-resolver.js';
import { resolveLineListDensity } from '../../enrichment/line-rules/line-density-resolver.js';
import { rankXmlCiiWeightCandidates } from '../../enrichment/line-rules/weight-valve-hints.js';
import {
  deriveBoreFromBranchName,
  derivePipingClassFromBranchName,
  deriveRatingFromPipingClass,
  findLineListRow,
} from '../../enrichment/selected-geometry-branch-helpers.js';
import { rowNumber, rowValue } from '../../enrichment/selected-geometry-shared.js';
import { detectUnitFromHeader, detectUnitFromText, normalizePressure } from '../../rvm-pcf-extract/RvmLineListUnitDetector.js';
import { branchNameForNode, enrichmentStatus, lineKeyForBranch, lineKeySettings } from './StageEnrichmentLookup.js';

export const STAGE_JSON_ENRICHED_ATTRIBUTES_SCHEMA = 'stage-json-enriched-attributes/v2';

// Managed-stage component kinds that participate in enrichment. BRANCH nodes
// carry the routable branch name; component nodes inherit from their branch.
const COMPONENT_KINDS = new Set([
  'PIPE', 'ELBO', 'ELBOW', 'BEND', 'TEE', 'REDU', 'REDUCER', 'FLAN', 'FLANGE',
  'VALV', 'VALVE', 'INST', 'GASK', 'GASKET', 'OLET', 'SUPPORT', 'ATTA', 'BRANCH',
]);

const WEIGHTED_COMPONENT_KINDS = new Set(['FLAN', 'FLANGE', 'VALV', 'VALVE', 'INST', 'TEE', 'REDU', 'REDUCER', 'ELBO', 'ELBOW', 'BEND', 'GASK', 'GASKET', 'OLET']);

// [NPS inches, DN mm, outside diameter mm], from ASME B36.10M/B36.19M.
const PIPE_SIZES = Object.freeze([
  [0.125, 6, 10.3], [0.25, 8, 13.7], [0.375, 10, 17.1], [0.5, 15, 21.3], [0.75, 20, 26.7], [1, 25, 33.4],
  [1.25, 32, 42.2], [1.5, 40, 48.3], [2, 50, 60.3], [2.5, 65, 73.0], [3, 80, 88.9], [3.5, 90, 101.6], [4, 100, 114.3],
  [5, 125, 141.3], [6, 150, 168.3], [8, 200, 219.1], [10, 250, 273.0], [12, 300, 323.9],
  [14, 350, 355.6], [16, 400, 406.4], [18, 450, 457.0], [20, 500, 508.0], [22, 550, 559.0], [24, 600, 610.0],
  [26, 650, 660.0], [28, 700, 711.0], [30, 750, 762.0], [32, 800, 813.0], [34, 850, 864.0], [36, 900, 914.0],
  [38, 950, 965.0], [40, 1000, 1016.0], [42, 1050, 1067.0], [44, 1100, 1118.0], [46, 1150, 1168.0], [48, 1200, 1219.0],
]);
const DN_TO_OD_MM = new Map(PIPE_SIZES.map(([, dn, od]) => [dn, od]));
// Null for a diameter that is no pipe size. 1 % covers the rounding between inches and mm.
export function dnForOutsideDiameter(od) { return PIPE_SIZES.find(([, , size]) => Math.abs(size - od) <= size / 100)?.[1] ?? null; }
export function outsideDiameterForDn(dn) { return DN_TO_OD_MM.get(dn) ?? null; }
const NPS_TO_DN = Object.fromEntries(PIPE_SIZES.map(([nps, dn]) => [nps, dn]));

// Same column names as the piping class resolver reads.
const WALL_COLUMNS = ['wallThickness', 'WallThickness', 'WALL_THICK', 'WT', 'THK', 'Thickness'];
const CORROSION_COLUMNS = ['corrosion', 'corrosionAllowance', 'CORR_ALLOW', 'CORR', 'CA'];
const WEIGHT_BORE_COLUMNS = ['boreMm', 'convertedBore', 'Converted Bore', 'bore', 'Bore', 'BORE', 'DN', 'NB', 'NPS'];
const NO_WEIGHT_MATCH = 'no-same-bore-rating';
const RATING_COLUMNS = ['rating', 'Pressure Class', 'classRating'];

const STEEL_DENSITY_KG_M3 = 7850;

export function runJsonViewerEnrichment(model, enrichmentState) {
  const config = buildEngineConfig(enrichmentState);
  const pipingClassIndex = buildPipingClassIndex(config.pipingClass?.masterRows || []);
  const nodes = Array.isArray(model?.hierarchy?.nodes) ? model.hierarchy.nodes : [];
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const branchCache = new Map(); // branch name + bore -> resolved record
  const lookups = { classes: new Map(), weightRows: new Map(), weights: new Map() };
  const resolve = (branchName, boreMm) => {
    const key = `${branchName}|${boreMm ?? ''}`;
    if (!branchCache.has(key)) branchCache.set(key, resolveBranchRecord(branchName, boreMm, config, pipingClassIndex, enrichmentState, lookups.classes));
    return branchCache.get(key);
  };

  const enrichedAttributes = new Map(); // nodeId -> EnrichedPipingAttributes

  for (const node of nodes) {
    const kind = String(node?.kind || '').toUpperCase();
    if (!COMPONENT_KINDS.has(kind)) continue;
    const branchName = branchNameForNode(node, nodesById);
    if (!branchName) continue;
    const branch = resolve(branchName, itemBoreMm(node.attributes));
    enrichedAttributes.set(node.id, buildNodeRecord(node, kind, branch, config, lookups));
  }

  // Legacy RVM-model path: components carry nodeIds already covered above; any
  // component whose node was not walked (no hierarchy entry) is enriched from
  // its own name so RVM stage models keep working.
  for (const comp of model?.components || []) {
    if (!comp?.nodeId || enrichedAttributes.has(comp.nodeId)) continue;
    const branchName = String(comp.name || comp.nodeId);
    const branch = resolve(branchName, null);
    enrichedAttributes.set(comp.nodeId, buildNodeRecord({ id: comp.nodeId, name: branchName, attributes: {} }, 'PIPE', branch, config, lookups));
  }

  return enrichedAttributes;
}

function buildEngineConfig(state) {
  const rawConfig = {
    linelist: lineKeySettings(state),
    rating: {
      tokenDelimiter: state.delimiter || '-',
      pipingClassTokenIndex: String(state.pipingClassPosition || 5),
    },
    weight: {
      tokenDelimiter: state.delimiter || '-',
      boreTokenIndex: String(state.sizePosition || 3),
      npsToDn: NPS_TO_DN,
    },
  };
  return buildSelectedGeometryWorkflowConfig({
    masters: {
      lineList: state.masters?.lineList || [],
      pipingClass: state.masters?.pipingClass || [],
      materialMap: state.masters?.materialMap || [],
      weightMaster: state.masters?.weightMaster || [],
    },
    config: rawConfig,
  });
}

// Wall, diameter and weight depend on the bore, so an item that states its own bore is resolved
// with it. The size in the branch name is only used for items without one.
function resolveBranchRecord(branchName, itemBore, config, pipingClassIndex, enrichmentState, classLookups) {
  const lineKey = lineKeyForBranch(branchName, enrichmentState);
  const lineRow = lineKey ? findLineListRow(lineKey, config) : null;
  const classFromName = derivePipingClassFromBranchName(branchName, config);
  const classFromLineList = rowValue(lineRow, ['pipingClass', 'Piping Class', 'PIPING_CLASS']);
  const pipingClassFromBranch = classFromName || classFromLineList;
  let boreMm = itemBore ?? deriveBoreFromBranchName(branchName, config);
  if (boreMm == null && lineRow) boreMm = rowNumber(lineRow, ['convertedBore', 'bore', 'DN', 'NB', 'NPS']);

  const ratingFromName = deriveRatingFromPipingClass(pipingClassFromBranch, config);
  const ratingFromLineList = rowValue(lineRow, ['rating', 'Rating', 'RATING']);
  const ratingSeed = ratingFromName || ratingFromLineList;

  // Branches of one line share the lookup: apart from overrides, which the viewer has none of, the
  // result depends only on these four values.
  const lookupKey = [lineKey, pipingClassFromBranch, boreMm, ratingSeed].join('|');
  const resolved = classLookups.get(lookupKey) || resolveBranchProcessData({
    branchName,
    lineKey,
    lineRow: { ...(lineRow || {}), pipingClass: pipingClassFromBranch },
    boreMm,
    componentType: 'PIPE',
    rating: ratingSeed,
    materialMap: config.material?.mapRows || [],
    pipingClassIndex,
    overrides: config.overrides || {},
    xmlNode: null,
    xmlBranch: null,
    config,
  });
  classLookups.set(lookupKey, resolved);

  const rating = ratingSeed || resolved.rating || '';
  const densityInfo = resolveLineListDensity(lineRow, null);
  const classRow = resolved.pipingClassMatchedRow;
  const schedule = rowValue(classRow, ['schedule', 'Schedule', 'SCHEDULE', 'SCH', 'Sch']);
  const pipeOdMm = firstFinite(
    rowNumber(classRow, ['od', 'OD', 'OD_MM', 'Outside Diameter', 'PIPE_OD']),
    boreMm != null ? DN_TO_OD_MM.get(Math.round(boreMm)) ?? null : null,
  );
  // The shared resolver reports 0 from an 'override' when it finds nothing, so read both values from
  // the matched master row. A corrosion allowance of 0 in the master is real; a wall of 0 is not.
  const wallThicknessMm = rowNumber(classRow, WALL_COLUMNS) || null;
  const corrosionAllowanceMm = rowNumber(classRow, CORROSION_COLUMNS);
  const pressure = designPressure(lineRow, config, enrichmentState.pressureUnit);
  const conflicts = [
    conflictText('Rating', ratingNumber, [['class name', ratingFromName], ['line list', ratingFromLineList], ['piping class master', rowValue(classRow, RATING_COLUMNS)]]),
    conflictText('Piping class', normalizePipingClass, [['branch name', classFromName], ['line list', classFromLineList]], (a, b) => a.startsWith(b) || b.startsWith(a)),
  ].filter(Boolean);
  const insideDiameterMm = pipeOdMm != null && wallThicknessMm != null ? round3(pipeOdMm - 2 * wallThicknessMm) : null;
  const pipeWeightKgPerM = pipeOdMm != null && insideDiameterMm != null
    ? round3((Math.PI / 4) * (pipeOdMm ** 2 - insideDiameterMm ** 2) * 1e-6 * STEEL_DENSITY_KG_M3)
    : null;

  return {
    branchName,
    lineKey,
    lineRow,
    lineMiss: !lineRow,
    pipingClass: resolved.pipingClass || pipingClassFromBranch || '',
    rating,
    pressure,
    conflicts,
    t1: rowValue(lineRow, ['t1']),
    t2: rowValue(lineRow, ['t2']),
    t3: rowValue(lineRow, ['t3']),
    hydroPressure: rowValue(lineRow, ['hydroPressure']),
    fluidPhase: String(densityInfo.phase || rowValue(lineRow, ['phase']) || ''),
    fluidDensityKgM3: toFinite(densityInfo.value),
    fluidDensitySource: densityInfo.source || 'none',
    fluidService: rowValue(lineRow, ['lineKey1', 'Service', 'Fluid', 'SERVICE', 'FLUID']),
    insulationThicknessMm: toFinite(rowValue(lineRow, ['insThk'])),
    nominalBoreMm: boreMm ?? null,
    pipeOdMm: pipeOdMm ?? null,
    schedule,
    wallThicknessMm,
    wallThicknessSource: wallThicknessMm == null ? 'none' : 'piping-class-master',
    corrosionAllowanceMm,
    corrosionSource: corrosionAllowanceMm == null ? 'none' : 'piping-class-master',
    material: resolved.material || '',
    materialCode: resolved.materialCode || '',
    materialSource: resolved.materialSource || '',
    pipeWeightKgPerM,
    pipingClassConfidence: resolved.pipingClassConfidence ?? null,
    pipingClassNeedsReview: Boolean(resolved.pipingClassNeedsReview),
  };
}

// The unit comes from the cell, then the user's choice, then the column header. Without one the
// number is kept as written, but no MPa value is given.
function designPressure(lineRow, config, chosenUnit) {
  const value = rowValue(lineRow, ['p1']);
  if (!value) return { value: null, unit: '', mpa: null };
  const column = lineRow._bindings?.p1 || config.linelist?.fieldMap?.p1;
  const header = String(column || '').replace(/_/g, ' ');
  const unit = (detectUnitFromText(value, 'PRESSURE') || (chosenUnit && { unit: chosenUnit }) || detectUnitFromHeader(header, 'p1'))?.unit || '';
  return { value, unit, mpa: unit ? round3(normalizePressure(value, unit, 'MPa')) : null };
}

// sources are [name, value] in order of precedence, so the first one filled in is the one used.
function conflictText(field, normalize, sources, agree = (a, b) => a === b) {
  const [used, ...others] = sources.filter(([, value]) => normalize(value));
  const different = others.filter(([, value]) => !agree(normalize(value), normalize(used[1])));
  return different.length ? `${field}: ${used[1]} from ${used[0]} used, but ${different.map(([name, value]) => `${name} says ${value}`).join(' and ')}` : '';
}

// Only pressure classes such as 900, 900# or CL900 can be compared; PN ratings are left out.
function ratingNumber(value) {
  return String(value ?? '').trim().match(/^(?:ASME|ANSI|CLASS|CL|#)*\s*(\d+)\s*(?:#|LBS?)?$/i)?.[1] || '';
}

function itemBoreMm(attrs) {
  return boreMmFromAttr(attrs?.ABORE) ?? boreMmFromAttr(attrs?.HBOR) ?? boreMmFromAttr(attrs?.bore);
}

function buildNodeRecord(node, kind, branch, config, lookups) {
  const componentWeight = componentWeightForNode(node, kind, branch.nominalBoreMm, branch, config, lookups);

  const missing = [];
  if (!branch.lineKey) missing.push('lineKey');
  if (branch.lineMiss) missing.push('lineListRow');
  if (branch.pipeOdMm == null) missing.push('pipeOdMm');
  if (branch.wallThicknessMm == null) missing.push('wallThicknessMm');
  if (branch.corrosionAllowanceMm == null) missing.push('corrosionAllowanceMm');
  if (componentWeight.method === NO_WEIGHT_MATCH) missing.push('componentWeightKg');
  if (branch.pressure.value && !branch.pressure.unit) missing.push('designPressureUnit');
  if (branch.fluidDensityKgM3 == null) missing.push('fluidDensityKgM3');

  return {
    schema: STAGE_JSON_ENRICHED_ATTRIBUTES_SCHEMA,
    // Identity
    branchName: branch.branchName,
    lineNo: branch.lineKey,
    componentType: kind,
    // Piping specification
    pipingClass: branch.pipingClass,
    pressureRating: branch.rating,
    nominalBoreMm: branch.nominalBoreMm,
    pipeOdMm: branch.pipeOdMm,
    schedule: branch.schedule,
    wallThicknessMm: branch.wallThicknessMm,
    corrosionAllowanceMm: branch.corrosionAllowanceMm,
    // Process conditions
    designPressure: branch.pressure.value,
    designPressureUnit: branch.pressure.unit || null,
    designPressureMpa: branch.pressure.mpa,
    designTemperatureC: toFinite(branch.t1),
    operatingTemperatureC: toFinite(branch.t2),
    minimumTemperatureC: toFinite(branch.t3),
    hydroPressure: branch.hydroPressure || null,
    // Fluid
    fluidService: branch.fluidService || null,
    fluidPhase: branch.fluidPhase || null,
    fluidDensityKgM3: branch.fluidDensityKgM3,
    fluidDensitySource: branch.fluidDensitySource,
    // Insulation
    insulationThicknessMm: branch.insulationThicknessMm,
    // Material
    material: branch.material,
    materialCode: branch.materialCode,
    // Weights
    componentWeightKg: componentWeight.weightKg,
    componentWeightMethod: componentWeight.method,
    pipeWeightKgPerM: branch.pipeWeightKgPerM,
    // Audit
    enrichmentConfidence: branch.conflicts.length ? 'conflict' : branch.lineMiss ? 'missing' : branch.pipingClassNeedsReview ? 'review' : 'resolved',
    needsReview: branch.lineMiss || branch.pipingClassNeedsReview || branch.conflicts.length > 0,
    conflicts: [...branch.conflicts],
    missing,
    sources: {
      wallThickness: branch.wallThicknessSource,
      corrosion: branch.corrosionSource,
      material: branch.materialSource,
      fluidDensity: branch.fluidDensitySource,
    },
  };
}

// Flange/valve/fitting lump weight from the imported weight master, matched on
// bore + rating + component length (APOS->LPOS) exactly like the XML->CII flow.
function componentWeightForNode(node, kind, boreMm, branch, config, lookups) {
  if (!WEIGHTED_COMPONENT_KINDS.has(kind)) return { weightKg: null, method: '' };
  if (!Array.isArray(config.weight?.masterRows) || !config.weight.masterRows.length) return { weightKg: null, method: '' };
  if (boreMm == null || !branch.rating) return { weightKg: null, method: '' };
  const attrs = node?.attributes || {};
  const start = pointFromAttrValue(attrs.APOS) || pointFromAttrValue(attrs.POS);
  const end = pointFromAttrValue(attrs.LPOS);
  const lengthMm = start && end ? Math.hypot(end.x - start.x, end.y - start.y, end.z - start.z) : null;
  if (lengthMm == null) return { weightKg: null, method: '' };
  const item = {
    boreMm,
    rating: branch.rating,
    lengthMm,
    nodeName: String(node?.name || node?.id || ''),
    componentType: kind,
    componentRefNo: String(attrs.COMPONENT_REF_NO || attrs.COMPONENTREFNO || ''),
    dtxr: String(attrs.DTXR || attrs.RAW_TYPE || kind),
  };
  // The ranker looks for valve codes in the name and ignores which digits follow them, so items that
  // differ only in serial number get the same answer.
  const key = JSON.stringify({ ...item, lengthMm: lengthMm.toFixed(6), nodeName: item.nodeName.replace(/\d+/g, '0') });
  if (!lookups.weights.has(key)) lookups.weights.set(key, rankComponentWeight(item, config, lookups.weightRows));
  return lookups.weights.get(key);
}

function rankComponentWeight(item, config, weightRows) {
  try {
    const rows = weightRowsForBore(item.boreMm, config, weightRows);
    const { best } = rankXmlCiiWeightCandidates(item, { ...config, weight: { ...config.weight, masterRows: rows } }, { includeRejected: false });
    if (best?.zeroFallback) return { weightKg: null, method: NO_WEIGHT_MATCH };
    const weight = toFinite(best?.selectedWeight ?? best?.suggestedWeight ?? best?.weight);
    if (weight == null) return { weightKg: null, method: '' };
    return { weightKg: weight, method: best.weightMethod || 'weight-master' };
  } catch {
    return { weightKg: null, method: '' };
  }
}

// The ranker drops rows whose bore differs by 1 mm or more, so leaving them out changes nothing but
// the time it takes. Rows with an unreadable bore are kept for it to judge.
function weightRowsForBore(boreMm, config, cache) {
  if (!cache.has(boreMm)) {
    cache.set(boreMm, config.weight.masterRows.filter((row) => {
      const rowBore = rowNumber(row, WEIGHT_BORE_COLUMNS);
      return rowBore == null || Math.abs(rowBore - boreMm) < 1;
    }));
  }
  return cache.get(boreMm);
}

function pointFromAttrValue(value) {
  if (!value) return null;
  let source = value;
  if (typeof source === 'string') {
    const trimmed = source.trim();
    if (!trimmed.startsWith('{')) return null;
    try { source = JSON.parse(trimmed); } catch { return null; }
  }
  if (!source || typeof source !== 'object') return null;
  const x = Number(source.x), y = Number(source.y), z = Number(source.z);
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}

function boreMmFromAttr(value) {
  if (value === undefined || value === null || value === '') return null;
  const match = String(value).match(/[\d.]+/);
  if (!match) return null;
  const bore = Number.parseFloat(match[0]);
  return Number.isFinite(bore) && bore > 0 ? bore : null;
}

function toFinite(value) {
  if (value === undefined || value === null || value === '') return null;
  const n = typeof value === 'number' ? value : Number.parseFloat(String(value).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function firstFinite(...values) {
  for (const value of values) {
    if (value !== undefined && value !== null && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function round3(value) {
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : null;
}

export function summarizeEnrichmentCoverage(enrichedMap) {
  const counts = { full: 0, partial: 0, missing: 0, conflict: 0 };
  for (const enriched of enrichedMap.values()) counts[enrichmentStatus(enriched)] += 1;
  return { ...counts, total: enrichedMap.size };
}
