import { RvmTagXmlStore } from '../../rvm/RvmTagXmlStore.js';
import { stageClipBox } from '../render/StagePreviewClipTools.js';
import { stageItemAt, stageRefBox } from '../render/StagePreviewExtents.js';
import { stageRefKey } from '../render/StagePreviewVisibilityTools.js';
import { mergeNavisRows } from '../review/NavisMerge.js';
import { readNavisReview } from '../review/NavisReader.js';
import { navisSchemaDifferences } from '../review/NavisSchema.js';
import { writeNavisReview } from '../review/NavisWriter.js';
import { fileStem } from '../uxml/UxmlPackage.js';
import { labelsForKeys, reviewPartNames } from '../review/ReviewPartNames.js';

/**
 * Functionality: Import and Export Navisworks XML. Both files are checked against the Navisworks schema.
 * Parameters: the tab's state and its api; for the import the text and name of the file.
 * Outputs: a download, or { items, text } with the new list and what to say. Differences from the schema go to Diagnostics.
 * Fallback: a file that is no XML, or holds no viewpoints, throws for the caller to report. A file that only differs from the
 * schema is still read.
 */

const MOST_LINES = 25; // More of the same would only hide the other diagnostics.

export function exportNavisXml(state, api) {
  const { previewRenderer: preview, model, reviewItems: items } = state;
  const xml = writeNavisReview([...items].sort((a, b) => a.no - b.no), { fileName: state.sourceFileName, units: model.source?.units, modelBox: preview.currentBbox, clipBoxOf: (view) => stageClipBox(preview, view.clip), partBoxOf: (ref) => stageRefBox(preview, model, ref) });
  const checked = schemaText(parseXml(xml), 'the export', state), extras = items.filter(({ view }) => view && (view.hiddenKeys.length || view.isolateKeys.length || view.colorBy !== 'default' || view.explode.factor)).length;
  api.downloadBlob(`${fileStem(state.sourceFileName || 'model')}-navisworks.xml`, xml, 'application/xml');
  state.statusText = `Exported ${count(items.length, 'viewpoint')} for Navisworks, ${checked}${extras ? `. Hidden parts, colours and explode of ${extras} are only in the review file` : ''}`;
  api.updateStatus();
}

export function importNavisXml(text, fileName, state) {
  const { previewRenderer: preview, model } = state, doc = parseXml(text), old = doc.documentElement.localName === 'ReviewTags', { keyOf } = reviewPartNames(model);
  const checked = old ? '' : `, ${schemaText(doc, fileName, state)}`, { rows, notes } = old ? readOldTags(text) : readNavisReview(doc, model.source?.units);
  if (!rows.length) throw new Error('it holds no viewpoints');
  const partOf = ({ ref, anchor, bounds }) => {
    const known = ref && labelsForKeys(model, [stageRefKey(ref)]), found = known && Object.keys(known).length ? ref : stageItemAt(preview, model, [anchor.x, anchor.y, anchor.z], bounds);
    const names = found ? labelsForKeys(model, [stageRefKey(found)]) : {}, [refName = ''] = Object.values(names);
    return { ref: refName && keyOf(refName) ? found : null, refName, names };
  };
  const { items, added, updated } = mergeNavisRows(state.reviewItems, rows, partOf), box = preview.currentBbox;
  const outside = rows.filter(({ anchor }) => anchor && box && ['x', 'y', 'z'].some((axis, i) => anchor[axis] < box[i] - (box[i + 3] - box[i]) / 10 || anchor[axis] > box[i + 3] + (box[i + 3] - box[i]) / 10)).length;
  const left = [outside && `${count(outside, 'tag')} beside this model: is it the right file?`, notes.unplaced && `${count(notes.unplaced, 'tag')} without a 3D point placed on the line of sight`, notes.drawings && `${count(notes.drawings, 'drawing')} not shown`,
    notes.clips && `clipping of ${count(notes.clips, 'view')} not taken over`, notes.tilted && `${count(notes.tilted, 'tilted view')} set upright`, notes.animations && `${count(notes.animations, 'animation')} left out`].filter(Boolean);
  return { items, text: [`${fileName}: ${added} added, ${updated} updated${checked}`, ...left].join('. ') };
}

function schemaText(doc, name, state) {
  const found = navisSchemaDifferences(doc);
  state.workerDiagnostics.push(...found.slice(0, MOST_LINES).map((line) => ({ severity: 'warning', code: 'NAVIS_XML_SCHEMA', message: `${name}: ${line}` })));
  return found.length ? `${count(found.length, 'difference')} from the Navisworks schema (see Diagnostics)` : 'follows the Navisworks schema';
}

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('it is not readable XML');
  return doc;
}

// The tag file of the RVM viewer that is no longer there: <ReviewTags>.
function readOldTags(text) {
  const place = (value) => (value && [value.x, value.y, value.z].every(Number.isFinite) ? value : null), notes = { unplaced: 0 };
  const rows = new RvmTagXmlStore(null, '').importFromXml(text).map((tag) => {
    const anchor = place(tag.worldPosition) || { x: 0, y: 0, z: 0 }, [type, ...id] = tag.canonicalObjectId.split(':');
    if (!place(tag.worldPosition)) notes.unplaced += 1;
    return { guid: tag.id, kind: 'tag', text: tag.text || 'Tag', severity: tag.severity, comments: [], view: null, anchor, labelPoint: anchor, bounds: null, ref: id.length ? { type, id: id.join(':') } : null };
  });
  return { rows, notes };
}
function count(number, what) { return `${number} ${what}${number === 1 ? '' : 's'}`; }
