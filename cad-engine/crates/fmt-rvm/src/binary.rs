//! Bounded big-endian binary AVEVA RVM chunk reader.

use geom_kernel::primitives::PrimitiveKind;
use io_core::{ByteCursor, ImportError, ParseLimits};

#[derive(Debug, Clone)]
pub struct RvmFile {
    pub header: RvmHeader,
    pub model_project: String,
    pub model_name: String,
    pub colors: Vec<RvmColor>,
    pub groups: Vec<RvmGroup>,
}

#[derive(Debug, Default, Clone)]
pub struct RvmHeader {
    pub info: String,
    pub note: String,
    pub date: String,
    pub user: String,
    pub encoding: String,
}

#[derive(Debug, Clone, Copy)]
pub struct RvmColor {
    pub index: u32,
    pub rgb: [u8; 3],
    pub transparency: u8,
}

#[derive(Debug, Clone)]
pub struct RvmGroup {
    pub id: u32,
    pub parent: Option<u32>,
    pub name: String,
    pub translation: [f64; 3],
    pub material_id: u32,
    pub primitives: Vec<RvmPrimitive>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RvmGeomRole {
    Solid,
    Obstruction,
    Insulation,
}

#[derive(Debug, Clone)]
pub struct RvmPrimitive {
    pub role: RvmGeomRole,
    pub transform_3x4: [f64; 12],
    pub bbox_local: [f64; 6],
    pub geometry: RvmGeomData,
}

#[derive(Debug, Clone)]
pub enum RvmGeomData {
    Parametric(PrimitiveKind),
    FacetGroup(Vec<RvmPolygon>),
    Line { a: f64, b: f64 },
}

#[derive(Debug, Clone)]
pub struct RvmPolygon {
    pub contours: Vec<RvmContour>,
}

#[derive(Debug, Clone)]
pub struct RvmContour {
    pub positions: Vec<[f64; 3]>,
    pub normals: Vec<[f32; 3]>,
}

#[derive(Debug, Clone, Copy)]
struct ChunkHeader {
    tag: [u8; 4],
    next_offset: usize,
    version: u32,
}

pub fn parse_binary_rvm(bytes: &[u8], limits: &ParseLimits) -> Result<RvmFile, ImportError> {
    let mut cur = ByteCursor::new(bytes);

    let mut rvm = RvmFile {
        header: RvmHeader::default(),
        model_project: String::new(),
        model_name: String::new(),
        colors: Vec::new(),
        groups: Vec::new(),
    };

    let mut group_stack: Vec<u32> = Vec::new();
    let mut total_chunks = 0usize;

    while cur.remaining() >= 28 {
        total_chunks += 1;
        if total_chunks > limits.max_nodes.saturating_mul(8).max(1_000_000) {
            return Err(ImportError::LimitExceeded {
                limit: "max_nodes",
                actual: total_chunks as u64,
                max: limits.max_nodes as u64,
            });
        }

        let chunk_start = cur.position();
        let hdr = read_chunk_header(&mut cur)?;

        let target = if hdr.tag == *b"END:" && hdr.next_offset == 0 {
            cur.position()
        } else if hdr.next_offset >= cur.position() && hdr.next_offset <= bytes.len() {
            hdr.next_offset
        } else {
            return Err(ImportError::InvalidData {
                format: "rvm",
                message: format!("chunk at {chunk_start} has invalid next_offset {}", hdr.next_offset),
            });
        };
        // A malformed record must never consume bytes from the following record.
        let mut payload = ByteCursor::new(&bytes[cur.position()..target]);
        let ended = {
        let cur = &mut payload;
        match &hdr.tag {
            b"HEAD" => {
                rvm.header.info = read_rvm_string(cur, limits)?;
                rvm.header.note = read_rvm_string(cur, limits)?;
                rvm.header.date = read_rvm_string(cur, limits)?;
                rvm.header.user = read_rvm_string(cur, limits)?;
                if hdr.version >= 2 {
                    rvm.header.encoding = read_rvm_string(cur, limits)?;
                }
            }
            b"MODL" => {
                rvm.model_project = read_rvm_string(cur, limits)?;
                rvm.model_name = read_rvm_string(cur, limits)?;
            }
            b"COLR" => {
                let index = cur.read_u32_be()?;
                let r = cur.read_u8()?;
                let g = cur.read_u8()?;
                let b = cur.read_u8()?;
                let transparency = cur.read_u8()?;
                rvm.colors.push(RvmColor {
                    index,
                    rgb: [r, g, b],
                    transparency,
                });
            }
            b"CNTB" => {
                if group_stack.len() >= limits.max_depth {
                    return Err(ImportError::LimitExceeded {
                        limit: "max_depth",
                        actual: (group_stack.len() + 1) as u64,
                        max: limits.max_depth as u64,
                    });
                }
                if rvm.groups.len() >= limits.max_nodes {
                    return Err(ImportError::LimitExceeded {
                        limit: "max_nodes",
                        actual: (rvm.groups.len() + 1) as u64,
                        max: limits.max_nodes as u64,
                    });
                }

                let name = read_rvm_string(cur, limits)?;
                let tx = cur.read_f32_be()? as f64;
                let ty = cur.read_f32_be()? as f64;
                let tz = cur.read_f32_be()? as f64;
                let material_id = cur.read_u32_be()?;
                if hdr.version >= 3 && cur.remaining() >= 4 {
                    let _extra = cur.read_u32_be()?;
                }

                let id = rvm.groups.len() as u32;
                let parent = group_stack.last().copied();
                rvm.groups.push(RvmGroup {
                    id,
                    parent,
                    name,
                    translation: [tx, ty, tz],
                    material_id,
                    primitives: Vec::new(),
                });
                group_stack.push(id);
            }
            b"CNTE" => {
                if group_stack.pop().is_none() {
                    return Err(ImportError::InvalidData { format: "rvm", message: "unmatched CNTE".into() });
                }
            }
            b"PRIM" | b"OBST" | b"INSU" => {
                let role = match &hdr.tag {
                    b"OBST" => RvmGeomRole::Obstruction,
                    b"INSU" => RvmGeomRole::Insulation,
                    _ => RvmGeomRole::Solid,
                };
                let prim = read_primitive(cur, role, limits)?;
                if let Some(&group_id) = group_stack.last() {
                    rvm.groups[group_id as usize].primitives.push(prim);
                } else {
                    let id = rvm.groups.len() as u32;
                    rvm.groups.push(RvmGroup {
                        id,
                        parent: None,
                        name: "RVM_ROOT".to_string(),
                        translation: [0.0, 0.0, 0.0],
                        material_id: 0,
                        primitives: vec![prim],
                    });
                }
            }
            b"END:" => {
                if !group_stack.is_empty() {
                    return Err(ImportError::InvalidData { format: "rvm", message: "unclosed CNTB at END".into() });
                }
            }
            _ => {}
        }

        hdr.tag == *b"END:"
        };
        cur.seek(target)?;
        if ended {
            return Ok(rvm);
        }
    }
    Err(ImportError::InvalidData { format: "rvm", message: "missing END record".into() })
}

fn read_chunk_header(cur: &mut ByteCursor<'_>) -> Result<ChunkHeader, ImportError> {
    let mut tag = [0u8; 4];
    for slot in &mut tag {
        let word = cur.read_u32_be()?;
        *slot = (word & 0xFF) as u8;
    }
    let next_offset = cur.read_u32_be()? as usize;
    let _major_or_prev = cur.read_u32_be()?;
    let version = cur.read_u32_be()?;
    Ok(ChunkHeader {
        tag,
        next_offset,
        version,
    })
}

fn read_rvm_string(cur: &mut ByteCursor<'_>, limits: &ParseLimits) -> Result<String, ImportError> {
    let word_count = cur.read_u32_be()? as usize;
    let byte_len = word_count.checked_mul(4).ok_or(ImportError::InvalidData {
        format: "rvm",
        message: "string word_count overflow".into(),
    })?;
    if byte_len as u64 > limits.max_uncompressed_bytes || byte_len > 16 * 1024 * 1024 {
        return Err(ImportError::LimitExceeded {
            limit: "max_uncompressed_bytes",
            actual: byte_len as u64,
            max: limits.max_uncompressed_bytes.min(16 * 1024 * 1024),
        });
    }
    let raw = cur.read_bytes(byte_len)?;
    let trimmed = match raw.iter().position(|&b| b == 0) {
        Some(nul) => &raw[..nul],
        None => raw,
    };
    Ok(String::from_utf8_lossy(trimmed).trim().to_string())
}

fn read_primitive(
    cur: &mut ByteCursor<'_>,
    role: RvmGeomRole,
    limits: &ParseLimits,
) -> Result<RvmPrimitive, ImportError> {
    let kind_id = cur.read_u32_be()?;

    let mut transform_3x4 = [0.0f64; 12];
    for slot in &mut transform_3x4 {
        *slot = cur.read_f32_be()? as f64;
    }

    let mut bbox_local = [0.0f64; 6];
    for slot in &mut bbox_local {
        *slot = cur.read_f32_be()? as f64;
    }

    let geometry = match kind_id {
        1 => {
            let bx = cur.read_f32_be()? as f64;
            let by = cur.read_f32_be()? as f64;
            let tx = cur.read_f32_be()? as f64;
            let ty = cur.read_f32_be()? as f64;
            let ox = cur.read_f32_be()? as f64;
            let oy = cur.read_f32_be()? as f64;
            let h = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::Pyramid {
                bottom: [bx, by],
                top: [tx, ty],
                offset: [ox, oy],
                height: h,
            })
        }
        2 => {
            let lx = cur.read_f32_be()? as f64;
            let ly = cur.read_f32_be()? as f64;
            let lz = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::Box {
                lengths: [lx, ly, lz],
            })
        }
        3 => {
            let inner_radius = cur.read_f32_be()? as f64;
            let outer_radius = cur.read_f32_be()? as f64;
            let height = cur.read_f32_be()? as f64;
            let angle_rad = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::RectangularTorus {
                inner_radius,
                outer_radius,
                height,
                angle_rad,
            })
        }
        4 => {
            let offset = cur.read_f32_be()? as f64;
            let radius = cur.read_f32_be()? as f64;
            let angle_rad = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::CircularTorus {
                offset,
                radius,
                angle_rad,
            })
        }
        5 => {
            let base_radius = cur.read_f32_be()? as f64;
            let height = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::EllipticalDish {
                base_radius,
                height,
            })
        }
        6 => {
            let base_radius = cur.read_f32_be()? as f64;
            let height = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::SphericalDish {
                base_radius,
                height,
            })
        }
        7 => {
            let radius_bottom = cur.read_f32_be()? as f64;
            let radius_top = cur.read_f32_be()? as f64;
            let height = cur.read_f32_be()? as f64;
            let ox = cur.read_f32_be()? as f64;
            let oy = cur.read_f32_be()? as f64;
            let bsx = cur.read_f32_be()? as f64;
            let bsy = cur.read_f32_be()? as f64;
            let tsx = cur.read_f32_be()? as f64;
            let tsy = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::Snout {
                radius_bottom,
                radius_top,
                height,
                offset: [ox, oy],
                bottom_shear: [bsx, bsy],
                top_shear: [tsx, tsy],
            })
        }
        8 => {
            let radius = cur.read_f32_be()? as f64;
            let height = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::Cylinder { radius, height })
        }
        9 => {
            let diameter = cur.read_f32_be()? as f64;
            RvmGeomData::Parametric(PrimitiveKind::Sphere {
                radius: diameter * 0.5,
            })
        }
        10 => {
            let a = cur.read_f32_be()? as f64;
            let b = cur.read_f32_be()? as f64;
            RvmGeomData::Line { a, b }
        }
        11 => {
            let poly_count = cur.read_u32_be()? as usize;
            if poly_count > limits.max_array_elements {
                return Err(ImportError::LimitExceeded {
                    limit: "max_array_elements",
                    actual: poly_count as u64,
                    max: limits.max_array_elements as u64,
                });
            }
            let mut polygons = Vec::with_capacity(poly_count.min(1024));
            for _ in 0..poly_count {
                let contour_count = cur.read_u32_be()? as usize;
                if contour_count > limits.max_array_elements {
                    return Err(ImportError::LimitExceeded {
                        limit: "max_array_elements",
                        actual: contour_count as u64,
                        max: limits.max_array_elements as u64,
                    });
                }
                let mut contours = Vec::with_capacity(contour_count.min(64));
                for _ in 0..contour_count {
                    let vert_count = cur.read_u32_be()? as usize;
                    if vert_count > limits.max_array_elements {
                        return Err(ImportError::LimitExceeded {
                            limit: "max_array_elements",
                            actual: vert_count as u64,
                            max: limits.max_array_elements as u64,
                        });
                    }
                    let mut positions = Vec::with_capacity(vert_count.min(256));
                    let mut normals = Vec::with_capacity(vert_count.min(256));
                    for _ in 0..vert_count {
                        let px = cur.read_f32_be()? as f64;
                        let py = cur.read_f32_be()? as f64;
                        let pz = cur.read_f32_be()? as f64;
                        let nx = cur.read_f32_be()?;
                        let ny = cur.read_f32_be()?;
                        let nz = cur.read_f32_be()?;
                        positions.push([px, py, pz]);
                        normals.push([nx, ny, nz]);
                    }
                    contours.push(RvmContour { positions, normals });
                }
                polygons.push(RvmPolygon { contours });
            }
            RvmGeomData::FacetGroup(polygons)
        }
        other => {
            return Err(ImportError::InvalidData {
                format: "rvm",
                message: format!("unknown RVM primitive kind id: {other}"),
            });
        }
    };

    Ok(RvmPrimitive {
        role,
        transform_3x4,
        bbox_local,
        geometry,
    })
}
