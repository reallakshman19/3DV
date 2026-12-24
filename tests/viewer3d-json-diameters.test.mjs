import assert from 'node:assert/strict';
import test from 'node:test';
import { dnForOutsideDiameter, drawnDiameter } from '../stage/parser/PipeSizes.js';
import { toPipingDocument } from '../stage/uxml/PipingUxml.js';
import { parseUxml, serializeUxml } from '../stage/uxml/UxmlFile.js';
import { openStagedTree, openUxmlText } from '../stage/uxml/UxmlPipeline.js';

const p = (x, y = 0, z = 0) => ({ x, y, z }), part = (type, name, a, b, extra = {}) => ({ type, name, attributes: { TYPE: type, APOS: a, LPOS: b, ABORE: '100mm', LBORE: '100mm', ...extra } });
const line = [{ type: 'BRANCH', name: '/L1/B1', attributes: { HPOS: p(0), TPOS: p(3000) }, children: [
  part('PIPE', 'PIPE 1', p(0), p(1000)), part('TEE', 'TEE 1', p(1000), p(1200), { POS: p(1100), BPOS: p(1100, 100), BBORE: '50mm' }),
  part('REDU', 'REDUCER 1', p(1200), p(1300), { LBORE: '80mm' }), part('PIPE', 'PIPE 2', p(1300), p(3000), { ABORE: '80mm', LBORE: '80mm' }),
  { type: 'SUPPORT', name: 'PS-1', attributes: { TYPE: 'ATTA', POS: p(500), ABORE: '100mm', SUPPORT_KIND: 'REST' } },
] }], context = { fileName: 'line.json' };
const widths = ({ stageModel }, name) => { const node = stageModel.hierarchy.nodes.find((one) => one.name === name); return stageModel.primitives.filter((one) => one.nodeId === node.id).map(({ nativeParams: n }) => (n.radius ? n.radius * 2 : [n.radiusBottom * 2, n.radiusTop * 2])); };

test('the diameter drawn is the stated one, else that of the pipe size, else the size itself', () => {
  assert.equal(drawnDiameter(null, '100mm'), 114.3);
  assert.equal(drawnDiameter('108mm', 100), 108, 'a pipe that is not of ASME size');
  assert.equal(drawnDiameter(100, '100mm'), 114.3, 'the nominal size, stated twice');
  assert.equal(drawnDiameter(60.3, null), 60.3);
  assert.equal(drawnDiameter(undefined, 102), 102, 'no pipe size');
  assert.equal(drawnDiameter('', '0mm'), null);
  assert.equal(dnForOutsideDiameter(114.3), 100);
});

test('a staged JSON is drawn at outside diameters, and its UXML keeps what the source states', () => {
  const opened = openStagedTree(line, context);
  assert.deepEqual(widths(opened, 'PIPE 1'), [114.3]); assert.deepEqual(widths(opened, 'PIPE 2'), [88.9]);
  assert.deepEqual(widths(opened, 'TEE 1'), [114.3, 114.3, 60.3]); assert.deepEqual(widths(opened, 'REDUCER 1'), [[114.3, 88.9]]);
  const pipe = opened.stageModel.primitives.find((one) => one.nativeParams.role === 'segment'), shoe = opened.stageModel.primitives.find((one) => one.nativeParams.role === 'supportShoe');
  assert.ok(Math.abs(pipe.transform.bboxWorld[2] + 57.15) < 1e-9); assert.ok(Math.abs(shoe.transform.bboxWorld[5] + 57.15) < 1e-9, 'the shoe touches the wall');
  assert.ok(opened.uxml.segments.every((segment) => segment.diameter === null)); assert.equal(opened.uxml.segments[0].bore, 100);
});

test('a UXML is drawn with the diameters it states, on the segment or on the component', () => {
  const doc = parseUxml(serializeUxml(openStagedTree(line, context).uxml)), of = (type) => doc.segments.filter((segment) => segment.type === type), component = (segment) => doc.components.find((one) => one.id === segment.componentId);
  doc.sources = []; of('PIPE')[0].diameter = 108; of('PIPE')[0].bore = 100;
  Object.assign(component(of('PIPE')[1]), { derived: { engineeringGeometry: { odMm: 85 } } });
  Object.assign(component(of('TEE')[0]), { derived: { engineeringGeometry: { branchOdMm: 57 } } });
  Object.assign(component(of('REDUCER')[0]), { derived: { engineeringGeometry: { reducerSmallOdMm: 85 } } }); delete of('REDUCER')[0].meta.outletOdMm;
  const opened = openUxmlText(serializeUxml(doc), { fileName: 'line.uxml' }), all = opened.stageModel.primitives.map(({ nativeParams: n }) => (n.radius ? n.radius * 2 : n.radiusTop && [n.radiusBottom * 2, n.radiusTop * 2]));
  assert.ok(all.includes(108)); assert.ok(all.includes(85)); assert.ok(all.includes(57)); assert.deepEqual(all.find(Array.isArray), [114.3, 85]);
});

test('a tee of the piping form is drawn with its branch, as wide as stated', () => {
  const whole = openStagedTree(line, context), legs = (opened, name = 'TEE') => { const { nodes } = opened.stageModel.hierarchy, tee = nodes.find((one) => one.kind === name); return opened.stageModel.primitives.filter((one) => one.nodeId === tee.id).map(({ nativeParams: n }) => [n.startPoint, n.endPoint, n.radius * 2]); };
  const piping = parseUxml(serializeUxml(toPipingDocument(whole.uxml))), open = (doc) => openUxmlText(serializeUxml(doc), { fileName: 'line-cii.uxml' });
  assert.equal(piping.segments.filter((segment) => /^TEE/.test(segment.type)).length, 1);
  assert.deepEqual(legs(open(piping)), legs(whole)); assert.deepEqual(legs(whole).at(-1), [p(1100), p(1100, 100), 60.3]);

  const tee = piping.components.find((one) => one.type === 'TEE'); tee.derived.engineeringGeometry.branchOdMm = 57; assert.equal(legs(open(piping)).at(-1)[2], 57);
  piping.anchors = piping.anchors.filter((anchor) => !(anchor.componentId === tee.id && anchor.role === 'BP')); assert.equal(legs(open(piping)).length, 1, 'no branch where the file states none');
});
