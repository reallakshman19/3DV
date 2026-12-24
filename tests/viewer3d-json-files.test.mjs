import assert from 'node:assert/strict';
import test from 'node:test';
import { addToModel, boxOfFile, fileOfId, gapBetween, modelOfFile, removeFromModel } from '../stage/files/CombinedModel.js';
import { fileInHand, partsOfFiles, sizesOfFiles } from '../stage/files/FileParts.js';
import { createEmptyStageDiagnostics } from '../stage/contracts/StageDiagnostics.js';
import { validateRvmStageModel } from '../stage/contracts/StageValidation.js';
import { fitReviewItemToModel, labelsForKeys, reviewPartNames } from '../stage/review/ReviewPartNames.js';
import { openStagedTree } from '../stage/uxml/UxmlPipeline.js';
import { treeRowsOf } from '../stage/ui/JsonViewerTreeRows.js';

// Two small invented models with the same ids and names: a line at x = from, in the given unit.
function line(units, from, valve = 'VALVE 1') {
  const node = (id, name, parentId, kind, primitiveIds, attributes) => ({ id, name, parentId, kind, path: `/${name}`, primitiveIds, componentIds: [], attributes });
  const shape = (id, nodeId, x) => ({ id, nodeId, componentId: null, kind: 'CYLINDER', renderKind: 'CYLINDER', params: { radius: 0.05, height: 1 }, native: { code: 8 }, confidence: { geometry: 'native', semantic: 'unknown' }, transform: { bboxWorld: [x, 0, 0, x + 1, 1, 1].map((value) => value * (units === 'mm' ? 1000 : 1)) }, source: {}, quality: 'decoded' });
  return {
    schema: 'RvmStageModel.v1', source: { kind: 'test', fileName: 'line', fileHash: 'x', units }, hierarchy: { rootId: 'root', nodes: [node('n1', 'BRANCH /A', 'root', 'BRANCH', [], { TYPE: 'BRANCH' }), node('n2', 'PIPE 1', 'n1', 'PIPE', ['s1'], { TYPE: 'PIPE' }), node('n3', valve, 'n1', 'VALV', ['s2'], { TYPE: 'VALV' })] },
    primitives: [shape('s1', 'n2', from), shape('s2', 'n3', from + 1), shape('s3', 'root', from + 2)], materials: [], geometryChunks: [], components: [], assemblies: [], diagnostics: createEmptyStageDiagnostics(),
  };
}
const plain = (value) => JSON.parse(JSON.stringify(value)), rowsOf = (model) => treeRowsOf(model).rows.map(({ depth, label }) => `${depth} ${label}`);

test('a second file gets ids of its own, a row of its own, and the unit of the first', () => {
  const first = line('m', 0), before = plain(first), both = addToModel(first, line('mm', 10), 'b.uxml', 'a.rvm'), [a, b] = both.files, valid = validateRvmStageModel(both);
  assert.deepEqual(plain(first), before, 'the model that was open is not changed');
  assert.ok(valid.valid, valid.errors?.join());
  assert.deepEqual(rowsOf(both), ['0 root', '1 a.rvm', '2 BRANCH /A', '3 PIPE 1', '3 VALVE 1', '1 b.uxml', '2 BRANCH /A', '3 PIPE 1', '3 VALVE 1']);
  assert.equal(new Set(both.hierarchy.nodes.map((node) => node.id)).size, 8); assert.equal(new Set(both.primitives.map((shape) => shape.id)).size, 6);
  assert.equal(b.scale, 0.001); assert.deepEqual(boxOfFile(both, b).map((value) => Number(value.toFixed(9))), [10, 0, 0, 13, 1, 1]); assert.equal(both.primitives.at(-1).fileScale, 0.001); assert.equal(both.primitives[0].fileScale, undefined);
  assert.equal(fileOfId(both, 'n2'), a); assert.equal(fileOfId(both, `${b.prefix}n2`), b); assert.equal(fileOfId(both, b.key), b); assert.equal(fileOfId(both, 'root'), null); assert.equal(fileOfId(first, 'n2'), null);
  assert.equal(Math.round(gapBetween(boxOfFile(both, a), boxOfFile(both, b))), 7);
});

test('each file can be had as it was opened, and closing gives back what was there', () => {
  const second = line('mm', 10), both = addToModel(line('m', 0), second, 'b.uxml', 'a.rvm'), three = addToModel(both, line('m', 20), 'c.rvm'), [, b, c] = three.files;
  const own = plain(modelOfFile(three, b)), round = (model) => { for (const shape of model.primitives) shape.transform.bboxWorld = shape.transform.bboxWorld.map((value) => Math.round(value * 1e6) / 1e6); return model; };
  assert.deepEqual(round(own), plain(second)); assert.deepEqual(plain(modelOfFile(three, three.files[0])), plain(line('m', 0)));
  const less = removeFromModel(three, b.key); assert.deepEqual(less.files.map((file) => file.name), ['a.rvm', 'c.rvm']); assert.deepEqual(plain(modelOfFile(less, less.files[1])), plain(line('m', 20)));
  assert.ok(validateRvmStageModel(less).valid); assert.equal(less.files[1].key, c.key);
  assert.deepEqual(plain(removeFromModel(less, c.key)), plain(line('m', 0))); assert.equal(removeFromModel(three, three.files[0].key), three, 'the first file stays');
});

test('a file has the same ids in every session, and a file opened twice is kept apart', () => {
  const one = addToModel(addToModel(line('m', 0), line('m', 5), 'b.rvm', 'a.rvm'), line('m', 9), 'c.rvm'), other = addToModel(addToModel(line('m', 0), line('m', 9), 'c.rvm', 'x.rvm'), line('m', 5), 'b.rvm'), prefix = (model, name) => model.files.find((file) => file.name === name).prefix;
  assert.equal(prefix(one, 'b.rvm'), prefix(other, 'b.rvm')); assert.notEqual(prefix(one, 'b.rvm'), prefix(one, 'c.rvm'));
  const twice = addToModel(one, line('m', 5), 'b.rvm'); assert.equal(new Set(twice.files.map((file) => file.prefix)).size, 4); assert.ok(validateRvmStageModel(twice).valid);
});

test('a review finds the parts of the file they were in', () => {
  const alone = line('m', 0), both = addToModel(alone, line('m', 5), 'b.rvm', 'a.rvm'), key = `node:${both.files[1].prefix}n3`, names = labelsForKeys(both, ['node:n3', key]);
  assert.deepEqual(names, { 'node:n3': 'VALVE 1', [key]: 'VALVE 1 in b.rvm' }); assert.equal(labelsForKeys(alone, ['node:n3'])['node:n3'], 'VALVE 1', 'the first file has the names it has alone');
  const item = { names, view: { hiddenKeys: ['node:n3'], isolateKeys: [], selectedKeys: [key] } };
  assert.equal(fitReviewItemToModel(item, both).item, item);
  const without = fitReviewItemToModel(item, alone); assert.equal(without.missing, 1); assert.deepEqual(without.item.view.selectedKeys, [key], 'it is kept for when the file is open again');
  const newer = line('m', 5); newer.hierarchy.nodes.splice(1, 0, { ...newer.hierarchy.nodes[1], id: 'n9', name: 'PIPE 0', primitiveIds: [] }); newer.hierarchy.nodes[3].id = 'n4'; newer.primitives[1].nodeId = 'n4';
  const next = addToModel(line('m', 0), newer, 'b.rvm', 'a.rvm'); assert.deepEqual(fitReviewItemToModel(item, next).item.view.selectedKeys, [`node:${next.files[1].prefix}n4`]); assert.equal(reviewPartNames(next).keyOf('VALVE 1 in b.rvm'), `node:${next.files[1].prefix}n4`);
});

test('parts and sizes go by file, and a button for one file sees only that one', () => {
  const p = (x) => ({ x, y: 0, z: 0 }), part = (type, name, from, to, size) => ({ type, name, attributes: { TYPE: type, APOS: p(from), LPOS: p(to), ABORE: size, LBORE: size } });
  const opened = (size, valve) => openStagedTree([{ type: 'BRANCH', name: '/A/B1', attributes: { HPOS: p(0), TPOS: p(1300) }, children: [part('PIPE', 'PIPE 1', 0, 1000, size), part('VALV', valve, 1000, 1300, size)] }], { fileName: 'line.json', fileSize: 1, fileHash: 'x' });
  const first = opened('100mm', 'VALVE 1'), second = opened('80mm', 'VALVE 2'), model = addToModel(first.stageModel, second.stageModel, 'b.json', 'a.json'), { prefix, key } = model.files[1], idOf = (name) => model.hierarchy.nodes.findLast((node) => node.name === name).id;
  const state = { model, uxml: first.uxml, uxmlKind: 'uxml', uxmlNotes: [], uxmlRepair: null, added: [{ key, uxml: second.uxml, uxmlKind: 'staged-json', uxmlNotes: [], uxmlRepair: null }], enrichment: {}, sourceFileName: 'a.json', selectedRefs: [{ type: 'node', id: idOf('VALVE 2') }, { type: 'node', id: idOf('VALVE 1') }], statusText: '' };
  state.selectedRef = state.selectedRefs[0];
  assert.deepEqual(partsOfFiles(state).map(({ file, name, type, size }) => `${file} ${name} ${type} ${size}`), ['a.json PIPE 1 Pipe 100', 'a.json VALVE 1 Valve 100', 'b.json PIPE 1 Pipe 80', 'b.json VALVE 2 Valve 80']);
  assert.equal(partsOfFiles(state).at(-1).key, `node:${idOf('VALVE 2')}`); const sizes = sizesOfFiles(state); assert.equal(sizes.get(idOf('VALVE 1')), 100); assert.equal(sizes.get(idOf('VALVE 2')), 80);
  const own = fileInHand(state); assert.equal(own.sourceFileName, 'b.json'); assert.equal(own.uxmlKind, 'staged-json'); assert.deepEqual(own.selectedRefs, [{ type: 'node', id: idOf('VALVE 2').slice(prefix.length) }]); assert.equal(own.leftOut, 1); assert.equal(own.model.hierarchy.nodes.length, second.stageModel.hierarchy.nodes.length);
  own.uxml = null; own.statusText = 'done'; assert.equal(state.added[0].uxml, null); assert.equal(state.uxml, first.uxml); assert.equal(state.statusText, 'done');
  state.selectedRef = { type: 'root', id: model.hierarchy.rootId }; assert.equal(fileInHand(state).sourceFileName, 'a.json'); state.uxml = null; state.added[0].uxml = second.uxml; assert.equal(fileInHand(state, true).sourceFileName, 'b.json');
  state.model = first.stageModel; assert.equal(own.model, null, 'a dialog that is still open sees that the files have changed'); assert.equal(fileInHand(state), state);
});
