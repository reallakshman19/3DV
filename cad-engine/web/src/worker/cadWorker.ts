/// <reference lib="webworker" />
import init, { load_model_bundle, load_single_file } from "../wasm/engine_wasm";
import type { TransferableMeshChunk, WorkerLoadRequest, WorkerLoadResponse } from "../types";

let wasmReady: Promise<unknown> | null = null;

function ensureWasmInit() {
  if (!wasmReady) {
    wasmReady = init();
  }
  return wasmReady;
}

self.onmessage = async (event: MessageEvent<WorkerLoadRequest>) => {
  const req = event.data;
  if (req.type !== "load") return;

  try {
    await ensureWasmInit();

    const primaryBytes = new Uint8Array(req.primaryBuffer);
    const optionsJson = req.options ? JSON.stringify(req.options) : undefined;

    const handle =
      req.companions && req.companions.length > 0
        ? load_model_bundle(
            primaryBytes,
            req.primaryName,
            req.companions.map((c) => c.name),
            req.companions.map((c) => new Uint8Array(c.buffer)),
            optionsJson
          )
        : load_single_file(primaryBytes, req.primaryName, optionsJson);

    try {
      const chunkCount = handle.chunk_count();
      const chunks: TransferableMeshChunk[] = [];
      const transferables: Transferable[] = [];

      for (let i = 0; i < chunkCount; i++) {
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

      const response: WorkerLoadResponse = {
        type: "loaded",
        worldOrigin,
        statsJson: handle.stats_json(),
        materialsJson: handle.materials_json(),
        instancesJson: handle.instances_json(),
        sceneTreeJson: handle.scene_tree_json(),
        chunks,
      };

      self.postMessage(response, transferables);
    } finally {
      handle.free();
    }
  } catch (err) {
    self.postMessage({
      type: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
