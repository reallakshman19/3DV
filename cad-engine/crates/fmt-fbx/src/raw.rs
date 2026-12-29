//! Bounded binary Autodesk FBX 7.x DOM decoder (versions 7100..=7700+).
//!
//! Handles:
//! - 27-byte magic + version header validation
//! - 32-bit record headers (`version < 7500`) and 64-bit record headers (`version >= 7500`)
//! - Null sentinel record termination
//! - All scalar (`Y`, `C`, `I`, `F`, `D`, `L`), variable (`S`, `R`), and typed array (`f`, `d`, `l`, `i`, `b`) tags
//! - Bounded zlib inflation via `io_core::inflate_zlib_bounded` when `encoding == 1`

use io_core::{inflate_zlib_bounded, ByteCursor, ImportError, ParseLimits};

pub const FBX_BINARY_MAGIC: &[u8; 21] = b"Kaydara FBX Binary  \0";

#[derive(Debug, Clone)]
pub struct FbxDocument {
    pub version: u32,
    pub children: Vec<FbxNode>,
}

impl FbxDocument {
    pub fn find_child(&self, name: &str) -> Option<&FbxNode> {
        self.children.iter().find(|n| n.name == name)
    }
}

#[derive(Debug, Clone)]
pub struct FbxNode {
    pub name: String,
    pub properties: Vec<FbxProperty>,
    pub children: Vec<FbxNode>,
}

impl FbxNode {
    pub fn find_child(&self, name: &str) -> Option<&FbxNode> {
        self.children.iter().find(|n| n.name == name)
    }

    pub fn children_named<'a>(&'a self, name: &'a str) -> impl Iterator<Item = &'a FbxNode> {
        self.children.iter().filter(move |n| n.name == name)
    }
}

#[derive(Debug, Clone)]
pub enum FbxProperty {
    Bool(bool),
    I16(i16),
    I32(i32),
    I64(i64),
    F32(f32),
    F64(f64),
    String(String),
    Raw(Vec<u8>),
    BoolArr(Vec<bool>),
    I32Arr(Vec<i32>),
    I64Arr(Vec<i64>),
    F32Arr(Vec<f32>),
    F64Arr(Vec<f64>),
}

impl FbxProperty {
    pub fn as_i64(&self) -> Option<i64> {
        match *self {
            FbxProperty::I16(v) => Some(v as i64),
            FbxProperty::I32(v) => Some(v as i64),
            FbxProperty::I64(v) => Some(v),
            FbxProperty::Bool(v) => Some(if v { 1 } else { 0 }),
            _ => None,
        }
    }

    pub fn as_f64(&self) -> Option<f64> {
        match *self {
            FbxProperty::F32(v) => Some(v as f64),
            FbxProperty::F64(v) => Some(v),
            FbxProperty::I16(v) => Some(v as f64),
            FbxProperty::I32(v) => Some(v as f64),
            FbxProperty::I64(v) => Some(v as f64),
            _ => None,
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            FbxProperty::String(s) => Some(s.as_str()),
            _ => None,
        }
    }

    pub fn as_f64_vec(&self) -> Option<Vec<f64>> {
        match self {
            FbxProperty::F64Arr(v) => Some(v.clone()),
            FbxProperty::F32Arr(v) => Some(v.iter().map(|&x| x as f64).collect()),
            _ => None,
        }
    }

    pub fn as_i32_vec(&self) -> Option<Vec<i32>> {
        match self {
            FbxProperty::I32Arr(v) => Some(v.clone()),
            FbxProperty::I64Arr(v) => Some(v.iter().map(|&x| x as i32).collect()),
            _ => None,
        }
    }
}

/// Parse a binary FBX 7.x byte slice into a raw `FbxDocument`.
pub fn parse_binary_fbx(bytes: &[u8], limits: &ParseLimits) -> Result<FbxDocument, ImportError> {
    if bytes.len() < 27 {
        return Err(ImportError::InvalidData {
            format: "fbx",
            message: "file shorter than 27-byte FBX binary header".into(),
        });
    }
    if &bytes[0..21] != FBX_BINARY_MAGIC {
        return Err(ImportError::InvalidData {
            format: "fbx",
            message: "invalid magic prefix (ASCII FBX is not supported in binary decoder)".into(),
        });
    }
    if bytes[21] != 0x1A || bytes[22] != 0x00 {
        return Err(ImportError::InvalidData {
            format: "fbx",
            message: format!(
                "unsupported FBX binary flags/endianness: [{:#04x}, {:#04x}]",
                bytes[21], bytes[22]
            ),
        });
    }

    let mut cur = ByteCursor::new(bytes);
    cur.seek(23)?;
    let version = cur.read_u32_le()?;
    if version < 7100 {
        return Err(ImportError::InvalidData {
            format: "fbx",
            message: format!("unsupported binary FBX version {version} (expected >= 7100)"),
        });
    }

    let is_64bit = version >= 7500;
    let mut node_count = 0usize;
    let mut children = Vec::new();

    loop {
        let Some(node) = read_node(&mut cur, is_64bit, 0, bytes.len(), &mut node_count, limits)? else {
            break;
        };
        children.push(node);
    }

    Ok(FbxDocument { version, children })
}

fn read_node(
    cur: &mut ByteCursor<'_>,
    is_64bit: bool,
    depth: usize,
    parent_end: usize,
    node_count: &mut usize,
    limits: &ParseLimits,
) -> Result<Option<FbxNode>, ImportError> {
    if depth > limits.max_depth {
        return Err(ImportError::LimitExceeded {
            limit: "max_depth",
            actual: depth as u64,
            max: limits.max_depth as u64,
        });
    }

    let header_size = if is_64bit { 25 } else { 13 };
    if parent_end.saturating_sub(cur.position()) < header_size {
        return Err(ImportError::UnexpectedEof {
            offset: cur.position(),
            needed: header_size,
        });
    }

    let node_start = cur.position();
    let (end_offset, num_properties, property_list_len) = if is_64bit {
        (
            checked_usize(cur.read_u64_le()?)?,
            checked_usize(cur.read_u64_le()?)?,
            checked_usize(cur.read_u64_le()?)?,
        )
    } else {
        (
            cur.read_u32_le()? as usize,
            cur.read_u32_le()? as usize,
            cur.read_u32_le()? as usize,
        )
    };
    let name_len = cur.read_u8()? as usize;

    // Null sentinel record ends the current root or child node list
    if end_offset == 0 && num_properties == 0 && property_list_len == 0 && name_len == 0 {
        return Ok(None);
    }

    *node_count += 1;
    if *node_count > limits.max_nodes {
        return Err(ImportError::LimitExceeded {
            limit: "max_nodes",
            actual: *node_count as u64,
            max: limits.max_nodes as u64,
        });
    }

    let name_bytes = cur.read_bytes(name_len)?;
    let name = String::from_utf8_lossy(name_bytes).into_owned();

    let prop_start = cur.position();
    let prop_end = prop_start
        .checked_add(property_list_len)
        .ok_or(ImportError::InvalidData {
            format: "fbx",
            message: format!("property_list_len overflow in node '{name}'"),
        })?;

    if end_offset < prop_end || end_offset > parent_end {
        return Err(ImportError::InvalidData {
            format: "fbx",
            message: format!(
                "invalid end_offset {end_offset} for node '{name}' at {node_start} (prop_end={prop_end}, len={})",
                cur.len()
            ),
        });
    }

    if num_properties > limits.max_array_elements {
        return Err(ImportError::LimitExceeded {
            limit: "max_array_elements",
            actual: num_properties as u64,
            max: limits.max_array_elements as u64,
        });
    }

    let mut properties = Vec::with_capacity(num_properties.min(64));
    // Read only the declared property bytes, never sibling or child records.
    let mut property_cur = ByteCursor::new(cur.read_bytes(property_list_len)?);
    for _ in 0..num_properties {
        properties.push(read_property(&mut property_cur, limits)?);
    }
    if property_cur.remaining() != 0 {
        return Err(ImportError::InvalidData { format: "fbx", message: format!("property length mismatch in '{name}'") });
    }

    let mut children = Vec::new();
    if cur.position() < end_offset {
        while cur.position() < end_offset {
            let Some(child) = read_node(cur, is_64bit, depth + 1, end_offset, node_count, limits)? else {
                break;
            };
            children.push(child);
        }
        if cur.position() != end_offset {
            return Err(ImportError::InvalidData { format: "fbx", message: format!("child list length mismatch in '{name}'") });
        }
    }

    Ok(Some(FbxNode {
        name,
        properties,
        children,
    }))
}

fn checked_usize(value: u64) -> Result<usize, ImportError> {
    usize::try_from(value).map_err(|_| ImportError::InvalidData { format: "fbx", message: format!("record field {value} exceeds addressable size") })
}

fn read_property(cur: &mut ByteCursor<'_>, limits: &ParseLimits) -> Result<FbxProperty, ImportError> {
    let tag = cur.read_u8()?;
    match tag {
        b'Y' => Ok(FbxProperty::I16(cur.read_i16_le()?)),
        b'C' => Ok(FbxProperty::Bool((cur.read_u8()? & 1) != 0)),
        b'I' => Ok(FbxProperty::I32(cur.read_i32_le()?)),
        b'F' => Ok(FbxProperty::F32(cur.read_f32_le()?)),
        b'D' => Ok(FbxProperty::F64(cur.read_f64_le()?)),
        b'L' => Ok(FbxProperty::I64(cur.read_i64_le()?)),
        b'S' => {
            let len = cur.read_u32_le()? as usize;
            if len as u64 > limits.max_uncompressed_bytes {
                return Err(ImportError::LimitExceeded {
                    limit: "max_uncompressed_bytes",
                    actual: len as u64,
                    max: limits.max_uncompressed_bytes,
                });
            }
            let raw = cur.read_bytes(len)?;
            Ok(FbxProperty::String(String::from_utf8_lossy(raw).into_owned()))
        }
        b'R' => {
            let len = cur.read_u32_le()? as usize;
            if len as u64 > limits.max_uncompressed_bytes {
                return Err(ImportError::LimitExceeded {
                    limit: "max_uncompressed_bytes",
                    actual: len as u64,
                    max: limits.max_uncompressed_bytes,
                });
            }
            Ok(FbxProperty::Raw(cur.read_bytes(len)?.to_vec()))
        }
        b'f' => {
            let (raw, count) = read_array_bytes(cur, 4, limits)?;
            let mut out = Vec::with_capacity(count);
            for chunk in raw.chunks_exact(4) {
                out.push(f32::from_le_bytes(chunk.try_into().unwrap()));
            }
            Ok(FbxProperty::F32Arr(out))
        }
        b'd' => {
            let (raw, count) = read_array_bytes(cur, 8, limits)?;
            let mut out = Vec::with_capacity(count);
            for chunk in raw.chunks_exact(8) {
                out.push(f64::from_le_bytes(chunk.try_into().unwrap()));
            }
            Ok(FbxProperty::F64Arr(out))
        }
        b'i' => {
            let (raw, count) = read_array_bytes(cur, 4, limits)?;
            let mut out = Vec::with_capacity(count);
            for chunk in raw.chunks_exact(4) {
                out.push(i32::from_le_bytes(chunk.try_into().unwrap()));
            }
            Ok(FbxProperty::I32Arr(out))
        }
        b'l' => {
            let (raw, count) = read_array_bytes(cur, 8, limits)?;
            let mut out = Vec::with_capacity(count);
            for chunk in raw.chunks_exact(8) {
                out.push(i64::from_le_bytes(chunk.try_into().unwrap()));
            }
            Ok(FbxProperty::I64Arr(out))
        }
        b'b' | b'c' => {
            let (raw, count) = read_array_bytes(cur, 1, limits)?;
            let mut out = Vec::with_capacity(count);
            for &b in raw.iter().take(count) {
                out.push((b & 1) != 0);
            }
            Ok(FbxProperty::BoolArr(out))
        }
        other => Err(ImportError::InvalidData {
            format: "fbx",
            message: format!("unknown FBX property tag byte {other:#04x} ('{}')", other as char),
        }),
    }
}

fn read_array_bytes(
    cur: &mut ByteCursor<'_>,
    elem_size: usize,
    limits: &ParseLimits,
) -> Result<(Vec<u8>, usize), ImportError> {
    // Array headers stay 3 x u32 even in FBX 7500+
    let array_len = cur.read_u32_le()? as usize;
    let encoding = cur.read_u32_le()?;
    let compressed_len = cur.read_u32_le()? as usize;

    if array_len > limits.max_array_elements {
        return Err(ImportError::LimitExceeded {
            limit: "max_array_elements",
            actual: array_len as u64,
            max: limits.max_array_elements as u64,
        });
    }

    let expected_bytes = array_len
        .checked_mul(elem_size)
        .ok_or(ImportError::InvalidData {
            format: "fbx",
            message: "FBX array byte size overflow".into(),
        })?;

    if expected_bytes as u64 > limits.max_uncompressed_bytes {
        return Err(ImportError::LimitExceeded {
            limit: "max_uncompressed_bytes",
            actual: expected_bytes as u64,
            max: limits.max_uncompressed_bytes,
        });
    }

    match encoding {
        0 => {
            if compressed_len != expected_bytes {
                return Err(ImportError::InvalidData { format: "fbx", message: "raw array byte length mismatch".into() });
            }
            let slice = cur.read_bytes(expected_bytes)?;
            Ok((slice.to_vec(), array_len))
        }
        1 => {
            let compressed = cur.read_bytes(compressed_len)?;
            let inflated = inflate_zlib_bounded(
                compressed,
                limits.max_uncompressed_bytes.min(expected_bytes as u64),
                Some(expected_bytes),
            )?;
            if inflated.len() < expected_bytes {
                return Err(ImportError::InvalidData {
                    format: "fbx",
                    message: format!(
                        "inflated array shorter than expected ({} < {expected_bytes})",
                        inflated.len()
                    ),
                });
            }
            Ok((inflated, array_len))
        }
        other => Err(ImportError::InvalidData {
            format: "fbx",
            message: format!("unsupported FBX array encoding {other}"),
        }),
    }
}
