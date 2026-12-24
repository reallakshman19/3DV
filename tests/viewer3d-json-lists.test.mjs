import assert from 'node:assert/strict';
import test from 'node:test';
import { csvText } from '../stage/export/CsvText.js';
import { lineRows, partRows, supportRows } from '../stage/export/StageLists.js';
import { stageParts } from '../stage/export/StageParts.js';
import { applyStagePreviewVisibility, createHiddenTest, createNextVisibilityState, createStageVisibilityState, hiddenVisibilityRows } from '../stage/render/StagePreviewVisibilityTools.js';

const at = (x, y = 0, z = 0) => ({ x, y, z });
// One invented line: a pipe drawn in its branch, a tee with a smaller leg, a valve, a gasket without a shape and a support.
const model = { source: { units: 'mm' }, components: [], hierarchy: { rootId: 'r', nodes: [
  { id: 'b', name: '/A-1-6-L100-C1/B1', kind: 'BRANCH', attributes: {} }, { id: 't', parentId: 'b', name: 'TEE 1', kind: 'TEE', attributes: { REF: '=12/34' } },
  { id: 'v', parentId: 'b', name: 'VALVE 1', kind: 'VALV', attributes: { MATERIAL: 'STEEL, A105' }, enrichedAttributes: { lineNo: 'L100', pipingClass: 'C1', componentWeightKg: 41.5, designTemperatureC: 120, designPressure: '16', designPressureUnit: 'barg' } },
  { id: 'g', parentId: 'b', name: 'GASKET 1', kind: 'GASK', attributes: {} }, { id: 's', parentId: 'b', name: 'SUPPORT 1', kind: 'SUPPORT', attributes: { POS: at(500), DTXR: '---' } }, { id: 'x', name: 'STEEL 1', kind: '', attributes: {} } ] },
  primitives: [['p1', 'b'], ['p2', 't'], ['p3', 'v'], ['p4', 's'], ['p5', 'x']].map(([id, nodeId]) => ({ id, nodeId })) };
const segment = (id, type, from, to, bore, owner, more = {}) => ({ id, componentId: id, type, startAnchorId: from, endAnchorId: to, bore, meta: { sourceStageNodeId: owner, sourceName: `${type} ${id}`, ...more } });
const uxml = { components: [], ports: [], anchors: [['N0', 0], ['N1', 1000], ['N2', 1100], ['N3', 1050, 100], ['N4', 1400], ['N5', 1403]].map(([id, x, y]) => ({ id, point: at(x, y) })), sources: [{ items: [...model.hierarchy.nodes.map(({ id, name, kind, parentId }) => ({ id, name, parentId, type: kind, attributes: {} })), { id: 'pipe', name: 'PIPE 1', parentId: 'b', type: 'PIPE', attributes: { SOURCE_SHAPE_IDS: 'p1' } }] }],
  segments: [segment('S1', 'PIPE', 'N0', 'N1', 150, 'pipe'), segment('S3', 'TEE', 'N2', 'N3', 80, 't', { teePortRole: 'BP' }), segment('S2', 'TEE', 'N1', 'N2', 150, 't'), segment('S4', 'VALVE', 'N2', 'N4', 150, 'v'), segment('S5', 'GASKET', 'N4', 'N5', 150, 'g')],
  supports: [{ id: 'SUP1', supportAnchorId: 'N0', hostCandidates: [{ componentId: 'S1' }], restraint: { kind: 'REST', direction: 'Z', additionalRestraints: [{ kind: 'GUIDE', direction: '' }] }, meta: { sourceRows: [{ sourceNodeId: 's', kind: 'REST', gapMm: 3 }] } }] };
const table = ({ columns, rows }) => rows.map((row) => Object.fromEntries(columns.map((column, i) => [column, row[i]]))), parts = stageParts(model, uxml, {}, (key) => (key === 'node:x' ? [9000, -50, -50, 9100, 50, 50] : null));

test('parts carry size, length and place, and supports have a list of their own', () => {
  const rows = table(partRows(parts, true)), named = (name) => rows.find((row) => row.Name === name);
  assert.deepEqual(rows.map((row) => row.Name).sort(), ['GASKET 1', 'PIPE S1', 'STEEL 1', 'TEE 1', 'VALVE 1']);
  const pipe = named('PIPE S1'), tee = named('TEE 1'), valve = named('VALVE 1');
  assert.deepEqual([pipe.Type, pipe['Size DN'], pipe['Length mm'], pipe['Line number'], pipe['Line name'], pipe['Centre E mm']], ['Pipe', 150, 1000, 'L100', '/A-1-6-L100-C1', 500]);
  assert.deepEqual([tee['Size DN'], tee['Second size DN'], tee['Length mm'], tee.Reference], [150, 80, '', '=12/34']);
  assert.deepEqual([valve['Length mm'], valve['Piping class'], valve.Material, valve['Weight kg']], [300, 'C1', 'STEEL, A105', 41.5]);
  assert.deepEqual([named('GASKET 1')['Centre E mm'], named('STEEL 1')['Centre E mm'], named('STEEL 1').Type, named('STEEL 1')['Line name']], [1401.5, 9050, 'Other', '']);
  assert.ok(partRows(parts, false).columns.includes('Centre E'), 'no unit in the title when the model states none');
});

test('a support has its restraints, its gap and the pipe it stands on', () => {
  const [support, ...others] = table(supportRows(parts, true));
  assert.deepEqual([others.length, support['Support type'], support['Restraints at this point'], support['Gap mm'], support['On part'], support['Pipe size DN'], support['E mm'], support.Description], [0, 'REST', 'REST Z; GUIDE', 3, 'PIPE S1', 150, 500, '']);
});

test('a line adds up its parts; what is on no line is left out', () => {
  const [line, ...others] = table(lineRows(parts));
  assert.deepEqual([others.length, line['Line number'], line['Sizes DN'], line['Straight pipe m'], line['Length with fittings m'], line.Pipes, line['Tees and olets'], line.Valves, line.Gaskets, line.Supports, line['Other parts']], [0, 'L100', '150', 1, 1.303, 1, 1, 1, 1, 1, 0]);
  assert.deepEqual([line['Design temperature C'], line['Design pressure'], line['Piping class']], ['120', '16 barg', 'C1']);
});

test('a part keeps its size when the tree is numbered anew, also after another part was taken out', () => {
  const nodes = model.hierarchy.nodes.filter((node) => node.id !== 't').map((node, i) => ({ ...node, id: `n${i}`, parentId: node.parentId && 'n0' })), doc = { ...uxml, segments: uxml.segments.filter((one) => one.type !== 'TEE'), sources: [{ items: uxml.sources[0].items.map((item) => (item.id === 't' ? { ...item, attributes: { APOS: at(1000), LPOS: at(1100) } } : item)) }] };
  const valve = stageParts({ ...model, hierarchy: { rootId: 'r', nodes }, primitives: [] }, doc, {}).find((part) => part.name === 'VALVE 1'); assert.deepEqual([valve.size, valve.length], [150, 300]);
});

test('CSV: quotes, line ends, and no formulas', () => {
  assert.equal(csvText(['A', 'B'], [['6"-X, y', '=1+1'], [-2.5, '-3'], [null, '@x\ny'], [NaN, '+a']]), '\uFEFFA,B\r\n"6""-X, y",\'=1+1\r\n-2.5,-3\r\n,"\'@x\ny"\r\n,\'+a\r\n');
});

test('see-through keeps the rest in the picture; Isolate and Show all end it', () => {
  const ref = { type: 'node', id: 'v' }, on = createNextVisibilityState(createStageVisibilityState(), 'see-through', [ref], model), hidden = createHiddenTest(on, model);
  assert.deepEqual([on.seeThrough, [...on.isolateKeys], hidden({ type: 'node', id: 't' })], [true, ['node:v'], false]); assert.match(hiddenVisibilityRows(model, on)[0].label, /^See-through: everything except 1/);
  assert.equal(createNextVisibilityState(on, 'isolate', [ref], model).seeThrough, false); assert.equal(createNextVisibilityState(on, 'clear-isolate', [], model).seeThrough, false); assert.equal(createNextVisibilityState(on, 'show-all', [], model).seeThrough, false);
  const again = createNextVisibilityState(createNextVisibilityState(on, 'hide', { type: 'node', id: 't' }, model), 'unhide', { type: 'node', id: 't' }, model); assert.deepEqual([[...again.isolateKeys], again.seeThrough], [['node:v'], true]);
  assert.deepEqual(applyStagePreviewVisibility(null, model, on), { total: 0, visible: 0, hidden: 0 });
});
