import assert from 'node:assert/strict';
import { VIEW_PRESETS, fitView, presetForView, viewAxes, wheelZoomFactor } from '../stage/render/StageCameraMath.js';

const close = (actual, expected, message) => actual.forEach((value, i) => assert.ok(Math.abs(value - expected[i]) < 1e-9, `${message}: ${actual} != ${expected}`));

// Z is up: Top looks down with north (+Y) at the top, Front looks north, Side looks west.
const axes = (name) => viewAxes(VIEW_PRESETS[name].yaw, VIEW_PRESETS[name].pitch);
close(axes('top').back, [0, 0, 1], 'top looks down');
close(axes('top').up, [0, 1, 0], 'top has north up');
close(axes('front').back, [0, -1, 0], 'front looks north');
close(axes('front').up, [0, 0, 1], 'front has Z up');
close(axes('side').back, [1, 0, 0], 'side looks west');
assert.ok(axes('iso').up[2] > 0.8, 'iso keeps Z up');

assert.equal(presetForView(VIEW_PRESETS.front.yaw + 4 * Math.PI, 0), 'front');
assert.equal(presetForView(0.3, 0.3), '');

// Every fitted corner lies inside the view, and the tighter direction is filled to 90%.
const boxes = [[0, 0, 0, 1, 1, 1], [90, 90, 5, 100, 100, 9], [40, 45, -20, 45, 50, -10]];
for (const orthographic of [false, true]) for (const name of Object.keys(VIEW_PRESETS)) {
  const view = { ...VIEW_PRESETS[name], fovRad: Math.PI / 4, aspect: 1.5, orthographic };
  const { radius, target } = fitView(boxes, view);
  const { right, up, back } = viewAxes(view.yaw, view.pitch);
  const tan = Math.tan(view.fovRad / 2);
  let widest = 0, tallest = 0;
  for (const b of boxes) for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) {
    const d = [x - target[0], y - target[1], z - target[2]], dot = (a) => d[0] * a[0] + d[1] * a[1] + d[2] * a[2];
    const half = tan * (orthographic ? radius : radius - dot(back));
    widest = Math.max(widest, Math.abs(dot(right)) / (half * view.aspect));
    tallest = Math.max(tallest, Math.abs(dot(up)) / half);
  }
  assert.ok(Math.abs(Math.max(widest, tallest) - 0.9) < 1e-6, `${name} fills ${widest} x ${tallest}`);
}
assert.ok(fitView([], { ...VIEW_PRESETS.iso, fovRad: 0.8, aspect: 1 }).radius > 0);

// Zoom depends on scroll distance, not on how many events deliver it.
const small = wheelZoomFactor({ deltaY: 4, deltaMode: 0 }, 600), large = wheelZoomFactor({ deltaY: 120, deltaMode: 0 }, 600);
assert.ok(Math.abs(small ** 30 - large) < 1e-9);
assert.ok(wheelZoomFactor({ deltaY: -100, deltaMode: 0 }, 600) < 1);

console.log('viewer3d-json-camera.test.js passed');
