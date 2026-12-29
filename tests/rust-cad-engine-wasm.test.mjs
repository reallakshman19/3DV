import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildSyntheticGlb, buildSyntheticFbx7500 } from './rust-cad-fixtures.mjs';
import { fileURLToPath } from 'node:url';

import init, {
  load_model_bundle,
  load_single_file,
  supported_formats_json,
} from '../rust-viewer/wasm/engine_wasm.js';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const wasmBytes = fs.readFileSync(path.join(root, 'rust-viewer/wasm/engine_wasm_bg.wasm'));

await init({ module_or_path: wasmBytes });

test('engine-wasm exposes glb, rvm, and fbx formats', () => {
  const formats = JSON.parse(supported_formats_json());
  assert.deepEqual(formats, ['glb', 'rvm', 'fbx']);
});

test('engine-wasm loads real repository RVM and ATT fixtures', () => {
  const rvm = fs.readFileSync(path.join(root, 'tests/uxml/e3d-forms.rvm'));
  const att = fs.readFileSync(path.join(root, 'tests/uxml/e3d-forms.att'));

  const handle = load_model_bundle(
    rvm,
    'e3d-forms.rvm',
    ['e3d-forms.att'],
    [att],
    JSON.stringify({ include_obstructions: true, include_insulation: true })
  );
  try {
    const stats = JSON.parse(handle.stats_json());
    const nodes = JSON.parse(handle.scene_tree_json());
    const instances = JSON.parse(handle.instances_json());
    assert.equal(stats.source_format, 'rvm');
    assert.equal(stats.node_count, 20);
    assert.equal(stats.instanced_triangles, 956);
    assert.equal(handle.chunk_count(), 12);
    assert.equal(instances.length, 12);

    const valve = nodes.find((n) => n.name === '/VALVE-12');
    assert.ok(valve, '/VALVE-12 node should exist');
    const props = JSON.parse(handle.node_properties_json(valve.id));
    assert.ok(props.some((p) => p.key === 'TYPE' && p.value === 'VALV'));
    assert.ok(props.some((p) => p.key === 'SPRE' && p.value === '/CLASS-A/VALVE:100'));

    const pos = handle.chunk_positions(0);
    const idx = handle.chunk_indices(0);
    assert.ok(pos instanceof Float32Array && pos.length >= 9);
    assert.ok(idx instanceof Uint32Array && idx.length >= 3);
  } finally {
    handle.free();
  }
});

test('engine-wasm loads shapes.rvm with all 14 shapes including plate with hole', () => {
  const shapes = fs.readFileSync(path.join(root, 'tests/uxml/shapes.rvm'));
  const handle = load_single_file(shapes, 'shapes.rvm', null);
  try {
    const stats = JSON.parse(handle.stats_json());
    const nodes = JSON.parse(handle.scene_tree_json());
    assert.equal(stats.source_format, 'rvm');
    assert.equal(stats.node_count, 16);
    assert.equal(handle.chunk_count(), 14);
    assert.ok(nodes.some((n) => n.name === '11 PLATE WITH HOLE' && n.has_mesh));
    assert.ok(nodes.some((n) => n.name === '10 LINE' && n.has_mesh));
  } finally {
    handle.free();
  }
});

test('engine-wasm parses binary GLB with instancing and extras', () => {
  const glb = buildSyntheticGlb();
  const handle = load_single_file(glb, 'sample.glb', null);
  try {
    const stats = JSON.parse(handle.stats_json());
    const nodes = JSON.parse(handle.scene_tree_json());
    const chunksMeta = JSON.parse(handle.chunks_meta_json());
    assert.equal(stats.source_format, 'glb');
    assert.equal(stats.mesh_count, 1);
    assert.equal(stats.instance_count, 2);
    assert.equal(chunksMeta.length, 1);
    assert.equal(nodes[0].name, 'Pipe_A');
    const props = JSON.parse(handle.node_properties_json(0));
    assert.ok(props.some((p) => p.key === 'Tag' && p.value === 'P-101'));
  } finally {
    handle.free();
  }
});

test('engine-wasm parses zlib-compressed FBX 7500 with Properties70 and GlobalSettings', () => {
  const fbx = buildSyntheticFbx7500();
  const handle = load_single_file(fbx, 'sample.fbx', null);
  try {
    const stats = JSON.parse(handle.stats_json());
    const nodes = JSON.parse(handle.scene_tree_json());
    assert.equal(stats.source_format, 'fbx');
    assert.equal(stats.instanced_triangles, 2);
    assert.ok(nodes.some((n) => n.name === 'PumpBody'));
  } finally {
    handle.free();
  }
});

function gltfFixture(uri = 'mesh.bin', badIndex = false) {
  const glb = buildSyntheticGlb();
  const jsonLength = glb.readUInt32LE(12);
  const doc = JSON.parse(glb.subarray(20, 20 + jsonLength).toString());
  const bin = Buffer.from(glb.subarray(28 + jsonLength));
  if (badIndex) bin.writeUInt16LE(999, 40);
  doc.buffers[0].uri = uri === 'inline' ? `data:application/octet-stream;base64,${bin.toString('base64')}` : uri;
  return { json: Buffer.from(JSON.stringify(doc)), bin, doc };
}

test('glTF external and inline buffers preserve exact triangle indices; missing/truncated buffers fail', () => {
  const { json, bin } = gltfFixture();
  const h = load_model_bundle(json, 'mesh.gltf', ['mesh.bin'], [bin], null);
  try {
    assert.deepEqual([...h.chunk_indices(0)], [0, 1, 2]);
    assert.equal(JSON.parse(h.stats_json()).instanced_triangles, 2);
  } finally { h.free(); }
  const inline = load_single_file(gltfFixture('inline').json, 'inline.gltf', null);
  try { assert.deepEqual([...inline.chunk_indices(0)], [0, 1, 2]); } finally { inline.free(); }
  assert.throws(() => load_single_file(json, 'mesh.gltf', null), /missing buffer/);
  assert.throws(() => load_model_bundle(json, 'mesh.gltf', ['mesh.bin'], [bin.subarray(0, 8)], null), /truncated buffer/);
  const invalid = gltfFixture('mesh.bin', true);
  assert.throws(() => load_model_bundle(invalid.json, 'mesh.gltf', ['mesh.bin'], [invalid.bin], null), /indices/);
});

test('cyclic glTF hierarchy is rejected, not rendered as a partial scene', () => {
  const { doc, bin } = gltfFixture();
  doc.nodes[0].children = [1];
  doc.nodes[1].children = [0];
  assert.throws(() => load_model_bundle(Buffer.from(JSON.stringify(doc)), 'cycle.gltf', ['mesh.bin'], [bin], null), /cycle|cyclic|invalid|scene/i);
});
