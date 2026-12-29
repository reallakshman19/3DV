//! Canonical Scene Intermediate Representation (IR) shared by all format frontends.

use std::ops::Range;

use glam::{DMat4, DVec3};
use io_core::{ImportError, LoadInput, LoadOptions};
use serde::{Deserialize, Serialize};

pub trait SceneImporter: Send + Sync {
    fn format_id(&self) -> &'static str;
    fn can_parse(&self, magic_head: &[u8], filename: Option<&str>) -> bool;
    fn import(&self, input: &LoadInput<'_>, opts: &LoadOptions) -> Result<SceneIr, ImportError>;
}

#[derive(Debug, Clone)]
pub struct SceneIr {
    pub source_format: String,
    pub world_origin: [f64; 3],
    pub nodes: Vec<SceneNode>,
    pub meshes: Vec<MeshAsset>,
    pub materials: Vec<MaterialIr>,
    pub properties: PropertyStore,
}

impl SceneIr {
    pub fn new(source_format: impl Into<String>) -> Self {
        Self {
            source_format: source_format.into(),
            world_origin: [0.0, 0.0, 0.0],
            nodes: Vec::new(),
            meshes: Vec::new(),
            materials: Vec::new(),
            properties: PropertyStore::default(),
        }
    }

    pub fn compute_world_transforms(&self) -> Vec<DMat4> {
        let n = self.nodes.len();
        let mut world = vec![DMat4::IDENTITY; n];
        let mut state = vec![0u8; n];

        fn resolve(
            idx: usize,
            nodes: &[SceneNode],
            world: &mut [DMat4],
            state: &mut [u8],
        ) -> DMat4 {
            if state[idx] == 2 {
                return world[idx];
            }
            if state[idx] == 1 {
                return nodes[idx].local_transform;
            }
            state[idx] = 1;
            let mat = match nodes[idx].parent {
                Some(parent_id) if (parent_id as usize) < nodes.len() => {
                    resolve(parent_id as usize, nodes, world, state) * nodes[idx].local_transform
                }
                _ => nodes[idx].local_transform,
            };
            world[idx] = mat;
            state[idx] = 2;
            mat
        }

        for i in 0..n {
            resolve(i, &self.nodes, &mut world, &mut state);
        }
        world
    }

    pub fn compute_world_aabb(&self, world_transforms: &[DMat4]) -> Option<Aabb64> {
        let mut acc = Aabb64::empty();
        for (node, xform) in self.nodes.iter().zip(world_transforms.iter()) {
            if let Some(mesh_idx) = node.mesh {
                if let Some(mesh) = self.meshes.get(mesh_idx as usize) {
                    if let Some(local_box) = mesh.local_aabb() {
                        for corner in local_box.corners() {
                            acc.expand_point(xform.transform_point3(corner));
                        }
                    }
                }
            }
        }
        if acc.is_valid() {
            Some(acc)
        } else {
            None
        }
    }

    pub fn node_properties(&self, node_id: u32) -> &[PropertyEntry] {
        self.nodes
            .get(node_id as usize)
            .map(|n| self.properties.slice(n.prop_range.clone()))
            .unwrap_or(&[])
    }

    pub fn stats(&self) -> SceneStats {
        let unique_vertices: usize = self.meshes.iter().map(|m| m.vertex_count()).sum();
        let unique_triangles: usize = self.meshes.iter().map(|m| m.triangle_count()).sum();
        let mut instance_count = 0usize;
        let mut instanced_triangles = 0usize;

        for node in &self.nodes {
            if let Some(mesh_idx) = node.mesh {
                if let Some(mesh) = self.meshes.get(mesh_idx as usize) {
                    instance_count += 1;
                    instanced_triangles += mesh.triangle_count();
                }
            }
        }

        SceneStats {
            source_format: self.source_format.clone(),
            node_count: self.nodes.len(),
            mesh_count: self.meshes.len(),
            material_count: self.materials.len(),
            instance_count,
            unique_vertices,
            unique_triangles,
            instanced_triangles,
            property_count: self.properties.entries.len(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct SceneNode {
    pub id: u32,
    pub parent: Option<u32>,
    pub name: String,
    pub local_transform: DMat4,
    pub mesh: Option<u32>,
    pub prop_range: Range<u32>,
}

#[derive(Debug, Clone, Default)]
pub struct MeshAsset {
    pub name: String,
    pub submeshes: Vec<SubMesh>,
}

impl MeshAsset {
    pub fn vertex_count(&self) -> usize {
        self.submeshes.iter().map(|s| s.positions.len()).sum()
    }

    pub fn triangle_count(&self) -> usize {
        self.submeshes.iter().map(|s| s.indices.len() / 3).sum()
    }

    pub fn local_aabb(&self) -> Option<Aabb64> {
        let mut acc = Aabb64::empty();
        for sub in &self.submeshes {
            for p in &sub.positions {
                acc.expand_point(DVec3::from_array(*p));
            }
        }
        if acc.is_valid() {
            Some(acc)
        } else {
            None
        }
    }
}

#[derive(Debug, Clone, Default)]
pub struct SubMesh {
    pub positions: Vec<[f64; 3]>,
    pub normals: Vec<[f32; 3]>,
    pub uvs: Vec<[f32; 2]>,
    pub indices: Vec<u32>,
    pub material: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MaterialIr {
    pub name: String,
    pub base_color: [f32; 4],
    pub metallic: f32,
    pub roughness: f32,
    pub double_sided: bool,
    pub alpha_mode: AlphaModeIr,
}

impl Default for MaterialIr {
    fn default() -> Self {
        Self {
            name: "default".to_string(),
            base_color: [0.75, 0.78, 0.82, 1.0],
            metallic: 0.1,
            roughness: 0.65,
            double_sided: false,
            alpha_mode: AlphaModeIr::Opaque,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum AlphaModeIr {
    Opaque,
    Mask,
    Blend,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct PropertyStore {
    pub entries: Vec<PropertyEntry>,
}

impl PropertyStore {
    pub fn push_group<I>(&mut self, entries: I) -> Range<u32>
    where
        I: IntoIterator<Item = PropertyEntry>,
    {
        let start = self.entries.len() as u32;
        self.entries.extend(entries);
        let end = self.entries.len() as u32;
        start..end
    }

    pub fn slice(&self, range: Range<u32>) -> &[PropertyEntry] {
        let s = range.start as usize;
        let e = (range.end as usize).min(self.entries.len());
        if s >= e {
            &[]
        } else {
            &self.entries[s..e]
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PropertyEntry {
    pub key: String,
    pub value: PropertyValue,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PropertyValue {
    Bool(bool),
    Int(i64),
    Float(f64),
    String(String),
    Vec3([f64; 3]),
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
pub struct Aabb64 {
    pub min: [f64; 3],
    pub max: [f64; 3],
}

impl Aabb64 {
    pub fn empty() -> Self {
        Self {
            min: [f64::INFINITY; 3],
            max: [f64::NEG_INFINITY; 3],
        }
    }

    pub fn is_valid(&self) -> bool {
        self.min[0] <= self.max[0] && self.min[1] <= self.max[1] && self.min[2] <= self.max[2]
    }

    pub fn expand_point(&mut self, p: DVec3) {
        let min = DVec3::from_array(self.min).min(p);
        let max = DVec3::from_array(self.max).max(p);
        self.min = min.to_array();
        self.max = max.to_array();
    }

    pub fn center(&self) -> DVec3 {
        (DVec3::from_array(self.min) + DVec3::from_array(self.max)) * 0.5
    }

    pub fn size(&self) -> DVec3 {
        DVec3::from_array(self.max) - DVec3::from_array(self.min)
    }

    pub fn corners(&self) -> [DVec3; 8] {
        let [min_x, min_y, min_z] = self.min;
        let [max_x, max_y, max_z] = self.max;
        [
            DVec3::new(min_x, min_y, min_z),
            DVec3::new(max_x, min_y, min_z),
            DVec3::new(min_x, max_y, min_z),
            DVec3::new(max_x, max_y, min_z),
            DVec3::new(min_x, min_y, max_z),
            DVec3::new(max_x, min_y, max_z),
            DVec3::new(min_x, max_y, max_z),
            DVec3::new(max_x, max_y, max_z),
        ]
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SceneStats {
    pub source_format: String,
    pub node_count: usize,
    pub mesh_count: usize,
    pub material_count: usize,
    pub instance_count: usize,
    pub unique_vertices: usize,
    pub unique_triangles: usize,
    pub instanced_triangles: usize,
    pub property_count: usize,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolves_nested_f64_transforms() {
        let mut scene = SceneIr::new("test");
        scene.nodes.push(SceneNode {
            id: 0,
            parent: None,
            name: "root".into(),
            local_transform: DMat4::from_translation(DVec3::new(100_000.0, 0.0, 0.0)),
            mesh: None,
            prop_range: 0..0,
        });
        scene.nodes.push(SceneNode {
            id: 1,
            parent: Some(0),
            name: "child".into(),
            local_transform: DMat4::from_translation(DVec3::new(5.5, 2.0, -1.0)),
            mesh: None,
            prop_range: 0..0,
        });

        let world = scene.compute_world_transforms();
        let p = world[1].transform_point3(DVec3::ZERO);
        assert!((p.x - 100_005.5).abs() < 1e-9);
        assert!((p.y - 2.0).abs() < 1e-9);
        assert!((p.z + 1.0).abs() < 1e-9);
    }
}
