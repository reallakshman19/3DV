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

        importer.import(input, opts)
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
        Ok((ir, packed))
    }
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
