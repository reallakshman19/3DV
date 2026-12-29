//! AVEVA PDMS/E3D binary `.rvm` + companion `.att`/`.txt` frontend.

pub mod att;
pub mod binary;
pub mod palette;

use std::collections::HashMap;

use geom_kernel::{
    compute_smooth_normals,
    primitives::{tessellate_primitive, PrimitiveKind, TessellationConfig},
    triangulate_polygon_with_holes_3d,
};
use glam::{DMat3, DMat4, DVec3, DVec4, Vec3};
use io_core::{ImportError, LoadInput, LoadOptions};
use scene_ir::{
    MaterialIr, MeshAsset, PropertyEntry, PropertyValue, SceneImporter, SceneIr, SceneNode, SubMesh,
};

use crate::{
    att::AttributeMap,
    binary::{parse_binary_rvm, RvmContour, RvmGeomData, RvmGeomRole, RvmPolygon},
    palette::{default_pdms_rgb, material_from_rgb},
};

const RVM_BINARY_HEAD_MAGIC: [u8; 16] = [
    0, 0, 0, b'H', 0, 0, 0, b'E', 0, 0, 0, b'A', 0, 0, 0, b'D',
];

#[derive(Debug, Default, Clone, Copy)]
pub struct RvmImporter;

impl SceneImporter for RvmImporter {
    fn format_id(&self) -> &'static str {
        "rvm"
    }

    fn can_parse(&self, magic_head: &[u8], filename: Option<&str>) -> bool {
        if magic_head.len() >= 16 && magic_head[0..16] == RVM_BINARY_HEAD_MAGIC {
            return true;
        }
        filename.is_some_and(|f| f.to_ascii_lowercase().ends_with(".rvm"))
    }

    fn import(&self, input: &LoadInput<'_>, opts: &LoadOptions) -> Result<SceneIr, ImportError> {
        if input.primary.len() < 16 || input.primary[0..16] != RVM_BINARY_HEAD_MAGIC {
            return Err(ImportError::InvalidData {
                format: "rvm",
                message: "expected binary RVM file starting with big-endian HEAD chunk".into(),
            });
        }

        let rvm = parse_binary_rvm(input.primary, &opts.limits)?;

        let mut attr_map = AttributeMap::default();
        for (_name, bytes) in input.find_companions_by_exts(&["att", "attr", "txt"]) {
            attr_map.extend_from_bytes(bytes);
        }

        let mut scene = SceneIr::new("rvm");

        let mut colr_rgb: HashMap<u32, ([f32; 3], f32)> = HashMap::new();
        for c in &rvm.colors {
            let rgb = [
                c.rgb[0] as f32 / 255.0,
                c.rgb[1] as f32 / 255.0,
                c.rgb[2] as f32 / 255.0,
            ];
            let alpha = 1.0 - (c.transparency as f32 / 255.0);
            colr_rgb.insert(c.index, (rgb, alpha.clamp(0.15, 1.0)));
        }

        let mut mat_cache: HashMap<(u32, u8), u32> = HashMap::new();
        let mut resolve_material =
            |color_id: u32, role: RvmGeomRole, materials: &mut Vec<MaterialIr>| -> u32 {
                let role_tag = match role {
                    RvmGeomRole::Solid => 0u8,
                    RvmGeomRole::Insulation => 1u8,
                    RvmGeomRole::Obstruction => 2u8,
                };
                if let Some(&idx) = mat_cache.get(&(color_id, role_tag)) {
                    return idx;
                }
                let (base_rgb, base_alpha) = colr_rgb
                    .get(&color_id)
                    .copied()
                    .unwrap_or_else(|| (default_pdms_rgb(color_id), 1.0));

                let (name, rgb, alpha) = match role {
                    RvmGeomRole::Solid => (format!("pdms_color_{color_id}"), base_rgb, base_alpha),
                    RvmGeomRole::Insulation => (
                        format!("pdms_insulation_{color_id}"),
                        [0.92, 0.86, 0.55],
                        0.45,
                    ),
                    RvmGeomRole::Obstruction => (
                        format!("pdms_obstruction_{color_id}"),
                        [0.90, 0.30, 0.25],
                        0.25,
                    ),
                };
                let idx = materials.len() as u32;
                materials.push(material_from_rgb(name, rgb, alpha));
                mat_cache.insert((color_id, role_tag), idx);
                idx
            };

        let z_up_to_y_up = DMat4::from_cols(
            DVec4::new(1.0, 0.0, 0.0, 0.0),
            DVec4::new(0.0, 0.0, -1.0, 0.0),
            DVec4::new(0.0, 1.0, 0.0, 0.0),
            DVec4::new(0.0, 0.0, 0.0, 1.0),
        );

        let tess_cfg = TessellationConfig {
            tolerance: opts.tessellation_tolerance.max(1e-4),
            min_segments: 8,
            max_segments: 96,
        };

        let mut root_props = Vec::new();
        if !rvm.model_project.is_empty() {
            root_props.push(PropertyEntry {
                key: "RVM.Project".into(),
                value: PropertyValue::String(rvm.model_project.clone()),
            });
        }
        if !rvm.model_name.is_empty() {
            root_props.push(PropertyEntry {
                key: "RVM.Model".into(),
                value: PropertyValue::String(rvm.model_name.clone()),
            });
        }
        if !rvm.header.info.is_empty() {
            root_props.push(PropertyEntry {
                key: "RVM.Info".into(),
                value: PropertyValue::String(rvm.header.info.clone()),
            });
        }
        if !rvm.header.date.is_empty() {
            root_props.push(PropertyEntry {
                key: "RVM.Date".into(),
                value: PropertyValue::String(rvm.header.date.clone()),
            });
        }
        let root_prop_range = scene.properties.push_group(root_props);
        let root_node_id = 0u32;
        scene.nodes.push(SceneNode {
            id: root_node_id,
            parent: None,
            name: if rvm.model_name.is_empty() {
                "RVM_Model".to_string()
            } else {
                rvm.model_name.clone()
            },
            local_transform: z_up_to_y_up,
            mesh: None,
            prop_range: root_prop_range,
        });

        let mut total_triangles = 0usize;
        let mut group_anchors: Vec<DVec3> = Vec::with_capacity(rvm.groups.len());
        let mut group_node_ids: Vec<u32> = Vec::with_capacity(rvm.groups.len());

        for group in &rvm.groups {
            let node_id = scene.nodes.len() as u32;
            let parent_node_id = match group.parent {
                Some(p) => Some(group_node_ids[p as usize]),
                None => Some(root_node_id),
            };
            let parent_anchor = group
                .parent
                .and_then(|p| group_anchors.get(p as usize).copied())
                .unwrap_or(DVec3::ZERO);

            let group_anchor = group
                .primitives
                .first()
                .map(|p| DVec3::new(p.transform_3x4[9], p.transform_3x4[10], p.transform_3x4[11]))
                .unwrap_or(parent_anchor);
            group_anchors.push(group_anchor);
            group_node_ids.push(node_id);

            let mut submeshes_by_mat: HashMap<u32, SubMesh> = HashMap::new();

            for prim in &group.primitives {
                if prim.role == RvmGeomRole::Obstruction && !opts.include_obstructions {
                    continue;
                }
                if prim.role == RvmGeomRole::Insulation && !opts.include_insulation {
                    continue;
                }

                let mat_idx = resolve_material(group.material_id, prim.role, &mut scene.materials);

                let m = mat4_from_rvm_3x4(&prim.transform_3x4);
                let col_scale = (DVec3::new(m.x_axis.x, m.x_axis.y, m.x_axis.z).length()
                    + DVec3::new(m.y_axis.x, m.y_axis.y, m.y_axis.z).length()
                    + DVec3::new(m.z_axis.x, m.z_axis.y, m.z_axis.z).length())
                    / 3.0;
                let prim_cfg = TessellationConfig {
                    tolerance: if col_scale > 1e-6 {
                        tess_cfg.tolerance / col_scale
                    } else {
                        tess_cfg.tolerance
                    },
                    ..tess_cfg
                };

                let local_sub = match &prim.geometry {
                    RvmGeomData::Parametric(kind) => {
                        tessellate_primitive(kind, prim_cfg, Some(mat_idx))
                    }
                    RvmGeomData::FacetGroup(polys) => {
                        tessellate_facet_group(polys, Some(mat_idx))
                    }
                    RvmGeomData::Line { a, b } => {
                        let radius = (a.abs() * 0.5).max(0.002 / col_scale.max(1e-6));
                        tessellate_primitive(
                            &PrimitiveKind::Cylinder {
                                radius,
                                height: b.abs(),
                            },
                            prim_cfg,
                            Some(mat_idx),
                        )
                    }
                };

                if local_sub.positions.is_empty() || local_sub.indices.is_empty() {
                    continue;
                }

                total_triangles += local_sub.indices.len() / 3;
                if total_triangles > opts.limits.max_triangles {
                    return Err(ImportError::LimitExceeded {
                        limit: "max_triangles",
                        actual: total_triangles as u64,
                        max: opts.limits.max_triangles as u64,
                    });
                }

                let det_negative = m.determinant() < 0.0;
                let upper = DMat3::from_mat4(m);
                let normal_mat = if upper.determinant().abs() > 1e-12 {
                    upper.inverse().transpose()
                } else {
                    DMat3::IDENTITY
                };

                let target = submeshes_by_mat.entry(mat_idx).or_insert_with(|| SubMesh {
                    positions: Vec::new(),
                    normals: Vec::new(),
                    uvs: Vec::new(),
                    indices: Vec::new(),
                    material: Some(mat_idx),
                });

                let base_vertex = target.positions.len() as u32;
                for p in &local_sub.positions {
                    let wp = m.transform_point3(DVec3::from_array(*p)) - group_anchor;
                    target.positions.push(wp.to_array());
                }
                for n in &local_sub.normals {
                    let wn = (normal_mat * DVec3::new(n[0] as f64, n[1] as f64, n[2] as f64))
                        .normalize_or_zero();
                    let wn_f32 = if wn.length_squared() < 1e-12 {
                        Vec3::Y
                    } else {
                        wn.as_vec3()
                    };
                    target.normals.push(wn_f32.to_array());
                }

                for tri in local_sub.indices.chunks_exact(3) {
                    if det_negative {
                        target.indices.extend_from_slice(&[
                            base_vertex + tri[0],
                            base_vertex + tri[2],
                            base_vertex + tri[1],
                        ]);
                    } else {
                        target.indices.extend_from_slice(&[
                            base_vertex + tri[0],
                            base_vertex + tri[1],
                            base_vertex + tri[2],
                        ]);
                    }
                }
            }

            let mesh_idx = if submeshes_by_mat.is_empty() {
                None
            } else {
                let mut submeshes: Vec<SubMesh> = submeshes_by_mat.into_values().collect();
                submeshes.sort_by_key(|s| s.material.unwrap_or(u32::MAX));
                let idx = scene.meshes.len() as u32;
                scene.meshes.push(MeshAsset {
                    name: group.name.clone(),
                    submeshes,
                });
                Some(idx)
            };

            let mut node_props = Vec::new();
            node_props.push(PropertyEntry {
                key: "RVM.MaterialId".into(),
                value: PropertyValue::Int(group.material_id as i64),
            });
            if let Some(att_entries) = attr_map.get(&group.name) {
                node_props.extend(att_entries.iter().cloned());
            }
            let prop_range = scene.properties.push_group(node_props);

            scene.nodes.push(SceneNode {
                id: node_id,
                parent: parent_node_id,
                name: if group.name.is_empty() {
                    format!("group_{}", group.id)
                } else {
                    group.name.clone()
                },
                local_transform: DMat4::from_translation(group_anchor - parent_anchor),
                mesh: mesh_idx,
                prop_range,
            });
        }

        Ok(scene)
    }
}

fn mat4_from_rvm_3x4(m: &[f64; 12]) -> DMat4 {
    DMat4::from_cols(
        DVec4::new(m[0], m[1], m[2], 0.0),
        DVec4::new(m[3], m[4], m[5], 0.0),
        DVec4::new(m[6], m[7], m[8], 0.0),
        DVec4::new(m[9], m[10], m[11], 1.0),
    )
}

fn tessellate_facet_group(polygons: &[RvmPolygon], material: Option<u32>) -> SubMesh {
    let mut positions = Vec::new();
    let mut normals = Vec::new();
    let mut indices = Vec::new();

    for poly in polygons {
        let valid_contours: Vec<&RvmContour> = poly
            .contours
            .iter()
            .filter(|c| c.positions.len() >= 3)
            .collect();
        if valid_contours.is_empty() {
            continue;
        }
        let pos_slices: Vec<&[[f64; 3]]> = valid_contours
            .iter()
            .map(|c| c.positions.as_slice())
            .collect();
        let local_tris = triangulate_polygon_with_holes_3d(&pos_slices);
        if local_tris.is_empty() {
            continue;
        }

        let base = positions.len() as u32;
        let mut poly_positions = Vec::new();
        let mut poly_normals = Vec::new();
        let mut all_valid_normals = true;

        for contour in valid_contours {
            poly_positions.extend_from_slice(&contour.positions);
            let contour_ok = contour.normals.len() == contour.positions.len()
                && contour
                    .normals
                    .iter()
                    .all(|n| (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) > 1e-6);
            if contour_ok {
                for n in &contour.normals {
                    poly_normals.push(Vec3::from_array(*n).normalize_or_zero().to_array());
                }
            } else {
                all_valid_normals = false;
            }
        }

        positions.extend_from_slice(&poly_positions);
        if all_valid_normals {
            normals.extend_from_slice(&poly_normals);
        } else {
            let synth = compute_smooth_normals(&poly_positions, &local_tris);
            normals.extend(synth);
        }

        for idx in local_tris {
            indices.push(base + idx);
        }
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn push_rvm_chunk(buf: &mut Vec<u8>, tag: &[u8; 4], version: u32, payload: &[u8]) {
        let start = buf.len();
        let next_offset = start + 28 + payload.len();
        for &b in tag {
            buf.extend_from_slice(&(b as u32).to_be_bytes());
        }
        buf.extend_from_slice(&(next_offset as u32).to_be_bytes());
        buf.extend_from_slice(&1u32.to_be_bytes());
        buf.extend_from_slice(&version.to_be_bytes());
        buf.extend_from_slice(payload);
    }

    fn push_rvm_string(buf: &mut Vec<u8>, s: &str) {
        let raw = s.as_bytes();
        let word_count = (raw.len() + 3) / 4;
        buf.extend_from_slice(&(word_count as u32).to_be_bytes());
        buf.extend_from_slice(raw);
        for _ in 0..(word_count * 4 - raw.len()) {
            buf.push(0);
        }
    }

    fn push_f32_slice(buf: &mut Vec<u8>, vals: &[f32]) {
        for &v in vals {
            buf.extend_from_slice(&v.to_be_bytes());
        }
    }

    pub fn build_synthetic_plant_rvm() -> Vec<u8> {
        let mut out = Vec::new();
        let mut head = Vec::new();
        push_rvm_string(&mut head, "AVEVA E3D Synthetic Plant");
        push_rvm_string(&mut head, "Unit Test");
        push_rvm_string(&mut head, "2026-12-29");
        push_rvm_string(&mut head, "engineer");
        push_rvm_string(&mut head, "UTF-8");
        push_rvm_chunk(&mut out, b"HEAD", 2, &head);

        let mut modl = Vec::new();
        push_rvm_string(&mut modl, "OFFSHORE_ALPHA");
        push_rvm_string(&mut modl, "/PLANT-ZONE-01");
        push_rvm_chunk(&mut out, b"MODL", 1, &modl);

        let mut cntb_pipe = Vec::new();
        push_rvm_string(&mut cntb_pipe, "/PIPE-100-A");
        push_f32_slice(&mut cntb_pipe, &[250_000.0, 50_000.0, 12.0]);
        cntb_pipe.extend_from_slice(&5u32.to_be_bytes());
        cntb_pipe.extend_from_slice(&0u32.to_be_bytes());
        push_rvm_chunk(&mut out, b"CNTB", 3, &cntb_pipe);

        let mut prim_cyl = Vec::new();
        prim_cyl.extend_from_slice(&8u32.to_be_bytes());
        push_f32_slice(
            &mut prim_cyl,
            &[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 250_000.0, 50_000.0, 12.0],
        );
        push_f32_slice(&mut prim_cyl, &[-0.2, -0.2, -1.5, 0.2, 0.2, 1.5]);
        push_f32_slice(&mut prim_cyl, &[0.2, 3.0]);
        push_rvm_chunk(&mut out, b"PRIM", 1, &prim_cyl);

        push_rvm_chunk(&mut out, b"CNTE", 1, &[]);
        push_rvm_chunk(&mut out, b"END:", 1, &[]);
        out
    }

    #[test]
    fn imports_synthetic_binary_rvm_cleanly() {
        let rvm_bytes = build_synthetic_plant_rvm();
        let importer = RvmImporter;
        let ir = importer
            .import(&LoadInput::single(&rvm_bytes, Some("plant.rvm")), &LoadOptions::default())
            .expect("RVM should import");
        assert_eq!(ir.stats().source_format, "rvm");
        assert!(ir.stats().unique_triangles >= 16);
    }
}
