import { createNextVisibilityState } from '../render/StagePreviewVisibilityTools.js';
import { partsOfFiles } from '../files/FileParts.js';
import { buildAttributeIndex } from '../search/AttributeIndex.js';
import { closeSearch, openSearch } from './JsonViewerSearchDialog.js';

/**
 * Functionality: opens Find and does what its buttons say, for one item or for all that were found.
 * Parameters: the tab's state and its api.
 * Outputs: selection, visibility and a line in the status bar.
 * Fallback: without a model it says so.
 */

const COMMANDS = { isolate: ['isolate', 'Shown'], hide: ['hide', 'Hidden'], 'see-through': ['see-through', 'Solid'] };

export function openFind(state, api) {
  const say = (text) => { state.statusText = text; api.updateStatus(); };
  if (!state.model) return say('Find: load a model first');
  // Made anew each time, so it has what was enriched since.
  return openSearch(buildAttributeIndex(state.model, state.uxml, state.enrichment, state.searchIndex || undefined, partsOfFiles(state)), ({ action, refs, what }) => {
    if (action === 'copy') return copy(refs[0].id, say);
    if (action !== 'hide') { api.recordUndo(); api.applyPreviewSelection(refs, refs[0]); }
    if (COMMANDS[action]) show(COMMANDS[action][0], refs, state, api);
    if (action !== 'hide') { api.runPreviewCommand('fit-selection'); closeSearch(); }
    return say(`${COMMANDS[action]?.[1] || 'Selected'} ${what}`);
  });
}

function show(command, refs, state, api) {
  if (command === 'hide') api.recordUndo();
  state.visibility = createNextVisibilityState(state.visibility, command, refs, state.model);
  api.syncPreviewTools(); api.renderSidePanels();
}

function copy(id, say) {
  Promise.resolve(navigator.clipboard?.writeText(id) ?? Promise.reject(new Error('clipboard unavailable'))).then(() => say(`Copied ID: ${id}`), () => say(`Copy blocked by the browser. ID: ${id}`));
}
