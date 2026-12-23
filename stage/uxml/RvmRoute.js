import { TYPE_MAP } from '../export/JsonViewerUxmlGeometry.js';

// Turns an RVM StageModel (shapes and container names, no attributes) into a source model with route end points.
// Every point comes from a shape's matrix and sizes. A box around a shape is never used as an end point.
const TYPED_NAME = /^\s*([A-Za-z]+)\s+\d+\s+of\s+(.+?)\s*$/;
const TYPE_WORDS = Object.freeze({ TUBING: 'TUBI', INSTRUMENT: 'INST', ATTACHMENT: 'ATTA', FBLIND: 'FBLI' });
const PARALLEL = Math.cos((0.5 * Math.PI) / 180);
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], size = (a) => Math.hypot(...a), unit = (a) => a.map((v) => v / size(a));
const text = (p) => JSON.stringify({ x: p[0], y: p[1], z: p[2] });

export function buildRvmRouteSource(model) {
  const toMm = { m: 1000, mm: 1 }[model?.source?.units];
  if (!toMm) throw new Error(`RVM units are not known: ${model?.source?.units}`);
  const nodes = model.hierarchy.nodes, children = new Map(), shapes = new Map(), notExported = [];
  for (const node of nodes) push(children, node.parentId, node);
  for (const primitive of model.primitives) push(shapes, primitive.nodeId, primitive);
  const branchNames = new Set(nodes.map((node) => TYPED_NAME.exec(node.name)?.[2]).filter((owner) => /^BRANCH\b/i.test(owner || '')).flatMap((owner) => [owner, owner.replace(/^BRANCH\s+/i, '')]));
  const isBranch = (node) => { const typed = TYPED_NAME.exec(node.name); return typed ? /^BRANCH$/i.test(typed[1]) : branchNames.has(node.name.trim()) || /\/B\d+$/.test(node.name); };
  const items = [], branches = nodes.filter(isBranch), used = new Set();
  for (const branch of branches) {
    for (const shape of shapes.get(branch.id) || []) {
      used.add(shape.id);
      const piece = pieceOf(shape, toMm);
      if (piece?.line) items.push({ id: `${shape.id}:route`, branch, name: `PIPE ${items.length + 1} of ${branch.name}`, word: 'PIPE', type: 'PIPE', shapeIds: [shape.id], pieces: [piece], tube: true });
      else notExported.push({ nodeId: branch.id, name: branch.name, reason: `a ${shape.nativeKind} directly in the branch is not a straight pipe` });
    }
    for (const node of children.get(branch.id) || []) {
      const all = below(node, children).flatMap((n) => shapes.get(n.id) || []);
      all.forEach((shape) => used.add(shape.id));
      const word = (TYPED_NAME.exec(node.name)?.[1] || '').toUpperCase(), type = TYPE_WORDS[word] || word;
      items.push({ id: node.id, branch, name: node.name, word, type: TYPE_MAP[type] ? type : 'RIGID', typeKnown: Boolean(TYPE_MAP[type]), shapeIds: all.map((s) => s.id), pieces: all.map((s) => pieceOf(s, toMm)).filter(Boolean) });
    }
  }
  const tolerance = joinTolerance(items), ends = endIndex(items, tolerance.mm);
  for (const item of items) locate(item, items, ends);
  splitPipesAtOlets(items);
  const joins = joinEnds(items, tolerance.mm);
  const routed = [];
  for (const item of items) {
    if (item.problem || item.note) notExported.push({ nodeId: item.id, name: item.name, reason: item.problem || item.note });
    routed.push(sourceNode(item));
  }
  const loose = model.primitives.filter((primitive) => !used.has(primitive.id)).length;
  if (loose) notExported.push({ nodeId: model.hierarchy.rootId, name: '', count: loose, reason: 'shapes outside any pipe branch, such as steel or equipment' });
  const itemIds = new Set(items.map((item) => item.id));
  const tree = nodes.filter((node) => !itemIds.has(node.id)).map((node) => (isBranch(node) ? { ...node, kind: 'BRANCH', attributes: branchAttributes(node, items) } : { ...node, kind: node.kind || 'GROUP', attributes: node.attributes || {} }));
  return {
    model: { schema: model.schema, source: { ...model.source, units: 'mm', axes: { up: '+Z' }, joinCoincidentEnds: true }, hierarchy: { rootId: model.hierarchy.rootId, nodes: [...tree, ...routed] }, primitives: [], components: [], diagnostics: model.diagnostics },
    notExported, joins: { ...joins, toleranceMm: tolerance.mm, numberStepMm: tolerance.stepMm },
  };
}

function push(map, key, value) { if (!map.has(key)) map.set(key, []); map.get(key).push(value); }
function below(node, children) { return [node, ...(children.get(node.id) || []).flatMap((child) => below(child, children))]; }

// The straight line or the arc along the middle of one shape, in mm.
function pieceOf(primitive, toMm) {
  const m = primitive?.transform?.matrix3x4, p = primitive?.nativeParams || {}, code = Number(primitive?.nativeCode);
  if (!primitive.geometryDecoded || ![4, 7, 8].includes(code)) return null;
  const [x, y, z] = [0, 3, 6].map((i) => unit(m.slice(i, i + 3))), centre = m.slice(9, 12).map((v) => v * toMm);
  if (code === 4) {
    const radius = p.offset * toMm, a = p.angleRad;
    const at = (t) => add(add(centre, x, radius * Math.cos(t)), y, radius * Math.sin(t));
    const start = at(0), reach = radius * Math.tan(a / 2);
    return { line: false, a: start, b: at(a), corner: a < Math.PI - 1e-3 ? add(start, y, reach) : null, ra: p.radius * toMm, rb: p.radius * toMm, bendRadius: radius };
  }
  const shift = code === 7 ? add(x.map((v) => (v * p.offsetX) / 2), y, p.offsetY / 2) : [0, 0, 0];
  const half = add(z.map((v) => (v * p.height) / 2), shift).map((v) => v * toMm);
  const ra = (code === 8 ? p.radius : p.radiusBottom) * toMm, rb = (code === 8 ? p.radius : p.radiusTop) * toMm;
  return size(half) > 1e-3 ? { line: true, a: sub(centre, half), b: add(centre, half), ra, rb } : null;
}

// RVM numbers are 32-bit. Far from the origin their step grows, so the tolerance follows it.
function joinTolerance(items) {
  const largest = items.reduce((max, item) => item.pieces.reduce((m, piece) => Math.max(m, ...piece.a.map(Math.abs), ...piece.b.map(Math.abs)), max), 1);
  const stepMm = 2 ** (Math.floor(Math.log2(largest / 1000)) - 23) * 1000;
  return { stepMm, mm: Math.max(0.5, 4 * stepMm) };
}

function endIndex(items, tolerance) {
  const grid = new Map(), cell = (p) => p.map((v) => Math.floor(v / tolerance));
  for (const item of items) for (const piece of item.pieces) for (const point of [piece.a, piece.b]) push(grid, cell(point).join(), { point, item });
  return (point, own) => {
    const [i, j, k] = cell(point);
    for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (let c = k - 1; c <= k + 1; c += 1) for (const other of grid.get([a, b, c].join()) || []) if (other.item !== own && size(sub(other.point, point)) <= tolerance) return true;
    return false;
  };
}

// Straight pieces on one common line are one run, from its first to its last end.
function runsOf(item, touches) {
  const runs = [];
  for (const piece of item.pieces.filter((p) => p.line)) {
    const direction = unit(sub(piece.b, piece.a));
    const run = runs.find((r) => Math.abs(dot(r.direction, direction)) > PARALLEL && size(offLine(sub(piece.a, r.origin), r.direction)) < 1);
    if (run) run.pieces.push(piece); else runs.push({ direction, origin: piece.a, pieces: [piece] });
  }
  for (const run of runs) {
    const ends = run.pieces.flatMap((p) => [{ point: p.a, radius: p.ra }, { point: p.b, radius: p.rb }]).sort((p, q) => dot(sub(p.point, run.origin), run.direction) - dot(sub(q.point, run.origin), run.direction));
    run.start = ends[0]; run.end = ends.at(-1);
    run.touching = Number(touches(run.start.point, item)) + Number(touches(run.end.point, item));
    run.length = size(sub(run.end.point, run.start.point));
  }
  return runs.sort((p, q) => q.touching - p.touching || q.length - p.length);
}
function offLine(v, direction) { return add(v, direction, -dot(v, direction)); }

function locate(item, items, touches) {
  if (TYPE_MAP[item.type] === 'SUPPORT') { item.problem = 'a support in an RVM does not state its type or its point'; return; }
  const arcs = item.pieces.filter((piece) => !piece.line);
  if (TYPE_MAP[item.type] === 'ELBOW' && arcs.length === 1) {
    Object.assign(item, { start: arcs[0].a, end: arcs[0].b, centre: arcs[0].corner, od: 2 * arcs[0].ra });
    if (item.pieces.length > 1) item.note = `${item.pieces.length - 1} straight piece(s) beside its arc`;
    return;
  }
  const runs = runsOf(item, touches);
  if (!runs.length) { item.problem = 'its shapes have no straight middle line'; return; }
  if (TYPE_MAP[item.type] === 'OLET') { locateOlet(item, items, runs); return; }
  const run = runs[0];
  Object.assign(item, { start: run.start.point, end: run.end.point, od: 2 * run.start.radius, outletOd: 2 * run.end.radius });
  if (TYPE_MAP[item.type] !== 'TEE') return;
  const leg = runs.find((other) => other !== run && Math.abs(dot(other.direction, run.direction)) < PARALLEL);
  if (!leg) { item.note = 'no branch leg among its shapes'; return; }
  item.centre = closestOnLine(run, leg);
  const far = [leg.start, leg.end].sort((p, q) => size(sub(q.point, item.centre)) - size(sub(p.point, item.centre)))[0];
  Object.assign(item, { branchEnd: far.point, branchOd: 2 * far.radius });
}

function locateOlet(item, items, runs) {
  const leg = runs[0], candidates = [];
  for (const pipe of items) if (pipe.tube && pipe.branch === item.branch) {
    const piece = pipe.pieces[0], along = unit(sub(piece.b, piece.a));
    if (Math.abs(dot(along, leg.direction)) > PARALLEL) continue;
    const point = closestOnLine({ origin: piece.a, direction: along }, leg), station = dot(sub(point, piece.a), along);
    const miss = size(offLine(sub(point, leg.origin), leg.direction));
    if (miss < 1 && station > -1 && station < size(sub(piece.b, piece.a)) + 1) candidates.push({ point, od: 2 * piece.ra, reach: Math.min(size(sub(point, leg.start.point)), size(sub(point, leg.end.point))) });
  }
  const host = candidates.sort((p, q) => p.reach - q.reach)[0];
  if (!host || host.reach > host.od) { item.problem = 'no pipe of its own branch lies under it'; return; }
  const far = [leg.start, leg.end].sort((p, q) => size(sub(q.point, host.point)) - size(sub(p.point, host.point)))[0];
  Object.assign(item, { start: host.point, end: host.point, centre: host.point, branchEnd: far.point, branchOd: 2 * far.radius, od: host.od });
}

// Point on the first line that is nearest to the second line.
function closestOnLine(first, second) {
  const w = sub(first.origin, second.origin), b = dot(first.direction, second.direction), d = dot(first.direction, w), e = dot(second.direction, w);
  return add(first.origin, first.direction, (b * e - d) / (1 - b * b));
}

function splitPipesAtOlets(items) {
  for (const olet of items.filter((item) => TYPE_MAP[item.type] === 'OLET' && item.centre)) {
    const pipe = items.find((item) => item.tube && item.branch === olet.branch && inside(olet.centre, item));
    if (!pipe) continue;
    items.push({ ...pipe, id: `${pipe.id}+${olet.id}`, start: olet.centre, name: `${pipe.name} (after ${olet.name})` });
    pipe.end = olet.centre;
  }
}
function inside(point, pipe) {
  const along = sub(pipe.end, pipe.start), length = size(along), station = dot(sub(point, pipe.start), along) / length;
  return station > 1 && station < length - 1 && size(offLine(sub(point, pipe.start), unit(along))) < 1;
}

// Ends within the tolerance get one common point. The largest move is reported.
function joinEnds(items, tolerance) {
  const grid = new Map(), cell = (p) => p.map((v) => Math.floor(v / tolerance));
  let joined = 0, largestGapMm = 0;
  const settle = (point) => {
    const [i, j, k] = cell(point);
    let best = null;
    for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (let c = k - 1; c <= k + 1; c += 1) for (const other of grid.get([a, b, c].join()) || []) {
      const gap = size(sub(other, point));
      if (gap <= tolerance && (!best || gap < best.gap)) best = { point: other, gap };
    }
    if (!best) { push(grid, cell(point).join(), point); return point; }
    joined += 1; largestGapMm = Math.max(largestGapMm, best.gap);
    return best.point;
  };
  for (const item of items) for (const key of ['centre', 'start', 'end', 'branchEnd']) if (item[key] && !(key === 'centre' && TYPE_MAP[item.type] === 'ELBOW')) item[key] = settle(item[key]);
  return { joined, largestGapMm };
}

const mm = (value) => Math.round(value * 1000) / 1000;
function sourceNode(item) {
  const attributes = { TYPE: item.type, SOURCE_TYPE_WORD: item.word, SOURCE_SHAPE_IDS: item.shapeIds.join(' ') };
  if (item.typeKnown === false) attributes.TYPE_NOT_STATED = 'true';
  if (item.note) attributes.ROUTE_NOTE = item.note;
  if (item.start) { attributes.APOS = text(item.start); attributes.LPOS = text(item.end); attributes.OUTSIDE_DIAMETER_MM = mm(item.od); }
  if (item.centre) attributes.POS = text(item.centre);
  if (item.branchEnd) { attributes.BPOS = text(item.branchEnd); attributes.BRANCH_OD_MM = mm(item.branchOd); }
  if (TYPE_MAP[item.type] === 'REDUCER' && item.outletOd) attributes.OUTLET_OD_MM = mm(item.outletOd);
  return { id: item.id, parentId: item.branch.id, name: item.name, path: `${item.branch.path}/${item.name}`, kind: item.type, componentIds: [], primitiveIds: item.shapeIds, attributes, diagnostics: [] };
}
function branchAttributes(branch, items) {
  const name = branch.name.replace(/^BRANCH\s+(?=\/)/i, '');
  return { TYPE: 'BRANCH', NAME: name, ITEMS: String(items.filter((item) => item.branch === branch).length) };
}
