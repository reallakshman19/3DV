// Guarded startup for the standalone 3D Plant Viewer.
function startupMount() {
  return document.getElementById('app') || document.getElementById('app-layout') || document.getElementById('app-shell') || document.body;
}

function reportStartupError(error) {
  console.error('3D Plant Viewer startup error', error);
  const root = startupMount();
  if (!root) return;
  root.innerHTML = '<div class="tab-error"><h2>3D Plant Viewer startup error</h2><pre>' + String(error?.message || error) + '</pre></div>';
}

async function startStandaloneApp() {
  const module = await import('./core/app.js?v=standalone-1');
  await module.init(startupMount());
  // The optional Rust viewer must not take down the existing Stage viewer.
  try {
    const { installRustCadViewerBridge } = await import('./rust-viewer/CadEngineBridge.js');
    installRustCadViewerBridge();
  } catch (error) {
    console.warn('Optional Rust CAD viewer unavailable', error);
  }
}

startStandaloneApp().catch(reportStartupError);
