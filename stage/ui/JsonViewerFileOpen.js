import { ATTRIBUTE_FILE_NAME } from '../parser/RvmAttributeText.js';
import { REVIEW_FILE_NAME } from '../review/ReviewFile.js';

/**
 * Functionality: opens the files a user chose or dropped together.
 * Parameters: a FileList, the viewer state and the tab's api.
 * Outputs: an RVM goes with its attribute text (.att or .txt). An attribute text alone is added to the RVM that is open, and a
 * review file (.review.json) or Navisworks viewpoints (.xml) to the model that is open or chosen with it.
 * Fallback: any other file is opened as UXML or staged JSON, which says what it is not.
 */

export function openModelFiles(files, state, api) {
  const list = Array.from(files || []), rvm = list.find((file) => /\.rvm$/i.test(file.name)), text = list.find((file) => ATTRIBUTE_FILE_NAME.test(file.name)), review = list.find((file) => REVIEW_FILE_NAME.test(file.name) || /\.xml$/i.test(file.name));
  if (review && list.length > 1) return Promise.resolve(openModelFiles(list.filter((file) => file !== review), state, api)).then(() => api.importReview(review));
  if (review) return api.importReview(review);
  if (rvm) return api.loadRvmFile(rvm, text);
  if (text && state.rvmFile) return api.loadRvmFile(state.rvmFile, text);
  if (text) { state.statusText = `${text.name} is an attribute text: open its RVM first, or choose both files together`; return api.updateStatus(); }
  return list.length ? api.loadStageFile(list[0]) : undefined;
}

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

// The status line after opening a file.
export function loadedText(result, handoff) {
  const report = result.readerReport, skipped = Object.values(report?.skippedRecords || {}).reduce((sum, n) => sum + n, 0), stopped = report?.errors?.length;
  const parts = [stopped ? `RVM read only in part: ${report.errors[0].message || report.errors[0].code}` : handoff?.statusText || 'Worker accepted Stage JSON'];
  if (result.attributeJoin) parts.push(attributeJoinText(result.attributeJoin));
  if (skipped) parts.push(`${skipped} records of unknown type stepped over.`);
  parts.push(result.uxml ? `UXML: ${result.uxml.segments.length} segments, ${result.uxml.supports.length} supports.` : 'No UXML: see Diagnostics.');
  return parts.join(' ');
}
