import { buildJsonSearchIndex } from '../render/StagePreviewObjectSearch.js';
import { enrichmentStatus } from '../render/StageEnrichmentLookup.js';
import { refFromKey, stageRefKey } from '../render/StagePreviewVisibilityTools.js';
import { ENRICHMENT_STATUS, partRows, supportRows } from '../export/StageLists.js';
import { stageParts } from '../export/StageParts.js';
import { fileOfId } from '../files/CombinedModel.js';

/**
 * Functionality: everything a part can be searched by: the values of the lists (type, size, line, class), those of the
 * enrichment, and every attribute of the source.
 * Parameters: StageModel, its UXML document or null, the enrichment settings, the entries of Find, and the parts if several files are open.
 * Outputs: { items, names }. An item is an entry of Find with values, a Map of the first two kinds, and attributes, those of the
 * source. names lists the attributes that are filled in somewhere, the values of the lists first.
 * Fallback: points and other compound attributes are left out. An item that is no part, such as a branch, has only its source
 * attributes.
 */

const ENRICHED = [['Design temperature C', 'designTemperatureC'], ['Design pressure MPa', 'designPressureMpa'], ['Operating temperature C', 'operatingTemperatureC'], ['Fluid', 'fluidService'], ['Fluid phase', 'fluidPhase'], ['Insulation mm', 'insulationThicknessMm'], ['Corrosion allowance mm', 'corrosionAllowanceMm']];
const PLACE = /^(Centre )?[ENU]( mm)?$/;

export function buildAttributeIndex(model, uxml, enrichment, entries = buildJsonSearchIndex(model), parts = stageParts(model, uxml, enrichment)) {
  const values = new Map(), nodes = new Map((model?.hierarchy?.nodes || []).map((node) => [`node:${node.id}`, node])), components = new Map((model?.components || []).map((component) => [`component:${component.id}`, component]));
  const isSupport = (part) => part.type === 'Support';
  addTable(values, parts.filter((part) => !isSupport(part)), partRows(parts, true)); addTable(values, parts.filter(isSupport), supportRows(parts, true));
  for (const part of parts) {
    const own = values.get(part.key), { enriched } = part;
    own.set('Type', part.type);
    if (part.file) own.set('File', part.file);
    if (isSupport(part)) own.set('Size DN', own.get('Pipe size DN')).delete('Pipe size DN');
    for (const [name, key] of ENRICHED) own.set(name, enriched[key]);
    if (Object.keys(enriched).length) own.set('Line list check', ENRICHMENT_STATUS[enrichmentStatus(enriched)]);
  }
  const others = (entry) => { const file = fileOfId(model, entry.id); return new Map([['Name', entry.label], ...(file ? [['File', file.name]] : [])]); };
  const items = entries.map((entry) => { const key = stageRefKey(entry.ref); return { ...entry, kind: values.get(key)?.get('Type') || nodes.get(key)?.kind || entry.kind, values: values.get(key) || others(entry), attributes: (nodes.get(key) || components.get(key))?.attributes || {} }; });
  // Straight pipes that are drawn in their branch have no entry of their own.
  for (const part of parts) if (part.key.startsWith('primitive:')) items.push({ kind: part.type, id: refFromKey(part.key).id, label: part.name, searchText: part.name.toLowerCase(), ref: refFromKey(part.key), values: values.get(part.key), attributes: {} });
  return { items, names: namesOf(items) };
}

export function valueOf(item, name) {
  const value = item.values.has(name) ? item.values.get(name) : Object.hasOwn(item.attributes, name) ? item.attributes[name] : null;
  return value === null || value === undefined || typeof value === 'object' ? '' : String(value).replace(/\s+/g, ' ').trim();
}

// What the source writes where there is no value.
export function isBlank(value) { return /^(-+|unset|nulref|=0\/0)?$/i.test(value); }

// The name as it is in the model. Capitals do not matter, but TYPE and Type may both be there.
export function knownName(index, name) {
  const wanted = name.trim(), names = index.names;
  return names.find((one) => one === wanted) ?? names.find((one) => one.toLowerCase() === wanted.toLowerCase()) ?? null;
}

// The values an attribute has, the most frequent first: [value, how often].
export function valuesOfAttribute(index, name, most = 200) {
  const counts = new Map();
  for (const item of index.items) { const value = valueOf(item, name); if (!isBlank(value)) counts.set(value, (counts.get(value) || 0) + 1); }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'en', { numeric: true })).slice(0, most);
}

function addTable(values, parts, { columns, rows }) {
  parts.forEach((part, i) => values.set(part.key, new Map(columns.map((column, at) => [column, rows[i][at]]).filter(([column]) => !PLACE.test(column)))));
}

function namesOf(items) {
  const own = new Set(), source = new Set();
  for (const item of items) {
    for (const name of item.values.keys()) if (!own.has(name) && !isBlank(valueOf(item, name))) own.add(name);
    for (const name of Object.keys(item.attributes)) if (!source.has(name) && !isBlank(valueOf(item, name))) source.add(name);
  }
  return [...own, ...[...source].filter((name) => !own.has(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))];
}
