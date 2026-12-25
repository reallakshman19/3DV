import { keep, readKept } from '../files/FormerName.js';
import { TESTS } from './AttributeSearch.js';

/**
 * Functionality: keeps searches under a name in this browser, for every model that is opened here.
 * Parameters: a name and a search as in AttributeSearch.js.
 * Outputs: the list of saved searches, by name.
 * Fallback: what cannot be read is left out. Saving gives false when the browser keeps no data.
 */

const KEY = 'savedSearches';

export function savedSearches() {
  let stored; try { stored = JSON.parse(readKept(KEY) || '[]'); } catch { return []; }
  return (Array.isArray(stored) ? stored : []).filter((one) => one && words(one.name)).map(readSearch).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }));
}

export function saveSearch(name, search) { return store([...savedSearches().filter((one) => one.name !== name), readSearch({ ...search, name })]); }
export function deleteSearch(name) { return store(savedSearches().filter((one) => one.name !== name)); }

function store(list) { try { keep(KEY, JSON.stringify(list)); return true; } catch { return false; } }
function readSearch({ name, text, type, any, conditions }) {
  return { name: words(name), text: words(text), type: words(type) || 'all', any: any === true, conditions: (Array.isArray(conditions) ? conditions : []).filter((one) => one && Object.hasOwn(TESTS, one.test)).map((one) => ({ name: words(one.name), test: one.test, value: words(one.value) })) };
}
function words(value) { return typeof value === 'string' ? value : ''; }
