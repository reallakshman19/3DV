import assert from 'node:assert/strict';
import test from 'node:test';
import { dnForOutsideDiameter, drawnDiameter } from '../stage/parser/PipeSizes.js';
import { stageParts } from '../stage/export/StageParts.js';
import { toPipingDocument } from '../stage/uxml/PipingUxml.js';
import { withElbows } from '../stage/uxml/PipingElbows.js';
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

test('elbows of the piping form are drawn and listed as in the full UXML, and the file stays as it is', () => {
  // Two elbows with a pipe between them, a flange right on the second one, and a support.
  const bend = [{ type: 'BRANCH', name: '/L2/B1', attributes: { HPOS: p(0), TPOS: p(1000, 852) }, children: [
    part('PIPE', 'PIPE 1', p(0), p(848)), part('ELBO', 'ELBOW 1', p(848), p(1000, 152), { POS: p(1000) }), part('PIPE', 'PIPE 2', p(1000, 152), p(1000, 700)),
    part('ELBO', 'ELBOW 2', p(1000, 700), p(1000, 852, 152), { POS: p(1000, 852) }), part('FLAN', 'FLANGE 1', p(1000, 852, 152), p(1000, 852, 220)),
    { type: 'SUPPORT', name: 'PS-1', attributes: { TYPE: 'ATTA', POS: p(400), ABORE: '100mm', SUPPORT_KIND: 'REST' } },
  ] }];
  const whole = openStagedTree(bend, context), text = serializeUxml(toPipingDocument(whole.uxml)), piping = openUxmlText(text, { fileName: 'bend-cii.uxml' });
  assert.equal(piping.uxml.segments.some((segment) => segment.type === 'ELBOW'), false); assert.equal(piping.uxml.segments.filter((segment) => /:LEG/.test(segment.componentId)).length, 1, 'one leg without a pipe of its own');
  const shapes = ({ stageModel }) => { const kind = new Map(stageModel.hierarchy.nodes.map((node) => [node.id, node.kind])); return stageModel.primitives.filter((one) => ['PIPE', 'ELBO'].includes(kind.get(one.nodeId))).map(({ nodeId, nativeParams: n }) => [kind.get(nodeId), ...[n.startPoint, n.endPoint].map((q) => [q.x, q.y, q.z].map((v) => Math.round(v * 1000) / 1000 + 0).join()), n.radius].join(' ')).sort(); };
  // The support splits PIPE 1 in the piping form or not; both forms cover the same way.
  const elbows = (opened) => shapes(opened).filter((one) => one.startsWith('ELBO')), pipes = (opened) => stageParts(opened.stageModel, opened.uxml, undefined).filter((one) => one.type === 'Pipe').reduce((sum, one) => sum + one.length, 0);
  assert.equal(elbows(whole).length, 12); assert.deepEqual(elbows(piping), elbows(whole)); assert.equal(pipes(whole), 1396); assert.ok(Math.abs(pipes(piping) - 1396) < 1e-6);
  for (const opened of [whole, piping]) { const list = stageParts(opened.stageModel, opened.uxml, undefined), found = list.filter((one) => one.type === 'Elbow'); assert.equal(found.length, 2); for (const one of found) { assert.equal(one.size, 100); assert.ok(Math.abs(one.length - (152 * Math.PI) / 2) < 1e-6, 'the length of the arc'); } assert.equal(list.find((one) => one.support).support.host.type, 'Pipe'); }
  assert.equal(serializeUxml(piping.uxml), text); assert.equal(withElbows(whole.uxml), whole.uxml);
  const names = piping.stageModel.hierarchy.nodes.filter((node) => node.kind !== 'BRANCH' && node.kind !== 'SUPPORT').map((node) => node.kind); assert.ok(names.indexOf('ELBO') < names.lastIndexOf('PIPE'), 'an elbow stands after the pipe that comes to it');

  const cut = parseUxml(text), corner = cut.anchors.findIndex((anchor) => anchor.role === 'CP'); cut.anchors.splice(corner, 1); assert.equal(withElbows(cut).segments.filter((segment) => segment.type === 'ELBOW').length, 1, 'an elbow without a corner stays out');
});
