// Reproducible synthetic plant-scale workloads, measured through the shipped WASM API.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { gzipSync } from 'node:zlib';
import init, { load_model_bundle, load_single_file } from '../rust-viewer/wasm/engine_wasm.js';
import { makeGlb, makeRvm, makeFbx } from './rust-cad-qualification-fixtures.mjs';

const option = (key, fallback) => process.argv.includes(key) ? process.argv[process.argv.indexOf(key) + 1] : fallback;
const wasmPath = option('--wasm', new URL('../rust-viewer/wasm/engine_wasm_bg.wasm', import.meta.url));
const trials = Number(option('--trials', '3'));
assert.ok(Number.isInteger(trials) && trials >= 1);
const wasm = fs.readFileSync(wasmPath);
const exports = await init({ module_or_path: wasm });
const cases = [
  ['glb-shared', 'glb', () => makeGlb({count: 25000, cells: 8}), 2400000],
  ['glb-geometry', 'glb', () => makeGlb({count: 5000, cells: 32, unique: true}), 1920000],
  ['rvm-cylinders-att', 'rvm', () => makeRvm({count: 20000, primitive: 'cylinder', attrs: true, v3: true}), 1600000],
  ['fbx-shared-zlib', 'fbx', () => makeFbx({count: 20000, cells: 8}), 1920000],
  ['fbx-geometry-zlib', 'fbx', () => makeFbx({count: 2, cells: 50000}), 1200000],
];
const median = values => [...values].sort((a,b) => a-b)[Math.floor(values.length/2)];
const report = { node: process.version, platform: process.platform, arch: process.arch, trials, wasm_bytes: wasm.length, gzip_bytes: gzipSync(wasm, {level:9}).length, cases: [] };
const warm = makeGlb(); load_single_file(warm.bytes, 'warm.glb', null).free();
const filter = option('--case', null);
assert.ok(!filter || cases.some(c=>c[0]===filter), "unknown case");
for (const [name, ext, generate, triangles] of cases.filter(c=>!filter||c[0]===filter)) {
  const f = generate();
  const samples = [];
  let stats, packedBytes;
  for (let i = 0; i < trials; i++) {
    const start = performance.now();
    const h = f.att ? load_model_bundle(f.bytes, 'plant.rvm', ['plant.att'], [f.att], null) : load_single_file(f.bytes, 'plant.' + ext, null);
    const parsed = performance.now();
    try {
      stats = JSON.parse(h.stats_json());
      assert.equal(stats.node_count, f.expected.nodes);
      assert.equal(stats.mesh_count, f.expected.meshes);
      assert.equal(stats.instance_count, f.expected.instances);
      assert.equal(stats.instanced_triangles, triangles);
      const nodes = h.scene_tree_json(), instances = h.instances_json(), chunks = h.chunks_meta_json();
      assert.equal(JSON.parse(nodes).length, f.expected.nodes);
      assert.equal(JSON.parse(instances).length, f.expected.instances);
      assert.equal(JSON.parse(chunks).length, h.chunk_count());
      packedBytes = Buffer.byteLength(nodes) + Buffer.byteLength(instances) + Buffer.byteLength(chunks);
      for (let j = 0; j < h.chunk_count(); j++) {
        const p = h.chunk_positions(j), n = h.chunk_normals(j), u = h.chunk_uvs(j), idx = h.chunk_indices(j);
        assert.ok(p.length >= 9 && idx.length >= 3);
        assert.equal(p.length, n.length);
        packedBytes += p.byteLength + n.byteLength + u.byteLength + idx.byteLength;
      }
      const end = performance.now();
      samples.push({ import_ms: parsed-start, extraction_ms: end-parsed, total_ms: end-start, wasm_linear_bytes: exports.memory.buffer.byteLength, rss_bytes: process.memoryUsage().rss });
    } finally { h.free(); }
  }
  const item = { name, input_bytes: f.bytes.length+(f.att?.length??0), packed_bytes: packedBytes, stats, median_import_ms: median(samples.map(s=>s.import_ms)), median_total_ms: median(samples.map(s=>s.total_ms)), samples };
  report.cases.push(item);
  console.log(JSON.stringify(item));
}
const out = option('--out', null);
if(out) fs.writeFileSync(out, JSON.stringify(report,null,2)+'\n');
console.log(JSON.stringify({wasm_bytes:report.wasm_bytes,gzip_bytes:report.gzip_bytes}));
