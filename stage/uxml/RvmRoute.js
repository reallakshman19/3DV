import { TYPE_MAP } from '../export/JsonViewerUxmlGeometry.js';
import { supportFromAttributes } from '../parser/RvmAttributeText.js';

// Turns an RVM StageModel (shapes, container names and, if there is an attribute text, attributes) into a source model with
// route end points. Every end point comes from a shape's matrix and sizes, never from a box around a shape.
// Where the attributes state the ends, and most of them agree with the shapes, a part without clear shapes takes the stated ones.
// A support has no such shape. Its point is always the stated one.
const TYPED_NAME = /^\s*([A-Za-z]+)\s+\d+\s+of\s+(.+?)\s*$/;
const TYPE_WORDS = Object.freeze({ TUBING: 'TUBI', INSTRUMENT: 'INST', ATTACHMENT: 'ATTA', FBLIND: 'FBLI', BRAN: 'BRANCH' });
const PARALLEL = Math.cos((0.5 * Math.PI) / 180);
const GASKET_GAP_MM = 10; // E3D writes a gasket as an empty item. Its place is the gap between two faces, 3 mm in real files.
const OWN_SIZE = Object.freeze(['PIPE', 'ELBOW', 'TEE', 'REDUCER', 'OLET']); // Their shapes show the size of the pipe. A flange or valve shows its rim.
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], size = (a) => Math.hypot(...a), unit = (a) => a.map((v) => v / size(a));
const text = (p) => JSON.stringify({ x: p[0], y: p[1], z: p[2] });

export function buildRvmRouteSource(model) {
  const toMm = { m: 1000, mm: 1 }[model?.source?.units];
  if (!toMm) throw new Error(`RVM units are not known: ${model?.source?.units}`);
  const nodes = model.hierarchy.nodes, children = new Map(), shapes = new Map(), notExported = [];
  for (const node of nodes) push(children, node.parentId, node);
  for (const primitive of model.primitives) push(shapes, primitive.nodeId, primitive);
  const typeOf = typeReader(nodes), isBranch = (node) => typeOf(node).type === 'BRANCH';
  const items = [], branches = nodes.filter(isBranch), used = new Set();
  for (const branch of branches) {
    (shapes.get(branch.id) || []).forEach((shape) => used.add(shape.id));
    for (const shape of once(shapes.get(branch.id) || [])) {
      const piece = pieceOf(shape, toMm);
      if (piece?.line) items.push({ id: `${shape.id}:route`, branch, name: `PIPE ${items.length + 1} of ${branch.name}`, word: 'PIPE', type: 'PIPE', shapeIds: [shape.id], pieces: [piece], stated: {}, tube: true });
      else notExported.push({ nodeId: branch.id, name: branch.name, reason: `a ${shape.nativeKind} directly in the branch is not a straight pipe` });
    }
    for (const node of children.get(branch.id) || []) {
      const all = below(node, children).flatMap((n) => shapes.get(n.id) || []), different = once(all);
      all.forEach((shape) => used.add(shape.id));
      const { word, type } = typeOf(node);
      items.push({ id: node.id, branch, name: node.name, word, attributes: node.attributes, stated: node.statedPoints || {}, type: TYPE_MAP[type] ? type : 'RIGID', typeKnown: Boolean(TYPE_MAP[type]), shapeIds: all.map((s) => s.id), pieces: different.map((s) => pieceOf(s, toMm)).filter(Boolean), corners: facetCorners(different, toMm) });
    }
  }
  const tolerance = joinTolerance(items), ends = endIndex(items, tolerance.mm);
  for (const item of items) locate(item, items, ends);
  const stated = useStatedPoints(items, tolerance.mm);
  for (const branch of branches) locateBetween(items.filter((item) => item.branch === branch && !item.tube), tolerance.mm, items);
  const joins = joinEnds(items, tolerance.mm);
  for (const branch of branches) turnAlongFlow(items.filter((item) => item.branch === branch && item.start && item.start !== item.end));
  splitPipesAtOlets(items);
  const supports = placeSupports(items, tolerance.mm);
  setPipeSizes(items.filter((item) => item.start));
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
    notExported, joins: { ...joins, ...stated, ...supports, toleranceMm: tolerance.mm, numberStepMm: tolerance.stepMm },
  };
}

// The type of a container, from its attributes or else from a name such as "VALVE 1 of BRANCH /X".
export function typeReader(nodes) {
  const branchNames = new Set(nodes.map((node) => TYPED_NAME.exec(node.name)?.[2]).filter((owner) => /^BRANCH\b/i.test(owner || '')).flatMap((owner) => [owner, owner.replace(/^BRANCH\s+/i, '')]));
  return (node) => {
    const named = TYPED_NAME.exec(node.name)?.[1] || (branchNames.has(node.name.trim()) || /\/B\d+$/.test(node.name) ? 'BRANCH' : '');
    const word = String(node.attributes?.TYPE || named).toUpperCase();
    return { word, type: TYPE_WORDS[word] || word };
  };
}

function push(map, key, value) { if (!map.has(key)) map.set(key, []); map.get(key).push(value); }
// Real files hold most elbows twice, as two equal shapes in one item.
function once(shapes) {
  const seen = new Set();
  return shapes.filter((shape) => { const key = JSON.stringify([shape.nativeCode, shape.transform?.matrix3x4, shape.nativeParams]); return !seen.has(key) && seen.add(key); });
}
// World points, in mm, of an item drawn only as faces, such as a spectacle blind.
function facetCorners(shapes, toMm) {
  if (!shapes.length || shapes.some((shape) => Number(shape.nativeCode) !== 11)) return [];
  return shapes.flatMap((shape) => { const m = shape.transform.matrix3x4; return (shape.nativeParams?.facetGroup?.vertices || []).map((v) => [0, 1, 2].map((i) => (m[i] * v[0] + m[3 + i] * v[1] + m[6 + i] * v[2] + m[9 + i]) * toMm)); });
}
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
    const along = (t) => add(y.map((v) => v * Math.cos(t)), x, -Math.sin(t));
    return { line: false, a: start, b: at(a), outA: along(0).map((v) => -v), outB: along(a), corner: a < Math.PI - 1e-3 ? add(start, y, reach) : null, ra: p.radius * toMm, rb: p.radius * toMm, bendRadius: radius };
  }
  const shift = code === 7 ? add(x.map((v) => (v * p.offsetX) / 2), y, p.offsetY / 2) : [0, 0, 0];
  const half = add(z.map((v) => (v * p.height) / 2), shift).map((v) => v * toMm);
  const ra = (code === 8 ? p.radius : p.radiusBottom) * toMm, rb = (code === 8 ? p.radius : p.radiusTop) * toMm;
  return size(half) > 1e-3 ? { line: true, a: sub(centre, half), b: add(centre, half), outA: unit(half).map((v) => -v), outB: unit(half), ra, rb } : null;
}

// RVM numbers are 32-bit. Far from the origin their step grows, so the tolerance follows it.
function joinTolerance(items) {
  const largest = items.reduce((max, item) => item.pieces.reduce((m, piece) => Math.max(m, ...piece.a.map(Math.abs), ...piece.b.map(Math.abs)), max), 1);
  const stepMm = 2 ** (Math.floor(Math.log2(largest / 1000)) - 23) * 1000;
  return { stepMm, mm: Math.max(0.5, 4 * stepMm) };
}

// near: ends of other items at a point. meets: is there one, or one that looks at this end across a gasket?
function endIndex(items, tolerance) {
  const grid = new Map(), step = GASKET_GAP_MM + 1, cell = (p) => p.map((v) => Math.floor(v / step));
  for (const item of items) for (const piece of item.pieces) for (const [point, out] of [[piece.a, piece.outA], [piece.b, piece.outB]]) push(grid, cell(point).join(), { point, out, item });
  const around = (point, own) => {
    const [i, j, k] = cell(point), found = [];
    for (let a = i - 1; a <= i + 1; a += 1) for (let b = j - 1; b <= j + 1; b += 1) for (let c = k - 1; c <= k + 1; c += 1) for (const other of grid.get([a, b, c].join()) || []) if (other.item !== own) found.push(other);
    return found;
  };
  const near = (point, own) => around(point, own).filter((other) => size(sub(other.point, point)) <= tolerance);
  return { near, meets: (end, own) => near(end.point, own).length > 0 || around(end.point, own).some((other) => gapBetween(end, other) <= GASKET_GAP_MM) };
}
// The gap in mm between two ends on one line that look at each other. Infinite when they do not.
function gapBetween(end, other) {
  const way = sub(other.point, end.point), gap = dot(way, end.out);
  return gap > 0 && dot(end.out, other.out) < -PARALLEL && size(offLine(way, end.out)) < 1 ? gap : Infinity;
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
    const ends = run.pieces.flatMap((p) => [{ point: p.a, radius: p.ra, out: p.outA }, { point: p.b, radius: p.rb, out: p.outB }]).sort((p, q) => dot(sub(p.point, run.origin), run.direction) - dot(sub(q.point, run.origin), run.direction));
    const met = ends.filter((end) => touches.meets(end, item)), back = met.find((end) => dot(end.out, run.direction) < 0), front = met.findLast((end) => dot(end.out, run.direction) > 0);
    run.start = back || ends[0]; run.end = front || ends.at(-1);
    run.touching = Number(Boolean(back)) + Number(Boolean(front));
    run.length = size(sub(run.end.point, run.start.point));
  }
  return runs.sort((p, q) => q.touching - p.touching || q.length - p.length);
}
function offLine(v, direction) { return add(v, direction, -dot(v, direction)); }

function locate(item, items, touches) {
  if (TYPE_MAP[item.type] === 'SUPPORT') {
    item.problem = 'a support in an RVM does not state its type or its point. Open the attribute text (ATT) with the RVM';
    return;
  }
  const arcs = item.pieces.filter((piece) => !piece.line);
  if (TYPE_MAP[item.type] === 'ELBOW' && arcs.length === 1) {
    Object.assign(item, { start: arcs[0].a, end: arcs[0].b, startOut: arcs[0].outA, endOut: arcs[0].outB, centre: arcs[0].corner, od: 2 * arcs[0].ra });
    if (item.pieces.length > 1) item.note = `${item.pieces.length - 1} straight piece(s) beside its arc`;
    return;
  }
  const runs = runsOf(item, touches);
  if (!runs.length) { item.problem = TYPE_MAP[item.type] === 'GASKET' && !item.shapeIds.length ? 'a gasket at an open end: the file has no part on its other side' : 'its shapes have no straight middle line'; return; }
  if (TYPE_MAP[item.type] === 'OLET') { locateOlet(item, items, runs); return; }
  const run = runs[0];
  if (item.typeKnown === false) {
    if (!run.touching) { item.problem = 'its name states no pipe part and neither end meets one'; return; }
    if ([run.start, run.end].some((end) => liesOnPipe(touches.near(end.point, item)))) { item.problem = 'its name states no pipe part and it lies on a pipe, as a support does'; return; }
  }
  Object.assign(item, { start: run.start.point, end: run.end.point, startOut: run.direction.map((v) => -v), endOut: run.direction, od: 2 * run.start.radius, outletOd: 2 * run.end.radius });
  if (TYPE_MAP[item.type] !== 'TEE') return;
  const leg = runs.find((other) => other !== run && Math.abs(dot(other.direction, run.direction)) < PARALLEL);
  if (!leg) { item.note = 'no branch leg among its shapes'; return; }
  item.centre = closestOnLine(run, leg);
  const far = [leg.start, leg.end].sort((p, q) => size(sub(q.point, item.centre)) - size(sub(p.point, item.centre)))[0];
  Object.assign(item, { branchEnd: far.point, branchOut: unit(sub(far.point, item.centre)), branchOd: 2 * far.radius });
}
// An attribute text can leave out the zone that its points are measured from. The parts themselves show the shift: both ends of
// a part must give the same one, and nine in ten parts must agree. Without that agreement no stated point is used.
const AGREEMENT = 0.9;
function useStatedPoints(items, tolerance) {
  const shifts = items.filter((item) => item.start && item.stated.APOS && item.stated.LPOS).map((item) => shiftOf(item, tolerance)).filter(Boolean);
  if (!shifts.length) return {};
  const shift = [0, 1, 2].map((axis) => shifts.map((s) => s[axis]).sort((a, b) => a - b)[shifts.length >> 1]);
  const agree = shifts.filter((s) => size(sub(s, shift)) <= tolerance).length, used = agree >= AGREEMENT * shifts.length;
  const report = { statedPointsUsed: used, statedPartsCompared: shifts.length, statedPartsAgree: agree };
  if (!used) return report;
  for (const item of items) {
    const { APOS, LPOS, POS } = Object.fromEntries(Object.entries(item.stated).map(([key, point]) => [key, add(point, shift)]));
    if (TYPE_MAP[item.type] === 'SUPPORT' && POS) { item.support = POS; item.problem = undefined; }
    if (item.support || !APOS || !LPOS) continue;
    if (item.start && item.start !== item.end && size(sub(LPOS, APOS)) > tolerance) {
      if (sameEnds(item, APOS, LPOS, tolerance)) { item.flowKnown = true; continue; }
      if (sameEnds(item, LPOS, APOS, tolerance)) { turn(item); item.flowKnown = true; continue; }
    } else if (item.start && sameEnds(item, APOS, LPOS, tolerance)) continue;
    if (size(sub(LPOS, APOS)) <= tolerance && !item.start) continue;
    Object.assign(item, { start: APOS, end: LPOS, startOut: undefined, endOut: undefined, od: item.start ? item.od : null, note: undefined, problem: undefined, flowKnown: size(sub(LPOS, APOS)) > tolerance });
  }
  return { ...report, statedShiftMm: shift };
}
function shiftOf({ start, end, stated }, tolerance) {
  for (const [first, last] of [[stated.APOS, stated.LPOS], [stated.LPOS, stated.APOS]]) if (size(sub(sub(start, first), sub(end, last))) <= tolerance) return sub(start, first);
  return null;
}
// The same part, seen from its other end.
function turn(item) {
  const { start, end, startOut, endOut, od, outletOd } = item;
  Object.assign(item, { start: end, end: start, startOut: endOut, endOut: startOut, ...(outletOd ? { od: outletOd, outletOd: od } : {}) });
}
function sameEnds(item, first, last, tolerance) { return size(sub(item.start, first)) <= tolerance && size(sub(item.end, last)) <= tolerance; }
// Two other parts already meet at this point.
function liesOnPipe(ends) { return ends.some((a) => ends.some((b) => a.item !== b.item && a.item.typeKnown !== false && b.item.typeKnown !== false && dot(a.out, b.out) < -PARALLEL)); }

// Items of one branch come in route order. That places a plate drawn as faces, and an empty gasket, between their neighbours.
function locateBetween(list, tolerance, items) {
  const waiting = list.filter((item) => !item.start && TYPE_MAP[item.type] !== 'SUPPORT' && (item.corners?.length || (TYPE_MAP[item.type] === 'GASKET' && !item.shapeIds.length)));
  if (!waiting.length) return;
  const neighbours = (item) => { const at = list.indexOf(item); return [list.slice(0, at).findLast((other) => other.start), list.slice(at + 1).find((other) => other.start)]; };
  const freeEnds = (item) => (item ? [[item.start, item.startOut], [item.end, item.endOut], [item.branchEnd, item.branchOut]].filter(([point, out]) => point && out && !(item.closed || []).includes(point)).map(([point, out]) => ({ point, out, item })) : []);
  const close = (a, b) => { for (const end of [a, b]) (end.item.closed ||= []).push(end.point); };
  for (const item of waiting.filter((other) => other.corners?.length)) {
    const [before, after] = neighbours(item);
    for (const end of freeEnds(before)) for (const far of freeEnds(after)) {
      const along = item.corners.map((corner) => dot(sub(corner, end.point), end.out)), low = Math.min(...along), high = Math.max(...along), room = dot(sub(far.point, end.point), end.out);
      if (item.start || dot(end.out, far.out) > -PARALLEL || size(offLine(sub(far.point, end.point), end.out)) > 1) continue;
      if (low < -tolerance || low > GASKET_GAP_MM || high - low < tolerance || room - high < -tolerance || room - high > GASKET_GAP_MM) continue;
      Object.assign(item, { start: add(end.point, end.out, low), end: add(end.point, end.out, high), startOut: end.out.map((v) => -v), endOut: end.out, problem: undefined });
    }
  }
  // Two gaskets, one on each side of the same part, may take either of its two gaps.
  const place = (item, from, to, equal = 1) => {
    const pairs = from.flatMap((a) => to.filter((b) => b.item !== a.item).map((b) => ({ a, b, gap: gapBetween(a, b) }))).filter((pair) => pair.gap > tolerance && pair.gap <= GASKET_GAP_MM);
    if (!pairs.length || pairs.length > equal) return;
    const [{ a, b }] = pairs;
    Object.assign(item, { start: a.point, end: b.point, problem: undefined });
    close(a, b);
  };
  const gaskets = waiting.filter((other) => !other.corners?.length);
  for (const item of gaskets) { const [before, after] = neighbours(item); place(item, freeEnds(before), freeEnds(after)); }
  // First or last in its branch: the other face belongs to another branch.
  const next = new Map(gaskets.map((item) => [item, neighbours(item).filter(Boolean)]));
  for (const item of gaskets) for (const side of next.get(item)) if (!item.start) {
    const own = freeEnds(side);
    place(item, own, items.filter((other) => other.start && other.branch !== item.branch && own.some((end) => size(sub(other.start, end.point)) <= 2 * GASKET_GAP_MM || size(sub(other.end, end.point)) <= 2 * GASKET_GAP_MM || (other.branchEnd && size(sub(other.branchEnd, end.point)) <= 2 * GASKET_GAP_MM))).flatMap(freeEnds), gaskets.filter((other) => !other.start && next.get(other).includes(side)).length);
  }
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
  Object.assign(item, { start: host.point, end: host.point, centre: host.point, branchEnd: far.point, branchOut: unit(sub(far.point, host.point)), branchOd: 2 * far.radius, od: host.od });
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

// A shape does not say which way its line flows. The stated ends do (APOS to LPOS). Without them the order of the parts in
// the branch does. The other parts and the pipes of the same run follow. list: the parts of one branch that have two ends.
function turnAlongFlow(list) {
  const at = new Map(), done = new Map();
  for (const item of list) { push(at, item.start, item); push(at, item.end, item); }
  for (const first of list) if (!done.has(first)) {
    const run = [first];
    done.set(first, { way: 1, step: 0 });
    for (const item of run) {
      const { way, step } = done.get(item), [from, to] = way > 0 ? [item.start, item.end] : [item.end, item.start];
      for (const [point, ahead] of [[to, 1], [from, -1]]) for (const other of at.get(point)) if (!done.has(other)) {
        done.set(other, { way: (ahead > 0 ? other.start : other.end) === point ? 1 : -1, step: step + ahead });
        run.push(other);
      }
    }
    const known = run.filter((item) => item.flowKnown), place = new Map(list.map((item, i) => [item, i]));
    const inOrder = (parts) => parts.sort((a, b) => done.get(a).step - done.get(b).step).reduce((sum, item, i) => sum + (i ? Math.sign(place.get(item) - place.get(parts[i - 1])) : 0), 0);
    const votes = known.length ? known.reduce((sum, item) => sum + done.get(item).way, 0) : inOrder(run.filter((item) => !item.tube)) || inOrder(run.filter((item) => item.tube));
    for (const item of run) if (!item.flowKnown && done.get(item).way * (votes < 0 ? -1 : 1) < 0) turn(item);
  }
}

// The attribute text and the shapes round their numbers differently, so a support goes to the nearest point of its own branch's pipes.
function placeSupports(items, tolerance) {
  let supportsPlaced = 0, largestSupportMoveMm = 0;
  for (const item of items.filter((other) => other.support)) {
    const near = items.filter((pipe) => pipe.tube && pipe.branch === item.branch && pipe.start).map((pipe) => {
      const along = sub(pipe.end, pipe.start), length = size(along), station = length ? dot(sub(item.support, pipe.start), along) / length : 0;
      const point = station <= tolerance ? pipe.start : station >= length - tolerance ? pipe.end : add(pipe.start, along, station / length);
      return { point, miss: size(sub(point, item.support)) };
    }).sort((p, q) => p.miss - q.miss)[0];
    if (!near || near.miss > 2 * tolerance) continue;
    item.support = near.point; supportsPlaced += 1; largestSupportMoveMm = Math.max(largestSupportMoveMm, near.miss);
  }
  return supportsPlaced ? { supportsPlaced, largestSupportMoveMm } : {};
}

// Flanges, valves, gaskets and the like take the size of the pipe they are joined to. Without one, a flange has its
// weld neck, and any other part is left without a size.
function setPipeSizes(items) {
  const sizeAt = new Map(), put = (point, od) => { if (point && od && !sizeAt.has(point)) sizeAt.set(point, od); };
  // A pipe shows the size of its line best, so pipes come first. A bend drawn less than 1 mm long, as at a field weld, shows none.
  const own = items.filter((item) => OWN_SIZE.includes(TYPE_MAP[item.type]) && (item.branchEnd || size(sub(item.end, item.start)) > 1)).sort((a, b) => Boolean(b.tube) - Boolean(a.tube));
  for (const item of own) { put(item.start, item.od); put(item.end, (TYPE_MAP[item.type] === 'REDUCER' && item.outletOd) || item.od); put(item.branchEnd, item.branchOd); }
  let open = items.filter((item) => !OWN_SIZE.includes(TYPE_MAP[item.type]));
  const spread = () => {
    for (let count = -1; count !== open.length;) {
      count = open.length;
      open = open.filter((item) => { const od = sizeAt.get(item.start) || sizeAt.get(item.end); if (!od) return true; item.od = od; put(item.start, od); put(item.end, od); return false; });
    }
  };
  spread();
  for (const item of open) { const neck = item.pieces.filter((piece) => piece.line && piece.ra !== piece.rb); item.od = TYPE_MAP[item.type] === 'FLANGE' && neck.length === 1 ? 2 * Math.min(neck[0].ra, neck[0].rb) : null; put(item.start, item.od); put(item.end, item.od); }
  open = open.filter((item) => !item.od);
  spread();
}

const mm = (value) => Math.round(value * 1000) / 1000;
// The attribute text gives points in the axes of the owner. All points of a UXML are in the axes of the model.
const OWNER_POINT = /^([A-Z]?POS|POS[A-Z])$/;
function withoutOwnerPoints(attributes) { return Object.fromEntries(Object.entries(attributes || {}).filter(([key]) => !OWNER_POINT.test(key))); }
function sourceNode(item) {
  const attributes = { ...withoutOwnerPoints(item.attributes), TYPE: item.type, SOURCE_TYPE_WORD: item.word, SOURCE_SHAPE_IDS: item.shapeIds.join(' ') };
  if (item.typeKnown === false) attributes.TYPE_NOT_STATED = 'true';
  if (item.note) attributes.ROUTE_NOTE = item.note;
  if (item.start) { attributes.APOS = text(item.start); attributes.LPOS = text(item.end); if (item.od) attributes.OUTSIDE_DIAMETER_MM = mm(item.od); }
  if (item.centre) attributes.POS = text(item.centre);
  if (item.branchEnd) { attributes.BPOS = text(item.branchEnd); attributes.BRANCH_OD_MM = mm(item.branchOd); }
  if (item.support) {
    const { kind, gapMm } = supportFromAttributes(item.attributes);
    Object.assign(attributes, { POS: text(item.support), SUPPORT_KIND: kind, SUPPORT_KIND_SOURCE: 'attribute text' });
    if (gapMm !== null) attributes.SUPPORT_GAP_MM = gapMm;
  }
  if (TYPE_MAP[item.type] === 'REDUCER' && item.outletOd) attributes.OUTLET_OD_MM = mm(item.outletOd);
  return { id: item.id, parentId: item.branch.id, name: item.name, path: `${item.branch.path}/${item.name}`, kind: item.type, componentIds: [], primitiveIds: item.shapeIds, attributes, diagnostics: [] };
}
function branchAttributes(branch, items) {
  const name = branch.name.replace(/^BRANCH\s+(?=\/)/i, '');
  return { ...withoutOwnerPoints(branch.attributes), TYPE: 'BRANCH', NAME: name, ITEMS: String(items.filter((item) => item.branch === branch).length) };
}
