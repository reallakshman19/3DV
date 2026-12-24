import { buildJsonViewerUxml } from '../export/JsonViewerUxmlExport.js';
import { serializeUxml } from '../uxml/UxmlFile.js';
import { toPipingDocument } from '../uxml/PipingUxml.js';
import { buildUxmlDocument, sourceModelOf } from '../uxml/UxmlDocument.js';
import { keepEnrichment } from '../uxml/UxmlToStagedTree.js';
import { showToast } from '../../core/toast.js';

// Save UXML, UXML for CII and UXML QA. All use the document made when the file was opened; none changes it.
export function runJsonViewerUxmlAction(state, mode, download, updateStatus) {
  try {
    if (!state.uxml) throw new Error(`${state.sourceFileName} has no UXML, see Diagnostics`);
    const doc = keepEnrichment(state.uxml, state.model), stem = (state.sourceFileName || '3dv-model').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_.-]+/g, '-') || '3dv-model';
    const c = doc.header.connectivity, repairs = doc.header.topologyRepair?.actions?.length || 0;
    const counts = `${doc.segments.length} segments, ${doc.supports.length} supports${c ? `, ${c.connectedGroups} connected groups` : ''}, ${repairs} repairs applied`;
    if (mode === 'audit') {
      const name = `${stem}-connectivity.json`;
      download(name, JSON.stringify({ schema: '3dv-uxml-connectivity-review/v1', source: state.sourceFileName, engineeringQualified: false, summary: c || null, counts, ...sourceReview(state, doc), joinedEnds: doc.header.joinedEnds || null, notes: state.uxmlNotes, leftOut: doc.lossContract, diagnostics: doc.diagnostics }, null, 2), 'application/json');
      state.statusText = `Validated UXML: ${c?.status || 'no connection data in the file'}. ${counts}. Downloaded ${name}`;
    } else {
      const name = `${stem}${mode === 'cii' ? '-cii' : ''}.uxml`, rigid = mode === 'cii' ? doc.segments.filter((s) => s.type === 'RIGID').length : 0;
      download(name, serializeUxml(mode === 'cii' ? toPipingDocument(doc) : doc), 'application/xml');
      state.statusText = `Exported ${name}: ${counts}${rigid ? `. UXML to CII does not place the ${rigid} rigid parts or instruments` : ''}`;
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
