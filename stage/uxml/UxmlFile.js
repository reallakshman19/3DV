// Reads and writes the uxml-topology-v1 text form, and reads the v2.1 form of SteelSections. Works in a worker: no DOMParser. Unknown sections are kept.
import { STRUCTURAL_VERSION, structuralAsV1 } from './StructuralUxml.js';

export const UXML_SECTIONS = Object.freeze([['sources', 'Sources'], ['mappings', 'Mappings'], ['pipelines', 'Pipelines'], ['components', 'Components'], ['anchors', 'Anchors'], ['ports', 'Ports'], ['segments', 'Segments'], ['supports', 'Supports'], ['topologyHints', 'TopologyHints'], ['rayEvidence', 'RayEvidence'], ['lossContract', 'LossContract'], ['diagnostics', 'Diagnostics']]);
const SINGLES = Object.freeze([['header', 'Header'], ['units', 'Units'], ['adapter', 'Adapter']]);
const KEY_OF = new Map([...UXML_SECTIONS, ...SINGLES].map(([key, tag]) => [tag, key]));
const ENTITIES = { quot: '"', apos: "'", lt: '<', gt: '>', amp: '&' };

export class UxmlFileError extends Error {
  constructor(code, detail) { super(`${code}: ${detail}`); this.name = 'UxmlFileError'; this.code = code; }
}

export function isUxmlText(text) { return /^\uFEFF?\s*</.test(String(text || '').slice(0, 200)); }

export function serializeUxml(doc) {
  if (doc.savedText) return doc.savedText;
  const item = (tag, value, pad) => `${pad}<${tag} data="${encode(JSON.stringify(value))}"/>`;
  const section = (tag, values) => [`  <${tag}>`, ...(values || []).map((value) => item('Item', value, '    ')), `  </${tag}>`];
  // No XML declaration: readers in use expect the text to start with <UXML. Without one, XML is UTF-8.
  return [`<UXML schemaVersion="uxml-topology-v1" profile="${encode(doc.profile || 'UXML-TOPOLOGY-FULL')}">`,
    ...SINGLES.filter(([key]) => doc[key]).map(([key, tag]) => item(tag, doc[key], '  ')),
    ...UXML_SECTIONS.flatMap(([key, tag]) => section(tag, doc[key])),
    ...Object.entries(doc.otherSections || {}).flatMap(([tag, value]) => (Array.isArray(value) ? section(tag, value) : [item(tag, value, '  ')])), '</UXML>'].join('\n');
}

export function parseUxml(source) {
  const text = String(source || ''), doc = { schemaVersion: '', profile: '', otherSections: {} };
  for (const [key] of UXML_SECTIONS) doc[key] = [];
  let depth = 0, open = '';
  for (const tag of tags(text)) {
    if (tag.close) { depth -= 1; if (depth === 1) open = ''; continue; }
    if (depth === 0) {
      if (tag.name !== 'UXML') throw new UxmlFileError('UXML_NOT_A_UXML_FILE', `the file starts with <${tag.name}>`);
      doc.schemaVersion = tag.attributes.schemaVersion || ''; doc.profile = tag.attributes.profile || '';
      if (![STRUCTURAL_VERSION, 'uxml-topology-v1'].includes(doc.schemaVersion)) throw new UxmlFileError('UXML_VERSION_NOT_SUPPORTED', doc.schemaVersion || 'no schemaVersion');
    } else if (depth === 1 && 'data' in tag.attributes) {
      const key = KEY_OF.get(tag.name);
      if (key) doc[key] = data(tag); else doc.otherSections[tag.name] = data(tag);
    } else if (depth === 1) {
      open = tag.name;
      if (!KEY_OF.has(open)) doc.otherSections[open] ||= [];
    } else if (depth === 2 && 'data' in tag.attributes) (doc[KEY_OF.get(open)] || doc.otherSections[open]).push(data(tag));
    if (!tag.single) depth += 1; else if (depth === 1) open = '';
  }
  if (depth !== 0 || !doc.schemaVersion) throw new UxmlFileError('UXML_FILE_CUT_SHORT', 'the closing </UXML> is missing');
  return doc.schemaVersion === STRUCTURAL_VERSION ? structuralAsV1(doc, text) : doc;
}

function data(tag) {
  try { return JSON.parse(tag.attributes.data); } catch (error) { throw new UxmlFileError('UXML_DATA_NOT_JSON', `<${tag.name}>: ${error.message}`); }
}
function encode(value) { return String(value).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&apos;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
function decode(value) {
  return value.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : ENTITIES[name] ?? all));
}

function* tags(text) {
  const name = /[\w.:-]+/y, gap = /\s*/y;
  const skip = (from, end) => { const to = text.indexOf(end, from); if (to < 0) throw new UxmlFileError('UXML_FILE_CUT_SHORT', `no ${end} after character ${from}`); return to + end.length; };
  const word = (at) => { name.lastIndex = at; return name.exec(text)?.[0] || ''; };
  const space = (at) => { gap.lastIndex = at; gap.exec(text); return gap.lastIndex; };
  for (let i = text.indexOf('<'); i >= 0; i = text.indexOf('<', i)) {
    if (text.startsWith('<!--', i)) { i = skip(i, '-->'); continue; }
    if (text[i + 1] === '?' || text[i + 1] === '!') { i = skip(i, '>'); continue; }
    const close = text[i + 1] === '/', label = word(i + (close ? 2 : 1)), attributes = {};
    if (!label) throw new UxmlFileError('UXML_NOT_XML', `character ${i}`);
    let j = space(i + (close ? 2 : 1) + label.length);
    while (text[j] !== '>' && text[j] !== '/') {
      const key = word(j), quote = text[space(space(j + key.length) + 1)], from = space(space(j + key.length) + 1) + 1;
      if (!key || (quote !== '"' && quote !== "'")) throw new UxmlFileError('UXML_NOT_XML', `character ${j}`);
      j = skip(from, quote);
      attributes[key] = decode(text.slice(from, j - 1));
      j = space(j);
    }
    const single = text[j] === '/';
    i = skip(j, '>');
    yield { name: label, close, single, attributes };
  }
}
