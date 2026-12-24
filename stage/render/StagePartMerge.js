import * as THREE from 'three';

/**
 * Functionality: puts the points of many parts into one geometry, at their place in the model.
 * Parameters: drawn objects: meshes and lines, each with a plain material.
 * Outputs: a source per part { object, kind, points, corners, box, middle, radius }, and the merged geometry of a list of them.
 * Fallback: a part without points gives null. A wireframe becomes lines.
 */

const MAX_NORMAL = 127, MAX_COLOR = 65535, SHORT_INDEX = 65535;

export function partSource(object) {
  const { geometry, material } = object, { position } = geometry?.attributes || {};
  if (!position?.count) return null;
  const isWire = object.isMesh && material.wireframe, kind = !object.isMesh || isWire ? 'line' : material.side === THREE.DoubleSide ? 'double' : 'front';
  const corners = isWire ? edgesOf(cornersOf(geometry)) : object.isMesh || object.isLineSegments ? cornersOf(geometry) : stripOf(cornersOf(geometry));
  if (object.isMesh && object.matrixWorld.determinant() < 0) for (let i = 0; i + 2 < corners.length; i += 3) [corners[i], corners[i + 1]] = [corners[i + 1], corners[i]];
  const box = new THREE.Box3().setFromObject(object, true), middle = box.getCenter(new THREE.Vector3());
  return { object, kind, points: position.count, corners, box, middle, radius: box.getSize(new THREE.Vector3()).length() / 2 };
}

// The points are kept from the middle of the block, because large plant coordinates lose detail in 32 bits.
export function mergeParts(parts) {
  const points = parts.reduce((sum, part) => sum + part.points, 0), corners = parts.reduce((sum, part) => sum + part.corners.length, 0);
  const origin = parts.reduce((box, part) => box.union(part.box), new THREE.Box3()).getCenter(new THREE.Vector3()), withNormals = parts[0].kind !== 'line';
  const positions = new Float32Array(points * 3), normals = withNormals ? new Int8Array(points * 4) : null, matrix = new THREE.Matrix4(), turn = new THREE.Matrix3(), vector = new THREE.Vector3();
  let first = 0;
  for (const part of parts) {
    const { position, normal } = part.object.geometry.attributes;
    part.first = first;
    matrix.makeTranslation(-origin.x, -origin.y, -origin.z).multiply(part.object.matrixWorld); turn.getNormalMatrix(part.object.matrixWorld);
    for (let i = 0; i < part.points; i += 1) {
      vector.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(positions, (first + i) * 3);
      if (!normals || !normal) continue;
      vector.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize();
      normals[(first + i) * 4] = Math.round(vector.x * MAX_NORMAL); normals[(first + i) * 4 + 1] = Math.round(vector.y * MAX_NORMAL); normals[(first + i) * 4 + 2] = Math.round(vector.z * MAX_NORMAL);
    }
    first += part.points;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  if (normals) geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
  geometry.setAttribute('color', new THREE.BufferAttribute(new Uint16Array(points * 4).fill(MAX_COLOR), 4, true));
  geometry.setIndex(new THREE.BufferAttribute(points > SHORT_INDEX ? new Uint32Array(corners) : new Uint16Array(corners), 1));
  return { geometry, origin };
}

export function paintPart({ mesh }, { first, points }, color) {
  const { color: attribute } = mesh.geometry.attributes, [r, g, b] = color.toArray().map((value) => Math.round(value * MAX_COLOR));
  for (let i = first * 4; i < (first + points) * 4; i += 4) { attribute.array[i] = r; attribute.array[i + 1] = g; attribute.array[i + 2] = b; }
  attribute.needsUpdate = true;
}

// Follows a part that was moved from its original position, as Explode does.
export function movePart(block, { first, points, object }) {
  const { position } = block.mesh.geometry.attributes, { x, y, z } = object.position.clone().sub(object.userData.originalPosition);
  block.still ||= position.array.slice();
  for (let i = first * 3; i < (first + points) * 3; i += 3) { position.array[i] = block.still[i] + x; position.array[i + 1] = block.still[i + 1] + y; position.array[i + 2] = block.still[i + 2] + z; }
  position.needsUpdate = true;
}

// The corners of the triangles, or the ends of the lines, as a list of its own that may be changed.
function cornersOf({ index, attributes }) { return index ? index.array.slice() : Uint32Array.from({ length: attributes.position.count }, (_, i) => i); }
function stripOf(corners) { return Array.from(corners.subarray(1)).flatMap((corner, i) => [corners[i], corner]); }
function edgesOf(corners) {
  const edges = [];
  for (let i = 0; i + 2 < corners.length; i += 3) edges.push(corners[i], corners[i + 1], corners[i + 1], corners[i + 2], corners[i + 2], corners[i]);
  return edges;
}
