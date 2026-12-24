import { changeView } from './StagePreviewCameraControls.js';
import { requestStagePreviewRender } from './StageThreePreviewRenderer.js';

/**
 * Functionality: the camera of a saved view, and a picture of what is shown.
 * Parameters: renderer state; { yaw, pitch, radius, target: [x, y, z] } in model units.
 * Outputs: the same plain numbers, or a JPEG as a data URL.
 * Fallback: null or an empty string without a drawn view.
 */

export function stagePreviewCameraView(rendererState) {
  const controls = rendererState?.cameraControls;
  return controls ? { yaw: controls.yaw, pitch: controls.pitch, radius: controls.radius, target: controls.target.toArray() } : null;
}

export function showStagePreviewCameraView(rendererState, { yaw, pitch, radius, target }) {
  const controls = rendererState?.cameraControls;
  if (!controls) return;
  changeView(controls, () => { Object.assign(controls, { yaw, pitch, radius, initialized: true }); controls.target.fromArray(target); });
}

export function captureStagePreviewImage(rendererState, maxWidth = 960) {
  const source = rendererState?.renderer?.domElement;
  if (!source?.width || !source.height) return '';
  const canvas = document.createElement('canvas'), scale = Math.min(maxWidth / source.width, 1), context = canvas.getContext('2d');
  canvas.width = Math.round(source.width * scale); canvas.height = Math.round(source.height * scale);
  requestStagePreviewRender(rendererState); // The buffer is cleared once a frame is on the screen, so draw right before reading it.
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.85);
}
