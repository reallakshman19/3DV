import assert from 'node:assert/strict';
import test from 'node:test';
import { betweenLines } from '../stage/render/StageLineDistance.js';

const line = (from, to, radius = 50) => ({ from, to, radius }), near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);

test('pipes side by side give their spacing, also where one ends before the other begins', () => {
  for (const second of [line([0, 300, 400], [1000, 300, 400]), line([5000, 300, 400], [3000, 300, 400], 60)]) {
    const { distance, clear, isParallel, points } = betweenLines(line([0, 0, 0], [1000, 0, 0]), second, [200, 0, 0]);
    near(distance, 500); near(clear, 500 - 50 - second.radius); assert.equal(isParallel, true); assert.deepEqual(points[0], [200, 0, 0]); near(points[1][0], 200);
  }
});

test('pipes across give the shortest way, and the free space only between walls', () => {
  const run = line([0, 0, 0], [1000, 0, 0]), over = betweenLines(run, line([400, -500, 300], [400, 500, 300]));
  near(over.distance, 300); near(over.clear, 200); assert.equal(over.isParallel, false); near(over.points[0][0], 400);
  const beside = betweenLines(run, line([400, 200, 0], [400, 900, 0])); near(beside.distance, 200); assert.equal(beside.clear, null, 'the way starts at an open end');
  const past = betweenLines(run, line([1300, 400, 0], [1300, 401, 100])); near(past.distance, 500); assert.equal(past.clear, null);
  near(betweenLines(run, line([400, -500, 80], [400, 500, 80])).clear, 0);
});

test('a line without a length gives nothing, and a cone no free space', () => {
  assert.equal(betweenLines(line([0, 0, 0], [0, 0, 0]), line([0, 1, 0], [1, 1, 0])), null);
  assert.equal(betweenLines(line([0, 0, 0], [1000, 0, 0], null), line([0, 500, 0], [1000, 500, 0])).clear, null);
});
