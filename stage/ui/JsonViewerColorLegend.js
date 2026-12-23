/**
 * Functionality: draws the Color By legend over the 3D view.
 * Parameters: host element and the result of buildStageColoring.
 * Outputs: one button per colour with its item count; the click is handled by the shell.
 * Fallback: hidden when the parts have their default colours.
 */

export function renderColorLegend(target, coloring) {
  target.hidden = !coloring;
  target.replaceChildren();
  if (!coloring) return;
  const title = document.createElement('strong');
  title.textContent = coloring.title;
  const rows = document.createElement('div');
  rows.className = 'json-viewer-color-legend-rows';
  rows.append(...coloring.groups.map(legendRow));
  const note = document.createElement('p');
  note.textContent = coloring.note;
  target.append(title, rows, note);
}

function legendRow({ label, color, refs }, index) {
  const row = document.createElement('button');
  row.type = 'button';
  row.dataset.colorGroup = String(index);
  row.title = `Select ${label} (${refs.length})`;
  const swatch = document.createElement('i');
  swatch.style.background = `#${color.toString(16).padStart(6, '0')}`;
  const name = document.createElement('span');
  name.textContent = label;
  const count = document.createElement('em');
  count.textContent = String(refs.length);
  row.append(swatch, name, count);
  return row;
}
