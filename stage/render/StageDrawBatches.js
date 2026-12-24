import * as THREE from 'three';
import { setPartBox } from './StagePartTree.js';
import { mergeParts, movePart, paintPart, partSource } from './StagePartMerge.js';

/**
 * Functionality: draws the parts in a few blocks instead of one by one. A block holds the points of the parts of one region.
 * Parameters: renderer state. The parts themselves stay in rootGroup, which is not drawn: colour, Hide, see-through and
 * selection are set there, and styleStagePreviewBatches takes them over.
 * Outputs: meshes in batchGroup. Per block and way of drawing (plain, selected, see-through) one list of triangles.
 * Fallback: shapes smaller than a given number of pixels are left out of a frame. They come back when they are nearer.
 */

const MAX_POINTS = 65535; // So that a corner of a triangle takes two bytes.
const PLAIN = 0, MARKED = 1, FAINT = 2, FAINT_MARKED = 3, HIDDEN = 4;
const COVER = 0, SEE_THROUGH = 1; // See-through parts are drawn twice: first only their depth, so that one layer of them is seen.
const OPACITY = 0.28;

// Makes blocks of the parts that are in none yet.
export function buildStagePreviewBatches(rendererState) {
  const batches = rendererState.batches ||= { group: new THREE.Group(), blocks: [], materials: {}, stale: true }, sources = { front: [], double: [], line: [] };
  const held = new Set(batches.blocks.flatMap(({ parts }) => parts.map((part) => part.object)));
  for (const object of rendererState.rootGroup.children) {
    object.updateMatrixWorld(true);
    if (held.has(object)) continue;
    const source = partSource(object);
    if (source) sources[source.kind].push(source);
  }
  for (const [kind, list] of Object.entries(sources)) {
    if (!list.length) continue;
    batches.materials[kind] ||= createMaterials(kind);
    for (const parts of regions(list)) addBlock(batches, kind, parts);
  }
  batches.stale = true;
  rendererState.scene.add(batches.group);
}

// Takes away the blocks that hold any other part than the given objects.
export function keepStagePreviewBatches({ batches }, objects) {
  if (!batches) return;
  const [kept, others] = [true, false].map((whole) => batches.blocks.filter(({ parts }) => parts.every(({ object }) => objects.has(object)) === whole));
  for (const { mesh } of others) { mesh.removeFromParent(); mesh.geometry.dispose(); }
  batches.blocks = kept;
}

export function disposeStagePreviewBatches(rendererState) {
  const { batches } = rendererState;
  if (!batches) return;
  batches.group.removeFromParent();
  for (const { mesh } of batches.blocks) mesh.geometry.dispose();
  for (const list of Object.values(batches.materials)) for (const material of list) material.dispose();
  rendererState.batches = null;
}

// Call after changing the colour, the visibility or the marking of parts. It is taken over before the next frame.
export function touchStagePreviewBatches(rendererState) { if (rendererState?.batches) rendererState.batches.stale = true; }

// Call after moving parts.
export function moveStagePreviewBatches(rendererState) {
  for (const block of rendererState.batches?.blocks || []) {
    for (const part of block.parts) movePart(block, part);
    measure(block);
  }
}

// Before each frame. minPixels: the size under which a part is left out.
export function prepareStagePreviewBatches(rendererState, minPixels) {
  const { batches, camera, renderer } = rendererState;
  if (!batches) return;
  if (batches.stale) takeOverStyles(batches, rendererState.partColors);
  const height = renderer.domElement.height / renderer.getPixelRatio(), eye = camera.position;
  // How many pixels one unit takes, at a distance of one with a perspective.
  const scale = camera.isOrthographicCamera ? (height * camera.zoom) / (camera.top - camera.bottom) : height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  for (const { mesh, runs } of batches.blocks) {
    const { center, radius } = mesh.geometry.boundingSphere, away = camera.isOrthographicCamera ? 1 : Math.max(eye.distanceTo(center.clone().add(mesh.position)) - radius, 1e-6);
    mesh.geometry.groups = runs.flatMap((run) => { const count = reach(run, (minPixels * away) / scale / 2); return count ? run.materials.map((materialIndex) => ({ start: run.start, count, materialIndex })) : []; });
    mesh.visible = mesh.geometry.groups.length > 0;
  }
}

function addBlock(batches, kind, parts) {
  parts.sort((a, b) => b.radius - a.radius); // The large ones first: leaving out the small ones is then a matter of stopping early.
  const { geometry, origin } = mergeParts(parts), mesh = new (kind === 'line' ? THREE.LineSegments : THREE.Mesh)(geometry, batches.materials[kind]);
  mesh.position.copy(origin);
  mesh.renderOrder = -1; // See-through parts come before other see-through things, such as the clip plane.
  mesh.matrixAutoUpdate = false; mesh.updateMatrix(); mesh.updateMatrixWorld(true);
  const block = { mesh, parts, runs: [] };
  for (const part of parts) { part.style = -1; part.color = -1; setPartBox(part.object, part.box); }
  measure(block);
  batches.blocks.push(block);
  batches.group.add(mesh);
}

function takeOverStyles(batches, partColors) {
  batches.stale = false;
  for (const list of Object.values(batches.materials)) for (const material of list) material.userData.mark?.(Boolean(partColors));
  for (const block of batches.blocks) {
    let changed = false;
    for (const part of block.parts) {
      const { visible, userData: { marked, seeThrough }, material } = part.object, style = !visible ? HIDDEN : (marked ? MARKED : PLAIN) + (seeThrough ? FAINT : PLAIN);
      if (style !== part.style) { part.style = style; changed = true; }
      if (!marked && material.color.getHex() !== part.color) { part.color = material.color.getHex(); paintPart(block, part, material.color); }
    }
    if (changed) listTriangles(block);
  }
}

// Writes the triangles of the parts, one run per way of drawing.
function listTriangles(block) {
  const { index } = block.mesh.geometry, runs = [PLAIN, MARKED, FAINT, FAINT_MARKED].map((style) => ({ style, start: 0, ends: [], radii: [], materials: materialsOf(style) }));
  let at = 0;
  for (const run of runs) {
    run.start = at;
    for (const part of block.parts) {
      if (part.style !== run.style) continue;
      for (let i = 0; i < part.corners.length; i += 1) index.array[at + i] = part.corners[i] + part.first;
      at += part.corners.length;
      run.ends.push(at - run.start); run.radii.push(part.radius);
    }
  }
  block.runs = runs.filter((run) => run.ends.length);
  index.clearUpdateRanges?.(); index.needsUpdate = true;
}

// The number of corners up to the last part that is not smaller than the radius.
function reach({ radii, ends }, radius) {
  let low = 0, high = radii.length;
  while (low < high) { const middle = (low + high) >> 1; if (radii[middle] >= radius) low = middle + 1; else high = middle; }
  return low ? ends[low - 1] : 0;
}

function materialsOf(style) { return style === PLAIN ? [0] : style === MARKED ? [1] : style === FAINT ? [2, 3] : [4, 5]; }

function createMaterials(kind) {
  const make = (options, mark) => {
    const material = kind === 'line' ? new THREE.LineBasicMaterial(options) : new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0.05, side: kind === 'double' ? THREE.DoubleSide : THREE.FrontSide, ...options });
    // With Color By on, green already means something.
    if (mark) material.userData.mark = (overColors) => { material.color.setHex(overColors ? 0xffffff : 0x22c55e); material.emissive?.setHex(overColors ? 0x666666 : 0x0f5a2b); };
    return material;
  };
  const faint = (options, mark) => [COVER, SEE_THROUGH].map((pass) => {
    const material = make({ ...options, transparent: true, opacity: OPACITY, colorWrite: pass === SEE_THROUGH }, mark);
    material.userData.pass = pass;
    return material;
  });
  return [make({ vertexColors: true }), make({}, true), ...faint({ vertexColors: true }), ...faint({}, true)];
}

function measure({ mesh, parts }) {
  const box = new THREE.Box3();
  for (const { box: own, object } of parts) box.union(own.clone().translate(object.position).translate(object.userData.originalPosition.clone().negate()));
  mesh.geometry.boundingBox = box.translate(mesh.position.clone().negate());
  mesh.geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
}

// Halves the parts along the longest side until each region fits into one block.
function regions(parts) {
  const points = parts.reduce((sum, part) => sum + part.points, 0);
  if (points <= MAX_POINTS || parts.length === 1) return [parts];
  const size = parts.reduce((box, part) => box.expandByPoint(part.middle), new THREE.Box3()).getSize(new THREE.Vector3()), axis = ['x', 'y', 'z'].reduce((a, b) => (size[b] > size[a] ? b : a));
  parts.sort((a, b) => a.middle[axis] - b.middle[axis]);
  let half = 0, sum = 0;
  while (half < parts.length - 1 && sum < points / 2) { sum += parts[half].points; half += 1; }
  half = Math.max(1, half);
  return [...regions(parts.slice(0, half)), ...regions(parts.slice(half))];
}
