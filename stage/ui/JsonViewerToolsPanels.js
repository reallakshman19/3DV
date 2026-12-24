/**
 * Renders secondary tool panels for the Stage JSON viewer.
 * Parameters: target DOM nodes plus visibility and clipping state.
 * Outputs: panel markup with data attributes consumed by the tab renderer.
 * Fallback: empty lists render concise empty states without throwing.
 */

export function renderHiddenList(target, rows) {
  target.replaceChildren();
  const title = document.createElement('div');
  title.className = 'json-viewer-hidden-title';
  title.textContent = `Hidden (${rows.length})`;
  target.appendChild(title);
  for (const row of rows) {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'json-viewer-hidden-row';
    item.dataset.restoreRefType = row.ref?.type || 'isolate';
    item.dataset.restoreRefId = row.ref?.id || '';
    item.textContent = row.label;
    item.title = `Show ${row.label}`;
    target.appendChild(item);
  }
}

export function renderClipPanel(target, clip, clipResult) {
  const percent = Number.isFinite(Number(clip?.percent)) ? Number(clip.percent) : 50;
  const axis = ['x', 'y', 'z'].includes(clip?.axis) ? clip.axis : 'x';
  target.innerHTML = `
    <h2 class="json-viewer-panel-title">Clip Tools</h2>
    <div class="json-viewer-tool-card">
      <div class="json-viewer-card-title" data-clip-summary>${esc(clipResult?.summary || 'Clip: off')}</div>
      <div class="json-viewer-muted">Box clips use six planes. Plane clips use one adjustable axis plane.</div>
      <div class="json-viewer-panel-actions">
        <button type="button" class="json-viewer-mini-btn" data-action="clip-box-selection">Sel Box</button>
        <button type="button" class="json-viewer-mini-btn" data-action="clip-box-model">Model Box</button>
        <button type="button" class="json-viewer-mini-btn" data-action="clip-clear">Clear</button>
      </div>
      <label class="json-viewer-margin-row"><span>Box margin, mm</span>
        <button type="button" class="json-viewer-mini-btn" data-action="clip-margin-less" title="Pull the box in by 100 mm" aria-label="Pull the box in">−</button>
        <input data-clip-margin type="number" step="100" value="${esc(clip?.marginMm || 0)}"${clip?.mode === 'box' ? '' : ' disabled'}>
        <button type="button" class="json-viewer-mini-btn" data-action="clip-margin-more" title="Push the box out by 100 mm" aria-label="Push the box out">+</button>
      </label>
    </div>
    <div class="json-viewer-clip-controls">
      <div class="json-viewer-axis-row">
        ${['x', 'y', 'z'].map((item) => `<button type="button" class="json-viewer-axis-btn${item === axis ? ' is-active' : ''}" data-clip-axis="${item}">${item.toUpperCase()}</button>`).join('')}
      </div>
      <label class="json-viewer-range-row"><span>Plane</span><input data-clip-percent type="range" min="0" max="100" value="${esc(percent)}"><input data-clip-percent-number type="number" min="0" max="100" value="${esc(percent)}"></label>
      <label class="json-viewer-check-row"><input data-clip-invert type="checkbox" ${clip?.inverted ? 'checked' : ''}> Invert plane</label>
      <button type="button" class="json-viewer-mini-btn is-wide" data-action="clip-plane">Apply Plane</button>
    </div>`;
}

// Syncs the clip controls in place, so the slider or number box in use keeps its focus and drag.
export function updateClipPanel(target, clip, clipResult) {
  target.querySelector('[data-clip-summary]').textContent = clipResult?.summary || 'Clip: off';
  for (const input of target.querySelectorAll('[data-clip-percent], [data-clip-percent-number]')) {
    if (input !== document.activeElement) input.value = String(clip.percent);
  }
}

function esc(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
