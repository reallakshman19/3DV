/* tslint:disable */
/* eslint-disable */

export class WasmSceneHandle {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    chunk_count(): number;
    chunk_indices(chunk_idx: number): Uint32Array;
    chunk_normals(chunk_idx: number): Float32Array;
    chunk_positions(chunk_idx: number): Float32Array;
    chunk_positions_len(chunk_idx: number): number;
    chunk_positions_ptr(chunk_idx: number): number;
    chunk_uvs(chunk_idx: number): Float32Array;
    chunks_meta_json(): string;
    instances_json(): string;
    materials_json(): string;
    node_properties_json(node_id: number): string;
    scene_tree_json(): string;
    stats_json(): string;
    world_origin(): Float64Array;
}

export function load_model_bundle(primary_bytes: Uint8Array | number[], primary_name: string | null | undefined, companion_names: string[], companion_buffers: Array<any>, options_json?: string | null): WasmSceneHandle;

export function load_single_file(bytes: Uint8Array | number[], filename?: string | null, options_json?: string | null): WasmSceneHandle;

export function supported_formats_json(): string;

export function wasm_init(): void;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_wasmscenehandle_free: (a: number, b: number) => void;
    readonly load_model_bundle: (a: number, b: number, c: number, d: number, e: number, f: number, g: any, h: number, i: number) => [number, number, number];
    readonly load_single_file: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number, number];
    readonly supported_formats_json: () => [number, number];
    readonly wasm_init: () => void;
    readonly wasmscenehandle_chunk_count: (a: number) => number;
    readonly wasmscenehandle_chunk_indices: (a: number, b: number) => [number, number, number];
    readonly wasmscenehandle_chunk_normals: (a: number, b: number) => [number, number, number];
    readonly wasmscenehandle_chunk_positions: (a: number, b: number) => [number, number, number];
    readonly wasmscenehandle_chunk_positions_len: (a: number, b: number) => number;
    readonly wasmscenehandle_chunk_positions_ptr: (a: number, b: number) => number;
    readonly wasmscenehandle_chunk_uvs: (a: number, b: number) => [number, number, number];
    readonly wasmscenehandle_chunks_meta_json: (a: number) => [number, number];
    readonly wasmscenehandle_instances_json: (a: number) => [number, number];
    readonly wasmscenehandle_materials_json: (a: number) => [number, number];
    readonly wasmscenehandle_node_properties_json: (a: number, b: number) => [number, number];
    readonly wasmscenehandle_scene_tree_json: (a: number) => [number, number];
    readonly wasmscenehandle_stats_json: (a: number) => [number, number];
    readonly wasmscenehandle_world_origin: (a: number) => any;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_alloc: () => number;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
