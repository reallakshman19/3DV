import assert from 'node:assert/strict';
import test from 'node:test';
import { AT_REST, createFrameLoop } from '../stage/render/StageFrameLoop.js';
import { foldsOnOpening, treeRowsOf, unfoldedRows } from '../stage/ui/JsonViewerTreeRows.js';

// A clock and a screen of our own: run(ms) shows one frame that comes ms after the one before.
function screen() {
  let now = 0, waiting = null; const drawn = [];
  const loop = createFrameLoop((detail) => drawn.push(detail), { clock: () => now, schedule: (frame) => { waiting = frame; return 1; }, cancel: () => { waiting = null; } });
  return { loop, drawn, pending: () => Boolean(waiting), run(ms) { now += ms; const frame = waiting; waiting = null; frame?.(now); } };
}

test('any number of changes gives one frame, and none is drawn without a change', () => {
  const { loop, drawn, pending, run } = screen();
  loop.request(); loop.request(); loop.request(); run(16); assert.deepEqual(drawn, [AT_REST]); assert.equal(pending(), false);
});

test('a fast machine keeps the full resolution while moving', () => {
  const { loop, drawn, pending, run } = screen();
  for (let i = 0; i < 30; i += 1) { loop.request(true); run(16); }
  assert.ok(drawn.every(({ scale }) => scale === 1)); assert.equal(drawn.length, 30);
  while (pending()) run(16);
  assert.equal(drawn.at(-1), AT_REST); assert.equal(drawn.length, 31, 'one last frame in full detail');
});

test('a slow machine gets coarser frames while moving, and the full detail at rest', () => {
  const { loop, drawn, pending, run } = screen();
  for (let i = 0; i < 8; i += 1) { loop.request(true); run(120); }
  assert.ok(drawn.at(-1).scale < 1 && drawn.at(-1).minPixels > AT_REST.minPixels);
  while (pending()) run(60);
  assert.equal(drawn.at(-1), AT_REST);
  loop.request(true); run(16); loop.now(); assert.equal(drawn.at(-1), AT_REST, 'a picture is always taken in full detail');
});

test('a pause between two moves is not taken for a slow frame', () => {
  const { loop, drawn, run } = screen();
  for (let i = 0; i < 6; i += 1) { loop.request(true); for (let shown = 0; shown < 6; shown += 1) run(16); } // Only the first of the six draws something.
  assert.equal(drawn.at(-1).scale, 1);
});

const model = (branches, parts) => ({ hierarchy: { rootId: 'r', nodes: Array.from({ length: branches }, (_, b) => [{ id: `b${b}`, parentId: 'r', name: `/B${b}` }, ...Array.from({ length: parts }, (_, i) => ({ id: `b${b}p${i}`, parentId: `b${b}`, name: `P${i}` }))]).flat() }, components: [{ id: 'c', nodeId: 'b0p0', name: 'Part of it' }], primitives: [{ id: 's', nodeId: 'b0p0' }] });

test('the rows of the tree come in order, with their depth and what is below them', () => {
  const { rows, at } = treeRowsOf(model(2, 2));
  assert.deepEqual(rows.map((row) => `${row.key} ${row.depth} ${row.end}`), ['root:r 0 8', 'node:b0 1 5', 'node:b0p0 2 4', 'component:c 3 4', 'node:b0p1 2 5', 'node:b1 1 8', 'node:b1p0 2 7', 'node:b1p1 2 8']);
  assert.deepEqual([rows[0].meta, rows[1].meta, rows[2].meta, rows[2].hasBelow, rows[4].hasBelow, at.get('node:b1')], ['C:2', 'C:2', 'P:1', true, false, 5]);
  assert.deepEqual(unfoldedRows(rows, new Set(['node:b0'])).map((row) => row.key), ['root:r', 'node:b0', 'node:b1', 'node:b1p0', 'node:b1p1']);
});

test('a small file opens unfolded, a large one folded, and a parent loop does no harm', () => {
  assert.equal(foldsOnOpening(treeRowsOf(model(2, 2))).size, 0); assert.equal(foldsOnOpening(treeRowsOf(model(30, 40))).size, 31);
  assert.equal(treeRowsOf({ hierarchy: { rootId: 'r', nodes: [{ id: 'a', parentId: 'b' }, { id: 'b', parentId: 'a' }, { id: 'c', parentId: 'r' }] } }).rows.length, 2);
  let deep = []; for (let i = 0; i < 20000; i += 1) deep.push({ id: `n${i}`, parentId: i ? `n${i - 1}` : 'r' }); assert.equal(treeRowsOf({ hierarchy: { rootId: 'r', nodes: deep } }).rows.length, 20001);
});
