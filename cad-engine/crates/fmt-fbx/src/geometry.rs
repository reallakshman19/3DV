//! FBX `Geometry` node decoder producing `scene_ir::MeshAsset`.
//!
//! Handles:
//! - `Vertices` (`f64` triplets) and `PolygonVertexIndex` (negative bitwise-NOT `!idx` terminator)
//! - `LayerElementNormal`, `LayerElementUV` (configurable V-flip), and `LayerElementMaterial`
//! - All FBX mapping modes (`ByControlPoint`, `ByPolygonVertex`, `ByPolygon`, `AllSame`)
//!   and reference modes (`Direct`, `IndexToDirect`)
//! - Concave n-gon triangulation via `geom_kernel::triangulate_polygon_3d`
//! - Automatic smooth normal synthesis via `geom_kernel::compute_smooth_normals` when missing

use std::collections::HashMap;

use geom_kernel::{compute_smooth_normals, triangulate_polygon_3d};
use glam::Vec3;
use io_core::{ImportError, LoadOptions};
use scene_ir::{MeshAsset, SubMesh};

use crate::raw::{FbxNode, FbxProperty};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum MappingMode {
    ByControlPoint,
    ByPolygonVertex,
    ByPolygon,
    AllSame,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ReferenceMode {
    Direct,
    IndexToDirect,
}

struct LayerVec3 {
    mapping: MappingMode,
    reference: ReferenceMode,
    data: Vec<[f64; 3]>,
    indices: Vec<i32>,
}

impl LayerVec3 {
    fn sample(&self, cp_idx: usize, pv_idx: usize, poly_idx: usize) -> Option<[f32; 3]> {
        let slot = match self.mapping {
            MappingMode::ByControlPoint => cp_idx,
            MappingMode::ByPolygonVertex => pv_idx,
            MappingMode::ByPolygon => poly_idx,
            MappingMode::AllSame => 0,
        };
        let resolved = match self.reference {
            ReferenceMode::Direct => slot,
            ReferenceMode::IndexToDirect => {
                let idx = *self.indices.get(slot)?;
                if idx < 0 {
                    return None;
                }
                idx as usize
            }
        };
        let v = *self.data.get(resolved)?;
        let n = Vec3::new(v[0] as f32, v[1] as f32, v[2] as f32).normalize_or_zero();
        if n.length_squared() < 1e-8 {
            None
        } else {
            Some(n.to_array())
        }
    }
}

struct LayerVec2 {
    mapping: MappingMode,
    reference: ReferenceMode,
    data: Vec<[f64; 2]>,
    indices: Vec<i32>,
}

impl LayerVec2 {
    fn sample(&self, cp_idx: usize, pv_idx: usize, poly_idx: usize, flip_v: bool) -> Option<[f32; 2]> {
        let slot = match self.mapping {
            MappingMode::ByControlPoint => cp_idx,
            MappingMode::ByPolygonVertex => pv_idx,
            MappingMode::ByPolygon => poly_idx,
            MappingMode::AllSame => 0,
        };
        let resolved = match self.reference {
            ReferenceMode::Direct => slot,
            ReferenceMode::IndexToDirect => {
                let idx = *self.indices.get(slot)?;
                if idx < 0 {
                    return None;
                }
                idx as usize
            }
        };
        let uv = *self.data.get(resolved)?;
        let u = uv[0] as f32;
        let v = if flip_v { 1.0 - uv[1] as f32 } else { uv[1] as f32 };
        Some([u, v])
    }
}

struct LayerMaterial {
    mapping: MappingMode,
    materials: Vec<i32>,
}

impl LayerMaterial {
    fn sample(&self, poly_idx: usize) -> Option<usize> {
        let slot = match self.mapping {
            MappingMode::AllSame => 0,
            MappingMode::ByPolygon => poly_idx,
            _ => poly_idx,
        };
        let idx = *self.materials.get(slot).or_else(|| self.materials.first())?;
        if idx < 0 {
            None
        } else {
            Some(idx as usize)
        }
    }
}

/// Decode an FBX `Geometry` node into a canonical `MeshAsset`.
/// `attached_materials` maps per-node FBX material slot index -> `SceneIr::materials` index.
pub fn parse_fbx_geometry(
    geom_node: &FbxNode,
    mesh_name: String,
    attached_materials: &[u32],
    opts: &LoadOptions,
    total_triangles: &mut usize,
) -> Result<MeshAsset, ImportError> {
    let raw_verts = geom_node
        .find_child("Vertices")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_f64_vec)
        .unwrap_or_default();

    let raw_pvi = geom_node
        .find_child("PolygonVertexIndex")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_i32_vec)
        .unwrap_or_default();

    if raw_verts.len() < 9 || raw_pvi.len() < 3 {
        return Ok(MeshAsset {
            name: mesh_name,
            submeshes: Vec::new(),
        });
    }

    if raw_verts.len() % 3 != 0 || raw_verts.iter().any(|v| !v.is_finite()) {
        return Err(ImportError::InvalidData { format: "fbx", message: "invalid control point array".into() });
    }
    let control_points: Vec<[f64; 3]> = raw_verts
        .chunks_exact(3)
        .map(|c| [c[0], c[1], c[2]])
        .collect();

    let normal_layer = parse_normal_layer(geom_node);
    let uv_layer = parse_uv_layer(geom_node);
    let mat_layer = parse_material_layer(geom_node);

    let mut buckets: HashMap<Option<u32>, SubMesh> = HashMap::new();

    // Walk PolygonVertexIndex; negative index `!idx` terminates each polygon
    let mut poly_corners: Vec<(usize, usize)> = Vec::with_capacity(8); // (cp_idx, pv_idx)
    let mut poly_positions: Vec<[f64; 3]> = Vec::with_capacity(8);
    let mut poly_idx = 0usize;

    for (pv_idx, &raw_idx) in raw_pvi.iter().enumerate() {
        let is_end = raw_idx < 0;
        let cp_idx = if is_end { (!raw_idx) as usize } else { raw_idx as usize };

        if cp_idx >= control_points.len() {
            return Err(ImportError::InvalidData { format: "fbx", message: "polygon control point index out of range".into() });
        }
        poly_corners.push((cp_idx, pv_idx));
        poly_positions.push(control_points[cp_idx]);

        if is_end {
            if poly_corners.len() >= 3 {
                let local_tris = if poly_corners.len() == 3 {
                    vec![0u32, 1, 2]
                } else {
                    triangulate_polygon_3d(&poly_positions)
                };

                let tri_count = local_tris.len() / 3;
                *total_triangles += tri_count;
                if *total_triangles > opts.limits.max_triangles {
                    return Err(ImportError::LimitExceeded {
                        limit: "max_triangles",
                        actual: *total_triangles as u64,
                        max: opts.limits.max_triangles as u64,
                    });
                }

                let mat_slot = mat_layer
                    .as_ref()
                    .and_then(|l| l.sample(poly_idx))
                    .unwrap_or(0);
                let resolved_mat = attached_materials
                    .get(mat_slot)
                    .copied()
                    .or_else(|| attached_materials.first().copied());

                let sub = buckets.entry(resolved_mat).or_insert_with(|| SubMesh {
                    positions: Vec::new(),
                    normals: Vec::new(),
                    uvs: Vec::new(),
                    indices: Vec::new(),
                    material: resolved_mat,
                });

                let base = sub.positions.len() as u32;
                for &(cp, pv) in &poly_corners {
                    sub.positions.push(control_points[cp]);
                    if let Some(ref nl) = normal_layer {
                        sub.normals
                            .push(nl.sample(cp, pv, poly_idx).unwrap_or([0.0, 1.0, 0.0]));
                    }
                    if let Some(ref ul) = uv_layer {
                        sub.uvs
                            .push(ul.sample(cp, pv, poly_idx, opts.flip_uv_v).unwrap_or([0.0, 0.0]));
                    }
                }

                for idx in local_tris {
                    sub.indices.push(base + idx);
                }
            }

            poly_corners.clear();
            poly_positions.clear();
            poly_idx += 1;
        }
    }

    if !poly_corners.is_empty() {
        return Err(ImportError::InvalidData { format: "fbx", message: "unterminated polygon".into() });
    }
    let mut submeshes: Vec<SubMesh> = buckets
        .into_values()
        .map(|mut sub| {
            if sub.normals.len() != sub.positions.len() {
                sub.normals = compute_smooth_normals(&sub.positions, &sub.indices);
            }
            sub
        })
        .collect();
    submeshes.sort_by_key(|s| s.material.unwrap_or(u32::MAX));

    Ok(MeshAsset {
        name: mesh_name,
        submeshes,
    })
}

fn parse_mapping_mode(layer: &FbxNode) -> MappingMode {
    let s = layer
        .find_child("MappingInformationType")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_str)
        .unwrap_or("");
    match s {
        "ByControlPoint" | "ByVertice" | "ByVertex" => MappingMode::ByControlPoint,
        "ByPolygon" => MappingMode::ByPolygon,
        "AllSame" => MappingMode::AllSame,
        _ => MappingMode::ByPolygonVertex,
    }
}

fn parse_reference_mode(layer: &FbxNode) -> ReferenceMode {
    let s = layer
        .find_child("ReferenceInformationType")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_str)
        .unwrap_or("");
    match s {
        "IndexToDirect" | "Index" => ReferenceMode::IndexToDirect,
        _ => ReferenceMode::Direct,
    }
}

fn parse_normal_layer(geom: &FbxNode) -> Option<LayerVec3> {
    let layer = geom.find_child("LayerElementNormal")?;
    let raw = layer
        .find_child("Normals")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_f64_vec)?;
    let data: Vec<[f64; 3]> = raw.chunks_exact(3).map(|c| [c[0], c[1], c[2]]).collect();
    if data.is_empty() {
        return None;
    }
    let indices = layer
        .find_child("NormalsIndex")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_i32_vec)
        .unwrap_or_default();

    Some(LayerVec3 {
        mapping: parse_mapping_mode(layer),
        reference: parse_reference_mode(layer),
        data,
        indices,
    })
}

fn parse_uv_layer(geom: &FbxNode) -> Option<LayerVec2> {
    let layer = geom.find_child("LayerElementUV")?;
    let raw = layer
        .find_child("UV")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_f64_vec)?;
    let data: Vec<[f64; 2]> = raw.chunks_exact(2).map(|c| [c[0], c[1]]).collect();
    if data.is_empty() {
        return None;
    }
    let indices = layer
        .find_child("UVIndex")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_i32_vec)
        .unwrap_or_default();

    Some(LayerVec2 {
        mapping: parse_mapping_mode(layer),
        reference: parse_reference_mode(layer),
        data,
        indices,
    })
}

fn parse_material_layer(geom: &FbxNode) -> Option<LayerMaterial> {
    let layer = geom.find_child("LayerElementMaterial")?;
    let materials = layer
        .find_child("Materials")
        .and_then(|n| n.properties.first())
        .and_then(FbxProperty::as_i32_vec)?;
    if materials.is_empty() {
        return None;
    }
    Some(LayerMaterial {
        mapping: parse_mapping_mode(layer),
        materials,
    })
}
