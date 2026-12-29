//! Thin WebAssembly (`wasm-bindgen`) bridge shared across GLB, RVM, and FBX.

use engine_core::{EngineRegistry, LoadInput, LoadOptions, PackedScene, SceneIr};
use js_sys::{Array, Float32Array, Float64Array, Uint32Array, Uint8Array};
use wasm_bindgen::prelude::*;

#[wasm_bindgen(start)]
pub fn wasm_init() {
    #[cfg(feature = "panic-hook")]
    console_error_panic_hook::set_once();
}

#[wasm_bindgen]
pub fn supported_formats_json() -> String {
    let formats = EngineRegistry::with_defaults().supported_formats();
    serde_json::to_string(&formats).unwrap_or_else(|_| "[]".to_string())
}

#[wasm_bindgen]
pub struct WasmSceneHandle {
    ir: SceneIr,
    packed: PackedScene,
}

#[wasm_bindgen]
pub fn load_single_file(
    bytes: &[u8],
    filename: Option<String>,
    options_json: Option<String>,
) -> Result<WasmSceneHandle, JsValue> {
    let opts: LoadOptions = match options_json {
        Some(s) if !s.trim().is_empty() => {
            serde_json::from_str(&s).map_err(|e| JsValue::from_str(&format!("invalid options JSON: {e}")))?
        }
        _ => LoadOptions::default(),
    };

    let registry = EngineRegistry::with_defaults();
    let input = LoadInput::single(bytes, filename.as_deref());
    let (ir, packed) = registry
        .load_and_pack(&input, &opts)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;

    Ok(WasmSceneHandle { ir, packed })
}

#[wasm_bindgen]
pub fn load_model_bundle(
    primary_bytes: &[u8],
    primary_name: Option<String>,
    companion_names: Vec<String>,
    companion_buffers: Array,
    options_json: Option<String>,
) -> Result<WasmSceneHandle, JsValue> {
    if companion_names.len() != companion_buffers.length() as usize {
        return Err(JsValue::from_str(
            "companion_names and companion_buffers must have identical length",
        ));
    }

    let opts: LoadOptions = match options_json {
        Some(s) if !s.trim().is_empty() => {
            serde_json::from_str(&s).map_err(|e| JsValue::from_str(&format!("invalid options JSON: {e}")))?
        }
        _ => LoadOptions::default(),
    };

    let mut owned_companions: Vec<(String, Vec<u8>)> = Vec::with_capacity(companion_names.len());
    for (i, name) in companion_names.into_iter().enumerate() {
        let js_val = companion_buffers.get(i as u32);
        let arr = Uint8Array::new(&js_val);
        owned_companions.push((name, arr.to_vec()));
    }

    let companion_refs: Vec<(&str, &[u8])> = owned_companions
        .iter()
        .map(|(n, b)| (n.as_str(), b.as_slice()))
        .collect();

    let registry = EngineRegistry::with_defaults();
    let input = LoadInput {
        primary: primary_bytes,
        primary_name: primary_name.as_deref(),
        companions: &companion_refs,
    };

    let (ir, packed) = registry
        .load_and_pack(&input, &opts)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;

    Ok(WasmSceneHandle { ir, packed })
}

#[wasm_bindgen]
impl WasmSceneHandle {
    pub fn chunk_count(&self) -> u32 {
        self.packed.chunks.len() as u32
    }

    pub fn world_origin(&self) -> Float64Array {
        Float64Array::from(&self.packed.world_origin[..])
    }

    pub fn stats_json(&self) -> String {
        serde_json::to_string(&self.packed.stats).unwrap_or_else(|_| "{}".to_string())
    }

    pub fn materials_json(&self) -> String {
        serde_json::to_string(&self.packed.materials).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn instances_json(&self) -> String {
        serde_json::to_string(&self.packed.instances).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn scene_tree_json(&self) -> String {
        serde_json::to_string(&self.packed.nodes).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn chunks_meta_json(&self) -> String {
        let meta: Vec<serde_json::Value> = self
            .packed
            .chunks
            .iter()
            .enumerate()
            .map(|(chunk_index, c)| {
                serde_json::json!({
                    "chunk_index": chunk_index,
                    "mesh_index": c.mesh_index,
                    "submesh_index": c.submesh_index,
                    "material_index": c.material_index,
                    "vertex_count": c.positions.len() / 3,
                    "triangle_count": c.indices.len() / 3,
                })
            })
            .collect();
        serde_json::to_string(&meta).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn node_properties_json(&self, node_id: u32) -> String {
        let props = self.ir.node_properties(node_id);
        serde_json::to_string(props).unwrap_or_else(|_| "[]".to_string())
    }

    pub fn chunk_positions(&self, chunk_idx: u32) -> Result<Float32Array, JsValue> {
        let chunk = self
            .packed
            .chunks
            .get(chunk_idx as usize)
            .ok_or_else(|| JsValue::from_str("chunk index out of bounds"))?;
        Ok(Float32Array::from(chunk.positions.as_slice()))
    }

    pub fn chunk_normals(&self, chunk_idx: u32) -> Result<Float32Array, JsValue> {
        let chunk = self
            .packed
            .chunks
            .get(chunk_idx as usize)
            .ok_or_else(|| JsValue::from_str("chunk index out of bounds"))?;
        Ok(Float32Array::from(chunk.normals.as_slice()))
    }

    pub fn chunk_uvs(&self, chunk_idx: u32) -> Result<Float32Array, JsValue> {
        let chunk = self
            .packed
            .chunks
            .get(chunk_idx as usize)
            .ok_or_else(|| JsValue::from_str("chunk index out of bounds"))?;
        Ok(Float32Array::from(chunk.uvs.as_slice()))
    }

    pub fn chunk_indices(&self, chunk_idx: u32) -> Result<Uint32Array, JsValue> {
        let chunk = self
            .packed
            .chunks
            .get(chunk_idx as usize)
            .ok_or_else(|| JsValue::from_str("chunk index out of bounds"))?;
        Ok(Uint32Array::from(chunk.indices.as_slice()))
    }

    pub fn chunk_positions_ptr(&self, chunk_idx: u32) -> u32 {
        self.packed
            .chunks
            .get(chunk_idx as usize)
            .map(|c| c.positions.as_ptr() as u32)
            .unwrap_or(0)
    }

    pub fn chunk_positions_len(&self, chunk_idx: u32) -> u32 {
        self.packed
            .chunks
            .get(chunk_idx as usize)
            .map(|c| c.positions.len() as u32)
            .unwrap_or(0)
    }
}
