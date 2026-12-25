import { stageParts } from '../export/StageParts.js';
import { sizesFromUxml } from '../render/StageColorByValue.js';
import { refFromKey, stageRefKey } from '../render/StagePreviewVisibilityTools.js';
import { fileStem } from '../uxml/UxmlPackage.js';
import { fileOfId, modelOfFile } from './CombinedModel.js';

/**
 * Functionality: what belongs to each file that is open: its UXML document, its parts and its pipe sizes.
 * Parameters: the tab's state. The UXML of the first file is in state itself, that of the others in state.added.
 * Outputs: parts and sizes of all files; the UXML documents; and the file that a button is about, as a state of that file alone.
 * Fallback: with one file, that file and the model as it is.
 */

function openFiles(state) {
  const { model } = state;
  return model.files ? model.files.map((file) => ({ ...file, view: modelOfFile(model, file), uxml: holderOf(state, file).uxml })) : [{ name: '', prefix: '', scale: 1, view: model, uxml: state.uxml }];
}
// Where the UXML of a file is kept.
function holderOf(state, file) { return (file.prefix && state.added.find((one) => one.key === file.key)) || state; }

// The parts of all files. A part has the name of its file when there are several.
export function partsOfFiles(state, boxOf = () => null) {
  return openFiles(state).flatMap(({ name, prefix, scale, view, uxml }) => {
    const outside = (key) => { const { type, id } = refFromKey(key); return `${type}:${prefix}${id}`; };
    const parts = stageParts(view, uxml, state.enrichment, (key) => boxOf(outside(key))?.map((value) => value / scale) || null);
    for (const part of parts) { part.key = outside(part.key); if (name) part.file = name; }
    return parts;
  });
}

export function sizesOfFiles(state) {
  return new Map(state.model ? openFiles(state).flatMap(({ prefix, view, uxml }) => [...sizesFromUxml(uxml, view)].map(([id, size]) => [prefix + id, size])) : []);
}

export function uxmlDocuments(state) { return [state.uxml, ...state.added.map((file) => file.uxml)].filter(Boolean); }

/**
 * The file that a button for a single file is about: that of the selected item, else the first one, or the first with a UXML if the
 * button needs that. It reads like the tab's state with only this file open, so the buttons need not know of the others. Changes
 * of its UXML and of the status line go to where they are kept.
 */
export function fileInHand(state, needsUxml = false) {
  const { model } = state;
  if (!model?.files) return state;
  const file = fileOfId(model, state.selectedRef?.id) || model.files.find((one) => !needsUxml || holderOf(state, one).uxml) || model.files[0], holder = holderOf(state, file), view = modelOfFile(model, file);
  const bare = ({ type, id }) => (id === file.key ? { type: 'root', id: model.hierarchy.rootId } : { type, id: id.slice(file.prefix.length) });
  const refs = state.selectedRefs.filter((ref) => fileOfId(model, ref.id) === file).map(bare), own = { sourceFileName: file.name, selectedRefs: refs, selectedRef: refs[0] || null, selectedKeys: new Set(refs.map(stageRefKey)), leftOut: state.selectedRefs.length - refs.length };
  Object.defineProperty(own, 'model', { get: () => (state.model === model ? view : null) });
  for (const [name, at] of [['uxml', holder], ['uxmlKind', holder], ['uxmlNotes', holder], ['uxmlRepair', holder], ['statusText', state]]) Object.defineProperty(own, name, { get: () => at[name], set: (value) => { at[name] = value; } });
  return own;
}

// The start of the name of a file that is saved from all that is open.
export function filesStem(state) { return `${fileStem(state.sourceFileName || 'model')}${state.added.length ? `-and-${state.added.length}-more` : ''}`; }
