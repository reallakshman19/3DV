//! Full FBX `f64` transform stack evaluator + `GlobalSettings` axis/unit basis converter.
//!
//! Evaluates the Autodesk FBX SDK local matrix formula in column-vector form:
//! `M_local = T * Roff * Rp * Rpre * R * Rpost^-1 * Rp^-1 * Soff * Sp * S * Sp^-1`
//!
//! Geometric offsets (`GeometricTranslation`, `GeometricRotation`, `GeometricScaling`)
//! are returned separately so they apply ONLY to the node's attached geometry and
//! never propagate down to child `Model` nodes.

use std::collections::HashMap;

use glam::{DMat4, DVec3, DVec4};

use crate::raw::{FbxNode, FbxProperty};

/// Typed property value extracted from a `Properties70` `P` record.
#[derive(Debug, Clone)]
pub enum P70Value {
    Bool(bool),
    Int(i64),
    Float(f64),
    Vec3([f64; 3]),
    String(String),
}

impl P70Value {
    pub fn as_f64(&self) -> Option<f64> {
        match *self {
            P70Value::Float(v) => Some(v),
            P70Value::Int(v) => Some(v as f64),
            _ => None,
        }
    }

    pub fn as_i64(&self) -> Option<i64> {
        match *self {
            P70Value::Int(v) => Some(v),
            P70Value::Float(v) => Some(v as i64),
            P70Value::Bool(v) => Some(if v { 1 } else { 0 }),
            _ => None,
        }
    }

    pub fn as_vec3(&self) -> Option<[f64; 3]> {
        match *self {
            P70Value::Vec3(v) => Some(v),
            _ => None,
        }
    }
}

/// Parse all `P` child nodes inside a `Properties70` block into a key->value map.
pub fn parse_properties70(parent: &FbxNode) -> HashMap<String, P70Value> {
    let mut map = HashMap::new();
    let Some(p70) = parent.find_child("Properties70") else {
        return map;
    };
    for p in p70.children_named("P") {
        let Some(name) = p.properties.first().and_then(FbxProperty::as_str) else {
            continue;
        };
        let prop_type = p
            .properties
            .get(1)
            .and_then(FbxProperty::as_str)
            .unwrap_or("");
        // Standard P layout: [name, type, label, flags, v0, (v1, v2...)]
        let vals = if p.properties.len() > 4 {
            &p.properties[4..]
        } else {
            continue;
        };

        let parsed = match prop_type {
            "Lcl Translation"
            | "Lcl Rotation"
            | "Lcl Scaling"
            | "Vector3D"
            | "Vector"
            | "Color"
            | "ColorRGB"
            | "ColorAndAlpha" => {
                if vals.len() >= 3 {
                    if let (Some(x), Some(y), Some(z)) =
                        (vals[0].as_f64(), vals[1].as_f64(), vals[2].as_f64())
                    {
                        Some(P70Value::Vec3([x, y, z]))
                    } else {
                        None
                    }
                } else {
                    None
                }
            }
            "bool" | "Bool" => vals[0].as_i64().map(|v| P70Value::Bool(v != 0)),
            "int" | "Int" | "Integer" | "enum" | "Enum" | "Short" => {
                vals[0].as_i64().map(P70Value::Int)
            }
            "double" | "Number" | "Float" | "float" | "FieldOfView" | "Double" => {
                vals[0].as_f64().map(P70Value::Float)
            }
            "KString" | "charptr" | "String" => {
                vals[0].as_str().map(|s| P70Value::String(s.to_string()))
            }
            _ => {
                // Fallback inference by payload shape
                if vals.len() >= 3 {
                    if let (Some(x), Some(y), Some(z)) =
                        (vals[0].as_f64(), vals[1].as_f64(), vals[2].as_f64())
                    {
                        Some(P70Value::Vec3([x, y, z]))
                    } else {
                        vals[0].as_str().map(|s| P70Value::String(s.to_string()))
                    }
                } else if let Some(s) = vals[0].as_str() {
                    Some(P70Value::String(s.to_string()))
                } else if let Some(i) = vals[0].as_i64() {
                    Some(P70Value::Int(i))
                } else {
                    vals[0].as_f64().map(P70Value::Float)
                }
            }
        };

        if let Some(val) = parsed {
            map.insert(name.to_string(), val);
        }
    }
    map
}

/// Evaluate FBX Euler degrees (`[rx, ry, rz]`) into a column-vector `DMat4`
/// honoring FBX `RotationOrder` (0=XYZ, 1=XZY, 2=YZX, 3=YXZ, 4=ZXY, 5=ZYX).
pub fn euler_deg_to_mat4(deg: [f64; 3], order: i64) -> DMat4 {
    let rx = DMat4::from_rotation_x(deg[0].to_radians());
    let ry = DMat4::from_rotation_y(deg[1].to_radians());
    let rz = DMat4::from_rotation_z(deg[2].to_radians());

    // In FBX, order "XYZ" means apply X first, then Y, then Z:
    // v' = Rz * (Ry * (Rx * v)) = (Rz * Ry * Rx) * v
    match order {
        1 => ry * rz * rx, // XZY
        2 => rx * rz * ry, // YZX
        3 => rz * rx * ry, // YXZ
        4 => ry * rx * rz, // ZXY
        5 => rx * ry * rz, // ZYX
        _ => rz * ry * rx, // XYZ (default = 0)
    }
}

/// Compute `(node_local_transform, geometric_offset)` in `f64` for a `Model` node.
/// `template_defaults` supplies fallback values from `Definitions -> PropertyTemplate`.
pub fn evaluate_model_transforms(
    props: &HashMap<String, P70Value>,
    template_defaults: Option<&HashMap<String, P70Value>>,
) -> (DMat4, DMat4) {
    let get_vec3 = |key: &str, default: [f64; 3]| -> [f64; 3] {
        props
            .get(key)
            .and_then(P70Value::as_vec3)
            .or_else(|| template_defaults.and_then(|d| d.get(key)).and_then(P70Value::as_vec3))
            .unwrap_or(default)
    };
    let get_i64 = |key: &str, default: i64| -> i64 {
        props
            .get(key)
            .and_then(P70Value::as_i64)
            .or_else(|| template_defaults.and_then(|d| d.get(key)).and_then(P70Value::as_i64))
            .unwrap_or(default)
    };

    let lcl_t = DVec3::from_array(get_vec3("Lcl Translation", [0.0, 0.0, 0.0]));
    let lcl_r = get_vec3("Lcl Rotation", [0.0, 0.0, 0.0]);
    let lcl_s = DVec3::from_array(get_vec3("Lcl Scaling", [1.0, 1.0, 1.0]));

    let r_off = DVec3::from_array(get_vec3("RotationOffset", [0.0, 0.0, 0.0]));
    let r_piv = DVec3::from_array(get_vec3("RotationPivot", [0.0, 0.0, 0.0]));
    let pre_r = get_vec3("PreRotation", [0.0, 0.0, 0.0]);
    let post_r = get_vec3("PostRotation", [0.0, 0.0, 0.0]);

    let s_off = DVec3::from_array(get_vec3("ScalingOffset", [0.0, 0.0, 0.0]));
    let s_piv = DVec3::from_array(get_vec3("ScalingPivot", [0.0, 0.0, 0.0]));
    let rot_order = get_i64("RotationOrder", 0);

    let t = DMat4::from_translation(lcl_t);
    let m_roff = DMat4::from_translation(r_off);
    let m_rp = DMat4::from_translation(r_piv);
    let m_rp_inv = DMat4::from_translation(-r_piv);

    let m_rpre = euler_deg_to_mat4(pre_r, 0);
    let m_r = euler_deg_to_mat4(lcl_r, rot_order);
    let m_rpost_inv = euler_deg_to_mat4(post_r, 0).transpose(); // orthonormal inverse

    let m_soff = DMat4::from_translation(s_off);
    let m_sp = DMat4::from_translation(s_piv);
    let m_sp_inv = DMat4::from_translation(-s_piv);
    let m_s = DMat4::from_scale(lcl_s);

    let local =
        t * m_roff * m_rp * m_rpre * m_r * m_rpost_inv * m_rp_inv * m_soff * m_sp * m_s * m_sp_inv;

    // Non-propagated 3ds Max / FBX geometric offsets
    let gt = DVec3::from_array(get_vec3("GeometricTranslation", [0.0, 0.0, 0.0]));
    let gr = get_vec3("GeometricRotation", [0.0, 0.0, 0.0]);
    let gs = DVec3::from_array(get_vec3("GeometricScaling", [1.0, 1.0, 1.0]));

    let geom = DMat4::from_translation(gt) * euler_deg_to_mat4(gr, 0) * DMat4::from_scale(gs);
    (local, geom)
}

/// Build the root basis+unit conversion `DMat4` from FBX `GlobalSettings`
/// into canonical Right-Handed, Y-up, 1-meter `SceneIr` space.
pub fn global_settings_to_canonical_mat4(global_props: &HashMap<String, P70Value>) -> DMat4 {
    // FBX default UnitScaleFactor is 1.0 (1 centimeter = 0.01 meters).
    // Blender/Maya/Navisworks set UnitScaleFactor = 100.0 for meters, 2.54 for inches, etc.
    let unit_cm = global_props
        .get("UnitScaleFactor")
        .and_then(P70Value::as_f64)
        .filter(|&v| v > 1e-9)
        .unwrap_or(1.0);
    let scale_to_meters = unit_cm * 0.01;

    let up_axis = global_props
        .get("UpAxis")
        .and_then(P70Value::as_i64)
        .unwrap_or(1); // 0=X, 1=Y, 2=Z
    let up_sign = global_props
        .get("UpAxisSign")
        .and_then(P70Value::as_i64)
        .unwrap_or(1)
        .signum();

    let front_axis = global_props
        .get("FrontAxis")
        .and_then(P70Value::as_i64)
        .unwrap_or(2);
    let front_sign = global_props
        .get("FrontAxisSign")
        .and_then(P70Value::as_i64)
        .unwrap_or(1)
        .signum();

    let coord_axis = global_props
        .get("CoordAxis")
        .and_then(P70Value::as_i64)
        .unwrap_or(0);
    let coord_sign = global_props
        .get("CoordAxisSign")
        .and_then(P70Value::as_i64)
        .unwrap_or(1)
        .signum();

    let axis_vec = |idx: i64, sign: i64| -> DVec3 {
        let s = if sign == 0 { 1.0 } else { sign as f64 };
        match idx {
            0 => DVec3::new(s, 0.0, 0.0),
            1 => DVec3::new(0.0, s, 0.0),
            2 => DVec3::new(0.0, 0.0, s),
            _ => DVec3::Y,
        }
    };

    let src_up = axis_vec(up_axis, up_sign);
    let src_front = axis_vec(front_axis, front_sign);
    let mut src_right = axis_vec(coord_axis, coord_sign);

    // Ensure orthonormal right-handed basis mapping (src_right, src_up, src_front) -> (+X, +Y, +Z)
    if src_right.cross(src_up).dot(src_front) < 0.0 {
        src_right = src_up.cross(src_front);
    }

    // Rows of basis map source coordinates into (+X=right, +Y=up, +Z=front)
    let basis = DMat4::from_cols(
        DVec4::new(src_right.x, src_up.x, src_front.x, 0.0),
        DVec4::new(src_right.y, src_up.y, src_front.y, 0.0),
        DVec4::new(src_right.z, src_up.z, src_front.z, 0.0),
        DVec4::new(0.0, 0.0, 0.0, 1.0),
    );

    if basis.determinant().abs() < 0.5 {
        DMat4::from_scale(DVec3::splat(scale_to_meters))
    } else {
        DMat4::from_scale(DVec3::splat(scale_to_meters)) * basis
    }
}

pub fn is_near_identity(m: DMat4) -> bool {
    let diff = m.to_cols_array();
    let id = DMat4::IDENTITY.to_cols_array();
    diff.iter().zip(id.iter()).all(|(a, b)| (a - b).abs() < 1e-9)
}
