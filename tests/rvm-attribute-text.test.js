import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { attributePoint, isAttributeText, joinAttributeText, parseAttributeText, supportFromAttributes } from '../stage/parser/RvmAttributeText.js';
import { runStageRvmEvidencePipeline } from '../stage/worker/StageRvmEvidencePipeline.js';
import { uxmlFromRvm } from '../stage/uxml/UxmlPipeline.js';

// e3d-forms.rvm and e3d-forms.att are an invented pair. The text measures from a zone 1000 mm up that it does not name.
const read = (name) => readFileSync(new URL(`./uxml/${name}`, import.meta.url));
const attText = read('e3d-forms.att').toString('utf8');
const open = (text) => {
  const result = runStageRvmEvidencePipeline({ arrayBuffer: Uint8Array.from(read('e3d-forms.rvm')).buffer, fileName: 'e3d-forms.rvm', attText: text });
  assert.equal(result.ok, true);
  return { ...result, ...uxmlFromRvm(result.stageModel, 'e3d-forms.rvm') };
};
const node = (result, name) => result.stageModel.hierarchy.nodes.find((n) => n.name === name);
const near = (point, expected, within = 1e-9) => point.every((v, i) => Math.abs(v - expected[i]) < within);

// Reading the text.
const { blocks, count } = parseAttributeText(attText);
assert.equal(count, 11);
assert.deepEqual(blocks.get('LINE-2/B1').attributes, { TYPE: 'BRAN', HBOR: '100mm', TBOR: '100mm', HPOS: 'E 0mm N 0mm U 0mm' }, 'several values on one line');
assert.equal('DESC' in blocks.get('LINE-2').attributes, false, 'unset is no value');
assert.equal(blocks.get('S-1').attributes.CMPSUPTYPE, 'PG-B2-4', 'a user attribute loses its colon');
assert.equal(parseAttributeText('NEW /A\nEND\nNEW /A\nEND').blocks.get('A'), null, 'a repeated name cannot be joined');
assert.equal(isAttributeText('\uFEFFCADC_Attributes_File v1.0'), true);
assert.equal(isAttributeText('Some notes'), false);

// Points and types.
assert.deepEqual(attributePoint('W 10.5mm N 0mm D 3mm'), [-10.5, 0, -3]);
for (const bad of ['E 1mm N 2mm', 'E 1mm W 2mm U 3mm', 'E 1in N 2in U 3in', '', undefined]) assert.equal(attributePoint(bad), null, String(bad));
const turned = { hierarchy: { nodes: [{ name: '/P' }, { name: '/Q' }] }, source: {} };
joinAttributeText(turned, [
  'NEW /SITE', 'POS := E 0mm N 0mm U 500mm', 'NEW /ZONE', 'POS := E 100mm N 0mm U 0mm', 'ORI := Y is W and Z is U',
  'NEW /P', 'POS := E 10mm N 20mm U 30mm', 'END', 'END', 'NEW /ZONE-2', 'ORI := Y is N 30 W and Z is U', 'NEW /Q', 'POS := E 0mm N 100mm U 0mm', 'END', 'END', 'END',
].join('\n'));
assert.ok(near(turned.hierarchy.nodes[0].statedPoints.POS, [80, 10, 530]), 'a point goes through the axes of all its owners');
assert.ok(near(turned.hierarchy.nodes[1].statedPoints.POS, [-50, 100 * Math.cos(Math.PI / 6), 500]), 'N 30 W is N turned 30 degrees to W');
const kinds = [
  ['LS-B1-14-AS / WP-A1-14', 'LINE STOP ON BARE PIPE WITH WEAR PAD', 'LINESTOP'], ['PG-B2-8', 'PIPE GUIDE FOR BARE PIPE', 'GUIDE'], ['BP-A1-10', 'BEARING PLATE', 'REST'],
  ['REST', 'Pipe Rest', 'REST'], ['', 'SPRING HANGER', 'SPRING'], ['', 'DIRECTIONAL ANCHOR ON SHOE', 'LINESTOP'], ['', 'ANCHOR', 'ANCHOR'], ['G-14-AS', 'U-BOLT (PIPE GRIPPED)', 'G-14-AS'], ['', '---', ''],
];
for (const [CMPSUPTYPE, DTXR, kind] of kinds) assert.equal(supportFromAttributes({ CMPSUPTYPE, DTXR }).kind, kind, `${CMPSUPTYPE} ${DTXR}`);
assert.equal(supportFromAttributes({ CMPSUPGAP: '25mm GAP' }).gapMm, 25);
assert.equal(supportFromAttributes({ CMPSUPGAP: 'SEE NOTE' }).gapMm, null);

// The RVM without its text, and with it.
const bare = open(''), full = open(attText);
assert.equal(bare.attributeJoin, null);
assert.equal(bare.uxml.supports.length, 0);
assert.deepEqual({ ...full.attributeJoin }, { matched: 10, repeated: 0, nodes: bare.stageModel.hierarchy.nodes.length, blocks: 11 });
assert.equal(node(full, '/VALVE-12').kind, 'VALV');
assert.equal(node(bare, 'FLANGE 1 of BRANCH /LINE-2/B1').kind, 'FLANGE', 'without the text the name still states the type');
const joins = full.uxml.header.joinedEnds;
assert.ok(joins.statedPointsUsed && Math.abs(joins.statedShiftMm[2] - 1000) < 0.01, 'the shift is measured from the parts');
const [support] = full.uxml.supports, at = full.uxml.anchors.find((a) => a.id === support.supportAnchorId).point;
assert.equal(full.uxml.supports.length, 1);
assert.ok(near([at.x, at.y, at.z], [500, 0, 1000], 1e-3));
assert.deepEqual([support.restraint.kind, support.restraint.gap, support.hostCandidates[0]?.confidence], ['GUIDE', 3, 'EXACT_SOURCE']);
const kept = full.uxml.sources.flatMap((source) => source.items).map((item) => item.attributes);
assert.ok(kept.some((a) => a.SPRE) && kept.every((a) => a.POSI === undefined && a.CPOS === undefined && a.HPOS === undefined), 'points in the axes of an owner do not go into the UXML');
const types = (result, type) => result.uxml.segments.filter((s) => s.type === type).length;
assert.equal(types(full, 'GASKET'), types(bare, 'GASKET') + 1, 'a gasket at an open end takes its stated ends');
assert.deepEqual([types(full, 'VALVE'), types(full, 'RIGID')], [1, 1], 'a valve named by its tag is a valve');
assert.equal(full.uxml.segments.find((s) => s.type === 'VALVE').bore, 100);
assert.equal(full.uxml.header.connectivity.connectedGroups, 1);

// A text of another model, or no attribute text at all, must not move or stop anything.
const other = open(attText.replace('LPOS:=  E 1152mm N 228mm U 0mm', 'LPOS:=  E 1152mm N 238mm U 0mm').replaceAll('N 1576mm', 'N 2576mm').replace('E 1000mm N 0mm', 'E 900mm N 0mm').replaceAll('N 1500mm', 'N 2500mm'));
assert.equal(other.uxml.header.joinedEnds.statedPointsUsed, false);
assert.equal(other.uxml.supports.length, 0);
assert.ok(other.uxmlNotes.some((n) => n.code === 'ATTRIBUTE_POINTS_NOT_USED'));
const wrong = open('Some notes');
assert.match(wrong.attributeJoin.problem, /not an E3D or PDMS attribute text/);
assert.equal(wrong.uxml.segments.length, bare.uxml.segments.length);

console.log('rvm-attribute-text: all passed');
