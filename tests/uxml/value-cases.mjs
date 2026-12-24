// What must reach the UXML from the source: sizes, direction, supports, stated values, parts of an unknown type, and the form for
// UXML to CII. All data here is invented. Run by uxml-cases.mjs.
import { readFileSync } from 'node:fs';

export async function valueCases({ check, load, benchmark, knownRvm }) {
  const { openStagedTree, openUxmlText, uxmlFromRvm } = await load('stage/uxml/UxmlPipeline.js'), { serializeUxml, parseUxml } = await load('stage/uxml/UxmlFile.js'), { problems } = await load('vendor/uxml-axes/uxml-axes.mjs');
  const { toPipingDocument } = await load('stage/uxml/PipingUxml.js'), { fillBores } = await load('stage/uxml/StatedProperties.js'), { runStageRvmEvidencePipeline } = await load('stage/worker/StageRvmEvidencePipeline.js');
  const context = { fileName: 'case.json', fileSize: 1, fileHash: 'test' }, p = (x, y, z = 0) => ({ x, y, z });
  const part = (type, name, a, b, extra = {}) => ({ type, name, attributes: { TYPE: type, APOS: a, LPOS: b, ...extra } }), item = (type, name, extra, children = []) => ({ type, name, attributes: { TYPE: type, ...extra }, children });
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), codes = (doc, code) => doc.diagnostics.filter((d) => d.code === code).length;

  // One line, two branches off it. The tee and the olet do not state the size of their branch; the branches there do.
  const tree = [
    item('BRANCH', '/L/B1', { PSPE: '/CLASS-A', DESTEMP: '75/-10', DESPRESS: 'unset', TPRESS: '0pascal', INSULTHK: '-' }, [
      part('PIPE', 'P1', p(0, 0), p(900, 0), { ABORE: '100mm', LBORE: '100mm' }),
      part('TEE', 'T1', p(900, 0), p(1100, 0), { POS: p(1000, 0), BPOS: p(1000, 100), ABORE: '100mm', LBORE: '100mm', CREF: '/L/B2', REF: '=1/1', MTXX: 'A234 WPB', INSU: '50mm' }),
      part('PIPE', 'P2', p(1100, 0), p(1500, 0)),
      part('REDU', 'R1', p(1500, 0), p(1600, 0), { ABORE: '100mm', LBORE: '80mm' }),
      part('PIPE', 'P3', p(1600, 0), p(2000, 0)),
      part('OLET', 'O1', p(2000, 0), p(2000, 0), { POS: p(2000, 0), BPOS: p(2000, 60), ABORE: '80mm', LBORE: '80mm', REF: '=1/2' }),
      part('PIPE', 'P4', p(2000, 0), p(2500, 0)),
      part('PCOM', 'X1', p(2500, 0), p(2600, 0)), part('WIDGET', 'X2', p(2600, 0), p(2700, 0)), part('WIDGET', 'X3', p(2700, 0), p(2700, 0)),
      item('SUPPORT', 'S1', { POS: p(500, 0), CMPSUPTYPE: 'PG-B2-4', CMPSUPGAP: '5mm GAP' }), item('SUPPORT', 'S2', { POS: p(1300, 0), SUPPORT_KIND: 'LIMIT' }),
      item('SUPPORT', 'S3', { POS: p(1800, 0), SUPPORT_KIND: 'REST', DTXR: 'DIRECTIONAL ANCHOR ON SHOE' }), item('SUPPORT', 'S4', { POS: p(500, 900), CMPSUPTYPE: 'BP-A1-10', DTXR: 'BEARING PLATE', CMPSUPGAP: '3mm GAP' }),
    ]),
    item('BRANCH', '/L/B2', { HPOS: p(1000, 100), HREF: '/T1', HBOR: '50mm', TBOR: '25mm' }, [part('PIPE', 'P5', p(1000, 100), p(1000, 600))]),
  ];
  tree[0].children[1].name = '/T1';
  const made = openStagedTree(tree, context), doc = made.uxml, named = (name) => doc.segments.filter((s) => s.meta.sourceName === name), values = (name) => doc.components.find((c) => c.name === name).rawAttributes;
  check('the made-up line has no contract faults', problems(doc).length === 0);
  check('a tee leg gets the bore of the branch that leaves there', same(named('/T1').map((s) => [s.meta.teePortRole, s.bore]), [['EP1', 100], ['EP2', 100], ['BP', 50]]), JSON.stringify(named('/T1').map((s) => s.bore)));
  check('a pipe without a bore gets it from the part it touches, on the right side of a reducer', named('P2').every((s) => s.bore === 100) && named('P3').every((s) => s.bore === 80) && named('P5')[0].bore === 50 && /part it touches/.test(named('P3')[0].meta.boreSource));
  check('an olet never shows the bore of its header as its own', named('O1')[0].bore === null, String(named('O1')[0].bore));
  const chain = (...bores) => { const segments = bores.map((bore, i) => ({ id: `S${i}`, componentId: `S${i}`, type: bore ? 'FLANGE' : 'PIPE', bore, startAnchorId: `N${i}`, endAnchorId: `N${i + 1}`, meta: { sourceStageNodeId: `P${i}` } })), d = { segments, components: segments.map(({ id }) => ({ id })), diagnostics: [] }; fillBores(d, []); return d; };
  const unclear = chain(100, null, 80), clear = chain(100, null, null, 100, null);
  check('neighbours that state different bores give none, and it is said', unclear.segments[1].bore === null && codes(unclear, 'BORE_NEIGHBOURS_DIFFER') === 1 && clear.segments.every((s) => s.bore === 100) && !clear.diagnostics.length);
  check('stated values reach each part, in their own words', same(values('/T1'), { MATERIAL: 'A234 WPB', 'PIPING-CLASS': 'CLASS-A', 'INSULATION-THICKNESS': 50, DESTEMP: '75/-10' }) && same(values('P1'), { 'PIPING-CLASS': 'CLASS-A', DESTEMP: '75/-10' }) && named('/T1')[0].material === 'A234 WPB', JSON.stringify(values('/T1')));
  check('a part of an unknown type is kept as a rigid part, or reported', named('X1')[0].type === 'RIGID' && named('X2')[0].type === 'RIGID' && !named('X3').length && codes(doc, 'PART_TYPE_UNKNOWN') === 1 && codes(doc, 'PART_TYPE_UNKNOWN_NOT_EXPORTED') === 1 && made.uxmlNotes.filter((n) => /type not known here/.test(n.message)).length === 2);
  const support = (name) => { const s = doc.supports.find((x) => x.meta.sourceRows.some((row) => row.name === name)); return [s.restraint.kind, s.restraint.gap]; };
  check('the kind and gap of a support are read from its words', same([support('S1'), support('S2'), support('S4')], [['GUIDE', 5], ['LINESTOP', null], ['REST', 3]]), JSON.stringify([support('S1'), support('S2'), support('S4')]));
  check('a stated kind that its description contradicts is kept and reported', support('S3')[0] === 'REST' && codes(doc, 'SUPPORT_KIND_WORDS_DIFFER') === 1 && made.uxmlNotes.some((n) => /name different types/.test(n.message)));
  const file = serializeUxml(doc);
  check('the file starts with its UXML element, and opens again as the same file', file.startsWith('<UXML ') && serializeUxml(openUxmlText(file, context).uxml) === file);

  // RVM: a shape does not say which way its line flows; the stated ends do.
  const rvm = (name, attText) => runStageRvmEvidencePipeline({ arrayBuffer: Uint8Array.from(readFileSync(new URL(name, new URL(`file://${knownRvm}`)))).buffer, fileName: name, attText }).stageModel;
  const ends = (d) => { const at = new Map(d.anchors.map((a) => [a.id, a.point])); return d.segments.map((s) => ({ s, a: at.get(s.startAnchorId), b: at.get(s.endAnchorId) })); };
  const forms = uxmlFromRvm(rvm('e3d-forms.rvm', readFileSync(new URL('e3d-forms.att', new URL(`file://${knownRvm}`)), 'utf8')), 'e3d-forms.rvm').uxml, bare = uxmlFromRvm(rvm('e3d-forms.rvm'), 'e3d-forms.rvm').uxml;
  check('every part of an RVM runs with the flow, with and without its text', [forms, bare].every((d) => ends(d).every(({ a, b }) => b.x - a.x + b.y - a.y > 0)));
  const against = rvm('known.rvm'), was = ends(uxmlFromRvm(rvm('known.rvm'), 'known.rvm').uxml), reducer = was.find(({ s }) => s.type === 'REDUCER'), node = against.hierarchy.nodes.find((n) => n.id === reducer.s.meta.sourceStageNodeId);
  node.statedPoints = { APOS: [reducer.b.x, reducer.b.y, reducer.b.z], LPOS: [reducer.a.x, reducer.a.y, reducer.a.z] }; Object.assign(node.attributes ||= {}, { ABORE: '80mm', LBORE: '100mm' });
  const now = ends(uxmlFromRvm(against, 'known.rvm').uxml), small = now.find(({ s }) => s.type === 'REDUCER').s;
  check('one part with stated ends turns its whole line, and each bore stands with its own outside diameter', now.filter(({ s }) => s.type !== 'TEE').every(({ a, b }) => b.x - a.x + b.y - a.y < 0) && same([small.bore, small.diameter, small.meta.sourceOutletBoreMm, small.meta.outletOdMm], [80, 88.9, 100, 114.3]) && now.find(({ s }) => s.type === 'VALVE').s.bore === 100, JSON.stringify([small.bore, small.diameter, small.meta.sourceOutletBoreMm, small.meta.outletOdMm]));

  // The form for UXML to CII.
  for (const [name, source] of [['made-up line', doc], ['e3d-forms.rvm', forms], ['known.rvm, reversed', uxmlFromRvm(against, 'known.rvm').uxml], ['benchmark', benchmark]]) {
    const faults = pipingFaults(source, toPipingDocument(source));
    check(`form for UXML to CII, ${name}: same parts and pipe length, joined end to end`, !faults.length && problems(toPipingDocument(source)).length === 0, faults.slice(0, 4).join('; '));
  }
  const piping = toPipingDocument(doc), port = (id) => piping.ports.find((x) => x.id === id), idOf = (name) => piping.components.find((c) => c.name === name).id;
  check('its ports name the part they meet', port(`${idOf('P1')}:PIPE_END_1`).connectsTo === 'ENDPOINT' && port(`${idOf('/T1')}:TEE_BRANCH_OUT`).connectsTo === `${idOf('P5')}:PIPE_END_1` && port(`${idOf('R1')}:REDUCER_END_1`).bore === 100);
  check('it opens here too, and is not changed by a second pass', openUxmlText(serializeUxml(piping), context).stageModel.primitives.length > 10 && toPipingDocument(parseUxml(serializeUxml(piping))).components.length === piping.components.length);
}

// Own checks of what UXML to CII asks of a file (its converter is in another repository).
function pipingFaults(doc, out) {
  const faults = [], add = (ok, text) => { if (!ok) faults.push(text); }, at = new Map(out.anchors.map((a) => [a.id, [a.point.x, a.point.y, a.point.z]])), ports = new Map(out.ports.map((x) => [x.id, x])), was = new Map(doc.anchors.map((a) => [a.id, [a.point.x, a.point.y, a.point.z]]));
  const far = (a, b) => Math.hypot(...a.map((v, i) => v - b[i])), of = (c, role) => at.get(`${c.id}:${role}`), count = (type) => out.components.filter((c) => c.type === type && !c.meta.partOf).length;
  const parts = new Map(); for (const s of doc.segments) parts.set(s.type === 'TEE' ? s.meta.sourceStageNodeId : s.id, s.type);
  for (const type of new Set(parts.values())) add(count(type === 'RIGID' ? 'UNKNOWN' : type) === [...parts.values()].filter((t) => t === type).length, `number of ${type}`);
  add(count('SUPPORT') === doc.supports.length, 'number of supports');
  for (const x of out.ports) if (x.connectsTo !== 'ENDPOINT') add(ports.get(x.connectsTo)?.connectsTo === x.id && far(at.get(x.anchorId), at.get(ports.get(x.connectsTo).anchorId)) < 1e-6, `${x.id} meets nothing`);
  let length = 0, expected = 0; const corners = [];
  for (const s of doc.segments) {
    const ends = [was.get(s.startAnchorId), was.get(s.endAnchorId)];
    if (s.type === 'PIPE') expected += far(...ends); else if (s.type === 'ELBOW') { expected += far(ends[0], s.meta.sourceCornerMm) + far(ends[1], s.meta.sourceCornerMm); corners.push(s.meta.sourceCornerMm); }
  }
  const pipes = out.components.filter((c) => c.type === 'PIPE').map((c) => ({ c, ends: [of(c, 'EP1'), of(c, 'EP2')] }));
  for (const { ends } of pipes) length += far(...ends);
  add(Math.abs(length - expected) < 0.01, `pipe length ${length} for ${expected}`);
  const onCorner = new Map(); for (const { ends } of pipes) for (const end of ends) { const key = end.map((v) => v.toFixed(3)).join(); onCorner.set(key, (onCorner.get(key) || 0) + 1); }
  for (const corner of corners) add(onCorner.get(corner.map((v) => v.toFixed(3)).join()) === 2, 'a corner without two pipes');
  for (const c of out.components) {
    const size = c.derived?.engineeringGeometry || {};
    if (c.type === 'ELBOW') { const cp = of(c, 'CP'), [a, b] = [of(c, 'EP1'), of(c, 'EP2')], cos = a.reduce((sum, v, i) => sum + (cp[i] - v) * (b[i] - cp[i]), 0) / (far(a, cp) * far(b, cp)), radius = c.rawAttributes['BEND-RADIUS-MM']; add(!radius || Math.abs(radius * Math.tan(Math.acos(cos) / 2) - far(a, cp)) < Math.max(1, radius * 0.002), `${c.id} radius`); }
    if (c.type === 'REDUCER') add(!(size.reducerSmallOdMm > size.odMm) && !(c.derived.outletBore > c.bore), `${c.id} large end`);
    if (c.type === 'TEE') add(of(c, 'CP') && (of(c, 'BP') || out.diagnostics.some((d) => d.code === 'PIPING_TEE_WITHOUT_BRANCH')), `${c.id} points`);
    if (c.type === 'PIPE' && size.odMm) add(JSON.parse(c.rawAttributes['CATALOGUE-FIELD-SOURCES']).odMm.sourceValue === size.odMm, `${c.id} OD`);
  }
  for (const s of out.supports) for (const host of s.hostCandidates) { const { ends: [a, b] } = pipes.find(({ c }) => c.id === host.componentId), t = host.stationMm / far(a, b); add(far(a.map((v, i) => v + (b[i] - v) * t), at.get(s.supportAnchorId)) < 0.5, `${s.id} station`); }
  return faults;
}
