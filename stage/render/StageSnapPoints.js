import * as THREE from 'three';
import { stagePreviewHit, stagePreviewRay } from './StagePreviewPicking.js';

/**
 * Functionality: the point that is meant when the pointer is on a part: the end or the centre line of a pipe or a fitting, the corner of
 * an elbow, a corner or an edge of a flat part.
 * Parameters: renderer state and a place on the screen. exact = true gives the point on the surface itself.
 * Outputs: { kind, point, object, line } in model units. line is the straight centre line { from, to, radius } of a round part.
 * Fallback: null beside the model; the surface where the part has nothing to snap to, or only something that is clipped away.
 */

const END_PIXELS = 18, CORNER_PIXELS = 14, EDGE_PIXELS = 9, BESIDE_PIXELS = 7;
const FLAT_ANGLE = 20, MOST_POINTS = 20000; // Below this angle two faces are taken as one curved face. A larger mesh has no edges to offer.
const AROUND = [[0, 0], ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => [BESIDE_PIXELS * Math.cos((i * Math.PI) / 4), BESIDE_PIXELS * Math.sin((i * Math.PI) / 4)])];
const edges = new WeakMap(); // Per geometry, because a shape does not change.

export function snapAt(rendererState, clientX, clientY, exact = false) {
  // A thin pipe is hard to hit, so what lies a few pixels beside the pointer counts too.
  let hit = null;
  for (const [x, y] of AROUND) { hit = stagePreviewHit(rendererState, clientX + x, clientY + y); if (hit || exact) break; }
  if (!hit) return null;
  const { object, point } = hit, { ray } = stagePreviewRay(rendererState, clientX, clientY), surface = { kind: 'surface', point: point.clone(), object, line: null };
  if (exact) return surface;
  const pixels = screenDistance(rendererState), isShown = (place) => (rendererState.renderer.clippingPlanes || []).every((plane) => plane.distanceToPoint(place) >= 0);
  const found = roundSnap(object, rendererState.objectIndex.nodeId.get(object.userData.nodeId) || [], ray, pixels) || flatSnap(object, ray, pixels);
  return found && isShown(found.point) ? { object, line: null, ...found } : surface;
}

function roundSnap(object, besides, ray, pixels) {
  const round = elbowOfPieces(object, besides) || centreLine(object);
  if (!round) return null;
  const { ends: [from, to], radius, bend } = round, middle = new THREE.Vector3();
  if (!to) return { kind: 'middle', point: from };
  if (bend) {
    const near = nearest(ray, [from, to], pixels);
    return near.pixels <= END_PIXELS ? { kind: 'end', point: near.point } : { kind: 'bend', point: bend };
  }
  ray.distanceSqToSegment(from, to, undefined, middle);
  const line = { from: from.toArray(), to: to.toArray(), radius }, [end, away] = [from, to].map((one) => [one, pixels(one, middle)]).reduce((a, b) => (b[1] < a[1] ? b : a));
  return away <= END_PIXELS ? { kind: 'end', point: end, line } : { kind: 'centre', point: middle, line };
}

function flatSnap(object, ray, pixels) {
  const list = edgesOf(object);
  if (!list.length) return null;
  const corner = nearest(ray, list.flat(), pixels);
  if (corner.pixels <= CORNER_PIXELS) return { kind: 'corner', point: corner.point };
  let best = null, least = EDGE_PIXELS;
  for (const [from, to] of list) {
    const onRay = new THREE.Vector3(), onEdge = new THREE.Vector3(); ray.distanceSqToSegment(from, to, onRay, onEdge);
    const away = pixels(onRay, onEdge); if (away <= least) { least = away; best = onEdge; }
  }
  return best && { kind: 'edge', point: best };
}

// Of points equally close to the pointer, such as the front and the back corner of a box, the nearer one counts.
function nearest(ray, points, pixels) {
  let best = { pixels: Infinity, point: null, depth: Infinity };
  for (const point of points) {
    const onRay = ray.closestPointToPoint(point, new THREE.Vector3()), away = pixels(onRay, point), depth = onRay.distanceTo(ray.origin);
    if (away < best.pixels - 2 || (away < best.pixels + 2 && depth < best.depth)) best = { pixels: away, point, depth };
  }
  return best;
}

function screenDistance({ camera, renderer }) {
  const { clientWidth, clientHeight } = renderer.domElement, place = (point) => { const { x, y } = point.clone().project(camera); return [((x + 1) / 2) * clientWidth, ((1 - y) / 2) * clientHeight]; };
  return (a, b) => { const [p, q] = [place(a), place(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1]); };
}

// The two ends of a round part, where they are drawn. bend is where the two straight lines of an elbow meet.
function centreLine({ geometry, matrixWorld }) {
  const { type, parameters: p, userData: { ring, rings }, attributes: { position } } = geometry, place = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(matrixWorld), scale = matrixWorld.getMaxScaleOnAxis();
  if (type === 'TorusGeometry') {
    const { radius, arc, tube } = p, reach = radius / Math.cos(arc / 2), on = (r, angle) => place(r * Math.cos(angle), r * Math.sin(angle), 0);
    return arc < Math.PI * 0.95 ? { ends: [on(radius, 0), on(radius, arc)], radius: tube * scale, bend: on(reach, arc / 2) } : null;
  }
  if (type === 'SphereGeometry') return { ends: [place(0, 0, 0)] };
  const middleOf = (count, indexOf) => { const sum = new THREE.Vector3(), one = new THREE.Vector3(); for (let i = 0; i < count; i += 1) sum.add(one.fromBufferAttribute(position, indexOf(i))); return sum.divideScalar(count); };
  if (type === 'CylinderGeometry') {
    const sides = p.radialSegments, [top, bottom] = [0, p.heightSegments].map((row) => middleOf(sides, (i) => row * (sides + 1) + i).applyMatrix4(matrixWorld));
    return { ends: [bottom, top], radius: p.radiusTop === p.radiusBottom ? p.radiusTop * scale : null };
  }
  if (!(ring > 4)) return null; // See loft in StageNativeShapes.js for the order of the points.
  return { ends: [middleOf(ring, (i) => i * 6), middleOf(ring, (i) => ((rings - 2) * ring + i) * 6 + 5)].map((one) => one.applyMatrix4(matrixWorld)), radius: null };
}

// An elbow of a staged JSON or a UXML is drawn as short straight pieces, each at the same angle to the one before.
function elbowOfPieces(object, besides) {
  const pieces = besides.includes(object) && besides.length > 2 && besides.every(({ geometry }) => geometry.type === 'CylinderGeometry') ? besides.map(centreLine) : [];
  if (!pieces.length) return null;
  const { radius, ends: [from] } = pieces[0], to = pieces.at(-1).ends[1], ways = pieces.map(({ ends: [a, b] }) => b.clone().sub(a)), turns = ways.slice(1).map((way, i) => way.angleTo(ways[i])), [turn] = turns;
  const isArc = turn > 0.01 && turns.every((one) => Math.abs(one - turn) < 0.01) && pieces.every((piece, i) => piece.radius === radius && (!i || piece.ends[0].distanceTo(pieces[i - 1].ends[1]) < radius / 100));
  const half = (turn * pieces.length) / 2;
  if (!isArc || half > Math.PI * 0.475) return null;
  const chord = from.clone().add(to).multiplyScalar(0.5), middle = pieces[Math.floor(pieces.length / 2)].ends[pieces.length % 2].clone();
  if (pieces.length % 2) middle.add(pieces[Math.floor(pieces.length / 2)].ends[0]).multiplyScalar(0.5);
  return { ends: [from, to], radius, bend: middle.sub(chord).setLength((from.distanceTo(to) / 2) * Math.tan(half)).add(chord) };
}

function edgesOf({ geometry, matrixWorld, isMesh }) {
  if (!edges.has(geometry)) edges.set(geometry, isMesh ? (geometry.attributes.position.count > MOST_POINTS ? null : new THREE.EdgesGeometry(geometry, FLAT_ANGLE)) : geometry);
  const position = edges.get(geometry)?.attributes.position, list = [];
  for (let i = 0; i + 1 < (position?.count || 0); i += 2) list.push([i, i + 1].map((at) => new THREE.Vector3().fromBufferAttribute(position, at).applyMatrix4(matrixWorld)));
  return list;
}
