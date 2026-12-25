// Cases that must hold for every input. Prints PASS or FAIL per case. args: checkout root, benchmark JSON, known RVM
import { readFileSync } from 'node:fs';
import path from 'node:path';
const [root, benchFile, rvmFile] = process.argv.slice(-3), load = (path) => import(`${root}/${path}`);
const { openStagedTree, openUxmlText, uxmlFromRvm } = await load('stage/uxml/UxmlPipeline.js'), { serializeUxml, parseUxml } = await load('stage/uxml/UxmlFile.js'), { buildUxmlDocument, sourceModelOf } = await load('stage/uxml/UxmlDocument.js'), { runStageRvmEvidencePipeline } = await load('stage/worker/StageRvmEvidencePipeline.js'), { problems } = await load('vendor/uxml-axes/uxml-axes.mjs');
let failed = 0; const check = (name, ok, detail = '') => { if (!ok) failed += 1; console.log(ok ? 'PASS' : 'FAIL', name, detail); };
const context = { fileName: 'case.json', fileSize: 1, fileHash: 'test' }, fails = (fn) => { try { fn(); return 'no error'; } catch (error) { return error.message; } };
const points = (doc) => new Map(doc.anchors.map((a) => [a.id, a.point])), length = (doc) => { const p = points(doc); return doc.segments.reduce((sum, s) => { const a = p.get(s.startAnchorId), b = p.get(s.endAnchorId); return sum + Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z); }, 0); };

const staged = openStagedTree(JSON.parse(readFileSync(benchFile, 'utf8')), context), doc = staged.uxml;
check('staged JSON gives a UXML without contract faults', doc && problems(doc).length === 0);
console.log('     notes:', staged.uxmlNotes.map((n) => n.message).join(' | '));
const again = buildUxmlDocument(sourceModelOf(parseUxml(serializeUxml(doc))), 'case.json');
check('made again from its own source record it is the same file', serializeUxml(again.doc) === serializeUxml(doc), `segments ${doc.segments.length}, metres ${(length(doc) / 1000).toFixed(3)}, groups ${doc.header.connectivity.connectedGroups}`);

const reopened = openUxmlText(serializeUxml(doc), context);
check('saved and opened again it shows the same shapes', JSON.stringify(reopened.stageModel.primitives) === JSON.stringify(staged.stageModel.primitives), `${staged.stageModel.primitives.length} shapes`);

const foreign = structuredClone(doc); foreign.sources.forEach((s) => delete s.items); foreign.segments.forEach((s) => { delete s.meta.sourceStageNodeId; });
const other = openUxmlText(serializeUxml(foreign), context), kinds = {}; for (const n of other.stageModel.hierarchy.nodes) kinds[n.kind] = (kinds[n.kind] || 0) + 1;
check('a UXML from another app, without 3DV source items, is drawn', other.stageModel.primitives.length > 3000 && kinds.SUPPORT === doc.supports.length, JSON.stringify(kinds));

const extra = structuredClone(doc); extra.otherSections.Loads = [{ id: 'L1', note: 'kept' }]; extra.header.unknownField = { a: 1 }; extra.supports[0].restraint = { kind: 'HANGER-X', frame: 'GLOBAL', direction: null, unilateral: false };
const kept = parseUxml(serializeUxml(openUxmlText(serializeUxml(extra), context).uxml));
check('unknown sections, header fields and support kinds survive a save', kept.otherSections.Loads[0].note === 'kept' && kept.header.unknownField.a === 1 && kept.supports[0].restraint.kind === 'HANGER-X');
const removed = structuredClone(doc), victim = removed.segments.find((s) => s.type === 'VALVE'); removed.segments = removed.segments.filter((s) => s !== victim);
const gone = openUxmlText(serializeUxml(removed), context).stageModel, named = (model) => model.hierarchy.nodes.filter((n) => n.name === victim.meta.sourceName).length;
check('a part deleted in the file is not drawn', named(gone) === named(staged.stageModel) - 1 && gone.primitives.length < staged.stageModel.primitives.length);
const swapped = structuredClone(doc), rest = swapped.supports.find((s) => s.restraint.kind === 'REST' && s.meta.sourceRows.length === 1); rest.restraint = { kind: 'GUIDE', frame: 'PIPE', direction: 'LATERAL', unilateral: false, additionalRestraints: [] };
check('a support type changed in the file is shown', openUxmlText(serializeUxml(swapped), context).stageModel.hierarchy.nodes.find((n) => n.id === staged.stageModel.hierarchy.nodes.find((m) => m.id === rest.meta.sourceRows[0].sourceNodeId).id)?.attributes.SUPPORT_KIND === 'GUIDE');
const moved = structuredClone(doc); moved.anchors[0].point.z += 500;
check('a point moved in the file moves the shape', JSON.stringify(openUxmlText(serializeUxml(moved), context).stageModel.primitives) !== JSON.stringify(staged.stageModel.primitives));

const rvm = runStageRvmEvidencePipeline({ arrayBuffer: Uint8Array.from(readFileSync(rvmFile)).buffer, fileName: 'known.rvm' }), route = uxmlFromRvm(rvm.stageModel, 'known.rvm');
check('RVM gives a UXML without contract faults', route.uxml && problems(route.uxml).length === 0, JSON.stringify(route.uxmlNotes.map((n) => n.message)));
if (route.uxml) {
  console.log('     types', route.uxml.segments.map((s) => s.type).join(' '), 'groups', route.uxml.header.connectivity.connectedGroups, 'diameters', [...new Set(route.uxml.segments.map((s) => s.diameter))].join(' '));
  const shown = openUxmlText(serializeUxml(route.uxml), context); check('that UXML opens and is drawn', shown.stageModel.primitives.length >= route.uxml.segments.length - 2, `${shown.stageModel.primitives.length} shapes from ${route.uxml.segments.length} segments`);
}
const e3d = runStageRvmEvidencePipeline({ arrayBuffer: Uint8Array.from(readFileSync(path.join(path.dirname(rvmFile), 'e3d-forms.rvm'))).buffer, fileName: 'e3d-forms.rvm' }), real = uxmlFromRvm(e3d.stageModel, 'e3d-forms.rvm').uxml, lengths = {};
const realPoints = points(real); for (const s of real.segments) { const a = realPoints.get(s.startAnchorId), b = realPoints.get(s.endAnchorId); (lengths[s.type] ||= []).push(Math.round(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z))); }
check('names end where the file says they end', e3d.stageModel.hierarchy.nodes.every((n) => !/G$/.test(n.name)) && e3d.stageModel.hierarchy.nodes.some((n) => n.name === '/S-1'));
check('parts as E3D writes them make one connected route', real.header.connectivity.connectedGroups === 1 && JSON.stringify(lengths) === JSON.stringify({ PIPE: [500, 500, 337, 445], ELBOW: [215], FLANGE: [76, 76, 76, 76, 76], GASKET: [3, 3, 3, 3], RIGID: [230, 20] }), JSON.stringify(lengths));
check('flanges and valves carry the pipe size, not their rim', real.segments.every((s) => s.diameter === 114.3), [...new Set(real.segments.map((s) => s.diameter))].join(' '));
check('a support disc, a weld mark and a gasket at an open end are left out with a reason', ['lies on a pipe', 'neither end meets', 'open end'].every((why) => real.lossContract.filter((row) => row.message?.includes(why)).length === 1));
const mesh = structuredClone(rvm.stageModel); mesh.hierarchy.nodes.forEach((n) => { n.name = 'STEEL'; });
const none = uxmlFromRvm(mesh, 'steel.rvm'); check('an RVM without pipes gives no UXML and says why', none.uxml === null && none.uxmlNotes.length === 1, none.uxmlNotes[0]?.message);

const text = serializeUxml(route.uxml || doc);
check('not a UXML', /UXML_NOT_A_UXML_FILE/.test(fails(() => parseUxml('<html><body/></html>'))));
check('cut short', /UXML_FILE_CUT_SHORT/.test(fails(() => parseUxml(text.slice(0, text.length - 200)))));
check('other version opens with a warning', (() => { const other = text.replace('uxml-topology-v1', 'uxml-topology-v9'), opened = openUxmlText(other, context); return opened.uxml.segments.length === parseUxml(text).segments.length && opened.uxmlNotes.some((n) => /uxml-topology-v9/.test(n.message)) && serializeUxml(opened.uxml) === other; })());
const noAxes = structuredClone(route.uxml || doc); delete noAxes.header.axes;
check('no axes block is read as Z up, with a note', openUxmlText(serializeUxml(noAxes), context).uxmlNotes.some((n) => /AXES_NOT_STATED/.test(n.message)));
check('a > or a comment inside a file is read', parseUxml(text.replace(/&gt;/g, '>').replace('</UXML>', '<!-- a > b --></UXML>')).segments.length === (route.uxml || doc).segments.length);
await (await import('./value-cases.mjs')).valueCases({ check, load, benchmark: doc, knownRvm: path.resolve(rvmFile) });
console.log(failed ? `${failed} FAILED` : 'all passed'); process.exitCode = failed ? 1 : 0;
