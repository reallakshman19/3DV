import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crc32, gunzipSync, gzipSync, inflateRawSync } from 'node:zlib';
import { serializeUxml } from '../stage/uxml/UxmlFile.js';
import { openUxmlText } from '../stage/uxml/UxmlPipeline.js';
import { fileStem, gzipUxml, packUxml, readUxmlBytes } from '../stage/uxml/UxmlPackage.js';

// tests/uxml/steel-sections.uxmlz was made by the SteelSections converter from its own synthetic example.
const PACKAGE = new Uint8Array(readFileSync(new URL('./uxml/steel-sections.uxmlz', import.meta.url)));
const TEXT = '<UXML schemaVersion="uxml-topology-v1" profile="UXML-TOPOLOGY-FULL">\n  <Header data="{&quot;note&quot;:&quot;Ø 100 – ok&quot;}"/>\n</UXML>';
const refused = (bytes, words) => assert.rejects(() => readUxmlBytes(bytes), (error) => { assert.match(error.message, words); assert.match(error.code, /^UXML_PACKAGE_/); return true; });
const at = (bytes, words) => Buffer.from(bytes).indexOf(words);

test('gzip gives the same text back, here and in other programs', async () => {
  const packed = await gzipUxml(TEXT);
  assert.equal(gunzipSync(packed).toString('utf8'), TEXT);
  assert.deepEqual(await readUxmlBytes(gzipSync(TEXT)), { text: TEXT, notes: [] });
  assert.equal((await readUxmlBytes(Buffer.from(TEXT))).text, TEXT);
  await refused(packed.slice(0, -9), /damaged or cut short/);
});

test('a saved package is a plain ZIP with the manifest first, and opens again', async () => {
  const packed = await packUxml(TEXT), view = new DataView(packed.buffer), size = view.getUint32(18, true), from = 30 + view.getUint16(26, true);
  const manifest = JSON.parse(inflateRawSync(packed.subarray(from, from + size)).toString('utf8'));
  assert.equal(Buffer.from(packed.subarray(30, from)).toString(), 'manifest.json');
  assert.equal(manifest.format, 'steel-sections/uxmlz-v1');
  assert.deepEqual(manifest.entries.map(({ path, role, mediaType, bytes }) => [path, role, mediaType, bytes]), [['model.uxml', 'model', 'application/xml', Buffer.byteLength(TEXT)]]);
  assert.equal(manifest.metadata.modelSha256, manifest.entries[0].sha256);
  assert.deepEqual(await readUxmlBytes(packed), { text: TEXT, notes: [] });
});

test('a package of SteelSections opens: its steel, a note of what else it holds, and the same text on saving', async () => {
  const { text, notes } = await readUxmlBytes(PACKAGE), { stageModel, uxml, uxmlKind, uxmlNotes } = openUxmlText(text, { fileName: 'steel.uxmlz' });
  assert.match(notes[0].message, /general arrangement/i);
  assert.equal(uxmlKind, 'uxml');
  assert.equal(stageModel.primitives.length, 3);
  const beam = stageModel.hierarchy.nodes.find((node) => node.name === 'G').attributes;
  assert.deepEqual([beam['STEEL-SECTION'], beam.MATERIAL, beam['STEEL-MASS-KG-PER-M']].map(String), ['S', 'S355', '10']);
  assert.ok(uxmlNotes.some(({ message }) => /thin round bars/.test(message)) && uxmlNotes.some(({ message }) => /Not drawn: .*connections/.test(message)));
  assert.equal(serializeUxml(uxml), text);
});

test('a damaged package is refused with the reason', async () => {
  const packed = await packUxml(TEXT), change = (offset, value) => { const bytes = packed.slice(); bytes[offset] = value; return bytes; };
  await refused(packed.slice(0, 200), /end of the package is missing/);
  await refused(change(at(packed, 'model.uxml') + 14, 0xff), /damaged/);
  await refused(change(packed.length - 22 - 56 + 8, 1), /password/); // The list ends with 56 bytes for the model.
});

test('a package whose list states a smaller size than it unpacks to is refused', async () => {
  const packed = await packUxml(TEXT), list = packed.length - 22 - 56, view = new DataView(packed.buffer);
  assert.equal(view.getUint32(list, true), 0x02014b50);
  view.setUint32(list + 24, 10, true);
  await refused(packed, /more than it says/);
});

test('.uxml.gz counts as one extension', () => {
  assert.deepEqual(['a.b.uxml.gz', 'a.uxmlz', 'a.uxmlgz', 'a.uxml', 'a.UXML.GZ', 'a'].map(fileStem), ['a.b', 'a', 'a', 'a', 'a', 'a']);
});

test('a package of another version, without a manifest, or with a changed model opens with a warning', async () => {
  const packed = await packUxml(TEXT), warned = async (bytes, words) => { const { text, notes } = await readUxmlBytes(bytes); assert.equal(text, TEXT); assert.deepEqual(notes.filter(({ severity }) => severity === 'warning').map(({ code }) => code), ['UXML_READ_ANYWAY']); assert.match(notes[0].message, words); };
  const bare = Buffer.from(packed); for (let i = at(bare, 'manifest.json'); i >= 0; i = bare.indexOf('manifest.json')) bare.write('anything.json', i);
  await warned(bare, /no manifest.json/);
  await warned(stored({ 'manifest.json': JSON.stringify({ format: 'steel-sections/uxmlz-v2', model: 'model.uxml', entries: [{ path: 'model.uxml', role: 'model' }] }), 'model.uxml': TEXT }), /uxmlz-v2/);
  await warned(stored({ 'manifest.json': JSON.stringify({ format: 'steel-sections/uxmlz-v1', model: 'model.uxml', entries: [{ path: 'model.uxml', role: 'model', sha256: '0'.repeat(64) }] }), 'model.uxml': TEXT }), /SHA-256 differs/);
  await warned(stored({ 'plant/area.uxml': TEXT }), /no manifest.json/);
  await refused(stored({ 'readme.txt': 'hello' }), /no UXML in it/);
});

// A ZIP as other programs write it, with nothing compressed.
function stored(files) {
  const parts = [], list = []; let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = Buffer.from(text), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(name.length, 26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt32LE(crc32(body), 16); entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(body.length, 24); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, Buffer.from(name), body); list.push(entry, Buffer.from(name)); offset += 30 + name.length + body.length;
  }
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(list.length / 2, 10); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...list, end]);
}
