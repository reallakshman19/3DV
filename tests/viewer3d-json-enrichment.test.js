/**
 * Enrichment values, Color By groups and undo of an enrichment run in the 3D Plant Viewer.
 */
import assert from 'node:assert/strict';

import { parseSelectedGeometryMasterText } from '../enrichment/selected-geometry-master-parser.js';
import { buildStageColoring } from '../stage/render/StageColorBy.js';
import { branchNameForRef, captureEnrichedRecords, enrichmentStatus } from '../stage/render/StageEnrichmentLookup.js';
import { runJsonViewerEnrichment, summarizeEnrichmentCoverage } from '../stage/render/StageJsonEnrichmentEngine.js';
import { createJsonViewerEnrichmentState } from '../stage/ui/JsonViewerEnrichmentPanel.js';
import { summarizeJsonViewerDataHealth } from '../stage/ui/JsonViewerDataHealth.js';
import { createJsonViewerHistory, pushJsonViewerUndo, redoJsonViewerState, undoJsonViewerState } from '../stage/ui/JsonViewerUndoHistory.js';

const CLASS_MASTER = [
  'Piping Class,Size,SCH,Wall thickness,Material_Name,Rating,Corrosion,convertedBore',
  '91261,6,120,14.27,ASTM A106-B,900,1,150',
  '91261,3,80,7.62,ASTM A106-B,900,1,80',
  '31441,30,STD,9.53,ASTM A106-B,300,0,750',
].join('\n');

const node = (id, kind, name, parentId, attributes = {}) => ({ id, kind, name, parentId, attributes });
const makeModel = () => ({
  hierarchy: {
    rootId: 'node-root',
    nodes: [
      node('b1', 'BRANCH', '/AREA-10-6"-S8810001-91261-HC/B1', 'node-root', { HBOR: '150mm' }),
      node('pipe', 'PIPE', 'PIPE 1', 'b1', { ABORE: '150mm' }),
      node('redu', 'REDU', 'REDU 1', 'b1', { ABORE: '80mm' }),
      node('odd', 'VALV', 'VALV 1', 'b1', { ABORE: '25mm' }),
      node('noBore', 'GASK', 'GASK 1', 'b1'),
      node('b2', 'BRANCH', '/AREA-10-30"-D8810002-31441-HC/B1', 'node-root'),
      node('big', 'ELBO', 'ELBO 1', 'b2', { ABORE: '750mm' }),
      node('b3', 'BRANCH', '/AREA-10-6"-X8810003-91261-HC/B1', 'node-root'),
      node('unlisted', 'FLAN', 'FLAN 1', 'b3', { ABORE: '150mm' }),
    ],
  },
  components: [],
  primitives: ['pipe', 'redu', 'odd', 'noBore', 'big', 'unlisted'].map((nodeId) => ({ id: `p-${nodeId}`, nodeId })),
});

function enrich(lineList, settings = {}) {
  const model = makeModel();
  const state = { ...createJsonViewerEnrichmentState(), ...settings };
  state.masters = {
    lineList: parseSelectedGeometryMasterText(lineList, 'lines.csv', 'lineList').rows,
    pipingClass: parseSelectedGeometryMasterText(CLASS_MASTER, 'classes.csv', 'pipingClass').rows,
  };
  return { model, records: runJsonViewerEnrichment(model, state) };
}

const lines = (header, first = '', second = '') => `Line No,${header}\nS8810001,${first}\nD8810002,${second}`;
const { records } = enrich(lines('Design Pressure (barg),Rating', '100,900', '20,300'));
const get = (id) => records.get(id);

// Each item uses its own bore, not the size in the branch name.
assert.deepEqual([get('pipe').pipeOdMm, get('pipe').wallThicknessMm], [168.3, 14.27]);
assert.deepEqual([get('redu').nominalBoreMm, get('redu').pipeOdMm, get('redu').wallThicknessMm, get('redu').schedule], [80, 88.9, 7.62, '80']);
assert.ok(Math.abs(get('redu').pipeWeightKgPerM - 15.274) < 0.01, 'weight follows the item diameter and wall');
assert.equal(get('noBore').nominalBoreMm, 150, 'items without a bore use the branch name');
assert.equal(get('b2').nominalBoreMm, 750, '30 inch in a branch name is DN750');
assert.equal(get('big').pipeOdMm, 762);

// Values the master does not hold stay blank; a corrosion allowance of 0 in the master is kept.
assert.deepEqual([get('odd').wallThicknessMm, get('odd').corrosionAllowanceMm, get('odd').sources.corrosion], [null, null, 'none']);
assert.ok(['wallThicknessMm', 'corrosionAllowanceMm'].every((field) => get('odd').missing.includes(field)));
assert.deepEqual([get('big').corrosionAllowanceMm, get('big').sources.corrosion], [0, 'piping-class-master']);

// Pressure is converted from its stated unit, and never guessed.
const pressure = (run, id = 'pipe') => { const { designPressure, designPressureUnit, designPressureMpa } = run.records.get(id); return [designPressure, designPressureUnit, designPressureMpa]; };
assert.deepEqual(pressure({ records }), ['100', 'barg', 10]);
assert.deepEqual(pressure(enrich(lines('P1', '100'))), ['100', null, null]);
assert.ok(enrich(lines('P1', '100')).records.get('pipe').missing.includes('designPressureUnit'));
assert.deepEqual(pressure(enrich(lines('P1', '100'), { pressureUnit: 'bar' })), ['100', 'bar', 10]);
assert.deepEqual(pressure(enrich(lines('DESIGN_PRESSURE_KPA', '7000'))), ['7000', 'kPa', 7]);
assert.deepEqual(pressure(enrich(lines('P1', '1450 psi'), { pressureUnit: 'bar' })), ['1450 psi', 'psi', 9.997], 'a unit in the cell wins');

// Disagreeing sources are reported, equal ones in other notations are not.
assert.deepEqual(get('pipe').conflicts, []);
const conflicting = enrich(lines('Rating,Piping Class', '600,11441', 'CL300,31441M7')).records;
assert.deepEqual(conflicting.get('pipe').conflicts, [
  'Rating: 900 from class name used, but line list says 600',
  'Piping class: 91261 from branch name used, but line list says 11441',
]);
assert.equal(conflicting.get('pipe').enrichmentConfidence, 'conflict');
assert.deepEqual(conflicting.get('big').conflicts, []);
assert.equal(enrichmentStatus(get('unlisted')), 'missing');
const coverage = summarizeEnrichmentCoverage(conflicting);
assert.equal(coverage.full + coverage.partial + coverage.conflict + coverage.missing, coverage.total);
assert.deepEqual([coverage.conflict, coverage.missing], [5, 2]);

// A weight master without the item's bore gives no weight, not 0 kg.
const valve = node('v', 'VALV', 'VALV 2', 'b1', { ABORE: '80mm', APOS: { x: 0, y: 0, z: 0 }, LPOS: { x: 300, y: 0, z: 0 } });
const weigh = (rows) => {
  const state = { ...createJsonViewerEnrichmentState(), masters: { weightMaster: parseSelectedGeometryMasterText(`DN,Rating,Length,Weight,Type\n${rows}`, 'w.csv', 'weightMaster').rows } };
  return runJsonViewerEnrichment({ hierarchy: { nodes: [makeModel().hierarchy.nodes[0], valve] } }, state).get('v');
};
assert.equal(weigh('50,900,300,20,GATE VALVE\n80,900,300,45,GATE VALVE').componentWeightKg, 45);
assert.equal(weigh('50,900,300,20,GATE VALVE').componentWeightKg, null);
assert.ok(weigh('50,900,300,20,GATE VALVE').missing.includes('componentWeightKg'));

// The preview names the branch of whatever is selected.
const model = makeModel();
assert.equal(branchNameForRef(model, { type: 'primitive', id: 'p-redu' }), '/AREA-10-6"-S8810001-91261-HC/B1');
assert.equal(branchNameForRef(model, { type: 'root', id: 'node-root' }), '/AREA-10-6"-S8810001-91261-HC/B1');

// Color By groups parts by their owner.
const plan = { entries: model.primitives.map((primitive) => ({ id: `e-${primitive.id}`, primitiveId: primitive.id, nodeId: primitive.nodeId, output: 'mesh' })) };
const groupsOf = (mode) => buildStageColoring(model, plan, mode, createJsonViewerEnrichmentState()).groups.map(({ label, refs }) => [label, refs.length]);
assert.equal(buildStageColoring(model, plan, 'default'), null);
assert.deepEqual(groupsOf('componentType'), [['Pipe', 1], ['Elbow', 1], ['Reducer', 1], ['Flange', 1], ['Gasket', 1], ['Valve', 1]]);
assert.deepEqual(groupsOf('lineNo'), [['D8810002', 1], ['S8810001', 4], ['X8810003', 1]]);
assert.deepEqual(groupsOf('status'), [['Not enriched', 6]]);
const typeColors = buildStageColoring(model, plan, 'componentType').groups.map((group) => group.color);
assert.equal(new Set(typeColors).size, typeColors.length);

// Undo and redo cover the enrichment run.
const state = { model, enrichment: createJsonViewerEnrichmentState(), history: createJsonViewerHistory(), selectedRefs: [] };
const enrichedCount = () => model.hierarchy.nodes.filter((item) => item.enrichedAttributes).length;
pushJsonViewerUndo(state); // an earlier, unrelated step
state.enrichedRecords = captureEnrichedRecords(model);
pushJsonViewerUndo(state);
for (const item of model.hierarchy.nodes) item.enrichedAttributes = conflicting.get(item.id);
state.enrichedRecords = captureEnrichedRecords(model, 'run 1');
assert.deepEqual(groupsOf('status'), [['Conflict', 4], ['Resolved', 1], ['No line list match', 1]].sort((a, b) => ['Resolved', 'Conflict', 'No line list match'].indexOf(a[0]) - ['Resolved', 'Conflict', 'No line list match'].indexOf(b[0])));
assert.equal(summarizeJsonViewerDataHealth(model).missing, 2);
undoJsonViewerState(state);
assert.equal(enrichedCount(), 0);
undoJsonViewerState(state); redoJsonViewerState(state);
assert.equal(enrichedCount(), 0);
redoJsonViewerState(state);
assert.equal(enrichedCount(), 9);
assert.equal(state.enrichment.lastRun, 'run 1');

console.log('3D Plant Viewer enrichment and colour tests passed');
