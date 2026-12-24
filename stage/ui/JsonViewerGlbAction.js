import { filesStem } from '../files/FileParts.js';
import { buildStageGlb } from '../export/StageGlbExport.js';

// Saves the parts that are shown as a GLB file and says in the status line what was written.
export async function runJsonViewerGlbExport(state, downloadBlob, update) {
  const report = (text) => { state.statusText = text; update(); };
  if (!state.previewRenderer) return report('GLB: load a model first');
  report('GLB: writing the file');
  try {
    const { buffer, parts } = await buildStageGlb(state.previewRenderer, state.model);
    downloadBlob(`${filesStem(state)}.glb`, buffer, 'model/gltf-binary');
    return report(`Exported ${parts} parts as GLB (${(buffer.byteLength / 1e6).toFixed(1)} MB). The corner of the model is at zero`);
  } catch (error) { return report(`GLB not made: ${error?.message || error}`); }
}
