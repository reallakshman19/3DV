import assert from 'node:assert/strict';
import { formatStageDistance, metresPerUnit } from '../stage/render/StageUnits.js';
import { buildJsonSearchIndex, searchJsonIndex } from '../stage/render/StagePreviewObjectSearch.js';
import { applyStagePreviewVisibility, createNextVisibilityState, createStageVisibilityState } from '../stage/render/StagePreviewVisibilityTools.js';
import { createJsonViewerHistory, pushJsonViewerUndo, undoJsonViewerState } from '../stage/ui/JsonViewerUndoHistory.js';
import { buildRvmConverterJsonPayload } from '../stage/export/RvmConverterJsonExport.js';

// Measure: distances use the model's own units.
assert.equal(formatStageDistance(507.73, 'mm'), '507.73 mm (0.508 m)');
assert.equal(formatStageDistance(4.38, 'm'), '4.380 m (4380 mm)');
assert.equal(formatStageDistance(2, ''), '2.00 units');
assert.equal(metresPerUnit('furlong'), null);

// Two branches: the supports sit in child nodes, as in ATT-managed models.
const support = (id, nodeId) => ({ id, nodeId, nativeParams: { center: { x: 0, y: 0, z: 0 }, role: 'support' }, renderKind: 'BOX' });
const model = {
  source: { kind: 'att-managed-hierarchy', units: 'mm' },
  hierarchy: {
    rootId: 'node-root',
    nodes: [
      { id: 'b1', parentId: 'node-root', name: '/LINE/B1', path: '/LINE/B1', kind: 'BRANCH', primitiveIds: [], componentIds: [] },
      { id: 's1', parentId: 'b1', name: 'SUPPORT 1', path: '/LINE/B1/S1', kind: 'SUPPORT', primitiveIds: ['p1'], componentIds: [] },
      { id: 's2', parentId: 'b1', name: 'SUPPORT 2', path: '/LINE/B1/S2', kind: 'SUPPORT', primitiveIds: ['p2'], componentIds: [] },
      { id: 'b2', parentId: 'node-root', name: '/LINE/B2', path: '/LINE/B2', kind: 'BRANCH', primitiveIds: [], componentIds: [] },
      { id: 's3', parentId: 'b2', name: 'SUPPORT 3', path: '/LINE/B2/S3', kind: 'SUPPORT', primitiveIds: ['p3'], componentIds: [] },
    ],
  },
  components: [{ id: 'c1', name: 'Gate valve', semanticType: 'VALVE' }],
  primitives: [support('p1', 's1'), support('p2', 's2'), support('p3', 's3')],
};

// Conv JSON: a branch exports the supports below it, without duplicates when a child is selected too.
const candidateIds = (...selectedRefs) => buildRvmConverterJsonPayload({ model, sourceFileName: 'x', selectedRefs }).rvmAttContext.supportCandidates.map((item) => item.primitiveId).sort();
const node = (id) => ({ type: 'node', id });
assert.deepEqual(candidateIds(node('b1')), ['p1', 'p2']);
assert.deepEqual(candidateIds(node('b1'), node('s1')), ['p1', 'p2']);
assert.deepEqual(candidateIds(node('s3')), ['p3']);
assert.deepEqual(candidateIds({ type: 'root', id: 'node-root' }), ['p1', 'p2', 'p3']);

// RVM files keep every primitive under one node, so a very large node must not overflow the call stack.
const wide = { source: { kind: 'rvm-binary' }, hierarchy: { rootId: 'node-root', nodes: [{ id: 'n', parentId: 'node-root', primitiveIds: Array.from({ length: 200000 }, (_, i) => `p${i}`) }] }, components: [], primitives: [] };
assert.doesNotThrow(() => buildRvmConverterJsonPayload({ model: wide, sourceFileName: 'x', selectedRefs: [node('n')] }));

// Hide and Isolate act on every selected item, and undo restores them.
const objects = model.primitives.map((item) => ({ id: item.id, visible: true, userData: { stageRenderEntryId: item.id } }));
const byId = (id) => objects.find((object) => object.id === id);
const renderer = {
  rootGroup: { traverse: (visit) => objects.forEach(visit) },
  objectIndex: { primitiveId: new Map(objects.map((object) => [object.id, object])), componentId: new Map(), nodeId: new Map([['s1', [byId('p1')]], ['s2', [byId('p2')]], ['s3', [byId('p3')]]]) },
};
const visibleAfter = (visibility) => { applyStagePreviewVisibility(renderer, model, visibility); return objects.filter((object) => object.visible).map((object) => object.id); };
const primitive = (id) => ({ type: 'primitive', id });
const start = createStageVisibilityState();
const hidden = createNextVisibilityState(start, 'hide', [primitive('p1'), primitive('p3')]);
assert.deepEqual(visibleAfter(hidden), ['p2']);
assert.deepEqual(visibleAfter(createNextVisibilityState(hidden, 'unhide', [primitive('p1'), primitive('p3')])), ['p1', 'p2', 'p3']);
assert.deepEqual(visibleAfter(createNextVisibilityState(start, 'hide', primitive('p2'))), ['p1', 'p3'], 'a single ref still works');
const isolated = createNextVisibilityState(start, 'isolate', [node('b1'), primitive('p3')]);
assert.deepEqual(visibleAfter(isolated), ['p1', 'p2', 'p3']);
assert.deepEqual(visibleAfter(createNextVisibilityState(start, 'isolate', [node('b2')])), ['p3']);
assert.deepEqual(visibleAfter(createNextVisibilityState(isolated, 'show-all')), ['p1', 'p2', 'p3']);
const state = { history: createJsonViewerHistory(), visibility: isolated, clip: {}, tags: [] };
pushJsonViewerUndo(state);
state.visibility = createStageVisibilityState();
undoJsonViewerState(state);
assert.deepEqual([...state.visibility.isolateKeys], ['node:b1', 'primitive:p3']);

// Find: the type filter uses the ref type, and the total counts matches beyond the display limit.
const index = buildJsonSearchIndex(model);
assert.deepEqual(searchJsonIndex(index, '', 'component').results.map((entry) => entry.id), ['c1']);
assert.equal(searchJsonIndex(index, 'support').total, 3);
const many = searchJsonIndex(Array.from({ length: 501 }, () => index[0]), '');
assert.deepEqual([many.results.length, many.total], [500, 501]);

console.log('3D Json Viewer tool behaviour tests passed');
