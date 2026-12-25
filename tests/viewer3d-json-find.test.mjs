import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAttributeIndex, valuesOfAttribute } from '../stage/search/AttributeIndex.js';
import { describeSearch, searchAttributes } from '../stage/search/AttributeSearch.js';
import { deleteSearch, saveSearch, savedSearches } from '../stage/search/SavedSearches.js';

const part = (id, kind, attributes, more = {}) => ({ id, parentId: 'b', name: id.toUpperCase(), kind, attributes, ...more });
const model = { source: { units: 'mm' }, components: [], hierarchy: { rootId: 'r', nodes: [
  { id: 'b', name: '/A-1-6-L100-C1/B1', kind: 'BRANCH', attributes: { DESTEMP: '120' } },
  part('v1', 'VALV', { ABORE: '100mm', MTXX: 'ASTM A105', TYPE: 'VALV', LOCK: 'false', POS: { x: 1, y: 2, z: 3 } }), part('v2', 'VALV', { ABORE: '50mm', MTXX: 'ASTM A182', TYPE: 'VALV', LOCK: '---' }, { enrichedAttributes: { designTemperatureC: 200 } }),
  part('f1', 'FLAN', { ABORE: '100mm', MTXX: 'unset', TYPE: 'FLAN' }), part('s1', 'SUPPORT', { SUPPORT_KIND: 'REST', ABORE: '100mm' }) ] }, primitives: [{ id: 'p1', nodeId: 'b' }] };
const index = buildAttributeIndex(model, null, {}), find = (conditions, more = {}) => searchAttributes(index, { conditions: conditions.map(([name, test, value = '']) => ({ name, test, value })), ...more }), ids = (...conditions) => find(conditions).items.map((item) => item.id).join();

test('values of the lists, of the enrichment and of the source can be searched', () => {
  assert.equal(ids(['Type', 'is', 'valve']), 'v1,v2'); assert.equal(ids(['TYPE', 'is', 'valv']), 'v1,v2', 'the attribute of the source has its own name'); assert.equal(ids(['type', 'is', 'Pipe']), 'p1', 'a pipe that is drawn in its branch');
  assert.equal(ids(['Design temperature C', 'min', '150']), 'v2'); assert.equal(ids(['DESTEMP', 'filled']), 'b'); assert.equal(ids(['Type', 'is', 'Support'], ['Size DN', 'is', '100']), 's1');
  assert.equal(index.names.includes('POS'), false, 'a point is no text to search'); assert.deepEqual(valuesOfAttribute(index, 'ABORE'), [['100mm', 3], ['50mm', 1]]);
});

test('numbers are compared as numbers, with or without their unit', () => {
  assert.equal(ids(['ABORE', 'is', '100']), 'v1,f1,s1'); assert.equal(ids(['ABORE', 'is', '100.0 mm']), 'v1,f1,s1'); assert.equal(ids(['ABORE', 'is', '100kg']), ''); assert.equal(ids(['ABORE', 'is', '10']), '');
  assert.equal(ids(['ABORE', 'min', '60']), 'v1,f1,s1'); assert.equal(ids(['ABORE', 'max', '60']), 'v2'); assert.equal(ids(['MTXX', 'min', '1']), '', 'text is not at least anything');
});

test('not, empty and filled in: what stands for no value counts as empty', () => {
  assert.equal(ids(['MTXX', 'not', 'ASTM A105']), 'v2', 'an item without the attribute is not among them'); assert.equal(ids(['MTXX', 'hasnot', 'a18']), 'v1');
  assert.equal(ids(['MTXX', 'blank'], ['Type', 'is', 'Flange']), 'f1'); assert.equal(ids(['LOCK', 'filled']), 'v1');
});

test('any attribute, any condition, and conditions that are not complete', () => {
  const [hit] = find([['', 'has', 'a105']]).items; assert.deepEqual([hit.id, hit.hits], ['v1', ['Material: ASTM A105, MTXX: ASTM A105'.split(', ')].flat()]); assert.equal(find([['', 'hasnot', 'astm'], ['Type', 'filled']]).items.map((item) => item.id).join(), 'f1,s1,p1');
  assert.equal(find([['Type', 'is', 'Flange'], ['ABORE', 'is', '50']], { any: true }).items.map((item) => item.id).join(), 'v2,f1'); assert.equal(find([['Type', 'is', '']]).items.length, 6, 'left out until it has a value');
  const none = find([['NOT-THERE', 'has', 'x']]); assert.deepEqual([none.items.length, none.notes], [0, ['No item has an attribute NOT-THERE.']]); assert.equal(find([['Type', 'is', 'Valve']], { text: 'v2' }).items.length, 1);
  assert.equal(describeSearch({ text: 'v', any: true, conditions: [{ name: 'Type', test: 'is', value: 'Valve' }, { name: '', test: 'has', value: 'x' }, { name: '', test: 'has', value: '' }] }), '"v", Type is Valve or Any attribute contains x');
});

test('searches are kept by name, and what cannot be read is left out', () => {
  assert.deepEqual([savedSearches(), saveSearch('A', {})], [[], false], 'a browser that keeps nothing');
  const store = new Map(); globalThis.localStorage = { getItem: (key) => store.get(key) ?? null, setItem: (key, value) => store.set(key, value) };
  assert.ok(saveSearch('B 10', { conditions: [{ name: 'Type', test: 'is', value: 'Valve' }] }) && saveSearch('B 2', { text: 'x', any: true }) && saveSearch('B 10', { text: 'new', conditions: [{ name: 'Type', test: 'constructor', value: '' }] }));
  assert.deepEqual(savedSearches().map(({ name, text, any, conditions }) => [name, text, any, conditions.length]), [['B 2', 'x', true, 0], ['B 10', 'new', false, 0]]);
  deleteSearch('B 2'); assert.equal(savedSearches().length, 1); store.set('plant-viewer.savedSearches', '{broken'); assert.deepEqual(savedSearches(), []); store.set('plant-viewer.savedSearches', '[null, {"name": 5}, {"name": "C"}]'); assert.equal(savedSearches()[0].type, 'all');
  store.clear(); store.set('3dv.savedSearches', '[{"name": "Kept under the former name"}]'); assert.equal(savedSearches()[0].name, 'Kept under the former name'); deleteSearch('Kept under the former name'); assert.deepEqual(savedSearches(), []);
});
