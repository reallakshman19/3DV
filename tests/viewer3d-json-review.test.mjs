import assert from 'node:assert/strict';
import test from 'node:test';
import { addReviewComment, changeReviewItem, createReviewItem, filterReviewItems, mergeReviewItems, reviewCounts, reviewStatus } from '../stage/review/ReviewItems.js';
import { fitReviewToModel, parseReview, serializeReview } from '../stage/review/ReviewFile.js';
import { labelsForKeys } from '../stage/review/ReviewPartNames.js';
import { buildReviewReport } from '../stage/review/ReviewReport.js';

const at = (minute) => new Date(Date.UTC(2026, 0, 1, 8, minute));
const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
const view = (keys = {}) => ({ camera: { yaw: 1, pitch: 0.5, radius: 2000, target: [1000, 2000, 3000] }, projection: 'perspective', clip: { mode: 'box', axis: 'x', percent: 50, inverted: false, box: [0, 0, 0, 1000, 1000, 1000], marginMm: 100, source: 'selection' },
  hiddenKeys: [], isolateKeys: [], selectedKeys: [], colorBy: 'default', explode: { factor: 0, axis: 'radial' }, ...keys });
const plant = (names, units = 'mm') => ({ source: { units }, hierarchy: { rootId: 'n0', nodes: [{ id: 'n0', name: 'Site' }, ...names.map((name, i) => ({ id: `n${i + 1}`, name, path: `/Site/${name}` }))] },
  components: names.map((name, i) => ({ id: `c${i + 1}`, nodeId: `n${i + 1}` })), primitives: names.map((name, i) => ({ id: `p${i + 1}`, nodeId: `n${i + 1}` })) });

test('items are numbered, never changed in place, and their status is the last one set', () => {
  const first = createReviewItem([], { kind: 'view', text: 'One' }, at(0)), second = createReviewItem([first], { kind: 'tag', text: 'Two' }, at(1)), items = [first, second];
  const later = addReviewComment(addReviewComment(items, second.id, { status: 'resolved', by: 'A' }, at(2)), second.id, { text: 'Done on site' }, at(3));
  assert.deepEqual([first.no, second.no, reviewStatus(second), reviewStatus(later[1])], [1, 2, 'new', 'resolved']);
  assert.equal(later[0], first); assert.equal(second.comments.length, 0);
  assert.deepEqual(reviewCounts(later), { total: 2, tags: 1, open: 1, byStatus: { new: 1, active: 0, approved: 0, resolved: 1 } });
  assert.deepEqual(filterReviewItems(later, 'open').map((item) => item.text), ['One']);
});

test('two copies of a review come together without losing a comment', () => {
  const start = [createReviewItem([], { kind: 'view', text: 'Valve too high' }, at(0))], { id } = start[0];
  const mine = addReviewComment(changeReviewItem(start, id, { text: 'Valve 300 too high' }, at(5)), id, { text: 'Mine', by: 'A' }, at(6));
  const theirs = [...addReviewComment(start, id, { status: 'active', text: 'Theirs', by: 'B' }, at(4)), createReviewItem([], { kind: 'view', text: 'New one' }, at(7))];
  const { items, added, updated } = mergeReviewItems(mine, theirs);
  assert.deepEqual([added, updated, items.map((item) => item.no)], [1, 1, [1, 2]]);
  assert.deepEqual([items[0].text, reviewStatus(items[0]), items[0].comments.map((comment) => comment.text)], ['Valve 300 too high', 'active', ['Theirs', 'Mine']]);
  assert.deepEqual(mergeReviewItems(items, theirs), { items, added: 0, updated: 0 });
});

test('a review file is read back whole, and only what a review may hold', () => {
  const item = { ...createReviewItem([], { kind: 'tag', text: 'Check', anchor: { x: 1, y: 2, z: 3 }, view: view(), image: PICTURE }, at(0)), labelPoint: { x: 2, y: 2, z: 3 } };
  const text = serializeReview([item], { fileName: 'plant.uxml', hash: 'h1', units: 'mm' }), back = parseReview(text);
  assert.deepEqual(back, { source: { fileName: 'plant.uxml', hash: 'h1', units: 'mm' }, items: [item] });
  const strange = JSON.parse(text); Object.assign(strange.items[0], { image: 'https://example.com/x.png', severity: 'toString', onclick: 'x', view: { camera: { yaw: 'a' } }, comments: [{ status: 'constructor', text: 5 }, null] });
  const [read] = parseReview(JSON.stringify({ ...strange, items: [strange.items[0], null, 'x'] })).items;
  assert.deepEqual([read.image, read.severity, read.view, 'onclick' in read, reviewStatus(read)], ['', 'info', null, false, 'new']);
  assert.throws(() => parseReview('{'), /not JSON/); assert.throws(() => parseReview('{"schema":"other"}'), /not a review file/); assert.throws(() => parseReview('{"schema":"plant-viewer-review/v2"}'), /version/); assert.deepEqual(parseReview('{"schema":"3dv-review/v1","items":[]}').items, []);
});

test('in another revision a review finds its parts by name, not by their numbers', () => {
  const old = plant(['Pipe-1', 'Valve-7', 'Pipe-2']), next = plant(['Pipe-0', 'Pipe-1', 'Valve-7'], 'm');
  const keys = { hiddenKeys: ['node:n1', 'node:n3'], isolateKeys: ['component:c2'], selectedKeys: ['primitive:p2'] };
  const item = createReviewItem([], { kind: 'tag', text: 'Handwheel', ref: { type: 'node', id: 'n2' }, refName: 'Valve-7', anchor: { x: 1000, y: 0, z: 0 }, view: view(keys), names: labelsForKeys(old, ['node:n2', ...Object.values(keys).flat()]) }, at(0));
  const same = fitReviewToModel([item], 'mm', old); assert.equal(same.items[0], item); assert.equal(same.missing, 0);
  const { items: [moved], missing } = fitReviewToModel([item], 'mm', next);
  assert.deepEqual([moved.ref, moved.view.hiddenKeys, moved.view.isolateKeys, moved.view.selectedKeys, missing], [{ type: 'node', id: 'n3' }, ['node:n2'], ['component:c3'], ['primitive:p3'], 1]);
  assert.deepEqual([moved.anchor.x, moved.view.camera.radius, moved.view.camera.target, moved.view.clip.box[5], moved.view.clip.marginMm], [1, 2, [1, 2, 3], 1, 100]);
  const { items: [gone] } = fitReviewToModel([item], 'mm', plant(['Pipe-9'])); assert.deepEqual([gone.ref, gone.refName, gone.anchor.x], [null, 'Valve-7', 1000]);
  assert.deepEqual(fitReviewToModel([gone], 'mm', old).items[0].ref, { type: 'node', id: 'n2' });
});

test('parts that share a name are told apart', () => {
  const model = plant(['Elbow', 'Elbow', 'Elbow']); model.hierarchy.nodes.forEach((node, i) => { if (i) node.path = `/Site/B${i % 2}/Elbow`; });
  const names = Object.values(labelsForKeys(model, ['node:n1', 'node:n2', 'node:n3']));
  assert.equal(new Set(names).size, 3, names.join());
});

test('the report holds its pictures, loads nothing and shows text as text', () => {
  const [tag] = addReviewComment([createReviewItem([], { kind: 'tag', text: '<script>alert(1)</script>', severity: 'high', refName: 'Valve "7" & more', anchor: { x: 1, y: 2, z: 3 }, image: PICTURE, by: 'A' }, at(0))], 'x', {}), plain = createReviewItem([tag], { kind: 'view', text: 'Overview' }, at(1));
  const html = buildReviewReport([tag, plain], { fileName: 'a<b>.uxml', units: 'm', by: 'A' }, at(9));
  assert.ok(!/<script|https?:|<link/i.test(html)); assert.ok(html.includes('&lt;script&gt;') && html.includes('Valve &quot;7&quot; &amp; more') && html.includes('a&lt;b&gt;.uxml') && html.includes(`src="${PICTURE}"`));
  assert.ok(html.includes('E 1000, N 2000, U 3000 mm') && html.includes('No picture.') && html.includes('2 items, 2 open (2 New, 0 Active'));
});
