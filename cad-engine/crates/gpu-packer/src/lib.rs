//! Format-agnostic GPU buffer packer.

use glam::{DMat4, DVec3};
use scene_ir::{Aabb64, MaterialIr, SceneIr, SceneStats};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct PackOptions {
    pub recenter_to_origin: bool,
}

impl Default for PackOptions {
    fn default() -> Self {
        Self {
            recenter_to_origin: true,
        }
    }
}

#[derive(Debug, Clone)]
pub struct PackedScene {
    pub world_origin: [f64; 3],
    pub world_aabb: Option<Aabb64>,
    pub stats: SceneStats,
    pub materials: Vec<MaterialIr>,
    pub chunks: Vec<GpuMeshChunk>,
    pub instances: Vec<DrawInstance>,
    pub nodes: Vec<SceneTreeNode>,
}

#[derive(Debug, Clone)]
pub struct GpuMeshChunk {
    pub mesh_index: u32,
    pub submesh_index: u32,
    pub material_index: Option<u32>,
    pub positions: Vec<f32>,
    pub normals: Vec<f32>,
    pub uvs: Vec<f32>,
    pub indices: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrawInstance {
    pub node_id: u32,
    pub chunk_index: u32,
    pub material_index: Option<u32>,
    pub world_matrix: [f32; 16],
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneTreeNode {
    pub id: u32,
    pub parent: Option<u32>,
    pub name: String,
    pub has_mesh: bool,
    pub property_count: u32,
}

pub fn pack_scene(scene: &SceneIr, opts: &PackOptions) -> PackedScene {
    let world_transforms = scene.compute_world_transforms();
    let world_aabb = scene.compute_world_aabb(&world_transforms);

    let shift = if opts.recenter_to_origin {
        world_aabb.map(|b| b.center()).unwrap_or(DVec3::ZERO)
    } else {
        DVec3::ZERO
    };

    let combined_origin = (DVec3::from_array(scene.world_origin) + shift).to_array();
    let recenter_mat = DMat4::from_translation(-shift);

    let mut chunks = Vec::new();
    let mut mesh_chunk_ranges: Vec<(u32, u32)> = Vec::with_capacity(scene.meshes.len());

    for (mesh_idx, mesh) in scene.meshes.iter().enumerate() {
        let start = chunks.len() as u32;
        for (sub_idx, sub) in mesh.submeshes.iter().enumerate() {
            if sub.positions.is_empty() || sub.indices.is_empty() {
                continue;
            }

            let mut positions = Vec::with_capacity(sub.positions.len() * 3);
            for p in &sub.positions {
                positions.push(p[0] as f32);
                positions.push(p[1] as f32);
                positions.push(p[2] as f32);
            }

            let mut normals = Vec::with_capacity(sub.positions.len() * 3);
            if sub.normals.len() == sub.positions.len() {
                for n in &sub.normals {
                    normals.extend_from_slice(n);
                }
            } else {
                for _ in 0..sub.positions.len() {
                    normals.extend_from_slice(&[0.0, 1.0, 0.0]);
                }
            }

            let mut uvs = Vec::with_capacity(sub.uvs.len() * 2);
            for uv in &sub.uvs {
                uvs.extend_from_slice(uv);
            }

            chunks.push(GpuMeshChunk {
                mesh_index: mesh_idx as u32,
                submesh_index: sub_idx as u32,
                material_index: sub.material,
                positions,
                normals,
                uvs,
                indices: sub.indices.clone(),
            });
        }
        let end = chunks.len() as u32;
        mesh_chunk_ranges.push((start, end));
    }

    let mut instances = Vec::new();
    let mut nodes = Vec::with_capacity(scene.nodes.len());

    for (node, world_mat) in scene.nodes.iter().zip(world_transforms.iter()) {
        nodes.push(SceneTreeNode {
            id: node.id,
            parent: node.parent,
            name: node.name.clone(),
            has_mesh: node.mesh.is_some(),
            property_count: node.prop_range.end.saturating_sub(node.prop_range.start),
        });

        if let Some(mesh_idx) = node.mesh {
            if let Some(&(start, end)) = mesh_chunk_ranges.get(mesh_idx as usize) {
                let centered_f32 = (recenter_mat * *world_mat).as_mat4().to_cols_array();
                for chunk_idx in start..end {
                    instances.push(DrawInstance {
                        node_id: node.id,
                        chunk_index: chunk_idx,
                        material_index: chunks[chunk_idx as usize].material_index,
                        world_matrix: centered_f32,
                    });
                }
            }
        }
    }

    PackedScene {
        world_origin: combined_origin,
        world_aabb,
        stats: scene.stats(),
        materials: scene.materials.clone(),
        chunks,
        instances,
        nodes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use scene_ir::{MeshAsset, SceneNode, SubMesh};

    #[test]
    fn preserves_instancing_and_recenters_large_cad_coordinates() {
        let mut scene = SceneIr::new("test");
        scene.meshes.push(MeshAsset {
            name: "valve".into(),
            submeshes: vec![SubMesh {
                positions: vec![[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]],
                normals: vec![[0.0, 0.0, 1.0]; 3],
                uvs: vec![],
                indices: vec![0, 1, 2],
                material: None,
            }],
        });

        scene.nodes.push(SceneNode {
            id: 0,
            parent: None,
            name: "valve_A".into(),
            local_transform: DMat4::from_translation(DVec3::new(500_000.0, 10.0, 0.0)),
            mesh: Some(0),
            prop_range: 0..0,
        });
        scene.nodes.push(SceneNode {
            id: 1,
            parent: None,
            name: "valve_B".into(),
            local_transform: DMat4::from_translation(DVec3::new(500_002.0, 10.0, 0.0)),
            mesh: Some(0),
            prop_range: 0..0,
        });

        let packed = pack_scene(&scene, &PackOptions { recenter_to_origin: true });
        assert_eq!(packed.chunks.len(), 1);
        assert_eq!(packed.instances.len(), 2);
        assert!(packed.instances[0].world_matrix[12].abs() < 5.0);
        assert!(packed.world_origin[0] > 499_999.0);
    }
}
