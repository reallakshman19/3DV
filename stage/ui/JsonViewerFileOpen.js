import { ATTRIBUTE_FILE_NAME } from '../parser/RvmAttributeText.js';
import { REVIEW_FILE_NAME } from '../review/ReviewFile.js';
import { READ_ANYWAY } from '../uxml/UxmlPackage.js';
import { showToast } from '../../core/toast.js';
import { addModelFiles } from './JsonViewerModelFiles.js';

const RVM_NAME = /\.rvm$/i;

/**
 * Functionality: opens the files a user chose or dropped together.
 * Parameters: a FileList, the viewer state, the tab's api, and whether to add to the models that are open instead of replacing them.
 * Outputs: the first model is opened and the others are added to it. An RVM goes with its attribute text (.att or .txt), found by its
 * name if there are several. An attribute text alone is added to the RVM that is open, and a review file (.review.json) or
 * Navisworks viewpoints (.xml) to the model that is open or chosen with it.
 * Fallback: any other file is opened as UXML or staged JSON, which says what it is not.
 */

export async function openModelFiles(files, state, api, add = false) {
  const list = Array.from(files || []), review = list.find((file) => REVIEW_FILE_NAME.test(file.name) || /\.xml$/i.test(file.name));
  const texts = list.filter((file) => ATTRIBUTE_FILE_NAME.test(file.name)), models = list.filter((file) => file !== review && !texts.includes(file)), rvms = models.filter((file) => RVM_NAME.test(file.name)), [text] = texts;
  if (!models.length && text) { await addText(text, state, api); if (!review) return undefined; }
  const chosen = models.map((file) => ({ file, attributeText: !RVM_NAME.test(file.name) ? null : rvms.length === 1 ? text : texts.find((one) => stem(one) === stem(file)) })), used = chosen.map((one) => one.attributeText);
  if (chosen.length && (!add || !state.model)) { const { file, attributeText } = chosen.shift(); await (RVM_NAME.test(file.name) ? api.loadRvmFile(file, attributeText) : api.loadStageFile(file)); }
  if (chosen.length && state.model) await addModelFiles(chosen, state, api);
  const spare = models.length ? texts.filter((one) => !used.includes(one)) : [];
  if (spare.length) { state.statusText += `. Not used: ${spare.map((one) => one.name).join(', ')}, because no RVM chosen with it has that name`; api.updateStatus(); }
  return review && api.importReview(review);
}

function addText(text, state, api) {
  if (state.rvmFile && !state.added.length) return api.loadRvmFile(state.rvmFile, text);
  state.statusText = `${text.name} is an attribute text: ${state.added.length ? 'choose it together with its RVM' : 'open its RVM first, or choose both files together'}`;
  return api.updateStatus();
}

function stem({ name }) { return name.replace(/\.[^.]+$/, '').toLowerCase(); }

// E3D writes the text as UTF-8, older PDMS exports in the code page of the PC.
export async function readAttributeText(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function attributeJoinText(join) {
  if (!join) return '';
  if (join.problem) return `Attribute text not used: ${join.problem}`;
  return join.matched ? `Attributes on ${join.matched} of ${join.nodes} items.` : 'The attribute text names none of the items in this RVM.';
}

// Puts the notes on the package with those on the UXML in it. A file that could be read only with assumptions says so on the screen.
export function withNotes(result, notes, fileName) {
  if (!result?.ok) return result;
  const uxmlNotes = [...notes, ...(result.uxmlNotes || [])], anyway = readAnyway(uxmlNotes);
  if (anyway) showToast(`${fileName} was opened with warnings. ${anyway}`, 'warn', 15000);
  return { ...result, uxmlNotes };
}
function readAnyway(notes) {
  const [first, ...more] = notes.filter((note) => note.code === READ_ANYWAY).map((note) => note.message);
  return first ? `${first}.${more.length ? ` ${more.length} more in Diagnostics.` : ''}` : '';
}

// The status line after opening a file.
export function loadedText(result, handoff) {
  const report = result.readerReport, skipped = Object.values(report?.skippedRecords || {}).reduce((sum, n) => sum + n, 0), stopped = report?.errors?.length;
  const parts = [stopped ? `RVM read only in part: ${report.errors[0].message || report.errors[0].code}` : handoff?.statusText || 'Worker accepted Stage JSON'];
  const anyway = readAnyway(result.uxmlNotes || []); if (anyway) parts.unshift(`Opened with warnings: ${anyway}`);
  if (result.attributeJoin) parts.push(attributeJoinText(result.attributeJoin));
  if (skipped) parts.push(`${skipped} records of unknown type stepped over.`);
  parts.push(result.uxml ? `UXML: ${result.uxml.segments.length} segments, ${result.uxml.supports.length} supports.` : 'No UXML: see Diagnostics.');
  return parts.join(' ');
}
