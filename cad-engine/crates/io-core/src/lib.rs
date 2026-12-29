//! Shared binary I/O primitives, safety limits, bounded zlib decompression,
//! and multi-file load inputs reused by GLB, RVM, and FBX frontends.

use std::io::Read;

use flate2::read::ZlibDecoder;
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParseLimits {
    pub max_depth: usize,
    pub max_nodes: usize,
    pub max_array_elements: usize,
    pub max_uncompressed_bytes: u64,
    pub max_triangles: usize,
}

impl Default for ParseLimits {
    fn default() -> Self {
        Self {
            max_depth: 128,
            max_nodes: 2_000_000,
            max_array_elements: 50_000_000,
            max_uncompressed_bytes: 512 * 1024 * 1024,
            max_triangles: 25_000_000,
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct LoadInput<'a> {
    pub primary: &'a [u8],
    pub primary_name: Option<&'a str>,
    pub companions: &'a [(&'a str, &'a [u8])],
}

impl<'a> LoadInput<'a> {
    pub fn single(primary: &'a [u8], primary_name: Option<&'a str>) -> Self {
        Self {
            primary,
            primary_name,
            companions: &[],
        }
    }

    pub fn find_companion_by_ext(&self, ext_without_dot: &str) -> Option<(&'a str, &'a [u8])> {
        let target = format!(".{}", ext_without_dot.to_ascii_lowercase());
        self.companions
            .iter()
            .copied()
            .find(|(name, _)| name.to_ascii_lowercase().ends_with(&target))
    }

    pub fn find_companions_by_exts<'b>(
        &self,
        exts_without_dot: &'b [&'b str],
    ) -> Vec<(&'a str, &'a [u8])> {
        self.companions
            .iter()
            .copied()
            .filter(|(name, _)| {
                let lower = name.to_ascii_lowercase();
                exts_without_dot
                    .iter()
                    .any(|ext| lower.ends_with(&format!(".{}", ext.to_ascii_lowercase())))
            })
            .collect()
    }

    pub fn find_companion_by_name(&self, needle: &str) -> Option<&'a [u8]> {
        let needle_base = needle.rsplit(['/', '\\']).next().unwrap_or(needle);
        self.companions
            .iter()
            .find(|(name, _)| {
                *name == needle
                    || name
                        .rsplit(['/', '\\'])
                        .next()
                        .is_some_and(|b| b.eq_ignore_ascii_case(needle_base))
            })
            .map(|(_, bytes)| *bytes)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
pub struct LoadOptions {
    pub limits: ParseLimits,
    pub tessellation_tolerance: f64,
    pub recenter_to_origin: bool,
    pub flip_uv_v: bool,
    pub include_obstructions: bool,
    pub include_insulation: bool,
}

impl Default for LoadOptions {
    fn default() -> Self {
        Self {
            limits: ParseLimits::default(),
            tessellation_tolerance: 0.005,
            recenter_to_origin: true,
            flip_uv_v: false,
            include_obstructions: false,
            include_insulation: true,
        }
    }
}

#[derive(Debug, Error)]
pub enum ImportError {
    #[error("unsupported or unrecognized 3D format")]
    UnsupportedFormat,

    #[error("unexpected end of file at byte offset {offset} (needed {needed} bytes)")]
    UnexpectedEof { offset: usize, needed: usize },

    #[error("invalid data in {format}: {message}")]
    InvalidData {
        format: &'static str,
        message: String,
    },

    #[error("safety limit exceeded ({limit}): actual {actual} > max {max}")]
    LimitExceeded {
        limit: &'static str,
        actual: u64,
        max: u64,
    },

    #[error("zlib decompression failed: {0}")]
    Decompression(String),

    #[error("importer not yet implemented: {0}")]
    NotImplemented(&'static str),
}

#[derive(Debug, Clone)]
pub struct ByteCursor<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> ByteCursor<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    pub fn position(&self) -> usize {
        self.pos
    }

    pub fn len(&self) -> usize {
        self.data.len()
    }

    pub fn is_empty(&self) -> bool {
        self.data.is_empty()
    }

    pub fn remaining(&self) -> usize {
        self.data.len().saturating_sub(self.pos)
    }

    pub fn seek(&mut self, offset: usize) -> Result<(), ImportError> {
        if offset > self.data.len() {
            return Err(ImportError::UnexpectedEof {
                offset,
                needed: offset.saturating_sub(self.data.len()),
            });
        }
        self.pos = offset;
        Ok(())
    }

    pub fn skip(&mut self, count: usize) -> Result<(), ImportError> {
        let next = self.pos.checked_add(count).ok_or(ImportError::UnexpectedEof {
            offset: self.pos,
            needed: count,
        })?;
        self.seek(next)
    }

    pub fn read_bytes(&mut self, count: usize) -> Result<&'a [u8], ImportError> {
        let end = self.pos.checked_add(count).ok_or(ImportError::UnexpectedEof {
            offset: self.pos,
            needed: count,
        })?;
        if end > self.data.len() {
            return Err(ImportError::UnexpectedEof {
                offset: self.pos,
                needed: count,
            });
        }
        let slice = &self.data[self.pos..end];
        self.pos = end;
        Ok(slice)
    }

    pub fn read_u8(&mut self) -> Result<u8, ImportError> {
        Ok(self.read_bytes(1)?[0])
    }

    pub fn read_i16_le(&mut self) -> Result<i16, ImportError> {
        Ok(i16::from_le_bytes(self.read_bytes(2)?.try_into().unwrap()))
    }

    pub fn read_u32_le(&mut self) -> Result<u32, ImportError> {
        Ok(u32::from_le_bytes(self.read_bytes(4)?.try_into().unwrap()))
    }

    pub fn read_i32_le(&mut self) -> Result<i32, ImportError> {
        Ok(i32::from_le_bytes(self.read_bytes(4)?.try_into().unwrap()))
    }

    pub fn read_u64_le(&mut self) -> Result<u64, ImportError> {
        Ok(u64::from_le_bytes(self.read_bytes(8)?.try_into().unwrap()))
    }

    pub fn read_i64_le(&mut self) -> Result<i64, ImportError> {
        Ok(i64::from_le_bytes(self.read_bytes(8)?.try_into().unwrap()))
    }

    pub fn read_f32_le(&mut self) -> Result<f32, ImportError> {
        Ok(f32::from_le_bytes(self.read_bytes(4)?.try_into().unwrap()))
    }

    pub fn read_f64_le(&mut self) -> Result<f64, ImportError> {
        Ok(f64::from_le_bytes(self.read_bytes(8)?.try_into().unwrap()))
    }

    pub fn read_u32_be(&mut self) -> Result<u32, ImportError> {
        Ok(u32::from_be_bytes(self.read_bytes(4)?.try_into().unwrap()))
    }

    pub fn read_i32_be(&mut self) -> Result<i32, ImportError> {
        Ok(i32::from_be_bytes(self.read_bytes(4)?.try_into().unwrap()))
    }

    pub fn read_f32_be(&mut self) -> Result<f32, ImportError> {
        Ok(f32::from_be_bytes(self.read_bytes(4)?.try_into().unwrap()))
    }

    pub fn read_f64_be(&mut self) -> Result<f64, ImportError> {
        Ok(f64::from_be_bytes(self.read_bytes(8)?.try_into().unwrap()))
    }
}

pub fn inflate_zlib_bounded(
    compressed: &[u8],
    max_uncompressed_bytes: u64,
    expected_hint: Option<usize>,
) -> Result<Vec<u8>, ImportError> {
    if let Some(hint) = expected_hint {
        if hint as u64 > max_uncompressed_bytes {
            return Err(ImportError::LimitExceeded {
                limit: "max_uncompressed_bytes",
                actual: hint as u64,
                max: max_uncompressed_bytes,
            });
        }
    }

    let cap = expected_hint.unwrap_or(0).min(16 * 1024 * 1024);
    let mut out = Vec::with_capacity(cap);
    let mut decoder = ZlibDecoder::new(compressed).take(max_uncompressed_bytes.saturating_add(1));
    decoder
        .read_to_end(&mut out)
        .map_err(|e| ImportError::Decompression(e.to_string()))?;

    if out.len() as u64 > max_uncompressed_bytes {
        return Err(ImportError::LimitExceeded {
            limit: "max_uncompressed_bytes",
            actual: out.len() as u64,
            max: max_uncompressed_bytes,
        });
    }

    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{write::ZlibEncoder, Compression};
    use std::io::Write;

    #[test]
    fn cursor_reads_le_and_be_and_guards_eof() {
        let bytes = [0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x02];
        let mut cur = ByteCursor::new(&bytes);
        assert_eq!(cur.read_u32_le().unwrap(), 1);
        assert_eq!(cur.read_u32_be().unwrap(), 2);
        assert!(matches!(cur.read_u8(), Err(ImportError::UnexpectedEof { .. })));
    }

    #[test]
    fn zlib_bounded_rejects_oversized_payload() {
        let payload = vec![b'A'; 4096];
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&payload).unwrap();
        let compressed = enc.finish().unwrap();

        let ok = inflate_zlib_bounded(&compressed, 4096, Some(4096)).unwrap();
        assert_eq!(ok.len(), 4096);

        let err = inflate_zlib_bounded(&compressed, 1024, None);
        assert!(matches!(err, Err(ImportError::LimitExceeded { .. })));
    }
}
