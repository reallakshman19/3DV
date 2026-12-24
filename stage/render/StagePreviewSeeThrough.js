/**
 * Functionality: marks parts as see-through, so that what stands behind them can be seen in its place.
 * Parameters: a part and whether it shall be see-through; the renderer state for the drawing order.
 * Outputs: changed materials. userData.seeThrough tells the batches how to draw the part, and picking to look past it.
 * Fallback: a part that is not see-through is drawn as before.
 */

const OPACITY = 0.28;

export function setSeeThrough(object, on) {
  if (Boolean(object.userData.seeThrough) === on) return;
  object.userData.seeThrough = on;
  Object.assign(object.material, { transparent: on, opacity: on ? OPACITY : 1 });
}

// First the depth of all see-through parts, then the parts. So one layer is seen, and a dense model does not turn into fog.
export function orderSeeThrough(rendererState) {
  const pass = ({ material }) => material.userData.pass || 0;
  rendererState.renderer.setTransparentSort((a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || pass(a) - pass(b) || b.z - a.z || a.id - b.id);
}
