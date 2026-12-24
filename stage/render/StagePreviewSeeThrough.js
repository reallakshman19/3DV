/**
 * Functionality: draws parts see-through, so that what stands behind them can be seen in its place.
 * Parameters: a drawn part and whether it shall be see-through; the renderer state for the drawing order.
 * Outputs: changed materials. userData.seeThrough tells picking to look past the part.
 * Fallback: a part that is not see-through is drawn as before.
 */

const OPACITY = 0.28, BEFORE_OTHERS = -1;

export function setSeeThrough(object, on) {
  if (Boolean(object.userData.seeThrough) === on) return;
  object.userData.seeThrough = on;
  object.renderOrder = on ? BEFORE_OTHERS : 0;
  Object.assign(object.material, { transparent: on, opacity: on ? OPACITY : 1, needsUpdate: true });
  if (!on || object.userData.middle) return;
  if (!object.geometry.boundingSphere) object.geometry.computeBoundingSphere();
  object.updateWorldMatrix(true, false);
  object.userData.middle = object.geometry.boundingSphere.center.clone().applyMatrix4(object.matrixWorld);
}

// Nearest first, and each part covers those behind it. So one layer is seen, and a dense model does not turn into fog.
export function orderSeeThrough(rendererState) {
  const depth = ({ object }) => object.userData.middle.distanceToSquared(rendererState.camera.position), seeThrough = (item) => Boolean(item.object.userData.seeThrough);
  rendererState.renderer.setTransparentSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || (seeThrough(a) && seeThrough(b) ? depth(a) - depth(b) : b.z - a.z) || a.id - b.id);
}
