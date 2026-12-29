export interface WorkerLoadRequest {
  type: "load";
  primaryName: string;
  primaryBuffer: ArrayBuffer;
  companions?: Array<{ name: string; buffer: ArrayBuffer }>;
  options?: {
    tessellation_tolerance?: number;
    recenter_to_origin?: boolean;
    flip_uv_v?: boolean;
    include_obstructions?: boolean;
    include_insulation?: boolean;
  };
}

export interface TransferableMeshChunk {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface WorkerLoadResponse {
  type: "loaded";
  worldOrigin: Float64Array;
  statsJson: string;
  materialsJson: string;
  instancesJson: string;
  sceneTreeJson: string;
  chunks: TransferableMeshChunk[];
}
