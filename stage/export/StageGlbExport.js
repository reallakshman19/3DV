import * as THREE from 'three';
import { metresPerUnit } from '../render/StageUnits.js';

/**
 * Functionality: makes a GLB file of the parts that are shown, for PowerPoint, Blender, a browser or a phone.
 * Parameters: renderer state and StageModel.
 * Outputs: the file as an ArrayBuffer and the number of parts. Names and the tree are kept, colours are those on the screen.
 * Fallback: throws when nothing is shown. See-through parts, tags, clip frames, UXML lines and the red boxes of unread shapes are left out.
 */

export async function buildStageGlb(rendererState, model) {
  const { root, parts } = stageGlbScene(rendererState, model);
  if (!parts) throw new Error('nothing is shown');
  const { GLTFExporter } = await import('gltf-exporter');
  const buffer = await new GLTFExporter().parseAsync(root, { binary: true });
  for (const material of new Set(root.userData.materials)) material.dispose();
  return { buffer, parts };
}

// glTF wants metres and Y up. The model is Z up, in its own units, and may lie far from zero, so its corner goes to zero.
export function stageGlbScene(rendererState, model) {
  const nodes = new Map((model?.hierarchy?.nodes || []).map((node) => [node.id, node])), groups = new Map(), materials = new Map();
  const root = new THREE.Group(), body = new THREE.Group();
  const [x, y, z] = rendererState.currentBbox || [0, 0, 0];
  root.name = model?.source?.fileName || 'model';
  root.scale.setScalar(metresPerUnit(model?.source?.units) || 1); root.rotation.x = -Math.PI / 2;
  body.name = 'Z up'; body.position.set(-x, -y, -z); root.add(body);
  const groupOf = (id) => {
    const node = nodes.get(id);
    if (!node) return body;
    if (!groups.has(id)) {
      const group = new THREE.Group();
      group.name = node.name || id;
      if (node.kind) group.userData = { type: node.kind };
      groups.set(id, group); groupOf(node.parentId).add(group);
    }
    return groups.get(id);
  };
  let parts = 0;
  for (const object of rendererState.rootGroup.children) {
    if (!object.isMesh || object.visible === false || object.userData.seeThrough) continue;
    const key = `${object.material.color.getHex()}:${object.material.side}`;
    if (!materials.has(key)) materials.set(key, new THREE.MeshStandardMaterial({ color: object.material.color, side: object.material.side, metalness: 0.1, roughness: 0.7 }));
    const mesh = new THREE.Mesh(object.geometry, materials.get(key));
    mesh.position.copy(object.userData.originalPosition || object.position); mesh.quaternion.copy(object.quaternion); mesh.scale.copy(object.scale);
    if (!object.matrixAutoUpdate) { mesh.matrixAutoUpdate = false; mesh.matrix.copy(object.matrix); }
    groupOf(object.userData.nodeId).add(mesh); parts += 1;
  }
  root.userData = {};
  Object.defineProperty(root.userData, 'materials', { value: [...materials.values()], enumerable: false });
  root.updateMatrixWorld(true);
  return { root, parts };
}
