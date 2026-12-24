export function disposeObjectTree(root) {
  if (!root) return;
  for (const child of root.children) { child.parent = null; disposeNode(child); }
  root.children.length = 0; // At once, because taking them out one by one searches the whole list each time.
}

export function disposeNode(node) {
  for (const child of [...node.children]) {
    node.remove(child);
    disposeNode(child);
  }
  if (node.geometry?.dispose) node.geometry.dispose();
  disposeMaterial(node.material);
}

function disposeMaterial(material) {
  if (Array.isArray(material)) {
    for (const item of material) disposeMaterial(item);
    return;
  }
  if (material?.map?.dispose) material.map.dispose();
  if (material?.dispose) material.dispose();
}
