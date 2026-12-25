import test from 'node:test';
import assert from 'node:assert/strict';
import { toPipingDocument } from '../stage/uxml/PipingUxml.js';
import { parseUxml, serializeUxml } from '../stage/uxml/UxmlFile.js';
import { openUxmlText } from '../stage/uxml/UxmlPipeline.js';
import { validateRvmStageModel } from '../stage/contracts/RvmStageModelContract.js';

// A pipe of 2 m along X and one of 1 m up, in the v1 form.
const AXES = { version: 'uxml-axes/1', stored: { id: 'PSI116_XYZ_MM', up: '+Z', unit: 'mm' }, source: { format: 'TEST', up: '+Z', map: 'X,Y,Z', plantNorth: null } };
const place = (x, y, z) => ({ x, y, z }), PLACES = { a: place(0, 0, 0), b: place(2000, 0, 0), c: place(2000, 0, 1000) };
const model = () => ({
  Header: { createdBy: 'test', axes: structuredClone(AXES) }, Units: { coordinates: 'MM', bore: 'MM', length: 'MM' }, Adapter: { schema: 'other/v1' },
  Components: ['P1', 'P2'].map((id) => ({ id, type: 'PIPE', name: id, pipelineRef: 'L1', bore: 100 })),
  Anchors: Object.entries(PLACES).map(([id, point]) => ({ id, componentId: id === 'c' ? 'P2' : 'P1', role: '', point })), Ports: [],
  Segments: [{ id: 's1', componentId: 'P1', type: 'PIPE', startAnchorId: 'a', endAnchorId: 'b', bore: 100, meta: {} }, { id: 's2', componentId: 'P2', type: 'PIPE', startAnchorId: 'b', endAnchorId: 'c', bore: 100, meta: {} }], Supports: [],
});
const code = (value) => JSON.stringify(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
const write = (doc, version = 'uxml-topology-v1') => [`<UXML${version ? ` schemaVersion="${version}"` : ''}>`, ...Object.entries(doc).flatMap(([tag, value]) => (Array.isArray(value) ? [`<${tag}>`, ...value.map((one) => `<Item data="${code(one)}"/>`), `</${tag}>`] : [`<${tag} data="${code(value)}"/>`])), '</UXML>'].join('\n');
const changed = (change) => { const doc = model(); change(doc); return doc; };
const round = ({ x, y, z }) => [x, y, z].map((value) => Math.round(value * 1000) / 1000 + 0);

// Opens the text and checks that it shows the same two pipes, says why it warns, and is saved as it was.
function sameModel(text, words) {
  const { stageModel, uxml, uxmlNotes } = openUxmlText(text, { fileName: 'x.uxml' }), pipes = stageModel.hierarchy.nodes.filter((node) => node.attributes?.APOS);
  assert.deepEqual(pipes.map(({ attributes }) => [round(JSON.parse(attributes.APOS)), round(JSON.parse(attributes.LPOS))]), [[[0, 0, 0], [2000, 0, 0]], [[2000, 0, 0], [2000, 0, 1000]]]);
  assert.equal(stageModel.primitives.length, 2); assert.deepEqual(validateRvmStageModel(stageModel).errors, []);
  const said = uxmlNotes.filter((note) => note.code === 'UXML_READ_ANYWAY').map((note) => note.message).join('\n');
  for (const word of words) assert.match(said, word);
  if (!words.length) assert.equal(said, '');
  assert.equal(serializeUxml(uxml) === text, words.length > 0 || uxml.savedText !== undefined);
  return { uxml, pipes, said };
}

test('a v1 file without a fault is read as before, without a warning', () => {
  const { uxml } = sameModel(write(model()), []);
  assert.equal(uxml.savedText, undefined);
});

test('any other schema version opens, and so does a file without one', () => {
  for (const version of ['uxml-topology-v2', 'uxml-topology-v3.7', 'something/else']) sameModel(write(model(), version), [new RegExp(`"${version}"`)]);
  sameModel(write(model(), ''), [/without a schema version/]);
  sameModel(write({ ...model(), Extra: [{ id: 'x' }] }, 'v9').replace('<UXML', '<ns:uxml').replace('</UXML', '</ns:uxml').replaceAll('Components', 'components'), [/"v9"/]);
});

test('points and ends in another notation are found', () => {
  sameModel(write(changed((doc) => { doc.Anchors.forEach((one) => { one.point = round(one.point); }); }), 'v3'), [/3 points are written in another way/]);
  sameModel(write(changed((doc) => { doc.Anchors.forEach((one) => { one.position = round(one.point).join(' '); delete one.point; }); }), 'v3'), [/3 points/]);
  sameModel(write(changed((doc) => { doc.Nodes = doc.Anchors.map(({ id, point }) => ({ id, pointMm: point })); doc.Anchors = []; doc.Segments = [['s1', 'P1', 'a', 'b'], ['s2', 'P2', 'b', 'c']].map(([id, componentId, fromNodeId, toNodeId]) => ({ id, componentId, fromNodeId, toNodeId })); }), 'v3'), [/"v3"/]);
  sameModel(write(changed((doc) => { doc.Segments = [['P1', 'a', 'b'], ['P2', 'b', 'c']].map(([componentId, from, to]) => ({ componentId, start: PLACES[from], end: PLACES[to] })); doc.Anchors = []; }), 'v3'), [/"v3"/]);
});

test('entries written as attributes are read like those in JSON', () => {
  const text = write(model(), 'v3').replace(/<Item data="([^"]*componentId[^"]*role[^"]*)"\/>/g, (_, data) => { const { id, componentId, point } = JSON.parse(data.replaceAll('&quot;', '"')); return `<Anchor id="${id}" componentId="${componentId}" x="${point.x}" y="${point.y}" z="${point.z}"/>`; });
  assert.match(text, /<Anchor id="a"/);
  sameModel(text, [/3 points/]);
});

test('other units and Y up are converted, and that is said', () => {
  const by = (doc, times) => doc.Anchors.forEach((one) => { one.point = place(one.point.x * times, one.point.y * times, one.point.z * times); });
  sameModel(write(changed((doc) => { doc.Header.axes.stored.unit = 'm'; by(doc, 0.001); })), [/coordinates are in m\b/]);
  sameModel(write(changed((doc) => { delete doc.Header.axes; doc.Units.coordinates = 'INCH'; by(doc, 1 / 25.4); }), 'v3'), [/in INCH/]);
  sameModel(write(changed((doc) => { doc.Header.axes.stored.up = '+Y'; doc.Anchors.forEach((one) => { one.point = place(one.point.x, one.point.z, -one.point.y); }); })), [/turned to Z up/]);
  const { uxml } = sameModel(write(changed((doc) => { doc.Units.bore = 'IN'; doc.Segments.forEach((one) => { one.bore = 4; }); })), [/pipe sizes are in IN/]);
  assert.equal(uxml.segments[0].bore, 101.6);
});

test('axes that are not understood are said, and the model is shown', () => {
  sameModel(write(changed((doc) => { doc.Header.axes.version = 'uxml-axes/7'; })), [/version of the axes is not known: "uxml-axes\/7"/]);
  sameModel(write(changed((doc) => { doc.Header.axes.stored.handedness = 'LEFT_HANDED'; doc.Header.axes.version = 'uxml-axes/2.1'; }), 'uxml-topology-v2.1'), [/mirror image/]);
  sameModel(write(changed((doc) => { doc.Header.axes.source.map = 'X,Z,Y'; })), [/AXES_MAP_WRONG/]);
  sameModel(write(changed((doc) => { doc.Header = { createdBy: 'INPUTXML' }; })), [/lies on its side/]);
  sameModel(write(changed((doc) => { doc.Units.coordinates = 'furlong'; delete doc.Header; }), 'v3'), [/unit of the coordinates is not known: "furlong"/]);
});

test('what cannot be read is left out and counted, the rest is shown', () => {
  sameModel(write(changed((doc) => { doc.Segments.push({ id: 's3', componentId: 'P9', type: 'PIPE' }); }), 'v3').replace('<Components>', '<Components><Item data="{{"/><Item data="null"/>'), [/2 entries of the file that cannot be read/, /1 segment without a start/]);
  const { said } = sameModel(write(changed((doc) => { doc.Segments = []; doc.Anchors = [['a', 'P1'], ['b', 'P1'], ['b', 'P2'], ['c', 'P2']].map(([key, componentId], i) => ({ id: `${i}`, componentId, role: `EP${(i % 2) + 1}`, point: PLACES[key] })); }), 'v3'), [/2 parts without a segment/]);
  assert.doesNotMatch(said, /Left out/);
  const empty = openUxmlText('<UXML schemaVersion="v9"/>', { fileName: 'x' });
  assert.equal(empty.stageModel.primitives.length, 0); assert.ok(empty.uxmlNotes.some((note) => /UXML_HAS_NO_ROUTE/.test(note.message)));
});

test('the form for UXML to CII says what was assumed', () => {
  const doc = toPipingDocument(parseUxml(write(model(), 'v3')));
  assert.match(doc.header.readWith[0], /"v3"/);
  assert.equal(doc.segments.length, 2); assert.equal(serializeUxml(doc).includes('uxml-topology-v1'), true);
  assert.equal('readWith' in toPipingDocument(parseUxml(write(model()))).header, false);
});

test('a text that is no UXML, or is cut short, is still refused', () => {
  assert.throws(() => parseUxml('<html><body/></html>'), /UXML_NOT_A_UXML_FILE/);
  assert.throws(() => parseUxml(write(model(), 'v3').slice(0, -300)), /UXML_FILE_CUT_SHORT/);
});
