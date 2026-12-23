import { buildJsonViewerUxml } from '../export/JsonViewerUxmlExport.js';
import { serializeUxml } from '../uxml/UxmlFile.js';
import { buildUxmlDocument, sourceModelOf } from '../uxml/UxmlDocument.js';
import { keepEnrichment } from '../uxml/UxmlToStagedTree.js';
import { showToast } from '../../core/toast.js';

// Save UXML and UXML QA. Both use the document made when the file was opened; neither changes it.
export function runJsonViewerUxmlAction(state, mode, download, updateStatus) {
  try {
    const doc = keepEnrichment(state.uxml, state.model), stem = (state.sourceFileName || '3dv-model').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_.-]+/g, '-') || '3dv-model';
    const c = doc.header.connectivity, repairs = doc.header.topologyRepair?.actions?.length || 0;
    const counts = `${doc.segments.length} segments, ${doc.supports.length} supports${c ? `, ${c.connectedGroups} connected groups` : ''}, ${repairs} repairs applied`;
    if (mode === 'audit') {
      const name = `${stem}-connectivity.json`;
      download(name, JSON.stringify({ schema: '3dv-uxml-connectivity-review/v1', source: state.sourceFileName, engineeringQualified: false, summary: c || null, counts, ...sourceReview(state, doc), joinedEnds: doc.header.joinedEnds || null, notes: state.uxmlNotes, leftOut: doc.lossContract, diagnostics: doc.diagnostics }, null, 2), 'application/json');
      state.statusText = `Validated UXML: ${c?.status || 'no connection data in the file'}. ${counts}. Downloaded ${name}`;
    } else {
      download(`${stem}.uxml`, serializeUxml(doc), 'application/xml');
      state.statusText = `Exported ${stem}.uxml: ${counts}`;
    }
    showToast(state.statusText, state.uxmlNotes.length ? 'warn' : 'success', 8000);
  } catch (error) {
    state.statusText = `UXML ${mode === 'audit' ? 'validation' : 'export'} failed: ${error?.message || error}`;
    showToast(state.statusText, 'error', 10000);
  }
  updateStatus();
}

// The full review of connections and groups needs the staged source. Other files get the figures they carry themselves.
function sourceReview(state, doc) {
  const source = repairSource(state);
  if (!source) return {};
  const ids = (doc.header.topologyRepair?.actions || []).map((action) => action.id), { toleranceMm, supportToleranceMm } = state.uxmlRepair || {};
  const result = buildJsonViewerUxml(source, state.sourceFileName, { withoutText: true, repairSelection: ids, toleranceMm, supportToleranceMm, reviewTopology: true });
  return { ...result.audit, groupReview: result.groupReview };
}

export function repairSource(state) { return state.uxmlKind === 'staged-json' && state.uxml ? sourceModelOf(state.uxml) : null; }

export function rebuildUxml(state, source, selection) {
  const made = buildUxmlDocument(source, state.sourceFileName, selection);
  state.uxml = made.doc;
  return made;
}
