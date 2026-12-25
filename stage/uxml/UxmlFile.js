// Writes the uxml-topology-v1 text form and reads any version of it, see UxmlReading.js. Works in a worker: no DOMParser. Unknown
// sections are kept. Only a text that is no UXML, or is cut short, is refused.
import { asVersion1, some } from './UxmlReading.js';

export const UXML_SECTIONS = Object.freeze([['sources', 'Sources'], ['mappings', 'Mappings'], ['pipelines', 'Pipelines'], ['components', 'Components'], ['anchors', 'Anchors'], ['ports', 'Ports'], ['segments', 'Segments'], ['supports', 'Supports'], ['topologyHints', 'TopologyHints'], ['rayEvidence', 'RayEvidence'], ['lossContract', 'LossContract'], ['diagnostics', 'Diagnostics']]);
const SINGLES = Object.freeze([['header', 'Header'], ['units', 'Units'], ['adapter', 'Adapter']]);
const KEY_OF = new Map([...UXML_SECTIONS, ...SINGLES].map(([key, tag]) => [tag.toLowerCase(), key]));
const keyOf = (tag) => KEY_OF.get(tag.toLowerCase()), bare = (tag) => tag.replace(/^.*:/, '');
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
  let depth = 0, open = '', unread = 0, deeper = 0;
  const take = (tag, keep) => { const value = data(tag); if (value && typeof value === 'object') keep(value); else unread += 1; };
  for (const tag of tags(text)) {
    if (tag.close) { depth -= 1; if (depth === 1) open = ''; continue; }
    if (depth === 0) {
      if (bare(tag.name).toUpperCase() !== 'UXML') throw new UxmlFileError('UXML_NOT_A_UXML_FILE', `the file starts with <${tag.name}>`);
      doc.schemaVersion = tag.attributes.schemaVersion || ''; doc.profile = tag.attributes.profile || '';
    } else if (depth === 1 && ('data' in tag.attributes || (tag.single && Object.keys(tag.attributes).length))) {
      const name = bare(tag.name), key = keyOf(name);
      take(tag, (value) => { if (!key) doc.otherSections[name] = value; else if (Array.isArray(doc[key])) doc[key].push(...[].concat(value).filter((one) => one && typeof one === 'object')); else doc[key] = value; });
    } else if (depth === 1) {
      open = bare(tag.name);
      if (!keyOf(open)) doc.otherSections[open] ||= [];
    } else if (depth === 2) take(tag, (value) => { const key = keyOf(open), rows = key ? doc[key] : doc.otherSections[open]; if (Array.isArray(rows)) rows.push(value); else unread += 1; });
    else deeper += 1;
    if (!tag.single) depth += 1; else if (depth === 1) open = '';
  }
  if (depth !== 0 || !text.trim()) throw new UxmlFileError('UXML_FILE_CUT_SHORT', 'the closing </UXML> is missing');
  const odd = [];
  if (unread) odd.push(`Left out: ${some(unread, 'entry', 'entries')} of the file that cannot be read`);
  if (deeper) odd.push(`Left out: ${some(deeper, 'entry', 'entries')} inside other entries, where this viewer does not look`);
  return asVersion1(doc, text, odd);
}

// The record of an entry: the JSON in its data attribute, or its attributes when it has no such one. Null when it cannot be read.
function data(tag) {
  if (!('data' in tag.attributes)) return Object.keys(tag.attributes).length ? tag.attributes : null;
  try { return JSON.parse(tag.attributes.data); } catch { return null; }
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
