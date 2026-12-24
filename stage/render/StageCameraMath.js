/**
 * Functionality: camera maths for the Stage preview, free of three.js so it can be unit tested.
 * Parameters: yaw/pitch in radians, [minX..maxZ] bounds, screen sizes in CSS pixels. Data is Z-up:
 * yaw turns about +Z from +X, pitch rises from the ground, and the camera looks back at its target.
 * Outputs: view axes, fit distances, zoom factors and view preset lookups.
 * Fallback: missing bounds fit a small box around the origin.
 */

export const VIEW_PRESETS = Object.freeze({
  iso: { yaw: -Math.PI / 4, pitch: Math.PI / 6 },
  top: { yaw: -Math.PI / 2, pitch: Math.PI / 2 },
  front: { yaw: -Math.PI / 2, pitch: 0 },
  side: { yaw: 0, pitch: 0 },
  // From the other corners. iso looks from the south-east.
  ne: { yaw: Math.PI / 4, pitch: Math.PI / 6 },
  nw: { yaw: (3 * Math.PI) / 4, pitch: Math.PI / 6 },
  sw: { yaw: (-3 * Math.PI) / 4, pitch: Math.PI / 6 },
});

const EMPTY_BOUNDS = Object.freeze([-2, -2, -2, 2, 2, 2]);
const FIT_FILL = 0.9; // Share of the view a fitted box may take up.
const WHEEL_ZOOM_PER_PIXEL = 0.0012;
const MAX_WHEEL_PIXELS = 300;

// Screen axes in model space. back points from the target to the camera. Valid straight down too.
export function viewAxes(yaw, pitch) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  return { right: [-sy, cy, 0], up: [-sp * cy, -sp * sy, cp], back: [cp * cy, cp * sy, sp] };
}

export function presetForView(yaw, pitch) {
  const near = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 1e-4;
  return Object.keys(VIEW_PRESETS).find((name) => near(yaw, VIEW_PRESETS[name].yaw) && near(pitch, VIEW_PRESETS[name].pitch)) || '';
}

// Closest view that keeps every box in sight. Fitting the parts rather than one overall box matters
// for diagonal piping, whose overall box is mostly empty. The target keeps the depth of the middle of the parts.
export function fitView(bboxes, view) {
  const boxes = bboxes?.length ? bboxes : [EMPTY_BOUNDS];
  const pivot = boundsCenter(boxes.reduce((all, box) => box.map((value, i) => (i < 3 ? Math.min(all[i], value) : Math.max(all[i], value)))));
  const { right, up, back } = viewAxes(view.yaw, view.pitch);
  const tanV = Math.tan(view.fovRad / 2) * FIT_FILL, tanH = tanV * view.aspect;
  const reach = { right: -Infinity, left: -Infinity, up: -Infinity, down: -Infinity };
  for (const box of boxes) {
    for (let corner = 0; corner < 8; corner += 1) {
      const x = box[corner & 1 ? 3 : 0] - pivot[0], y = box[corner & 2 ? 4 : 1] - pivot[1], z = box[corner & 4 ? 5 : 2] - pivot[2];
      const across = x * right[0] + y * right[1] + z * right[2], above = x * up[0] + y * up[1] + z * up[2];
      const nearer = view.orthographic ? 0 : x * back[0] + y * back[1] + z * back[2];
      reach.right = Math.max(reach.right, across + nearer * tanH);
      reach.left = Math.max(reach.left, -across + nearer * tanH);
      reach.up = Math.max(reach.up, above + nearer * tanV);
      reach.down = Math.max(reach.down, -above + nearer * tanV);
    }
  }
  const alongRight = (reach.right - reach.left) / 2, alongUp = (reach.up - reach.down) / 2;
  return {
    radius: Math.max((reach.right + reach.left) / (2 * tanH), (reach.up + reach.down) / (2 * tanV), 0.01),
    target: [0, 1, 2].map((axis) => pivot[axis] + right[axis] * alongRight + up[axis] * alongUp),
  };
}

// Zoom follows the scroll distance, so a trackpad's many small steps add up to one smooth zoom.
export function wheelZoomFactor(event, viewHeight) {
  const unit = event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? viewHeight : 1;
  const pinch = event.ctrlKey ? 8 : 1; // Browsers report a trackpad pinch as Ctrl plus tiny deltas.
  const pixels = Math.min(Math.max(event.deltaY * unit * pinch, -MAX_WHEEL_PIXELS), MAX_WHEEL_PIXELS);
  return Math.exp(pixels * WHEEL_ZOOM_PER_PIXEL);
}

export function boundsOf(bbox) {
  return Array.isArray(bbox) && bbox.length === 6 && bbox.every(Number.isFinite) ? bbox : EMPTY_BOUNDS;
}

export function boundsCenter(bounds) {
  return [0, 1, 2].map((axis) => (bounds[axis] + bounds[axis + 3]) / 2);
}

export function boundsRadius(bounds) {
  return Math.max(Math.hypot(bounds[3] - bounds[0], bounds[4] - bounds[1], bounds[5] - bounds[2]) / 2, 0.01);
}
