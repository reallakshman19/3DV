// Reads the attribute text (ATT) that E3D or PDMS writes beside an RVM, and joins it to the RVM's containers by name.
// Form: NEW <name>, lines "KEY:= value" (also several on one line, with &end& between them), END. Blocks lie inside each other.
export const ATTRIBUTE_FILE_NAME = /\.(att|txt)$/i;
const BLOCK = /^\s*NEW\s+(.+?)\s*$/, NOT_SET = /^(unset)?$/i;

export function isAttributeText(text) {
  return /^\uFEFF?\s*(CADC_Attributes_File|NEW\s)/i.test(String(text || '').slice(0, 400));
}

// name -> { attributes, owner }. A name that stands more than once cannot be joined, so its entry is null.
export function parseAttributeText(text) {
  const blocks = new Map(), open = [];
  let count = 0;
  for (const line of String(text || '').split(/\r\n|\n|\r/)) {
    const started = BLOCK.exec(line);
    if (started) {
      const name = plainName(started[1]), block = { attributes: {}, owner: open.at(-1) || null };
      blocks.set(name, blocks.has(name) ? null : block);
      open.push(block); count += 1;
    } else if (line.trim() === 'END') open.pop();
    else if (open.length) for (const part of line.split('&end&')) readPair(part, open.at(-1).attributes);
  }
  return { blocks, count };
}
function readPair(part, attributes) {
  const at = part.indexOf(':=');
  if (at < 0) return;
  const key = part.slice(0, at).trim().replace(/^:/, ''), value = part.slice(at + 2).trim();
  if (key && !NOT_SET.test(value)) attributes[key] = value;
}
function plainName(name) { return String(name || '').trim().replace(/\s+/g, ' ').replace(/^\//, ''); }

// Puts the attributes on the nodes of an RVM StageModel, and the points they state as statedPoints: world, in mm.
// Shapes and their numbers stay as they are.
export function joinAttributeText(model, text) {
  if (!isAttributeText(text)) throw new Error('It is not an E3D or PDMS attribute text: it does not start with NEW or CADC_Attributes_File.');
  const { blocks, count } = parseAttributeText(text), nodes = model.hierarchy.nodes;
  let matched = 0, repeated = 0;
  for (const node of nodes) {
    const block = blocks.get(plainName(node.name));
    if (block) { node.attributes = block.attributes; node.statedPoints = worldPoints(block); matched += 1; } else if (block === null) repeated += 1;
  }
  if (matched) { model.source.attAvailable = true; model.source.semanticSource = 'rvm+att'; }
  return { matched, repeated, nodes: nodes.length, blocks: count };
}

// "E 1200mm N 350.5mm D 20mm" -> [1200, 350.5, -20]. Null when an axis is missing, stands twice or is not in mm.
export function attributePoint(value) {
  const point = [null, null, null], parts = String(value || '').trim().split(/\s+/);
  if (parts.length !== 6) return null;
  for (let i = 0; i < 6; i += 2) {
    const axis = 'EWNSUD'.indexOf(parts[i].toUpperCase()), number = /^(-?\d+(?:\.\d+)?)mm$/i.exec(parts[i + 1]);
    if (parts[i].length !== 1 || axis < 0 || !number || point[axis >> 1] !== null) return null;
    point[axis >> 1] = axis % 2 ? -Number(number[1]) : Number(number[1]);
  }
  return point;
}

// Each POS and ORI is given in the axes of the owner, so a point goes up through all owners. Null when one of them cannot be read.
export const POINT_KEYS = Object.freeze(['APOS', 'LPOS', 'BPOS', 'POS']);
function worldPoints(block) {
  const points = {};
  for (const key of POINT_KEYS) {
    let point = attributePoint(block.attributes[key]);
    for (let owner = block.owner; owner && point; owner = owner.owner) point = outOf(owner.attributes, point);
    if (point) points[key] = point;
  }
  return points;
}
function outOf({ POS, ORI }, p) {
  const origin = POS ? attributePoint(POS) : [0, 0, 0], axes = ORI ? axesOf(ORI) : [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  return origin && axes && origin.map((v, i) => v + axes[0][i] * p[0] + axes[1][i] * p[1] + axes[2][i] * p[2]);
}
// "Y is N 30 W and Z is U" -> the directions of X, Y and Z.
function axesOf(text) {
  const found = /^Y is (.+) and Z is (.+)$/i.exec(text.trim()), y = found && direction(found[1]), z = found && direction(found[2]);
  return y && z ? [[y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]], y, z] : null;
}
// "N 30 W" is N turned 30 degrees towards W. "N 30 W 10 U" is that, turned 10 degrees towards U.
const COMPASS = { E: [1, 0, 0], W: [-1, 0, 0], N: [0, 1, 0], S: [0, -1, 0], U: [0, 0, 1], D: [0, 0, -1] };
function direction(text) {
  const [first, ...turns] = text.trim().toUpperCase().split(/\s+/);
  let way = COMPASS[first];
  for (let i = 0; way && i < turns.length; i += 2) {
    const angle = Number(turns[i]) * Math.PI / 180, to = COMPASS[turns[i + 1]];
    way = to && Number.isFinite(angle) ? way.map((v, k) => v * Math.cos(angle) + to[k] * Math.sin(angle)) : null;
  }
  return way || null;
}

// The support type as the attributes state it in words or by the letters of the standard, such as LS- for a line stop.
// A stop on a wear pad is a stop, so the words for a rest come last. Other texts stay as they are and are not guessed.
const SUPPORT_TYPES = [
  ['LINESTOP', /^LS-|\b(LINE|PIPE|AXIAL|LIMIT) ?STOP\b|\bDIRECTIONAL ANCHOR\b/],
  ['GUIDE', /^PG-|\bGUIDE\b/],
  ['ANCHOR', /\bANCHOR\b/],
  ['SPRING', /\bSPRING\b/],
  ['REST', /^(REST$|SH-|BP-|WP-|W\.PAD)|\bPIPE[ -]REST\b|\b(BEARING|WEAR) (PLATE|PAD)\b|\bPIPE SHOE\b/],
];
export function supportFromAttributes(attributes = {}) {
  const words = [attributes.CMPSUPTYPE, attributes.MDSSUPPTYPE, attributes.DTXR].map((value) => String(value || '').trim());
  for (const [kind, form] of SUPPORT_TYPES) if (words.some((word) => form.test(word.toUpperCase()))) return { kind, gapMm: gapOf(attributes.CMPSUPGAP) };
  return { kind: words.find((word) => /[A-Z]/i.test(word)) || '', gapMm: gapOf(attributes.CMPSUPGAP) };
}
function gapOf(value) { const found = /^(\d+(?:\.\d+)?) ?mm( GAP)?$/i.exec(String(value || '').trim()); return found ? Number(found[1]) : null; }
