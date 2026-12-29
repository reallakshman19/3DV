//! Unified format registry and load-to-GPU pipeline orchestrator.

pub use gpu_packer::{pack_scene, DrawInstance, GpuMeshChunk, PackOptions, PackedScene, SceneTreeNode};
pub use io_core::{ImportError, LoadInput, LoadOptions, ParseLimits};
pub use scene_ir::{MaterialIr, PropertyEntry, PropertyValue, SceneImporter, SceneIr, SceneStats};

pub struct EngineRegistry {
    importers: Vec<Box<dyn SceneImporter>>,
}

impl EngineRegistry {
    pub fn empty() -> Self {
        Self {
            importers: Vec::new(),
        }
    }

    pub fn with_defaults() -> Self {
        let mut reg = Self::empty();
        #[cfg(feature = "glb")]
        reg.register(fmt_glb::GlbImporter);
        #[cfg(feature = "rvm")]
        reg.register(fmt_rvm::RvmImporter);
        #[cfg(feature = "fbx")]
        reg.register(fmt_fbx::FbxImporter);
        reg
    }

    pub fn register<I: SceneImporter + 'static>(&mut self, importer: I) {
        self.importers.push(Box::new(importer));
    }

    pub fn supported_formats(&self) -> Vec<&'static str> {
        self.importers.iter().map(|i| i.format_id()).collect()
    }

    pub fn detect_format(&self, input: &LoadInput<'_>) -> Option<&'static str> {
        let head_len = input.primary.len().min(64);
        let head = &input.primary[..head_len];
        self.importers
            .iter()
            .find(|imp| imp.can_parse(head, input.primary_name))
            .map(|imp| imp.format_id())
    }

    pub fn import(&self, input: &LoadInput<'_>, opts: &LoadOptions) -> Result<SceneIr, ImportError> {
        let head_len = input.primary.len().min(64);
        let head = &input.primary[..head_len];

        let importer = self
            .importers
            .iter()
            .find(|imp| imp.can_parse(head, input.primary_name))
            .ok_or(ImportError::UnsupportedFormat)?;

        let ir = importer.import(input, opts)?;
        validate_scene(&ir, &opts.limits)?;
        Ok(ir)
    }

    pub fn load_and_pack(
        &self,
        input: &LoadInput<'_>,
        load_opts: &LoadOptions,
    ) -> Result<(SceneIr, PackedScene), ImportError> {
        let ir = self.import(input, load_opts)?;
        let packed = pack_scene(
            &ir,
            &PackOptions {
                recenter_to_origin: load_opts.recenter_to_origin,
            },
        );
        if !packed.world_origin.iter().all(|v| v.is_finite())
            || packed.instances.iter().any(|inst| inst.world_matrix.iter().any(|v| !v.is_finite()))
        {
            return Err(ImportError::InvalidData { format: "scene-ir", message: "non-finite packed world transform".into() });
        }
        Ok((ir, packed))
    }
}

// All frontends must emit an index-addressable acyclic hierarchy and valid
// triangle geometry before the shared recursive transform/packing pipeline runs.
fn validate_scene(ir: &SceneIr, limits: &ParseLimits) -> Result<(), ImportError> {
    let invalid = |message: &str| ImportError::InvalidData { format: "scene-ir", message: message.into() };
    let count = ir.nodes.len();
    if count > limits.max_nodes {
        return Err(ImportError::LimitExceeded { limit: "max_nodes", actual: count as u64, max: limits.max_nodes as u64 });
    }
    let mut depths = vec![None; count];
    let mut visiting = vec![false; count];
    for (index, node) in ir.nodes.iter().enumerate() {
        if node.id as usize != index || !node.local_transform.is_finite()
            || node.parent.is_some_and(|p| p as usize >= count)
            || node.mesh.is_some_and(|m| m as usize >= ir.meshes.len()) {
            return Err(invalid("invalid node identifier, parent, mesh or transform"));
        }
    }
    for start in 0..count {
        let mut chain = Vec::new();
        let mut next = Some(start);
        let mut depth = 0usize;
        while let Some(i) = next {
            if let Some(d) = depths[i] { depth = d; break; }
            if visiting[i] { return Err(invalid("cyclic node hierarchy")); }
            visiting[i] = true;
            chain.push(i);
            if chain.len() > limits.max_depth.saturating_add(1) { return Err(invalid("node hierarchy exceeds depth limit")); }
            next = ir.nodes[i].parent.map(|p| p as usize);
        }
        for i in chain.into_iter().rev() {
            depth += 1;
            if depth > limits.max_depth.saturating_add(1) { return Err(invalid("node hierarchy exceeds depth limit")); }
            depths[i] = Some(depth);
            visiting[i] = false;
        }
    }
    for mesh in &ir.meshes {
        for sub in &mesh.submeshes {
            if sub.positions.iter().flatten().any(|p| !p.is_finite() || !(*p as f32).is_finite())
                || sub.normals.iter().flatten().any(|p| !p.is_finite())
                || sub.uvs.iter().flatten().any(|p| !p.is_finite())
                || (!sub.uvs.is_empty() && sub.uvs.len() != sub.positions.len())
                || sub.indices.len() % 3 != 0
                || sub.indices.iter().any(|&i| i as usize >= sub.positions.len())
                || sub.material.is_some_and(|m| m as usize >= ir.materials.len()) {
                return Err(invalid("invalid mesh coordinates, attributes, material or indices"));
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniffs_glb_rvm_and_fbx_headers() {
        let reg = EngineRegistry::with_defaults();

        let glb_head = b"glTF\x02\x00\x00\x00";
        assert_eq!(reg.detect_format(&LoadInput::single(glb_head, None)), Some("glb"));

        let fbx_head = b"Kaydara FBX Binary  \x00\x1a\x00\x00\x00";
        assert_eq!(reg.detect_format(&LoadInput::single(fbx_head, None)), Some("fbx"));

        let rvm_head = [0, 0, 0, b'H', 0, 0, 0, b'E', 0, 0, 0, b'A', 0, 0, 0, b'D'];
        assert_eq!(reg.detect_format(&LoadInput::single(&rvm_head, None)), Some("rvm"));
    }
}
