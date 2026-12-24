import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraFromNavis, depthOf, isTilted, navisEye, pointFromRedline, redlinePoint } from '../stage/review/NavisCamera.js';
import { mergeNavisRows } from '../stage/review/NavisMerge.js';
import { navisGuid, writeNavisReview } from '../stage/review/NavisWriter.js';
import { createReviewItem, reviewStatus } from '../stage/review/ReviewItems.js';

const near = (actual, wanted, name) => [actual].flat().forEach((value, i) => assert.ok(Math.abs(value - [wanted].flat()[i]) < 1e-6 * Math.max(1, Math.abs(value)), `${name}: ${actual} is not ${wanted}`));
const at = (second) => new Date(2026, 0, 2, 8, 30, second), G = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';
const view = (camera, more = {}) => ({ camera, projection: 'perspective', aspect: 1.5, clip: { mode: 'off' }, hiddenKeys: [], isolateKeys: [], selectedKeys: [], colorBy: 'default', explode: { factor: 0, axis: 'radial' }, ...more });

test('cameras go to Navisworks and back, also straight down and turned', () => {
  for (const [yaw, pitch] of [[0.3, 0.5], [-2.9, -0.4], [-Math.PI / 2, Math.PI / 2], [1.1, Math.PI / 2], [3, 0], [-0.7, -Math.PI / 2]]) {
    const camera = { yaw, pitch, radius: 2500, target: [100, -200, 300] }, { eye, rotation } = navisEye(camera), back = cameraFromNavis(eye, rotation, 2500);
    near([back.yaw, back.pitch, back.radius, ...back.target], [yaw, pitch, 2500, 100, -200, 300], `yaw ${yaw} pitch ${pitch}`);
    assert.equal(isTilted(rotation), false); near(depthOf(camera.target, eye, rotation), 2500, 'depth');
    for (const parallel of [false, true]) { const mark = redlinePoint([400, 100, 50], eye, rotation, parallel); near(pointFromRedline(mark, depthOf([400, 100, 50], eye, rotation), eye, rotation, parallel), [400, 100, 50], 'mark'); }
  }
});

test('a mark is written as sideways and upward distance over depth', () => { // Looking north from the south, 2 m away: E is to the right, U is up.
  const { eye, rotation } = navisEye({ yaw: -Math.PI / 2, pitch: 0, radius: 2, target: [10, 20, 5] }), { x, y } = redlinePoint([10.5, 20, 4.8], eye, rotation, false);
  near([x, y, ...eye], [0.25, -0.1, 10, 18, 5], 'mark');
});

test('the file keeps the order of the schema, scales to the units, and carries every comment', () => {
  const tag = { ...createReviewItem([], { id: `tag-${G}`, kind: 'tag', text: 'A & <b>\nnext\u0001', by: 'A', severity: 'high', anchor: { x: 500, y: 0, z: -200 }, labelPoint: { x: 700, y: 0, z: 0 }, view: view({ yaw: -Math.PI / 2, pitch: 0, radius: 2000, target: [0, 0, 0] }) }, at(1)),
    comments: [{ id: 'c1', by: 'B', at: at(2).toISOString(), text: 'Done', status: 'approved' }] }, plain = createReviewItem([tag], { id: 'view-x', kind: 'view', text: 'Overview', view: view({ yaw: 0, pitch: 0, radius: 1000, target: [0, 0, 0] }, { projection: 'orthographic', clip: 'yes' }) }, at(3));
  const source = { fileName: 'plant.uxml', units: 'mm', modelBox: [-1000, -1000, -1000, 1000, 1000, 1000], clipBoxOf: (v) => (v.clip === 'yes' ? [0, 0, 0, 10, 20, 30] : null), partBoxOf: () => [450, -50, -250, 550, 50, -150] };
  const xml = writeNavisReview([tag, plain], source), [first, second] = xml.split('<view ').slice(1), has = (part, ...texts) => { for (const text of texts) assert.ok(part.includes(text), text); };
  has(xml, 'units="mm" filename="plant.uxml"'); assert.ok(!/tagid|labelpoint|severity|canonical|\u0001/.test(xml));
  has(first, `name="Tag View 1" guid="${G}"`, 'focal="2000.0', 'height="1800.0', '<pos2f x="0.2500000000" y="-0.1000000000"/>', 'red="0.8500000000"', '<body>A &amp; &lt;b&gt;&#10;next</body>', 'id="2" status="approved"><user>B</user><body>Done</body>', 'year="2026" month="1" day="2" hour="8" minute="30" second="1"', 'enabled="0"');
  assert.ok(first.indexOf('<pos2>') < first.indexOf('<pos3d>') && first.indexOf('<pos3d>') < first.indexOf('<bounds>'));
  has(second, 'name="Overview"', 'projection="ortho"', 'height="828.4271', 'id="3" status="new"', 'mode="box" enabled="1"', '<max><pos3f x="10.0000000000" y="20.0000000000" z="30.0000000000"/>'); assert.ok(!second.includes('<redlines>'));
});

test('an item keeps its guid', () => {
  assert.equal(navisGuid(`tag-${G.toUpperCase()}`), G); assert.equal(navisGuid('tag-17'), navisGuid('tag-17')); assert.notEqual(navisGuid('tag-17'), navisGuid('tag-18'));
  assert.notEqual(navisGuid(`tag-${G}:RL-2`), G); assert.match(navisGuid('tag-17'), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('a file that comes back adds only what is new', () => {
  const comment = (text, status, second, by = 'N') => ({ by, at: at(second).toISOString(), text, status }), row = (comments, more = {}) => ({ guid: G, kind: 'tag', text: 'Valve', severity: 'info', anchor: { x: 1, y: 2, z: 3 }, labelPoint: { x: 1, y: 2, z: 4 }, view: null, comments, ...more });
  const part = () => ({ ref: { type: 'node', id: 'n1' }, refName: 'V-1', names: { 'node:n1': 'V-1' } }), first = mergeNavisRows([], [row([comment('Valve', 'new', 1)]), row([comment('Second mark', 'new', 1)], { guid: `${G}:RL-2`, text: 'Second mark' })], part);
  assert.deepEqual([first.added, first.items.map(({ no, by, text, refName }) => [no, by, text, refName])], [2, [[1, 'N', 'Valve', 'V-1'], [2, 'N', 'Second mark', 'V-1']]]); assert.equal(first.items[0].comments.length, 0);
  assert.deepEqual([mergeNavisRows(first.items, [row([comment('Valve', 'new', 1)])], part)].map(({ added, updated }) => [added, updated]), [[0, 0]]);
  const back = mergeNavisRows(first.items, [row([comment('Valve', 'resolved', 1), comment('Turned it', 'new', 9)])], part), again = mergeNavisRows(back.items, [row([comment('Valve', 'new', 1), comment('Turned it', 'new', 9)])], part);
  assert.deepEqual([back.updated, reviewStatus(back.items[0]), back.items[0].comments.map((c) => c.text)], [1, 'resolved', ['Turned it', '']]); assert.deepEqual([again.updated, reviewStatus(again.items[0])], [0, 'resolved']);
});
