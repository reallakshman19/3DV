import * as THREE from 'three';

/**
 * Stage JSON preview tag overlay helpers.
 * Parameters: renderer state plus saved and draft tag records with world-space anchor/label points.
 * Outputs: leader lines, anchor markers, and sprite labels in the Three.js scene.
 * Fallback: invalid points are skipped so malformed imported tags do not break rendering.
 */

const MARKER_RADIUS_PX = 5;
const LABEL_HEIGHT_PX = 26;
const LABEL_MAX_WIDTH_PX = 320;
const LABEL_FONT = '600 26px system-ui, Segoe UI, Arial';
const SEVERITY_COLORS = { info: 0x60a5fa, warning: 0xf59e0b, high: 0xef4444, draft: 0x22c55e };

export function renderStagePreviewTags(rendererState, tags, draft) {
  if (!rendererState?.scene) return;
  const group = ensureTagGroup(rendererState);
  clearGroup(group);
  for (const tag of tags || []) if (!tag.hidden) addTagObject(group, tag, tag.severity || 'info');
  if (draft?.anchor && draft?.labelPoint) addTagObject(group, { id: 'draft', text: 'Draft tag', anchor: draft.anchor, labelPoint: draft.labelPoint }, 'draft');
}

export function disposeStagePreviewTags(rendererState) {
  clearGroup(rendererState?.tagGroup);
}

export function tagOverlaySummary(tags, draft) {
  const count = Array.isArray(tags) ? tags.length : 0;
  const hidden = Array.isArray(tags) ? tags.filter((tag) => tag.hidden).length : 0;
  const suffix = hidden ? `, ${hidden} hidden` : '';
  return draft ? `${count} saved${suffix}, 1 draft` : `${count} saved${suffix}`;
}

function ensureTagGroup(rendererState) {
  if (rendererState.tagGroup?.parent) return rendererState.tagGroup;
  rendererState.tagGroup = new THREE.Group();
  rendererState.tagGroup.name = 'STAGE_JSON_TAGS';
  rendererState.tagGroup.userData = { ignoreBounds: true, stageTagHelper: true };
  rendererState.scene.add(rendererState.tagGroup);
  return rendererState.tagGroup;
}

function addTagObject(group, tag, severity) {
  const anchor = vectorFromPoint(tag.anchor);
  const labelPoint = vectorFromPoint(tag.labelPoint);
  if (!anchor || !labelPoint) return;
  const color = SEVERITY_COLORS[severity] || SEVERITY_COLORS.info;
  const geometry = new THREE.BufferGeometry().setFromPoints([anchor, labelPoint]);
  const line = new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95 }));
  line.userData = helperData(tag);
  const marker = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), new THREE.MeshBasicMaterial({ color }));
  marker.position.copy(anchor);
  keepScreenSize(marker, MARKER_RADIUS_PX, MARKER_RADIUS_PX);
  marker.userData = helperData(tag);
  const label = labelSprite(tag.text || tag.id || 'Tag', color);
  label.position.copy(labelPoint);
  label.userData = helperData(tag);
  group.add(line, marker, label);
}

function labelSprite(text, color) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  ctx.font = LABEL_FONT;
  const label = fitText(ctx, String(text), LABEL_MAX_WIDTH_PX * 2 - 32);
  // Drawn at twice the display size so the label stays sharp on high-density screens.
  canvas.width = Math.ceil(ctx.measureText(label).width) + 32;
  canvas.height = LABEL_HEIGHT_PX * 2;
  ctx.fillStyle = 'rgba(8, 13, 23, 0.92)';
  roundRect(ctx, 0, 0, canvas.width, canvas.height, 8);
  ctx.fill();
  ctx.strokeStyle = `#${color.toString(16).padStart(6, '0')}`;
  ctx.lineWidth = 3;
  roundRect(ctx, 1.5, 1.5, canvas.width - 3, canvas.height - 3, 8);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = LABEL_FONT;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 16, canvas.height / 2);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  sprite.center.set(0.5, -0.3); // Sit just above the label point, so the anchor stays visible when zoomed out.
  keepScreenSize(sprite, canvas.width / 2, canvas.height / 2);
  sprite.renderOrder = 30;
  return sprite;
}

function roundRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + width, y, x + width, y + height, radius);
  ctx.arcTo(x + width, y + height, x, y + height, radius);
  ctx.arcTo(x, y + height, x, y, radius);
  ctx.arcTo(x, y, x + width, y, radius);
  ctx.closePath();
}

function clearGroup(group) {
  if (!group) return;
  while (group.children.length) {
    const child = group.children.pop();
    child.parent = null;
    child.geometry?.dispose?.();
    if (Array.isArray(child.material)) child.material.forEach((material) => disposeMaterial(material));
    else disposeMaterial(child.material);
  }
}

function disposeMaterial(material) {
  material?.map?.dispose?.();
  material?.dispose?.();
}

function vectorFromPoint(point) {
  const x = Number(point?.x);
  const y = Number(point?.y);
  const z = Number(point?.z);
  return [x, y, z].every(Number.isFinite) ? new THREE.Vector3(x, y, z) : null;
}

// Rescales the object just before each draw so it covers the same CSS pixels at any zoom or projection.
function keepScreenSize(object, widthPx, heightPx) {
  object.frustumCulled = false;
  object.onBeforeRender = (renderer, scene, camera) => {
    const unit = worldUnitsPerPixel(renderer, camera, object.position);
    object.scale.set(widthPx * unit, heightPx * unit, widthPx * unit);
    object.updateMatrixWorld();
  };
}

function worldUnitsPerPixel(renderer, camera, position) {
  const height = Math.max(renderer.getSize(new THREE.Vector2()).height, 1);
  if (camera.isOrthographicCamera) return (camera.top - camera.bottom) / camera.zoom / height;
  const depth = Math.abs(position.clone().applyMatrix4(camera.matrixWorldInverse).z);
  return (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * depth) / height;
}

function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && ctx.measureText(`${text.slice(0, end)}…`).width > maxWidth) end -= 1;
  return `${text.slice(0, end)}…`;
}

function helperData(tag) {
  return { ignoreBounds: true, stageTagHelper: true, tagId: tag.id || '' };
}
