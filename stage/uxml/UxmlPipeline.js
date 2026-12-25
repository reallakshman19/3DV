import { buildStageModelFromAttManagedHierarchy } from '../parser/AttManagedHierarchyToStageModel.js';
import { buildUxmlDocument, checkUxmlDocument } from './UxmlDocument.js';
import { parseUxml } from './UxmlFile.js';
import { buildRvmRouteSource } from './RvmRoute.js';
import { completeStagedTree } from './StagedRoute.js';
import { READ_ANYWAY } from './UxmlPackage.js';
import { steelNotes } from './StructuralUxml.js';
import { stagedTreeFromUxml } from './UxmlToStagedTree.js';

// Each function returns the StageModel to show, the UXML document behind it, and notes for the Diagnostics panel.
// A model without a pipe route is still shown. Its uxml is null and the note says why.
export function openStagedTree(tree, context) {
  const source = buildStageModelFromAttManagedHierarchy(completeStagedTree(tree), context);
  const made = attempt(() => buildUxmlDocument(source, context.fileName));
  if (!made.doc) return { stageModel: source, uxml: null, uxmlNotes: made.notes };
  return { stageModel: buildStageModelFromAttManagedHierarchy(stagedTreeFromUxml(made.doc), context), uxml: made.doc, uxmlNotes: leftOut(made.doc) };
}

export function openUxmlText(text, context) {
  const uxml = parseUxml(text), { notes } = checkUxmlDocument(uxml);
  return { stageModel: buildStageModelFromAttManagedHierarchy(stagedTreeFromUxml(uxml), context), uxml, uxmlKind: 'uxml', uxmlNotes: [...(uxml.assumed || []).map((message) => note(READ_ANYWAY, message)), ...notes.map((message) => note('UXML_CHECK', message)), ...steelNotes(uxml).map((message) => note('UXML_STEEL', message)), ...leftOut(uxml)] };
}

export function uxmlFromRvm(stageModel, fileName) {
  const made = attempt(() => {
    const route = buildRvmRouteSource(stageModel);
    return buildUxmlDocument(route.model, fileName, { notExported: route.notExported, joins: route.joins, arcToleranceMm: 4 * route.joins.toleranceMm });
  });
  const { statedPointsUsed, statedPartsCompared, statedPartsAgree } = made.doc?.header.joinedEnds || {};
  const apart = statedPointsUsed === false ? [note('ATTRIBUTE_POINTS_NOT_USED', `The points in the attribute text do not fit this RVM (${statedPartsAgree} of ${statedPartsCompared} parts agree), so supports have no point. Is it the text of another issue of the model?`)] : [];
  return { uxml: made.doc || null, uxmlNotes: made.doc ? [...apart, ...leftOut(made.doc)] : made.notes };
}

function attempt(build) {
  try { return build(); } catch (error) { return { notes: [note('UXML_NOT_MADE', error?.message || String(error))] }; }
}
function note(code, message) { return { severity: 'warning', code, message }; }

// One line per reason, with the number of items.
const LEFT_OUT = Object.freeze({ MISSING_OR_ZERO_ROUTE_PORTS: 'parts without two different end points', TEE_BRANCH_PORT_UNVERIFIED: 'tees whose branch end the source does not state', PART_TYPE_UNKNOWN_NOT_EXPORTED: 'parts of a type not known here, without two different end points', SUPPORT_HOST_UNRESOLVED: 'supports that touch no pipe in the UXML', NEAR_UNJOINED_ENDPOINTS: 'pairs of ends that are less than 7 mm apart but not the same point, left unjoined' });
const KEPT = Object.freeze({ PART_TYPE_UNKNOWN: 'parts of a type not known here, kept as rigid parts between their two ends', SUPPORT_KIND_WORDS_DIFFER: 'supports whose type field and description name different types. The field is used', BORE_NEIGHBOURS_DIFFER: 'parts without a bore, because their two neighbours state different ones' });
function leftOut(doc) {
  const counts = new Map(), checks = Object.entries(KEPT).map(([code, reason]) => [doc.diagnostics.filter((d) => d.code === code).length, reason]).filter(([count]) => count);
  for (const d of doc.diagnostics) if (LEFT_OUT[d.code]) counts.set(LEFT_OUT[d.code], (counts.get(LEFT_OUT[d.code]) || 0) + 1);
  for (const row of doc.lossContract) if (row.code === 'NOT_EXPORTED') { const reason = row.message.slice(row.message.indexOf(': ') + 2); counts.set(reason, (counts.get(reason) || 0) + (row.details?.count || 1)); }
  return [...[...counts].map(([reason, count]) => note('UXML_LEFT_OUT', `${count}: ${reason}`)), ...checks.map(([count, reason]) => note('UXML_CHECK', `${count}: ${reason}`))];
}
