/**
 * Functionality: opens and saves UXML in the two packed forms that SteelSections uses. `.uxml.gz` (also `.uxmlgz`) is the UXML text
 * as gzip. `.uxmlz` is a ZIP with a manifest.json, the model as model.uxml, and drawings, quantities or results beside it.
 * Parameters: the bytes of a file, of any of these forms or plain text: the first bytes decide, not the name. Or the UXML text to save.
 * Outputs: { text, notes } on reading, where a note names what else the package holds; the bytes of the file on saving.
 * Fallback: a package of another version, without a manifest, or changed after its manifest was made is opened with a warning. Only a
 * file that is damaged, cut short, locked or too large is refused, with the reason.
 */

const MANIFEST = 'manifest.json', MODEL = 'model.uxml', FORMAT = 'steel-sections/uxmlz-v1';
const MAX_BYTES = 512 * 1024 * 1024; // A text can hardly be longer in a browser. It also stops a small file that unpacks without end.
export const STEEL_SECTIONS_MAX_BYTES = 64 * 1024 * 1024; // The longest UXML that SteelSections opens.
const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50, UTF8_NAMES = 0x800, STORED = 0, DEFLATED = 8, YEAR_1980 = 33;
export const READ_ANYWAY = 'UXML_READ_ANYWAY'; // The code of the notes about what was assumed to open a file at all. They are also said when it opens.
const warning = (message) => ({ severity: 'warning', code: READ_ANYWAY, message });
const toBytes = (text) => new TextEncoder().encode(text);

export class UxmlPackageError extends Error {
  constructor(code, detail) { super(detail); this.name = 'UxmlPackageError'; this.code = code; }
}
const refuse = (code, detail) => { throw new UxmlPackageError(code, detail); };

// The name of a file without its extension. `.uxml.gz` counts as one.
export function fileStem(name) { return String(name).replace(/(\.uxml\.gz|\.[^.]+)$/i, ''); }

export async function readUxmlBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes[0] === 0x1f && bytes[1] === 0x8b) return { text: textOf(await unpack(bytes, 'gzip', MAX_BYTES, 'the file')), notes: [] };
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return readPackage(bytes);
  return { text: textOf(bytes), notes: [] };
}

export function gzipUxml(text) { return pipe(toBytes(text), new CompressionStream('gzip')); }

export async function packUxml(text) {
  const model = toBytes(text), sha256 = await sha256Of(model);
  if (!sha256) refuse('UXML_PACKAGE_NOT_MADE', 'the browser gives no SHA-256 here, which a package must state. It does on https and on localhost');
  const manifest = { format: FORMAT, model: MODEL, metadata: { scope: 'PLANT_MODEL', modelSha256: sha256 }, entries: [{ path: MODEL, role: 'model', mediaType: 'application/xml', label: 'Model saved by 3D Plant Viewer', bytes: model.length, sha256 }] };
  return zip([[MANIFEST, toBytes(JSON.stringify(manifest, null, 2))], [MODEL, model]]);
}

async function readPackage(bytes) {
  const entries = directoryOf(bytes), manifestEntry = entries.get(MANIFEST), notes = []; let manifest = null;
  if (manifestEntry) try { manifest = JSON.parse(textOf(await contentOf(bytes, manifestEntry))); } catch { notes.push(warning(`The ${MANIFEST} of the package cannot be read`)); }
  else notes.push(warning(`The package has no ${MANIFEST}, so nothing says whether its model is complete`));
  if (manifest && manifest.format !== FORMAT) notes.push(warning(`The package is of the form "${manifest.format || 'not stated'}". This viewer knows "${FORMAT}"`));
  const listed = Array.isArray(manifest?.entries) ? manifest.entries.filter((one) => one && typeof one === 'object') : [], stated = listed.find((one) => one.path === manifest.model && entries.has(one.path)) || listed.find((one) => one.role === 'model' && entries.has(one.path));
  const entry = entries.get(stated?.path) || entries.get(MODEL) || largestUxml([...entries.values()]);
  if (!entry) refuse('UXML_PACKAGE_NO_MODEL', 'there is no UXML in it');
  if (manifest && !stated) notes.push(warning(`The manifest names no model that is in the package. ${entry.name} was opened`));
  const model = await contentOf(bytes, entry), sha256 = await sha256Of(model);
  if (sha256 && stated?.sha256 && sha256 !== stated.sha256) notes.push(warning('The model was changed after the manifest of the package was made (SHA-256 differs)'));
  const labels = new Map(listed.map((one) => [one.path, one.label])), others = [...entries.keys()].filter((name) => name !== MANIFEST && name !== entry.name && !name.endsWith('/')).map((name) => labels.get(name) || name);
  if (others.length) notes.push({ severity: 'info', code: 'UXML_PACKAGE_HOLDS_MORE', message: `Also in this package, not opened here and not in what is saved here: ${others.join('; ')}` });
  return { text: textOf(model), notes };
}
function largestUxml(entries) { return entries.filter(({ name }) => /\.uxml$/i.test(name)).sort((a, b) => b.size - a.size)[0]; }

// The list at the end of a ZIP says where each file starts. A comment can follow it.
function directoryOf(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), entries = new Map();
  let end = bytes.length - 22; while (end >= 0 && end > bytes.length - 65558 && view.getUint32(end, true) !== END) end -= 1;
  if (end < 0 || view.getUint32(end, true) !== END) refuse('UXML_PACKAGE_CUT_SHORT', 'the end of the package is missing');
  let at = view.getUint32(end + 16, true);
  for (let left = view.getUint16(end + 10, true); left > 0; left -= 1) {
    if (at + 46 > end || view.getUint32(at, true) !== CENTRAL) refuse('UXML_PACKAGE_DAMAGED', 'its list of files is damaged');
    const nameLength = view.getUint16(at + 28, true), name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    if (entries.has(name)) refuse('UXML_PACKAGE_DAMAGED', `it holds ${name} twice`);
    entries.set(name, { name, flags: view.getUint16(at + 8, true), method: view.getUint16(at + 10, true), crc: view.getUint32(at + 16, true), packed: view.getUint32(at + 20, true), size: view.getUint32(at + 24, true), start: view.getUint32(at + 42, true) });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return entries;
}

async function contentOf(bytes, { name, flags, method, crc, packed, size, start }) {
  if (flags & 1) refuse('UXML_PACKAGE_LOCKED', 'it has a password');
  if (method !== STORED && method !== DEFLATED) refuse('UXML_PACKAGE_METHOD_UNKNOWN', `${name} is packed in a way this viewer does not read (method ${method})`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (start + 30 > bytes.length || view.getUint32(start, true) !== LOCAL) refuse('UXML_PACKAGE_DAMAGED', `${name} is not where the package says it is`);
  const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true), body = bytes.subarray(from, from + packed);
  const content = method === STORED ? body : await unpack(body, 'deflate-raw', Math.min(size, MAX_BYTES), name);
  if (content.length !== size || crc32(content) !== crc) refuse('UXML_PACKAGE_DAMAGED', `${name} in it is damaged`);
  return content;
}

async function zip(files) {
  const parts = [], list = []; let offset = 0;
  const header = (signature, fields) => { const bytes = new Uint8Array(4 + fields.reduce((sum, [, width]) => sum + width, 0)), view = new DataView(bytes.buffer); view.setUint32(0, signature, true); let at = 4; for (const [value, width] of fields) { if (width === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true); at += width; } return bytes; };
  for (const [path, content] of files) {
    const name = toBytes(path), body = await pipe(content, new CompressionStream('deflate-raw'));
    const both = [[UTF8_NAMES, 2], [DEFLATED, 2], [0, 2], [YEAR_1980, 2], [crc32(content), 4], [body.length, 4], [content.length, 4], [name.length, 2], [0, 2]];
    const local = header(LOCAL, [[20, 2], ...both]);
    parts.push(local, name, body); list.push(header(CENTRAL, [[20, 2], [20, 2], ...both, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), name);
    offset += local.length + name.length + body.length;
  }
  const listSize = list.reduce((sum, part) => sum + part.length, 0), end = header(END, [[0, 2], [0, 2], [files.length, 2], [files.length, 2], [listSize, 4], [offset, 4], [0, 2]]);
  return joined([...parts, ...list, end]);
}

async function unpack(bytes, form, limit, name) {
  try { return await pipe(bytes, new DecompressionStream(form), limit); } catch (error) {
    if (error instanceof UxmlPackageError) throw error;
    return refuse('UXML_PACKAGE_DAMAGED', `${name} is damaged or cut short`);
  }
}

async function pipe(bytes, stream, limit = Infinity) {
  const chunks = [], reader = new Blob([bytes]).stream().pipeThrough(stream).getReader(); let size = 0;
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    size += read.value.length;
    if (size > limit) { reader.cancel().catch(() => {}); refuse('UXML_PACKAGE_TOO_LARGE', limit < MAX_BYTES ? 'it unpacks to more than it says' : `it unpacks to more than ${MAX_BYTES / 1024 / 1024} MB`); }
    chunks.push(read.value);
  }
  return joined(chunks);
}

function joined(chunks) {
  const all = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0)); let at = 0;
  for (const chunk of chunks) { all.set(chunk, at); at += chunk.length; }
  return all;
}

// UTF-8, or UTF-16 with its mark at the start, or else the code page of an older PC.
function textOf(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

async function sha256Of(bytes) {
  const { subtle } = globalThis.crypto || {}; // Only on https and localhost.
  return subtle ? Array.from(new Uint8Array(await subtle.digest('SHA-256', bytes)), (byte) => byte.toString(16).padStart(2, '0')).join('') : '';
}

let crcTable;
function crc32(bytes) {
  crcTable ||= Uint32Array.from({ length: 256 }, (_, value) => { let crc = value; for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1; return crc; });
  let crc = 0xffffffff; for (let i = 0; i < bytes.length; i += 1) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
