import { matchesText } from '../render/StagePreviewObjectSearch.js';
import { isBlank, knownName, valueOf } from './AttributeIndex.js';

/**
 * Functionality: finds the items whose attributes meet conditions, such as Size DN at least 100.
 * Parameters: the index of AttributeIndex.js and a search { text, type, any, conditions: [{ name, test, value }] }. any: one
 * condition is enough. A condition without a name looks in every attribute.
 * Outputs: { items, notes }. An item has hits, the attributes that met the conditions. notes says which names are not in the model.
 * Fallback: a condition that is not complete yet is left out. Numbers are compared as numbers, 20 is the same as 20mm.
 */

export const TESTS = Object.freeze({ is: 'is', not: 'is not', has: 'contains', hasnot: 'does not contain', min: 'at least', max: 'at most', filled: 'is filled in', blank: 'is empty' });
const WITHOUT_VALUE = ['filled', 'blank'], NEGATED = { not: 'is', hasnot: 'has' };
const NUMBER = /^([+-]?\d+(?:\.\d+)?)\s*([a-z°"%][^\s\d]*)?$/i;

export function needsValue(test) { return !WITHOUT_VALUE.includes(test); }
export function isComplete({ name, test, value }) { return needsValue(test) ? Boolean(value.trim()) : Boolean(name.trim()); }

export function searchAttributes(index, { text = '', type = 'all', any = false, conditions = [] }) {
  const used = conditions.filter(isComplete).map((condition) => ({ ...condition, value: condition.value.trim(), known: condition.name.trim() ? knownName(index, condition.name) : '' })), items = [];
  for (const item of index.items) {
    if (!matchesText(item, text, type)) continue;
    const results = used.map((condition) => meets(item, condition));
    if (used.length && !(any ? results.some(Boolean) : results.every(Boolean))) continue;
    items.push({ ...item, hits: [...new Set(results.filter(Boolean).flat())] });
  }
  return { items, notes: used.filter(({ known }) => known === null).map(({ name }) => `No item has an attribute ${name.trim()}.`), used: used.length };
}

export function describeSearch({ text = '', any = false, conditions = [] }) {
  const parts = conditions.filter(isComplete).map(({ name, test, value }) => [name.trim() || 'Any attribute', TESTS[test], needsValue(test) ? value.trim() : ''].filter(Boolean).join(' '));
  return [text.trim() && `"${text.trim()}"`, parts.join(any ? ' or ' : ' and ')].filter(Boolean).join(', ');
}

// The hits of an item, as [name, value] in one text, or null.
function meets(item, { known, test, value }) {
  if (known === null) return null;
  const names = known ? [known] : [...item.values.keys(), ...Object.keys(item.attributes)];
  if (test === 'blank') return isBlank(valueOf(item, known)) ? [] : null;
  const filled = names.map((name) => [name, valueOf(item, name)]).filter(([, own]) => !isBlank(own));
  if (test === 'filled') return shown(filled);
  if (!NEGATED[test]) return shown(filled.filter(([, own]) => holds(own, test, value)));
  // Not: the item has the attribute, with something else in it.
  return filled.length && !filled.some(([, own]) => holds(own, NEGATED[test], value)) ? (known ? shown(filled) : []) : null;
}
function shown(pairs) { return pairs.length ? pairs.slice(0, 3).map(([name, value]) => `${name}: ${value}`) : null; }

function holds(own, test, value) {
  const [a, b] = [own.toLowerCase(), value.replace(/\s+/g, ' ').toLowerCase()];
  if (test === 'has') return a.includes(b);
  const [x, y] = [a, b].map((one) => NUMBER.exec(one)), sameUnit = x && y && (!x[2] || !y[2] || x[2] === y[2]);
  if (test === 'is') return a === b || Boolean(sameUnit && Number(x[1]) === Number(y[1]));
  return Boolean(sameUnit) && (test === 'min' ? Number(x[1]) >= Number(y[1]) : Number(x[1]) <= Number(y[1]));
}
