import { csvText } from '../export/CsvText.js';
import { lineRows, partRows, supportRows } from '../export/StageLists.js';
import { stageParts } from '../export/StageParts.js';
import { stageRefBox } from '../render/StagePreviewExtents.js';
import { metresPerUnit } from '../render/StageUnits.js';
import { createHiddenTest, refFromKey } from '../render/StagePreviewVisibilityTools.js';

/**
 * Functionality: the Parts, Supports and Lines buttons: each saves a list of the model as a CSV file.
 * Parameters: the action of the button, the tab's state and its api.
 * Outputs: a download and a line that says how much of the model is in it. Hidden and see-through parts are left out.
 * Fallback: without a model, or with nothing to list, it says so and saves nothing.
 */

const LISTS = {
  'list-parts': { name: 'parts', one: 'part', many: 'parts', make: partRows },
  'list-supports': { name: 'supports', one: 'support', many: 'supports', make: supportRows },
  'list-lines': { name: 'lines', one: 'line', many: 'lines', make: lineRows },
};

export function runListAction(action, state, api) {
  const list = Object.hasOwn(LISTS, action) && LISTS[action], say = (text) => { state.statusText = text; api.updateStatus(); return true; };
  if (!list) return false;
  if (!state.model) return say('Lists: load a model first');
  const { visibility, model, uxml } = state, known = Boolean(metresPerUnit(model.source?.units)), all = stageParts(model, uxml, state.enrichment, (key) => stageRefBox(state.previewRenderer, model, refFromKey(key))), hidden = createHiddenTest({ ...visibility, seeThrough: false }, model);
  const shown = all.filter((part) => !hidden(refFromKey(part.key))), { columns, rows } = list.make(shown, known), some = shown.length < all.length;
  if (!rows.length) return say(some ? `Lists: no ${list.many} are shown` : `Lists: this model has no ${list.many}`);
  const name = `${(state.sourceFileName || 'model').replace(/\.[^.]+$/, '')}-${list.name}.csv`;
  api.downloadBlob(name, csvText(columns, rows), 'text/csv;charset=utf-8');
  return say(`Saved ${name}: ${rows.length} ${rows.length === 1 ? list.one : list.many}${some ? `. Only what is shown is counted: ${shown.length} of ${all.length} items` : ''}`);
}
