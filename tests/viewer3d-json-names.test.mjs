import assert from 'node:assert/strict';
import test from 'node:test';
import { stageParts } from '../stage/export/StageParts.js';
import { buildJsonSearchIndex, searchJsonIndex } from '../stage/render/StagePreviewObjectSearch.js';
import { fitReviewItemToModel, labelsForKeys, shownName } from '../stage/review/ReviewPartNames.js';
import { partNamer } from '../stage/uxml/PartNames.js';
import { serializeUxml } from '../stage/uxml/UxmlFile.js';
import { openUxmlText } from '../stage/uxml/UxmlPipeline.js';

const code = (n) => `route:0811cb79-bca8-44fb-979d-${String(n).padStart(12, '0')}`;
// Pipes of 1 m in a row, one after the other, with the names given.
const file = (names) => serializeUxml({ profile: '', components: names.map((name) => ({ id: name, name, type: 'PIPE', pipelineRef: 'L1' })), ports: [], sources: [],
  anchors: names.flatMap((name, i) => [0, 1].map((end) => ({ id: `${name}:${end}`, componentId: name, role: `EP${end + 1}`, point: { x: (i + end) * 1000, y: 0, z: 0 } }))),
  segments: names.map((name) => ({ id: `${name}:SEG`, componentId: name, type: 'PIPE', startAnchorId: `${name}:0`, endAnchorId: `${name}:1`, bore: 100, meta: {} })),
  supports: [{ id: code(90), name: code(90), point: { x: 500, y: 0, z: 0 }, restraint: { kind: 'REST' }, hostCandidates: [{ componentId: names[0], confidence: 'EXACT' }] }] });
const open = (names) => openUxmlText(file(names), { fileName: 'l1.uxml' }), nodeOf = ({ stageModel }, name) => stageModel.hierarchy.nodes.find((node) => node.name === name || node.attributes.UXML_NAME === name);

test('only an id code gets another name, counted per type, and never one that is there already', () => {
  const nameOf = partNamer(['Pipe 1, DN 100', undefined]);
  assert.deepEqual(nameOf('T1', 'TEE', { bore: 100 }), { name: 'T1', attributes: {} });
  assert.deepEqual(nameOf(code(1), 'PIPE', { bore: 100 }), { name: 'Pipe 2, DN 100', attributes: { UXML_NAME: code(1) } });
  assert.equal(nameOf(code(2), 'ELBO', { od: 114.3 }).name, 'Elbow 1, DN 100'); assert.equal(nameOf(code(3), 'PIPE').name, 'Pipe 3'); assert.equal(nameOf(code(4), 'RIGID').name, 'Part 1');
});

test('the tree, the lists and Find have the name and the code, and the file keeps its own names', () => {
  const opened = open([code(1), 'SPOOL-7', code(2)]), { nodes } = opened.stageModel.hierarchy;
  assert.deepEqual(nodes.map((node) => node.name), ['L1', 'Pipe 1, DN 100', 'SPOOL-7', 'Pipe 2, DN 100', 'Supports', 'Support 1']);
  const parts = stageParts(opened.stageModel, opened.uxml, undefined), pipe = parts.find((part) => part.name === 'Pipe 2, DN 100'), support = parts.find((part) => part.name === 'Support 1');
  assert.deepEqual([pipe.ref, pipe.length, pipe.size], [code(2), 1000, 100]); assert.equal(support.support.host.name, 'Pipe 1, DN 100', 'a renamed support keeps its pipe');
  const index = buildJsonSearchIndex(opened.stageModel); for (const words of [code(2), 'pipe 2, dn 100']) assert.deepEqual(searchJsonIndex(index, words).results.map((one) => one.label), ['Pipe 2, DN 100']);
  assert.equal(serializeUxml(opened.uxml), file([code(1), 'SPOOL-7', code(2)]));
});

test('a review finds its part by the code, also when the numbers have moved, and shows the name', () => {
  const first = open([code(1), code(2)]), node = nodeOf(first, code(2)), key = `node:${node.id}`, names = labelsForKeys(first.stageModel, [key]);
  assert.deepEqual(names, { [key]: code(2) }, 'as saved before parts were renamed'); assert.equal(shownName(first.stageModel, code(2)), 'Pipe 2, DN 100');
  const item = { ref: { type: 'node', id: node.id }, refName: code(2), names, view: null };
  const next = open([code(7), code(1), code(2)]), fitted = fitReviewItemToModel(item, next.stageModel).item;
  assert.equal(fitted.ref.id, nodeOf(next, code(2)).id); assert.equal(shownName(next.stageModel, fitted.refName), 'Pipe 3, DN 100');
  const without = fitReviewItemToModel(item, open([code(7), code(8), code(9)]).stageModel).item; assert.equal(without.ref, null, 'never another part with the same number');
});
