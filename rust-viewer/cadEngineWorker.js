import init, {
  load_model_bundle,
  load_single_file,
  supported_formats_json,
} from './wasm/engine_wasm.js';

let wasmInitPromise = null;
let activeHandle = null;

async function ensureReady() {
  if (!wasmInitPromise) {
    wasmInitPromise = init();
  }
  await wasmInitPromise;
}

function disposeHandle() {
  if (activeHandle) {
    try {
      activeHandle.free();
    } catch {
      // Ignore already-freed handle
    }
    activeHandle = null;
  }
}

self.onmessage = async (event) => {
  const msg = event.data || {};
  const { type, requestId } = msg;

  if (type === 'dispose') {
    disposeHandle();
    return;
  }

  try {
    await ensureReady();

    if (type === 'init') {
      const formats = JSON.parse(supported_formats_json());
      self.postMessage({ type: 'ready', requestId, formats });
      return;
    }

    if (type === 'get-properties') {
      const properties = activeHandle
        ? JSON.parse(activeHandle.node_properties_json(Number(msg.nodeId) >>> 0))
        : [];
      self.postMessage({
        type: 'properties',
        requestId,
        nodeId: msg.nodeId,
        properties,
      });
      return;
    }

    if (type !== 'load') return;

    disposeHandle();

    const primaryBytes = new Uint8Array(msg.primaryBuffer);
    const optionsJson = msg.options ? JSON.stringify(msg.options) : undefined;
    const companions = Array.isArray(msg.companions) ? msg.companions : [];

    const handle =
      companions.length > 0
        ? load_model_bundle(
            primaryBytes,
            msg.primaryName || null,
            companions.map((c) => c.name),
            companions.map((c) => new Uint8Array(c.buffer)),
            optionsJson
          )
        : load_single_file(primaryBytes, msg.primaryName || null, optionsJson);

    activeHandle = handle;

    const chunkCount = handle.chunk_count();
    const chunks = [];
    const transferables = [];

    for (let i = 0; i < chunkCount; i += 1) {
      const positions = handle.chunk_positions(i);
      const normals = handle.chunk_normals(i);
      const uvs = handle.chunk_uvs(i);
      const indices = handle.chunk_indices(i);
      chunks.push({ positions, normals, uvs, indices });
      transferables.push(
        positions.buffer,
        normals.buffer,
        uvs.buffer,
        indices.buffer
      );
    }

    const worldOrigin = handle.world_origin();
    transferables.push(worldOrigin.buffer);

    self.postMessage(
      {
        type: 'loaded',
        requestId,
        formats: JSON.parse(supported_formats_json()),
        worldOrigin,
        stats: JSON.parse(handle.stats_json()),
        materials: JSON.parse(handle.materials_json()),
        instances: JSON.parse(handle.instances_json()),
        nodes: JSON.parse(handle.scene_tree_json()),
        chunksMeta: JSON.parse(handle.chunks_meta_json()),
        chunks,
      },
      transferables
    );
  } catch (err) {
    self.postMessage({
      type: 'error',
      requestId,
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
