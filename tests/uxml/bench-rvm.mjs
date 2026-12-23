// Builds an RVM in memory from the staged benchmark, sends it through the tab's reader and the UXML route, and
// compares every end point with the staged source. args: checkout root, benchmark JSON
import { readFileSync } from 'node:fs';
const [root, file] = process.argv.slice(-2), tree = JSON.parse(readFileSync(file, 'utf8'));
const te = new TextEncoder(), K = 0.001, chunks = [];
const cat = (a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const four = (set) => { const b = new Uint8Array(4); set(new DataView(b.buffer)); return b; }, u32 = (n) => four((v) => v.setUint32(0, n)), f32 = (n) => four((v) => v.setFloat32(0, n));
const str = (s) => { const a = [...te.encode(s), 0]; while (a.length % 4) a.push(0); return cat([u32(a.length / 4), Uint8Array.from(a)]); };
const tag = (t) => cat([...t.padEnd(4)].map((c) => u32(c.charCodeAt(0))));
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b, k = 1) => a.map((v, i) => v + b[i] * k), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), len = (a) => Math.hypot(...a), unit = (a) => a.map((v) => v / len(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const frame = (z) => { z = unit(z); const x = unit(cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z)); return [x, cross(z, x), z]; };
const open = (n) => chunks.push(['CNTB', cat([u32(2), str(n), f32(0), f32(0), f32(0), u32(1)])]), close = () => chunks.push(['CNTE', u32(1)]);
const prim = (code, axes, c, box, p) => chunks.push(['PRIM', cat([u32(1), u32(code), ...axes.flat().map((v) => f32(v * K)), ...c.map((v) => f32(v * K)), ...box.map(f32), ...p.map(f32)])]);
const straight = (a, b, r1, r2 = r1) => { const d = sub(b, a), h = len(d), m = Math.max(r1, r2), box = [-m, -m, -h / 2, m, m, h / 2]; prim(r1 === r2 ? 8 : 7, frame(d), add(a, d, 0.5), box, r1 === r2 ? [r1, h] : [r1, r2, h, 0, 0, 0, 0, 0, 0]); };
const { circularElbow } = await import(`${root}/stage/export/JsonViewerUxmlGeometry.js`);
const at = (v) => v && [v.x, v.y, v.z].map(Number), WORD = { ELBO: 'ELBOW', FLAN: 'FLANGE', GASK: 'GASKET', REDU: 'REDUCER', VALV: 'VALVE', INST: 'INSTRUMENT', TEE: 'TEE', OLET: 'OLET' };
const byName = new Map(tree.map((b) => [b.name, b])), truth = new Map();
chunks.push(['HEAD', cat([u32(2), str('T'), str(''), str('d'), str('u'), str('UTF-8')])], ['MODL', cat([u32(1), str('P'), str('M')])]);
// Many pipes in the benchmark state no bore. Take the nearest part's, as a real RVM would show its true size.
const boreAt = (list, i) => { for (let d = 0; d < list.length; d += 1) for (const q of [list[i - d], list[i + d]]) { const b = parseFloat(q?.type === 'SUPPORT' ? '' : q?.attributes.ABORE); if (b) return b; } return 0; };
open('/SITE');
tree.forEach((branch, index) => {
  const name = `/LINE-${index + 1}/B1`; open(name);
  const own = [];
  branch.children.forEach((c, i) => {
    const a = at(c.attributes.APOS), b = at(c.attributes.LPOS), p = at(c.attributes.POS), r = boreAt(branch.children, i) / 2 || 25, r2 = parseFloat(c.attributes.LBORE) / 2 || r, long = a && b && len(sub(b, a)) > 0.001;
    if (c.type === 'SUPPORT') return;
    if (c.type === 'PIPE') { if (long) { straight(a, b, r); own.push([a, b]); } return; }
    const label = `${WORD[c.type]} ${i} of BRANCH ${name}`, x = byName.get(c.attributes.CREF)?.attributes;
    const leg = x && [x.HREF, x.TREF].includes(c.attributes.REF) ? at(x.HREF === c.attributes.REF ? x.HPOS : x.TPOS) : null;
    open(label);
    const row = { type: c.type, a, b, long };
    if (c.type === 'ELBO' && long) {
      const e = circularElbow(a, p, b);
      if (e) { const X = unit(sub(a, e.arc.centerMm)), Z = e.arc.normal, R = e.bendRadiusMm, q = R + r; prim(4, [X, cross(Z, X), Z], e.arc.centerMm, [-q, -q, -r, q, q, r], [R, r, e.arc.sweepRad]); } else straight(a, b, r);
    } else if (c.type === 'OLET' && leg) { const d = unit(sub(leg, p)); straight(add(p, d, r), leg, r * 0.6, 20); Object.assign(row, { leg, long: false, p }); }
    else if (!long) prim(9, frame([0, 0, 1]), p || a, [-r, -r, -r, r, r, r], [2 * r]);
    else if (c.type === 'TEE') { if (len(cross(sub(p, a), sub(b, a))) > 1) { straight(a, p, r); straight(p, b, r); } else straight(a, b, r); if (leg && len(sub(leg, p)) > 1) { straight(p, leg, r); row.leg = leg; } }
    else if (c.type === 'VALV') { const m = add(a, sub(b, a), 0.5); straight(a, m, r * 1.4, r * 0.5); straight(m, b, r * 0.5, r * 1.4); straight(m, add(m, frame(sub(b, a))[0], 6 * r), 10); }
    else straight(a, b, r, r2);
    truth.set(label, row); close();
  });
  close();
});
close(); chunks.push(['END:', u32(1)]);
let end = 0; const bytes = cat(chunks.flatMap(([t, body]) => { end += 24 + body.length; return [tag(t), u32(end), u32(1), body]; }));
const { runStageRvmEvidencePipeline } = await import(`${root}/stage/worker/StageRvmEvidencePipeline.js`), { buildRvmRouteSource } = await import(`${root}/stage/uxml/RvmRoute.js`), { buildJsonViewerUxml } = await import(`${root}/stage/export/JsonViewerUxmlExport.js`);
const time = (label, fn) => { const t = performance.now(), v = fn(); console.log(label, Math.round(performance.now() - t), 'ms'); return v; };
const read = time('read RVM', () => runStageRvmEvidencePipeline({ arrayBuffer: bytes.buffer, fileName: 'bench.rvm' }));
const route = time('route', () => buildRvmRouteSource(read.stageModel)), out = time('uxml', () => buildJsonViewerUxml(route.model, 'bench.rvm', { arcToleranceMm: 4 * route.joins.toleranceMm }));
console.log('bytes', bytes.length, 'shapes', read.stageModel.primitives.length, 'joins', route.joins);
const p3 = (t) => { const v = t && JSON.parse(t); return v && [v.x, v.y, v.z]; }, tally = {}, reasons = {};
let worst = 0;
for (const node of route.model.hierarchy.nodes) {
  const want = truth.get(node.name); if (!want) continue;
  const got = node.attributes, count = (k) => { const t = (tally[want.type] ||= {}); t[k] = (t[k] || 0) + 1; };
  if (want.type === 'TEE' && want.long && want.leg) { // Which end is the branch may differ, the three points may not.
    const all = [got.APOS, got.LPOS, got.BPOS].map(p3), off = [want.a, want.b, want.leg].map((q) => Math.min(...all.map((x) => (x ? len(sub(x, q)) : 1e9))));
    count(Math.max(...off) < 0.5 ? 'three points right' : 'three points wrong'); continue;
  }
  if (want.long) { const a = p3(got.APOS), b = p3(got.LPOS); if (!a) count('ends missing'); else { const e = Math.min(Math.max(len(sub(a, want.a)), len(sub(b, want.b))), Math.max(len(sub(a, want.b)), len(sub(b, want.a)))); if (e > 0.5) count('ends wrong'); else { worst = Math.max(worst, e); count('ends right'); } } }
  if (want.leg) { const b = p3(got.BPOS); if (!b) count('leg missing'); else if (len(sub(b, want.leg)) > 0.5) count('leg wrong'); else count('leg right'); }
  if (!want.long && !want.leg) count(got.APOS ? 'UNEXPECTED ends' : 'no ends, as in the source');
}
for (const n of route.notExported) { const k = n.reason; reasons[k] = (reasons[k] || 0) + (n.count || 1); }
console.table(tally); console.log('worst end error mm', worst.toFixed(4), 'not exported', reasons);
const s = out.summary, c = s.connectivity; console.log({ segments: s.segments, nodes: s.nodes, groups: c.connectedGroups, legs: out.graph.segments.filter((x) => x.meta.teePortRole === 'BP').length, olets: out.graph.segments.filter((x) => x.type === 'OLET').length, arcs: out.graph.segments.filter((x) => x.meta.arc).length, noOd: out.graph.segments.filter((x) => !x.diameter).length });
