import { addToModel, boxOfFile, fileOfId, gapBetween, removeFromModel } from '../files/CombinedModel.js';
import { metresPerUnit } from '../render/StageUnits.js';
import { fitReviewToModel } from '../review/ReviewFile.js';
import { treeRowsOf } from './JsonViewerTreeRows.js';
import { createJsonViewerHistory } from './JsonViewerUndoHistory.js';

/**
 * Functionality: shows several models at once: adds files to the model that is open, and closes them again.
 * Parameters: files as [{ file, attributeText }], the tab's state and its api: api.readModel(file, attributeText) gives the result of
 * the worker, api.showModel(fit) draws state.model again.
 * Outputs: a changed state.model and state.added, and a line that says how much came in and where it lies.
 * Fallback: a file that cannot be read is named and changes nothing. Undo starts anew, because its steps are of another set of files.
 */

export function addModelFiles(files, state, api) {
  state.adding = Promise.resolve(state.adding).then(() => addInTurn(files, state, api)); // One after the other, also when more are chosen meanwhile.
  return state.adding;
}

async function addInTurn(files, state, api) {
  const opened = state.reviewKept, said = [];
  for (const { file, attributeText } of files) {
    say(`Adding ${file.name}`, state, api);
    let result; try { result = await api.readModel(file, attributeText); } catch (error) { result = { error }; }
    if (state.reviewKept !== opened || !state.model) return; // Another file was opened instead meanwhile.
    said.push(result?.ok ? takeIn(result, file.name, state) : `${file.name} was not added: ${result?.error?.message || 'it could not be read'}`);
    if (result?.ok) api.showModel(true);
  }
  say(said.join('. '), state, api);
}

export function closeModelFile(key, state, api) {
  const file = fileOfId(state.model, key);
  if (!file?.prefix) return say('The first file stays, because the others are placed in its unit. Open another file to replace it', state, api);
  const others = (keys) => new Set([...keys].filter((one) => fileOfId(state.model, one.slice(one.indexOf(':') + 1)) !== file)), { hiddenKeys, isolateKeys, seeThrough } = state.visibility, isolated = others(isolateKeys);
  state.selectedRefs = state.selectedRefs.filter((ref) => fileOfId(state.model, ref.id) !== file); state.selectedRef = state.selectedRefs[0] || null; state.selectedKeys = others(state.selectedKeys);
  state.visibility = { hiddenKeys: others(hiddenKeys), isolateKeys: isolated, seeThrough: seeThrough && isolated.size > 0 };
  state.added = state.added.filter((one) => one.key !== file.key);
  useModel(removeFromModel(state.model, file.key), state);
  api.showModel(false);
  return say(`Closed ${file.name}`, state, api);
}

function takeIn(result, name, state) {
  const model = addToModel(state.model, result.stageModel, name, state.sourceFileName), file = model.files.at(-1);
  state.added = [...state.added, { key: file.key, uxml: result.uxml || null, uxmlKind: /\.uxml$/i.test(name) ? 'uxml' : /\.rvm$/i.test(name) ? 'rvm' : 'staged-json', uxmlNotes: result.uxmlNotes || [], uxmlRepair: null }];
  useModel(model, state);
  // It comes in folded, so that the rows of the others stay in view.
  const { rows, at } = treeRowsOf(model), top = at.get(`node:${file.key}`);
  for (const row of rows.slice(top, rows[top].end)) if (row.hasBelow) state.treeFolded?.add(row.key);
  // A review can be about parts of a file that was open as well. In another export of it they can have other ids.
  const fitted = fitReviewToModel(state.reviewItems, model.source?.units, model).items;
  if (fitted.some((item, i) => item !== state.reviewItems[i])) state.reviewItems = fitted;
  const shapes = file.primitives[1] - file.primitives[0];
  return `Added ${name}: ${shapes} ${shapes === 1 ? 'shape' : 'shapes'}${placeText(model, file)}`;
}

function useModel(model, state) { Object.assign(state, { model, history: createJsonViewerHistory(), enrichedRecords: null, tagDraft: null }); }

// Models of one plant lie next to each other. One far off is easily missed, or was drawn from another origin.
function placeText(model, file) {
  const metres = metresPerUnit(model.source?.units), box = boxOfFile(model, file), others = model.files.filter((one) => one !== file).map((one) => boxOfFile(model, one)).filter(Boolean);
  if (!metres || !metresPerUnit(file.source.units)) return '. A unit is not stated, so the sizes may not agree';
  if (!box || !others.length) return '';
  const gap = Math.min(...others.map((other) => gapBetween(box, other))) * metres, size = Math.max(...others.map((other) => Math.hypot(other[3] - other[0], other[4] - other[1], other[5] - other[2]))) * metres;
  return gap > size ? `, ${gap >= 1000 ? `${(gap / 1000).toFixed(1)} km` : `${Math.round(gap)} m`} away from the others: was it drawn from the same origin?` : '';
}

function say(text, state, api) { state.statusText = text; api.updateStatus(); }
