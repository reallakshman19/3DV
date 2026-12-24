import * as THREE from 'three';

// Shapes built in the primitive's own frame from its decoded sizes. The caller places them with the native matrix.
const SIDES = 24;
const ring = (fn, count = SIDES) => Array.from({ length: count }, (_, i) => new THREE.Vector3(...fn((2 * Math.PI * i) / count)));

export function nativeShapeObject(code, params, matrix, color) {
  if (Number(code) === 10) {
    const points = [new THREE.Vector3(0, 0, -params.length / 2), new THREE.Vector3(0, 0, params.length / 2)];
    const line = new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color }));
    line.applyMatrix4(matrix);
    return line;
  }
  const geometry = nativeShapeGeometry(Number(code), params);
  if (!geometry) return null;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.05, side: THREE.DoubleSide }));
  mesh.applyMatrix4(matrix);
  return mesh;
}

export function nativeShapeGeometry(code, p) {
  if (code === 1) return pyramid(p);
  if (code === 3) return rectangularTorus(p);
  if (code === 5) return ellipticalDish(p);
  if (code === 6) return sphericalDish(p);
  if (code === 7) return snoutGeometry(p);
  return null;
}

// Offset is the shift of the top centre against the bottom centre, half of it on each side of the origin.
// Shears are the angles, in radians, by which the end faces are tilted.
export function snoutGeometry(p) {
  const face = (radius, z, side, shearX, shearY) => ring((t) => {
    const x = radius * Math.cos(t), y = radius * Math.sin(t);
    return [x + (side * (p.offsetX || 0)) / 2, y + (side * (p.offsetY || 0)) / 2, z + x * Math.tan(shearX || 0) + y * Math.tan(shearY || 0)];
  });
  return loft([face(p.radiusBottom, -p.height / 2, -1, p.bottomShearX, p.bottomShearY), face(p.radiusTop, p.height / 2, 1, p.topShearX, p.topShearY)]);
}

function pyramid(p) {
  const face = (sx, sy, side) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => new THREE.Vector3((i * sx + side * p.offsetX) / 2, (j * sy + side * p.offsetY) / 2, (side * p.height) / 2));
  return loft([face(p.bottomX, p.bottomY, -1), face(p.topX, p.topY, 1)]);
}

function rectangularTorus(p) {
  const steps = Math.max(2, Math.ceil((SIDES * Math.abs(p.angleRad)) / (2 * Math.PI)));
  const section = (t) => [[p.innerRadius, -1], [p.outerRadius, -1], [p.outerRadius, 1], [p.innerRadius, 1]].map(([r, side]) => new THREE.Vector3(r * Math.cos(t), r * Math.sin(t), (side * p.height) / 2));
  return loft(Array.from({ length: steps + 1 }, (_, i) => section((p.angleRad * i) / steps)));
}

function ellipticalDish(p) {
  return loft(latitudes(0).map((a) => ring((t) => [p.baseRadius * Math.cos(a) * Math.cos(t), p.baseRadius * Math.cos(a) * Math.sin(t), p.height * Math.sin(a)])));
}

function sphericalDish(p) {
  const radius = (p.baseRadius ** 2 + p.height ** 2) / (2 * p.height), centre = p.height - radius;
  return loft(latitudes(Math.asin(-centre / radius)).map((a) => ring((t) => [radius * Math.cos(a) * Math.cos(t), radius * Math.cos(a) * Math.sin(t), centre + radius * Math.sin(a)])));
}

function latitudes(from, steps = 10) {
  return Array.from({ length: steps + 1 }, (_, i) => from + ((Math.PI / 2 - from) * i) / steps);
}

// Joins rings of the same number of points and closes both ends.
function loft(rings) {
  const n = rings[0].length, last = (rings.length - 1) * n, index = [];
  for (let r = 0; r + 1 < rings.length; r += 1) for (let i = 0; i < n; i += 1) {
    const a = r * n + i, b = r * n + ((i + 1) % n);
    index.push(a, b, b + n, a, b + n, a + n);
  }
  for (let i = 1; i + 1 < n; i += 1) index.push(0, i + 1, i, last, last + i, last + i + 1);
  const shared = new THREE.BufferGeometry().setFromPoints(rings.flat());
  shared.setIndex(index);
  const geometry = shared.toNonIndexed();
  shared.dispose();
  geometry.computeVertexNormals();
  geometry.userData = { ring: n, rings: rings.length }; // For snapping to the middle of a ring.
  return geometry;
}

// Every polygon is one outline plus holes. The outline is the contour with the largest area.
export function facetGeometry(facetGroup) {
  if (!facetGroup?.vertices?.length || !facetGroup?.faces?.length) return null;
  const polygons = new Map();
  for (const face of facetGroup.faces) {
    if (!polygons.has(face.polygonIndex)) polygons.set(face.polygonIndex, []);
    polygons.get(face.polygonIndex).push(openContour(face.vertexIndices, facetGroup.vertices));
  }
  const positions = [], normals = [];
  for (const contours of polygons.values()) for (const vertex of triangulate(contours.filter((c) => c.length >= 3), facetGroup.vertices)) {
    positions.push(...facetGroup.vertices[vertex]);
    normals.push(...(facetGroup.normals?.[vertex] || [0, 0, 1]));
  }
  if (!positions.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  return geometry;
}

function openContour(indices, vertices) {
  const first = vertices[indices[0]], last = vertices[indices[indices.length - 1]];
  return indices.length > 3 && first.every((value, i) => value === last[i]) ? indices.slice(0, -1) : indices;
}

function triangulate(contours, vertices) {
  if (!contours.length) return [];
  const normals = contours.map((contour) => areaVector(contour, vertices)), sizes = normals.map((n) => n.length());
  const outer = sizes.indexOf(Math.max(...sizes)), normal = normals[outer].normalize();
  const u = new THREE.Vector3(Math.abs(normal.x) < 0.9 ? 1 : 0, Math.abs(normal.x) < 0.9 ? 0 : 1, 0).cross(normal).normalize();
  const v = new THREE.Vector3().crossVectors(normal, u);
  const flat = (contour) => contour.map((i) => { const p = new THREE.Vector3(...vertices[i]); return new THREE.Vector2(p.dot(u), p.dot(v)); });
  const ordered = [contours[outer], ...contours.filter((_, i) => i !== outer)], all = ordered.flat();
  return THREE.ShapeUtils.triangulateShape(flat(ordered[0]), ordered.slice(1).map(flat)).flat().map((i) => all[i]);
}

function areaVector(contour, vertices) {
  const sum = new THREE.Vector3(), origin = new THREE.Vector3(...vertices[contour[0]]);
  for (let i = 1; i + 1 < contour.length; i += 1) sum.add(new THREE.Vector3(...vertices[contour[i]]).sub(origin).cross(new THREE.Vector3(...vertices[contour[i + 1]]).sub(origin)));
  return sum;
}
