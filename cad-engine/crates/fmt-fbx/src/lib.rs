//! Pure-Rust binary Autodesk FBX 7.x frontend (`7100..=7700+`) emitting the
//! canonical Right-Handed, Y-up, 1-meter `f64` `SceneIr`.
//!
//! Shared workspace crates reused directly:
//! - `io-core`: `ByteCursor`, `inflate_zlib_bounded`, `ParseLimits`
//! - `geom-kernel`: `triangulate_polygon_3d` (concave CAD n-gons) & `compute_smooth_normals`
//! - `scene-ir`: canonical `SceneIr`, `PropertyStore`, `MaterialIr`

pub mod geometry;
pub mod raw;
pub mod transform;

use std::collections::HashMap;

use glam::DMat4;
use io_core::{ImportError, LoadInput, LoadOptions};
use scene_ir::{
    AlphaModeIr, MaterialIr, PropertyEntry, PropertyValue, SceneImporter, SceneIr, SceneNode,
};

use crate::{
    geometry::parse_fbx_geometry,
    raw::{parse_binary_fbx, FbxNode, FbxProperty},
    transform::{
        evaluate_model_transforms, global_settings_to_canonical_mat4, is_near_identity,
        parse_properties70, P70Value,
    },
};

pub const FBX_BINARY_MAGIC: &[u8; 23] = b"Kaydara FBX Binary  \x00\x1a\x00";

#[derive(Debug, Default, Clone, Copy)]
pub struct FbxImporter;

impl SceneImporter for FbxImporter {
    fn format_id(&self) -> &'static str {
        "fbx"
    }

    fn can_parse(&self, magic_head: &[u8], filename: Option<&str>) -> bool {
        if magic_head.len() >= FBX_BINARY_MAGIC.len()
            && &magic_head[0..FBX_BINARY_MAGIC.len()] == FBX_BINARY_MAGIC
        {
            return true;
        }
        filename.is_some_and(|f| f.to_ascii_lowercase().ends_with(".fbx"))
    }

    fn import(&self, input: &LoadInput<'_>, opts: &LoadOptions) -> Result<SceneIr, ImportError> {
        let doc = parse_binary_fbx(input.primary, &opts.limits)?;

        // 1. GlobalSettings (UnitScaleFactor + UpAxis/FrontAxis/CoordAxis)
        let global_props = doc
            .find_child("GlobalSettings")
            .map(parse_properties70)
            .unwrap_or_default();
        let root_basis = global_settings_to_canonical_mat4(&global_props);

        // 2. Definitions -> PropertyTemplate fallback defaults per object class
        let mut templates: HashMap<String, HashMap<String, P70Value>> = HashMap::new();
        if let Some(defs) = doc.find_child("Definitions") {
            for obj_type in defs.children_named("ObjectType") {
                if let Some(class_name) = obj_type.properties.first().and_then(FbxProperty::as_str) {
                    if let Some(pt) = obj_type.find_child("PropertyTemplate") {
                        templates.insert(class_name.to_string(), parse_properties70(pt));
                    }
                }
            }
        }

        // 3. Index Objects by i64 ID
        let mut models: Vec<(i64, String, &FbxNode)> = Vec::new();
        let mut model_ids: HashMap<i64, usize> = HashMap::new();
        let mut geometries: HashMap<i64, (String, &FbxNode)> = HashMap::new();
        let mut materials_raw: Vec<(i64, String, &FbxNode)> = Vec::new();

        if let Some(objects) = doc.find_child("Objects") {
            for obj in &objects.children {
                let Some(id) = obj.properties.first().and_then(FbxProperty::as_i64) else {
                    continue;
                };
                let raw_name = obj
                    .properties
                    .get(1)
                    .and_then(FbxProperty::as_str)
                    .unwrap_or("");
                let display_name = split_fbx_object_name(raw_name);

                match obj.name.as_str() {
                    "Model" => {
                        let idx = models.len();
                        model_ids.insert(id, idx);
                        models.push((id, display_name, obj));
                    }
                    "Geometry" => {
                        geometries.insert(id, (display_name, obj));
                    }
                    "Material" => {
                        materials_raw.push((id, display_name, obj));
                    }
                    _ => {}
                }
            }
        }

        // 4. Parse Connections ("OO" object-to-object & "OP" object-to-property)
        let mut model_parent: HashMap<i64, i64> = HashMap::new();
        let mut model_geoms: HashMap<i64, Vec<i64>> = HashMap::new();
        let mut model_mats: HashMap<i64, Vec<i64>> = HashMap::new();

        if let Some(conns) = doc.find_child("Connections") {
            for c in conns.children_named("C") {
                let kind = c.properties.first().and_then(FbxProperty::as_str).unwrap_or("");
                if kind != "OO" && kind != "OP" {
                    continue;
                }
                let (Some(child_id), Some(parent_id)) = (
                    c.properties.get(1).and_then(FbxProperty::as_i64),
                    c.properties.get(2).and_then(FbxProperty::as_i64),
                ) else {
                    continue;
                };

                if model_ids.contains_key(&child_id) && (parent_id == 0 || model_ids.contains_key(&parent_id)) {
                    model_parent.insert(child_id, parent_id);
                } else if geometries.contains_key(&child_id) && model_ids.contains_key(&parent_id) {
                    model_geoms.entry(parent_id).or_default().push(child_id);
                } else if model_ids.contains_key(&parent_id) {
                    // Track Material -> Model connections in connection order (material slots)
                    model_mats.entry(parent_id).or_default().push(child_id);
                }
            }
        }

        let mut scene = SceneIr::new("fbx");

        // 5. Convert Materials into MaterialIr
        let mat_defaults = templates.get("Material");
        let mut fbx_mat_to_ir: HashMap<i64, u32> = HashMap::new();
        for (mat_id, name, node) in materials_raw {
            let props = parse_properties70(node);
            let mat = build_material_ir(name, &props, mat_defaults);
            let ir_idx = scene.materials.len() as u32;
            scene.materials.push(mat);
            fbx_mat_to_ir.insert(mat_id, ir_idx);
        }

        // 6. Emit Root node applying GlobalSettings axis & meter scaling
        let root_props = vec![PropertyEntry {
            key: "FBX.Version".into(),
            value: PropertyValue::Int(doc.version as i64),
        }];
        let root_prop_range = scene.properties.push_group(root_props);
        let root_node_id = 0u32;
        scene.nodes.push(SceneNode {
            id: root_node_id,
            parent: None,
            name: "FBX_Root".to_string(),
            local_transform: root_basis,
            mesh: None,
            prop_range: root_prop_range,
        });

        // Pre-assign stable SceneNode IDs (1..=models.len()) for all FBX Models so parent links resolve cleanly
        let mut fbx_model_to_node: HashMap<i64, u32> = HashMap::with_capacity(models.len());
        for (idx, (id, _, _)) in models.iter().enumerate() {
            fbx_model_to_node.insert(*id, (idx + 1) as u32);
        }

        // Cache parsed MeshAssets by (fbx_geom_id, attached_material_indices) to preserve instancing!
        let mut mesh_cache: HashMap<(i64, Vec<u32>), u32> = HashMap::new();
        let mut deferred_geom_leaves: Vec<SceneNode> = Vec::new();
        let mut total_triangles = 0usize;
        let model_defaults = templates.get("Model");

        for (model_id, display_name, model_node) in &models {
            let node_id = fbx_model_to_node[model_id];
            let parent_node_id = match model_parent.get(model_id).copied() {
                Some(0) | None => Some(root_node_id),
                Some(pid) => fbx_model_to_node.get(&pid).copied().or(Some(root_node_id)),
            };

            let props = parse_properties70(model_node);
            let (local_transform, geom_transform) = evaluate_model_transforms(&props, model_defaults);

            // Convert Properties70 entries into PropertyStore for UI inspection
            let mut prop_entries: Vec<PropertyEntry> = props
                .iter()
                .map(|(k, v)| PropertyEntry {
                    key: k.clone(),
                    value: match v {
                        P70Value::Bool(b) => PropertyValue::Bool(*b),
                        P70Value::Int(i) => PropertyValue::Int(*i),
                        P70Value::Float(f) => PropertyValue::Float(*f),
                        P70Value::Vec3(arr) => PropertyValue::Vec3(*arr),
                        P70Value::String(s) => PropertyValue::String(s.clone()),
                    },
                })
                .collect();
            prop_entries.sort_by(|a, b| a.key.cmp(&b.key));
            let prop_range = scene.properties.push_group(prop_entries);

            let attached_mats: Vec<u32> = model_mats
                .get(model_id)
                .map(|ids| {
                    ids.iter()
                        .filter_map(|mid| fbx_mat_to_ir.get(mid).copied())
                        .collect()
                })
                .unwrap_or_default();

            let mut resolved_meshes: Vec<u32> = Vec::new();
            if let Some(geom_ids) = model_geoms.get(model_id) {
                for &gid in geom_ids {
                    let cache_key = (gid, attached_mats.clone());
                    let mesh_idx = if let Some(&cached) = mesh_cache.get(&cache_key) {
                        cached
                    } else if let Some((gname, gnode)) = geometries.get(&gid) {
                        let mesh_name = if gname.is_empty() {
                            display_name.clone()
                        } else {
                            gname.clone()
                        };
                        let asset = parse_fbx_geometry(
                            gnode,
                            mesh_name,
                            &attached_mats,
                            opts,
                            &mut total_triangles,
                        )?;
                        let idx = scene.meshes.len() as u32;
                        scene.meshes.push(asset);
                        mesh_cache.insert(cache_key, idx);
                        idx
                    } else {
                        continue;
                    };
                    resolved_meshes.push(mesh_idx);
                }
            }

            // If there is a single geometry and no Geometric* offset, attach directly to this node.
            // Otherwise emit non-propagated leaf child node(s) carrying `geom_transform` so child
            // Models never inherit GeometricTranslation/Rotation/Scaling AND instancing is preserved.
            let geom_is_identity = is_near_identity(geom_transform);
            let direct_mesh = if resolved_meshes.len() == 1 && geom_is_identity {
                Some(resolved_meshes[0])
            } else {
                None
            };

            scene.nodes.push(SceneNode {
                id: node_id,
                parent: parent_node_id,
                name: if display_name.is_empty() {
                    format!("model_{model_id}")
                } else {
                    display_name.clone()
                },
                local_transform,
                mesh: direct_mesh,
                prop_range: prop_range.clone(),
            });

            if direct_mesh.is_none() {
                for (g_i, mesh_idx) in resolved_meshes.into_iter().enumerate() {
                    deferred_geom_leaves.push(SceneNode {
                        id: 0, // assigned right below
                        parent: Some(node_id),
                        name: format!("{display_name}__geom_{g_i}"),
                        local_transform: if geom_is_identity {
                            DMat4::IDENTITY
                        } else {
                            geom_transform
                        },
                        mesh: Some(mesh_idx),
                        prop_range: prop_range.clone(),
                    });
                }
            }
        }

        for mut leaf in deferred_geom_leaves {
            leaf.id = scene.nodes.len() as u32;
            scene.nodes.push(leaf);
        }

        Ok(scene)
    }
}

/// FBX object names encode `"DisplayName\0\x01ClassName"`; extract the clean display name.
fn split_fbx_object_name(raw: &str) -> String {
    if let Some((head, _)) = raw.split_once("\0\x01") {
        head.to_string()
    } else if let Some((head, _)) = raw.split_once("::") {
        // Older FBX convention: "Model::DisplayName"
        raw.split_once("::").map(|(_, tail)| tail.to_string()).unwrap_or_else(|| head.to_string())
    } else {
        raw.trim_end_matches('\0').to_string()
    }
}

fn build_material_ir(
    name: String,
    props: &HashMap<String, P70Value>,
    defaults: Option<&HashMap<String, P70Value>>,
) -> MaterialIr {
    let get_vec3 = |key: &str| -> Option<[f64; 3]> {
        props
            .get(key)
            .and_then(P70Value::as_vec3)
            .or_else(|| defaults.and_then(|d| d.get(key)).and_then(P70Value::as_vec3))
    };
    let get_f64 = |key: &str| -> Option<f64> {
        props
            .get(key)
            .and_then(P70Value::as_f64)
            .or_else(|| defaults.and_then(|d| d.get(key)).and_then(P70Value::as_f64))
    };

    let diffuse = get_vec3("DiffuseColor").unwrap_or([0.75, 0.78, 0.82]);
    let diffuse_factor = get_f64("DiffuseFactor").unwrap_or(1.0).clamp(0.0, 1.0);
    let opacity = get_f64("Opacity")
        .or_else(|| get_f64("TransparencyFactor").map(|t| 1.0 - t))
        .unwrap_or(1.0)
        .clamp(0.0, 1.0);

    let shininess = get_f64("Shininess").unwrap_or(20.0).max(0.0);
    // Roughness approximation from Phong shininess exponent
    let roughness = (2.0 / (shininess + 2.0)).sqrt().clamp(0.08, 1.0) as f32;
    let metallic = get_f64("ReflectionFactor").unwrap_or(0.1).clamp(0.0, 1.0) as f32;

    MaterialIr {
        name: if name.is_empty() {
            "fbx_material".into()
        } else {
            name
        },
        base_color: [
            (diffuse[0] * diffuse_factor) as f32,
            (diffuse[1] * diffuse_factor) as f32,
            (diffuse[2] * diffuse_factor) as f32,
            opacity as f32,
        ],
        metallic,
        roughness,
        double_sided: false,
        alpha_mode: if opacity < 0.99 {
            AlphaModeIr::Blend
        } else {
            AlphaModeIr::Opaque
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::ZlibEncoder, Compression};
    use glam::DVec3;
    use std::io::Write;

    #[allow(dead_code)]
    enum TestProp {
        I32(i32),
        I64(i64),
        F64(f64),
        Str(String),
        F64Arr(Vec<f64>, bool), // bool = zlib compressed
        I32Arr(Vec<i32>, bool),
    }

    struct TestNode {
        name: String,
        props: Vec<TestProp>,
        children: Vec<TestNode>,
    }

    impl TestNode {
        fn new(name: &str, props: Vec<TestProp>, children: Vec<TestNode>) -> Self {
            Self {
                name: name.to_string(),
                props,
                children,
            }
        }
    }

    fn write_prop(buf: &mut Vec<u8>, p: &TestProp) {
        match p {
            TestProp::I32(v) => {
                buf.push(b'I');
                buf.extend_from_slice(&v.to_le_bytes());
            }
            TestProp::I64(v) => {
                buf.push(b'L');
                buf.extend_from_slice(&v.to_le_bytes());
            }
            TestProp::F64(v) => {
                buf.push(b'D');
                buf.extend_from_slice(&v.to_le_bytes());
            }
            TestProp::Str(s) => {
                buf.push(b'S');
                buf.extend_from_slice(&(s.len() as u32).to_le_bytes());
                buf.extend_from_slice(s.as_bytes());
            }
            TestProp::F64Arr(vals, compress) => {
                buf.push(b'd');
                let mut raw = Vec::with_capacity(vals.len() * 8);
                for v in vals {
                    raw.extend_from_slice(&v.to_le_bytes());
                }
                write_arr_payload(buf, vals.len(), &raw, *compress);
            }
            TestProp::I32Arr(vals, compress) => {
                buf.push(b'i');
                let mut raw = Vec::with_capacity(vals.len() * 4);
                for v in vals {
                    raw.extend_from_slice(&v.to_le_bytes());
                }
                write_arr_payload(buf, vals.len(), &raw, *compress);
            }
        }
    }

    fn write_arr_payload(buf: &mut Vec<u8>, count: usize, raw: &[u8], compress: bool) {
        buf.extend_from_slice(&(count as u32).to_le_bytes());
        if compress {
            let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
            enc.write_all(raw).unwrap();
            let z = enc.finish().unwrap();
            buf.extend_from_slice(&1u32.to_le_bytes());
            buf.extend_from_slice(&(z.len() as u32).to_le_bytes());
            buf.extend_from_slice(&z);
        } else {
            buf.extend_from_slice(&0u32.to_le_bytes());
            buf.extend_from_slice(&(raw.len() as u32).to_le_bytes());
            buf.extend_from_slice(raw);
        }
    }

    fn write_node(buf: &mut Vec<u8>, node: &TestNode, is_64bit: bool) {
        let mut prop_buf = Vec::new();
        for p in &node.props {
            write_prop(&mut prop_buf, p);
        }

        let start = buf.len();
        let header_size = if is_64bit { 25 } else { 13 };
        // Reserve header space
        buf.resize(start + header_size, 0);
        buf.extend_from_slice(node.name.as_bytes());
        buf.extend_from_slice(&prop_buf);

        if !node.children.is_empty() {
            for ch in &node.children {
                write_node(buf, ch, is_64bit);
            }
            // Null sentinel closing child list
            buf.resize(buf.len() + header_size, 0);
        }

        let end_offset = buf.len();
        if is_64bit {
            buf[start..start + 8].copy_from_slice(&(end_offset as u64).to_le_bytes());
            buf[start + 8..start + 16].copy_from_slice(&(node.props.len() as u64).to_le_bytes());
            buf[start + 16..start + 24].copy_from_slice(&(prop_buf.len() as u64).to_le_bytes());
            buf[start + 24] = node.name.len() as u8;
        } else {
            buf[start..start + 4].copy_from_slice(&(end_offset as u32).to_le_bytes());
            buf[start + 4..start + 8].copy_from_slice(&(node.props.len() as u32).to_le_bytes());
            buf[start + 8..start + 12].copy_from_slice(&(prop_buf.len() as u32).to_le_bytes());
            buf[start + 12] = node.name.len() as u8;
        }
    }

    fn p70_vec3(name: &str, ty: &str, v: [f64; 3]) -> TestNode {
        TestNode::new(
            "P",
            vec![
                TestProp::Str(name.into()),
                TestProp::Str(ty.into()),
                TestProp::Str("".into()),
                TestProp::Str("A".into()),
                TestProp::F64(v[0]),
                TestProp::F64(v[1]),
                TestProp::F64(v[2]),
            ],
            vec![],
        )
    }

    fn p70_f64(name: &str, val: f64) -> TestNode {
        TestNode::new(
            "P",
            vec![
                TestProp::Str(name.into()),
                TestProp::Str("double".into()),
                TestProp::Str("Number".into()),
                TestProp::Str("".into()),
                TestProp::F64(val),
            ],
            vec![],
        )
    }

    fn build_synthetic_fbx(version: u32, compress_arrays: bool) -> Vec<u8> {
        let is_64bit = version >= 7500;
        let mut buf = Vec::new();
        buf.extend_from_slice(FBX_BINARY_MAGIC);
        buf.extend_from_slice(&version.to_le_bytes());

        // UnitScaleFactor = 100.0 (1 FBX unit = 1 meter)
        let global_settings = TestNode::new(
            "GlobalSettings",
            vec![],
            vec![TestNode::new(
                "Properties70",
                vec![],
                vec![p70_f64("UnitScaleFactor", 100.0)],
            )],
        );

        // Concave L-shaped 6-gon plate (tests ear clipping + bitwise-NOT terminator !5 == -6)
        let geom = TestNode::new(
            "Geometry",
            vec![
                TestProp::I64(100),
                TestProp::Str("PlateGeom\0\x01Geometry".into()),
                TestProp::Str("Mesh".into()),
            ],
            vec![
                TestNode::new(
                    "Vertices",
                    vec![TestProp::F64Arr(
                        vec![
                            0.0, 0.0, 0.0,
                            2.0, 0.0, 0.0,
                            2.0, 0.0, 1.0,
                            1.0, 0.0, 1.0,
                            1.0, 0.0, 2.0,
                            0.0, 0.0, 2.0,
                        ],
                        compress_arrays,
                    )],
                    vec![],
                ),
                TestNode::new(
                    "PolygonVertexIndex",
                    vec![TestProp::I32Arr(vec![0, 1, 2, 3, 4, !5], compress_arrays)],
                    vec![],
                ),
            ],
        );

        // Parent Model with Lcl Translation (10,0,0) AND GeometricTranslation (0,5,0)
        let parent_model = TestNode::new(
            "Model",
            vec![
                TestProp::I64(200),
                TestProp::Str("ParentSkid\0\x01Model".into()),
                TestProp::Str("Mesh".into()),
            ],
            vec![TestNode::new(
                "Properties70",
                vec![],
                vec![
                    p70_vec3("Lcl Translation", "Lcl Translation", [10.0, 0.0, 0.0]),
                    p70_vec3("GeometricTranslation", "Vector3D", [0.0, 5.0, 0.0]),
                ],
            )],
        );

        // Child Model sharing the same Geometry (instancing!) at local (3,0,0)
        // Must NOT inherit parent's GeometricTranslation Y=+5!
        let child_model = TestNode::new(
            "Model",
            vec![
                TestProp::I64(201),
                TestProp::Str("ChildPlate\0\x01Model".into()),
                TestProp::Str("Mesh".into()),
            ],
            vec![TestNode::new(
                "Properties70",
                vec![],
                vec![p70_vec3("Lcl Translation", "Lcl Translation", [3.0, 0.0, 0.0])],
            )],
        );

        let mat = TestNode::new(
            "Material",
            vec![
                TestProp::I64(300),
                TestProp::Str("SteelRed\0\x01Material".into()),
                TestProp::Str("".into()),
            ],
            vec![TestNode::new(
                "Properties70",
                vec![],
                vec![p70_vec3("DiffuseColor", "Color", [0.8, 0.2, 0.1])],
            )],
        );

        let objects = TestNode::new("Objects", vec![], vec![geom, parent_model, child_model, mat]);
        let connections = TestNode::new(
            "Connections",
            vec![],
            vec![
                TestNode::new("C", vec![TestProp::Str("OO".into()), TestProp::I64(200), TestProp::I64(0)], vec![]),
                TestNode::new("C", vec![TestProp::Str("OO".into()), TestProp::I64(201), TestProp::I64(200)], vec![]),
                TestNode::new("C", vec![TestProp::Str("OO".into()), TestProp::I64(100), TestProp::I64(200)], vec![]),
                TestNode::new("C", vec![TestProp::Str("OO".into()), TestProp::I64(100), TestProp::I64(201)], vec![]),
                TestNode::new("C", vec![TestProp::Str("OO".into()), TestProp::I64(300), TestProp::I64(200)], vec![]),
                TestNode::new("C", vec![TestProp::Str("OO".into()), TestProp::I64(300), TestProp::I64(201)], vec![]),
            ],
        );

        write_node(&mut buf, &global_settings, is_64bit);
        write_node(&mut buf, &objects, is_64bit);
        write_node(&mut buf, &connections, is_64bit);
        // Root null sentinel
        buf.resize(buf.len() + if is_64bit { 25 } else { 13 }, 0);
        buf
    }

    #[test]
    fn imports_fbx_7400_and_7500_zlib_with_non_propagated_geometric_offset() {
        for (version, compress) in [(7400, false), (7500, true)] {
            let bytes = build_synthetic_fbx(version, compress);
            let importer = FbxImporter;
            assert!(importer.can_parse(&bytes[..32], Some("skid.fbx")));

            let ir = importer
                .import(&LoadInput::single(&bytes, Some("skid.fbx")), &LoadOptions::default())
                .unwrap_or_else(|e| panic!("FBX {version} failed: {e}"));

            let stats = ir.stats();
            assert_eq!(stats.source_format, "fbx");
            // Single shared MeshAsset (instancing preserved across ParentSkid & ChildPlate!)
            assert_eq!(stats.mesh_count, 1);
            assert_eq!(stats.instance_count, 2);
            // Concave 6-gon -> 4 triangles
            assert_eq!(stats.unique_triangles, 4);
            assert_eq!(stats.instanced_triangles, 8);
            assert_eq!(stats.material_count, 1);

            // Verify transforms:
            // ParentSkid geometry leaf should sit at (10, 5, 0)
            // ChildPlate should sit at (13, 0, 0) — NOT (13, 5, 0)!
            let worlds = ir.compute_world_transforms();
            let child_node = ir.nodes.iter().find(|n| n.name == "ChildPlate").unwrap();
            let child_pos = worlds[child_node.id as usize].transform_point3(DVec3::ZERO);
            assert!((child_pos.x - 13.0).abs() < 1e-6, "child x={}", child_pos.x);
            assert!(child_pos.y.abs() < 1e-6, "child inherited GeometricTranslation! y={}", child_pos.y);

            let parent_geom = ir.nodes.iter().find(|n| n.name == "ParentSkid__geom_0").unwrap();
            let parent_geom_pos = worlds[parent_geom.id as usize].transform_point3(DVec3::ZERO);
            assert!((parent_geom_pos.x - 10.0).abs() < 1e-6);
            assert!((parent_geom_pos.y - 5.0).abs() < 1e-6);
        }
    }
}
