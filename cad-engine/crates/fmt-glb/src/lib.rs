//! glTF 2.0 / `.glb` frontend emitting the canonical `SceneIr`.

use geom_kernel::{compute_smooth_normals, fan_to_triangles, strip_to_triangles};
use glam::{DMat4, DQuat, DVec3};
use gltf::{
    buffer::Source as BufferSource,
    material::AlphaMode,
    mesh::Mode as PrimMode,
    scene::Transform,
    Gltf,
};
use io_core::{ImportError, LoadInput, LoadOptions};
use scene_ir::{
    AlphaModeIr, MaterialIr, MeshAsset, PropertyEntry, PropertyValue, SceneImporter, SceneIr,
    SceneNode, SubMesh,
};

#[derive(Debug, Default, Clone, Copy)]
pub struct GlbImporter;

impl SceneImporter for GlbImporter {
    fn format_id(&self) -> &'static str {
        "glb"
    }

    fn can_parse(&self, magic_head: &[u8], filename: Option<&str>) -> bool {
        if magic_head.len() >= 4 && &magic_head[0..4] == b"glTF" {
            return true;
        }
        filename.is_some_and(|f| {
            let lower = f.to_ascii_lowercase();
            lower.ends_with(".glb") || lower.ends_with(".gltf")
        })
    }

    fn import(&self, input: &LoadInput<'_>, opts: &LoadOptions) -> Result<SceneIr, ImportError> {
        let gltf = Gltf::from_slice(input.primary).map_err(|e| ImportError::InvalidData {
            format: "glb",
            message: e.to_string(),
        })?;

        let doc = &gltf.document;
        let node_count = doc.nodes().len();
        if node_count > opts.limits.max_nodes {
            return Err(ImportError::LimitExceeded {
                limit: "max_nodes",
                actual: node_count as u64,
                max: opts.limits.max_nodes as u64,
            });
        }

        let mut scene = SceneIr::new("glb");

        for mat in doc.materials() {
            let pbr = mat.pbr_metallic_roughness();
            let alpha_mode = match mat.alpha_mode() {
                AlphaMode::Opaque => AlphaModeIr::Opaque,
                AlphaMode::Mask => AlphaModeIr::Mask,
                AlphaMode::Blend => AlphaModeIr::Blend,
            };
            scene.materials.push(MaterialIr {
                name: mat
                    .name()
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| format!("material_{}", mat.index().unwrap_or(0))),
                base_color: pbr.base_color_factor(),
                metallic: pbr.metallic_factor(),
                roughness: pbr.roughness_factor(),
                double_sided: mat.double_sided(),
                alpha_mode,
            });
        }

        // Do not silently substitute an empty primitive or unindexed geometry for a
        // missing/truncated buffer. This matters particularly for multi-file glTF.
        let invalid = |message: String| ImportError::InvalidData { format: "glb", message };
        let mut decoded_uris: Vec<Option<Vec<u8>>> = Vec::new();
        for buffer in doc.buffers() {
            let decoded = match buffer.source() {
                BufferSource::Uri(uri) if uri.starts_with("data:") => Some(
                    decode_data_uri(uri).ok_or_else(|| invalid("invalid base64 buffer URI".into()))?
                ),
                _ => None,
            };
            let bytes = match buffer.source() {
                BufferSource::Bin => gltf.blob.as_deref(),
                BufferSource::Uri(uri) => decoded.as_deref().or_else(|| input.find_companion_by_name(uri)),
            }.ok_or_else(|| invalid(format!("missing buffer {}", buffer.index())))?;
            if bytes.len() < buffer.length() {
                return Err(invalid(format!("truncated buffer {}", buffer.index())));
            }
            decoded_uris.push(decoded);
        }
        for view in doc.views() {
            let end = view.offset().checked_add(view.length());
            if end.is_none_or(|end| end > view.buffer().length()) {
                return Err(invalid(format!("buffer view {} exceeds declared buffer length", view.index())));
            }
        }

        let get_buffer = |buffer: gltf::Buffer<'_>| match buffer.source() {
            BufferSource::Bin => gltf.blob.as_deref(),
            BufferSource::Uri(uri) => decoded_uris
                .get(buffer.index())
                .and_then(|d| d.as_deref())
                .or_else(|| input.find_companion_by_name(uri)),
        };

        let mut parent_map: Vec<Option<u32>> = vec![None; node_count];
        for node in doc.nodes() {
            let parent_idx = node.index() as u32;
            for child in node.children() {
                if child.index() < node_count {
                    if parent_map[child.index()].replace(parent_idx).is_some() {
                        return Err(invalid("node has multiple parents".into()));
                    }
                }
            }
        }

        // glTF displays its default scene (or first declared scene). Exclude
        // alternate scene nodes and unused geometry before tessellation/packing.
        let mut active = vec![true; node_count];
        if let Some(selected) = doc.default_scene().or_else(|| doc.scenes().next()) {
            active.fill(false);
            let mut pending: Vec<_> = selected.nodes().collect();
            if pending.iter().any(|n| parent_map[n.index()].is_some()) {
                return Err(invalid("scene root has a parent or cyclic hierarchy".into()));
            }
            while let Some(node) = pending.pop() {
                if std::mem::replace(&mut active[node.index()], true) {
                    return Err(invalid("invalid repeated or cyclic scene node".into()));
                }
                pending.extend(node.children());
            }
        }
        let mut node_remap = vec![None; node_count];
        let mut mesh_remap = vec![None; doc.meshes().len()];
        let mut next_node = 0u32;
        for node in doc.nodes().filter(|n| active[n.index()]) {
            node_remap[node.index()] = Some(next_node);
            next_node += 1;
            if let Some(mesh) = node.mesh() {
                mesh_remap[mesh.index()] = Some(0);
            }
        }

        // Bound every accessor before any reader allocates decoded elements.
        for accessor in doc.accessors() {
            if accessor.count() > opts.limits.max_array_elements {
                return Err(ImportError::LimitExceeded {
                    limit: "max_array_elements",
                    actual: accessor.count() as u64,
                    max: opts.limits.max_array_elements as u64,
                });
            }
            let count = accessor.count();
            let size = accessor.size();
            if count == 0 {
                return Err(invalid("zero-count accessor".into()));
            }
            if let Some(view) = accessor.view() {
                checked_accessor_stride(&view, accessor.offset(), count, size)?;
            }
            if let Some(sparse) = accessor.sparse() {
                let n = sparse.count();
                if n == 0 || n > count {
                    return Err(invalid("invalid sparse accessor count".into()));
                }
                let ix = sparse.indices();
                let view = ix.view();
                let width = ix.index_type().size();
                let stride = checked_accessor_stride(&view, ix.offset(), n, width)?;
                let all = get_buffer(view.buffer()).ok_or_else(|| invalid("missing sparse indices buffer".into()))?;
                let start = view.offset() + ix.offset();
                let mut previous = None;
                for j in 0..n {
                    let at = start + j * stride;
                    let v = match width {
                        1 => all[at] as u32,
                        2 => u16::from_le_bytes(all[at..at + 2].try_into().unwrap()) as u32,
                        _ => u32::from_le_bytes(all[at..at + 4].try_into().unwrap()),
                    } as usize;
                    if v >= count || previous.is_some_and(|p| v <= p) {
                        return Err(invalid("sparse indices must be strictly increasing and in range".into()));
                    }
                    previous = Some(v);
                }
                let values = sparse.values();
                checked_accessor_stride(&values.view(), values.offset(), n, size)?;
            }
        }

        let mut total_triangles = 0usize;
        for mesh in doc.meshes() {
            if mesh_remap[mesh.index()].is_none() { continue; }
            mesh_remap[mesh.index()] = Some(scene.meshes.len() as u32);
            let mut submeshes = Vec::new();
            for prim in mesh.primitives() {
                let reader = prim.reader(&get_buffer);

                if !matches!(prim.mode(), PrimMode::Triangles | PrimMode::TriangleStrip | PrimMode::TriangleFan) {
                    return Err(invalid("non-triangle primitive is unsupported by this CAD importer".into()));
                }
                let pos_iter = reader.read_positions().ok_or_else(|| invalid("unreadable POSITION accessor".into()))?;
                let positions: Vec<[f64; 3]> = pos_iter
                    .map(|p| [p[0] as f64, p[1] as f64, p[2] as f64])
                    .collect();

                if positions.len() > opts.limits.max_array_elements {
                    return Err(ImportError::LimitExceeded {
                        limit: "max_array_elements",
                        actual: positions.len() as u64,
                        max: opts.limits.max_array_elements as u64,
                    });
                }

                let raw_indices: Vec<u32> = match reader.read_indices() {
                    Some(idx) => idx.into_u32().collect(),
                    None if prim.indices().is_some() => return Err(invalid("unreadable index accessor".into())),
                    None => (0..positions.len() as u32).collect(),
                };
                if positions.iter().flatten().any(|v| !v.is_finite())
                    || raw_indices.iter().any(|&i| i as usize >= positions.len())
                    || (prim.mode() == PrimMode::Triangles && raw_indices.len() % 3 != 0)
                {
                    return Err(invalid("invalid vertex positions or triangle indices".into()));
                }

                let indices = match prim.mode() {
                    PrimMode::Triangles => raw_indices,
                    PrimMode::TriangleStrip => strip_to_triangles(&raw_indices),
                    PrimMode::TriangleFan => fan_to_triangles(&raw_indices),
                    _ => continue,
                };

                total_triangles += indices.len() / 3;
                if total_triangles > opts.limits.max_triangles {
                    return Err(ImportError::LimitExceeded {
                        limit: "max_triangles",
                        actual: total_triangles as u64,
                        max: opts.limits.max_triangles as u64,
                    });
                }

                let normals = match reader.read_normals() {
                    Some(iter) => iter.collect(),
                    None if prim.get(&gltf::Semantic::Normals).is_some() => return Err(invalid("unreadable NORMAL accessor".into())),
                    None => compute_smooth_normals(&positions, &indices),
                };

                let uvs = match reader.read_tex_coords(0) {
                    Some(iter) => iter
                        .into_f32()
                        .map(|[u, v]| {
                            if opts.flip_uv_v {
                                [u, 1.0 - v]
                            } else {
                                [u, v]
                            }
                        })
                        .collect(),
                    None if prim.get(&gltf::Semantic::TexCoords(0)).is_some() => return Err(invalid("unreadable TEXCOORD_0 accessor".into())),
                    None => Vec::new(),
                };
                if normals.len() != positions.len() || (!uvs.is_empty() && uvs.len() != positions.len()) {
                    return Err(invalid("vertex attribute counts differ".into()));
                }

                submeshes.push(SubMesh {
                    positions,
                    normals,
                    uvs,
                    indices,
                    material: prim.material().index().map(|i| i as u32),
                });
            }

            scene.meshes.push(MeshAsset {
                name: mesh
                    .name()
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| format!("mesh_{}", mesh.index())),
                submeshes,
            });
        }

        for node in doc.nodes().filter(|n| active[n.index()]) {
            let id = node_remap[node.index()].unwrap();
            let local_transform = match node.transform() {
                Transform::Matrix { matrix } => {
                    let cols = [
                        [
                            matrix[0][0] as f64,
                            matrix[0][1] as f64,
                            matrix[0][2] as f64,
                            matrix[0][3] as f64,
                        ],
                        [
                            matrix[1][0] as f64,
                            matrix[1][1] as f64,
                            matrix[1][2] as f64,
                            matrix[1][3] as f64,
                        ],
                        [
                            matrix[2][0] as f64,
                            matrix[2][1] as f64,
                            matrix[2][2] as f64,
                            matrix[2][3] as f64,
                        ],
                        [
                            matrix[3][0] as f64,
                            matrix[3][1] as f64,
                            matrix[3][2] as f64,
                            matrix[3][3] as f64,
                        ],
                    ];
                    DMat4::from_cols_array_2d(&cols)
                }
                Transform::Decomposed {
                    translation,
                    rotation,
                    scale,
                } => DMat4::from_scale_rotation_translation(
                    DVec3::new(scale[0] as f64, scale[1] as f64, scale[2] as f64),
                    DQuat::from_xyzw(
                        rotation[0] as f64,
                        rotation[1] as f64,
                        rotation[2] as f64,
                        rotation[3] as f64,
                    ),
                    DVec3::new(
                        translation[0] as f64,
                        translation[1] as f64,
                        translation[2] as f64,
                    ),
                ),
            };

            let mut props = Vec::new();
            if let Some(raw_extras) = node.extras() {
                if let Ok(json_val) = serde_json::from_str::<serde_json::Value>(raw_extras.get()) {
                    flatten_json_props("", &json_val, &mut props);
                }
            }
            let prop_range = scene.properties.push_group(props);

            scene.nodes.push(SceneNode {
                id,
                parent: parent_map[node.index()].and_then(|p| node_remap[p as usize]),
                name: node
                    .name()
                    .map(ToOwned::to_owned)
                    .unwrap_or_else(|| format!("node_{id}")),
                local_transform,
                mesh: node.mesh().and_then(|m| mesh_remap[m.index()]),
                prop_range,
            });
        }

        Ok(scene)
    }
}

// gltf's iterator computes byte offsets using unchecked usize arithmetic.
// Validate the complete range before constructing it (especially on wasm32).
fn checked_accessor_stride(
    view: &gltf::buffer::View<'_>,
    offset: usize,
    count: usize,
    element: usize,
) -> Result<usize, ImportError> {
    let stride = view.stride().unwrap_or(element);
    let end = count.checked_sub(1)
        .and_then(|n| n.checked_mul(stride))
        .and_then(|n| n.checked_add(offset))
        .and_then(|n| n.checked_add(element));
    if stride < element || end.is_none_or(|n| n > view.length()) {
        return Err(ImportError::InvalidData {
            format: "glb",
            message: format!("invalid accessor layout in buffer view {}", view.index()),
        });
    }
    Ok(stride)
}

fn flatten_json_props(prefix: &str, value: &serde_json::Value, out: &mut Vec<PropertyEntry>) {
    match value {
        serde_json::Value::Object(map) => {
            for (k, v) in map {
                let key = if prefix.is_empty() {
                    k.clone()
                } else {
                    format!("{prefix}.{k}")
                };
                flatten_json_props(&key, v, out);
            }
        }
        serde_json::Value::Bool(b) => out.push(PropertyEntry {
            key: prefix.to_string(),
            value: PropertyValue::Bool(*b),
        }),
        serde_json::Value::Number(n) => {
            if let Some(i) = n.as_i64() {
                out.push(PropertyEntry {
                    key: prefix.to_string(),
                    value: PropertyValue::Int(i),
                });
            } else if let Some(f) = n.as_f64() {
                out.push(PropertyEntry {
                    key: prefix.to_string(),
                    value: PropertyValue::Float(f),
                });
            }
        }
        serde_json::Value::String(s) => out.push(PropertyEntry {
            key: prefix.to_string(),
            value: PropertyValue::String(s.clone()),
        }),
        serde_json::Value::Null => {}
        other => out.push(PropertyEntry {
            key: prefix.to_string(),
            value: PropertyValue::String(other.to_string()),
        }),
    }
}

fn decode_data_uri(uri: &str) -> Option<Vec<u8>> {
    let (_, rest) = uri.split_once(";base64,")?;
    let mut out = Vec::with_capacity((rest.len() * 3) / 4);
    let mut buf = 0u32;
    let mut bits = 0u8;
    for b in rest.bytes() {
        let val = match b {
            b'A'..=b'Z' => b - b'A',
            b'a'..=b'z' => b - b'a' + 26,
            b'0'..=b'9' => b - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            b'=' | b'\n' | b'\r' | b' ' | b'\t' => continue,
            _ => return None,
        };
        buf = (buf << 6) | (val as u32);
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((buf >> bits) as u8);
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    pub fn build_minimal_test_glb() -> Vec<u8> {
        let mut bin = Vec::new();
        let verts: [[f32; 3]; 3] = [[0.0, 0.0, 0.0], [2.0, 0.0, 0.0], [0.0, 2.0, 0.0]];
        for v in verts {
            for c in v {
                bin.extend_from_slice(&c.to_le_bytes());
            }
        }
        for idx in [0u16, 1u16, 2u16] {
            bin.extend_from_slice(&idx.to_le_bytes());
        }
        while bin.len() % 4 != 0 {
            bin.push(0);
        }

        let json_str = format!(
            r#"{{
              "asset": {{"version": "2.0"}},
              "scene": 0,
              "scenes": [{{"nodes": [0, 1]}}],
              "nodes": [
                {{"name": "Pipe_A", "mesh": 0, "translation": [10.0, 0.0, 0.0], "extras": {{"Tag": "P-101", "DN": 150}}}},
                {{"name": "Pipe_B", "mesh": 0, "translation": [15.0, 0.0, 0.0]}}
              ],
              "meshes": [{{"name": "PipeMesh", "primitives": [{{"attributes": {{"POSITION": 0}}, "indices": 1}}]}}],
              "buffers": [{{"byteLength": {bin_len}}}],
              "bufferViews": [
                {{"buffer": 0, "byteOffset": 0, "byteLength": 36}},
                {{"buffer": 0, "byteOffset": 36, "byteLength": 6}}
              ],
              "accessors": [
                {{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0,0,0], "max": [2,2,0]}},
                {{"bufferView": 1, "componentType": 5123, "count": 3, "type": "SCALAR"}}
              ]
            }}"#,
            bin_len = bin.len()
        );

        let mut json_bytes = json_str.into_bytes();
        while json_bytes.len() % 4 != 0 {
            json_bytes.push(b' ');
        }

        let total_len = 12 + 8 + json_bytes.len() + 8 + bin.len();
        let mut glb = Vec::with_capacity(total_len);
        glb.extend_from_slice(b"glTF");
        glb.extend_from_slice(&2u32.to_le_bytes());
        glb.extend_from_slice(&(total_len as u32).to_le_bytes());

        glb.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
        glb.extend_from_slice(&0x4E4F534Au32.to_le_bytes());
        glb.extend_from_slice(&json_bytes);

        glb.extend_from_slice(&(bin.len() as u32).to_le_bytes());
        glb.extend_from_slice(&0x004E4942u32.to_le_bytes());
        glb.extend_from_slice(&bin);
        glb
    }

    #[test]
    fn parses_synthetic_glb_with_instancing_and_extras() {
        let glb = build_minimal_test_glb();
        let importer = GlbImporter;
        assert!(importer.can_parse(&glb[..4], Some("plant.glb")));

        let ir = importer
            .import(&LoadInput::single(&glb, Some("plant.glb")), &LoadOptions::default())
            .expect("valid GLB should import cleanly");

        let stats = ir.stats();
        assert_eq!(stats.mesh_count, 1);
        assert_eq!(stats.node_count, 2);
        assert_eq!(stats.instance_count, 2);
        assert_eq!(stats.unique_triangles, 1);
        assert_eq!(stats.instanced_triangles, 2);
        assert_eq!(ir.meshes[0].submeshes[0].normals.len(), 3);
        assert_eq!(ir.node_properties(0).len(), 2);
    }
}
