import * as THREE from 'three';

/**
 * Functionality: finds the parts along a ray without testing each part: a tree of boxes, halved until a few parts are left.
 * Parameters: the drawn objects. The box of an object is that of its own points, at its place in the model.
 * Outputs: partBox(object), shownPartBox(object), and the nearest hit of a raycaster.
 * Fallback: an object without points is never found.
 */

const LEAF = 8;
const boxes = new WeakMap(); // The shapes never change after they are drawn, so each is measured once.
const trees = new WeakMap();

export function partBox(object) {
  if (!boxes.has(object)) boxes.set(object, new THREE.Box3().setFromObject(object, true).translate(partShift(object).negate()));
  return boxes.get(object);
}
export function setPartBox(object, box) { boxes.set(object, box); }

// How far Explode has moved a part away from its place in the model.
export function partShift(object) {
  const { originalPosition } = object.userData;
  return originalPosition ? object.position.clone().sub(originalPosition) : new THREE.Vector3();
}

// Where the part is drawn now.
export function shownPartBox(object) { return partBox(object).clone().translate(partShift(object)); }

export function forgetPartTree(rootGroup) { trees.delete(rootGroup); }

// The nearest hit for which accept gives true. With prefer, a hit that it is true for wins over a nearer one that it is not.
export function nearestPartHit(rootGroup, raycaster, accept, prefer) {
  if (!trees.has(rootGroup)) trees.set(rootGroup, buildTree(rootGroup.children));
  const tree = trees.get(rootGroup), { near, far, ray: { origin, direction } } = raycaster;
  if (!tree.count) return null;
  const o = origin.toArray(), d = direction.toArray(), pad = tree.hasLines ? raycaster.params.Line.threshold : 0;
  let best = null, other = null;
  const enter = (node) => {
    let from = near, to = far;
    for (let axis = 0; axis < 3; axis += 1) {
      const low = tree.bounds[node * 6 + axis] - pad, high = tree.bounds[node * 6 + axis + 3] + pad;
      if (d[axis] === 0) { if (o[axis] < low || o[axis] > high) return Infinity; continue; }
      const a = (low - o[axis]) / d[axis], b = (high - o[axis]) / d[axis];
      from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
      if (from > to) return Infinity;
    }
    return from;
  };
  const stack = [[0, enter(0)]];
  while (stack.length) {
    const [node, at] = stack.pop();
    if (at === Infinity || (best && at > best.distance)) continue;
    const { first, count, right } = tree.nodes[node];
    if (count) {
      for (let i = first; i < first + count; i += 1) {
        const hits = [];
        tree.order[i].raycast(raycaster, hits);
        for (const hit of hits) if (accept(hit)) { if (prefer(hit)) { if (!best || hit.distance < best.distance) best = hit; } else if (!other || hit.distance < other.distance) other = hit; }
      }
      continue;
    }
    // The nearer half first, so that most of the farther one need not be looked at.
    const a = [node + 1, enter(node + 1)], b = [right, enter(right)];
    stack.push(...(a[1] < b[1] ? [b, a] : [a, b]));
  }
  return best || other;
}

function buildTree(objects) {
  const parts = objects.map((object) => ({ object, box: shownPartBox(object) })).filter(({ box }) => !box.isEmpty());
  for (const part of parts) part.middle = [part.box.min.x + part.box.max.x, part.box.min.y + part.box.max.y, part.box.min.z + part.box.max.z];
  const nodes = [], bounds = [];
  const split = (first, count) => {
    const at = nodes.length, all = new THREE.Box3(), spread = new THREE.Box3();
    for (let i = first; i < first + count; i += 1) { all.union(parts[i].box); spread.expandByPoint(new THREE.Vector3(...parts[i].middle)); }
    // A little wider than the parts, because the way along the ray is rounded.
    const edge = 1e-6 * Math.max(...all.min.toArray().map(Math.abs), ...all.max.toArray().map(Math.abs));
    nodes.push({ first, count, right: 0 }); bounds.push(...all.min.toArray().map((v) => v - edge), ...all.max.toArray().map((v) => v + edge));
    if (count <= LEAF) return;
    const size = spread.getSize(new THREE.Vector3()).toArray(), axis = size.indexOf(Math.max(...size)), half = first + (count >> 1);
    parts.slice(first, first + count).sort((a, b) => a.middle[axis] - b.middle[axis]).forEach((part, i) => { parts[first + i] = part; });
    nodes[at].count = 0;
    split(first, half - first);
    nodes[at].right = nodes.length;
    split(half, first + count - half);
  };
  if (parts.length) split(0, parts.length);
  return { nodes, bounds: Float64Array.from(bounds), order: parts.map(({ object }) => object), count: parts.length, hasLines: parts.some(({ object }) => object.isLine) };
}
