/**
 * Functionality: shared lookups for enrichment data: which branch and line an item belongs to,
 * how complete its enriched record is, and saving/restoring those records for undo.
 * Parameters: StageModel nodes, tree refs and the viewer's name-splitting settings.
 * Outputs: branch names, line keys, a status word and record lists.
 * Fallback: items without a branch, line or record give an empty string or 'none'.
 */

import { deriveLineKeyFromBranchName } from '../../converters/xml-cii2019-core/regex-line-key.js';

const MAX_PARENT_HOPS = 64;

// Walks up to the owning BRANCH; falls back to the OWNER attribute, then to the node's own name
// (RVM-style nodes are often the branch themselves).
export function branchNameForNode(node, nodesById) {
  let cursor = node;
  for (let hops = 0; cursor && hops < MAX_PARENT_HOPS; hops += 1) {
    if (String(cursor.kind || '').toUpperCase() === 'BRANCH') return String(cursor.name || '');
    cursor = nodesById.get(cursor.parentId);
  }
  return String(node?.attributes?.OWNER || node?.attributes?.OWNER_NAME || node?.name || node?.path || '');
}

// The branch of a selected item. The root stands for the whole model, so it gives the first branch.
export function branchNameForRef(model, ref) {
  const nodes = model?.hierarchy?.nodes || [];
  const nodesById = new Map(nodes.map((node) => [node.id, node]));
  const owner = ref?.type === 'component' ? model?.components : ref?.type === 'primitive' ? model?.primitives : null;
  const node = nodesById.get(owner ? owner.find((item) => item.id === ref.id)?.nodeId : ref?.id)
    || nodes.find((item) => String(item.kind || '').toUpperCase() === 'BRANCH');
  return node ? branchNameForNode(node, nodesById) : '';
}

export function lineKeySettings(enrichment) {
  return { tokenDelimiter: enrichment?.delimiter || '-', lineKeyTokenPositions: String(enrichment?.lineKeyPosition || 4) };
}

export function lineKeyForBranch(branchName, enrichment) {
  return deriveLineKeyFromBranchName(branchName, { linelist: lineKeySettings(enrichment) });
}

export function enrichmentStatus(enriched) {
  if (!enriched) return 'none';
  const status = String(enriched.status || enriched.enrichmentConfidence || '').toLowerCase();
  const isSupport = String(enriched.componentType || '').toUpperCase() === 'SUPPORT';
  if (hasBlockedDiagnostic(enriched) || enriched.conflicts?.length) return 'conflict';
  if (status === 'missing' || (!enriched.lineNo && !isSupport)) return 'missing';
  return ['partial', 'review'].includes(status) || enriched.needsReview ? 'partial' : 'full';
}

export function hasBlockedDiagnostic(enriched) {
  return Array.isArray(enriched?.diagnostics) && enriched.diagnostics.some((item) => String(item?.severity || '').toUpperCase() === 'BLOCKED');
}

export function captureEnrichedRecords(model, lastRun = null) {
  const recordsOf = (items) => (items || []).map((item) => item.enrichedAttributes);
  return { model, lastRun, nodes: recordsOf(model?.hierarchy?.nodes), components: recordsOf(model?.components) };
}

export function restoreEnrichedRecords(records) {
  const write = (items, saved) => (items || []).forEach((item, index) => {
    if (saved[index]) item.enrichedAttributes = saved[index]; else delete item.enrichedAttributes;
  });
  write(records.model?.hierarchy?.nodes, records.nodes);
  write(records.model?.components, records.components);
}
