// Staged JSON -> UXML text -> document -> tree -> StageModel, compared with staged JSON -> StageModel.
// args: checkout root, benchmark JSON
import { readFileSync } from 'node:fs';
const [root, file] = process.argv.slice(-2), raw = JSON.parse(readFileSync(file, 'utf8'));
const load = (path) => import(`${root}/${path}`);
const { buildStageModelFromAttManagedHierarchy: build } = await load('stage/parser/AttManagedHierarchyToStageModel.js'), { completeStagedTree } = await load('stage/uxml/StagedRoute.js'), { buildUxmlDocument, checkUxmlDocument } = await load('stage/uxml/UxmlDocument.js'), { serializeUxml, parseUxml } = await load('stage/uxml/UxmlFile.js'), { stagedTreeFromUxml } = await load('stage/uxml/UxmlToStagedTree.js');
const time = (label, fn) => { const t = performance.now(), v = fn(); console.log(label.padEnd(26), Math.round(performance.now() - t), 'ms'); return v; };
const context = { fileName: 'bench.json', fileSize: 1, fileHash: 'test' };
const tree = time('complete tree', () => completeStagedTree(raw)), first = time('first StageModel', () => build(tree, context));
const source = { ...first, source: { ...first.source, axes: { up: '+Z' } } };
const made = time('build document', () => buildUxmlDocument(source, 'bench.json')), textOut = time('write text', () => serializeUxml(made.doc)), doc = time('read text', () => parseUxml(textOut));
const back = time('document to tree', () => stagedTreeFromUxml(doc)), second = time('second StageModel', () => build(back, context));
console.log('text MB', (textOut.length / 1e6).toFixed(1), 'stated repairs', made.statedRepairs, 'groups', made.summary.connectivity.connectedGroups, 'segments', doc.segments.length, 'supports', doc.supports.length, 'left out', doc.lossContract.length);
console.log('same text when written again', serializeUxml(doc) === textOut, 'check notes', checkUxmlDocument(doc).notes.length);
const kinds = {}; for (const s of doc.supports) for (const r of [s.restraint, ...s.restraint.additionalRestraints]) kinds[r.kind] = (kinds[r.kind] || 0) + 1; console.log('restraint rows', kinds, 'supports with a certain host', doc.supports.filter((s) => s.hostCandidates.some((h) => h.confidence === 'EXACT_SOURCE')).length);
const a = first.hierarchy.nodes, b = second.hierarchy.nodes, differ = {}; let same = 0;
console.log('nodes', a.length, b.length, 'primitives', first.primitives.length, second.primitives.length);
a.forEach((n, i) => { const m = b[i]; if (!m || m.name !== n.name || m.id !== n.id) { differ.order = (differ.order || 0) + 1; return; } const keys = new Set([...Object.keys(n.attributes), ...Object.keys(m.attributes)]); let equal = true; for (const k of keys) if (n.attributes[k] !== m.attributes[k]) { equal = false; const label = `${n.kind}.${k} ${k in n.attributes ? (k in m.attributes ? 'changed' : 'lost') : 'added'}`; differ[label] = (differ[label] || 0) + 1; } if (equal) same += 1; });
console.log('nodes with equal attributes', same, 'differences', differ);
const why = {}, plan = (await load('stage/export/JsonViewerUxmlExport.js')).buildJsonViewerUxml(source, 'bench.json', { withoutText: true, previewRepair: true }).repairPlan;
for (const key of ['teePorts', 'oletJunctions', 'supportPreservingOlets', 'overlaps', 'protectedOverlaps', 'gapJoins', 'supportLocations']) for (const row of plan[key]) { const k = `${key}: ${row.blocked || 'can be applied'}`; why[k] = (why[k] || 0) + 1; }
console.log('repairs', why, 'gaps mm', plan.gapJoins.map((r) => r.gapMm.toFixed(3)).join(' '));
