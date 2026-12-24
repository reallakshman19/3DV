// Folding and resizing of the left and right panel.
export function togglePanel(handles, action) {
  const side = action === 'toggle-left-panel' ? 'left' : 'right';
  handles.shell.classList.toggle(`is-${side}-collapsed`);
}

export function startPanelResize(event, handles) {
  const grip = event.target?.closest?.('[data-panel-resize]'); if (!grip) return;
  event.preventDefault();
  const side = grip.dataset.panelResize;
  const startX = event.clientX;
  const initial = side === 'left' ? handles.leftPanel.getBoundingClientRect().width : handles.rightPanel.getBoundingClientRect().width;
  const move = (moveEvent) => {
    const delta = side === 'left' ? moveEvent.clientX - startX : startX - moveEvent.clientX;
    const width = Math.max(240, Math.min(560, initial + delta));
    handles.body.style.setProperty(side === 'left' ? '--json-left-width' : '--json-right-width', `${width}px`);
  };
  const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); };
  document.addEventListener('pointermove', move);
  document.addEventListener('pointerup', up);
}
