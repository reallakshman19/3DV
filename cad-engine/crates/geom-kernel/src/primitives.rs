//! Parametric primitive definitions & tolerance-driven tessellators shared by
//! AVEVA RVM (`fmt-rvm`) and future CAD analytic-surface importers.

use std::f64::consts::{FRAC_PI_2, PI, TAU};

use glam::DVec3;
use scene_ir::SubMesh;

#[derive(Debug, Clone)]
pub enum PrimitiveKind {
    Pyramid {
        bottom: [f64; 2],
        top: [f64; 2],
        offset: [f64; 2],
        height: f64,
    },
    Box {
        lengths: [f64; 3],
    },
    RectangularTorus {
        inner_radius: f64,
        outer_radius: f64,
        height: f64,
        angle_rad: f64,
    },
    CircularTorus {
        offset: f64,
        radius: f64,
        angle_rad: f64,
    },
    EllipticalDish {
        base_radius: f64,
        height: f64,
    },
    SphericalDish {
        base_radius: f64,
        height: f64,
    },
    Snout {
        radius_bottom: f64,
        radius_top: f64,
        height: f64,
        offset: [f64; 2],
        bottom_shear: [f64; 2],
        top_shear: [f64; 2],
    },
    Cylinder {
        radius: f64,
        height: f64,
    },
    Sphere {
        radius: f64,
    },
}

#[derive(Debug, Clone, Copy)]
pub struct TessellationConfig {
    pub tolerance: f64,
    pub min_segments: usize,
    pub max_segments: usize,
}

impl Default for TessellationConfig {
    fn default() -> Self {
        Self {
            tolerance: 0.005,
            min_segments: 8,
            max_segments: 96,
        }
    }
}

pub fn arc_segments(radius: f64, sweep_rad: f64, tolerance: f64, min_segments: usize) -> usize {
    arc_segments_clamped(radius, sweep_rad, tolerance, min_segments, 128)
}

pub fn arc_segments_clamped(
    radius: f64,
    sweep_rad: f64,
    tolerance: f64,
    min_segments: usize,
    max_segments: usize,
) -> usize {
    let min_s = min_segments.max(3);
    let max_s = max_segments.max(min_s);
    if radius <= 1e-9 || sweep_rad.abs() <= 1e-9 {
        return min_s;
    }
    let tol = tolerance.max(1e-6);
    if tol >= radius {
        return min_s;
    }
    let ratio = (1.0 - (tol / radius)).clamp(-1.0, 1.0);
    let max_step = 2.0 * ratio.acos();
    if max_step <= 1e-4 {
        return max_s;
    }
    let computed = (sweep_rad.abs() / max_step).ceil() as usize;
    computed.clamp(min_s, max_s)
}

pub fn tessellate_primitive(
    kind: &PrimitiveKind,
    cfg: TessellationConfig,
    material: Option<u32>,
) -> SubMesh {
    let mut sub = match *kind {
        PrimitiveKind::Box { lengths } => tessellate_box(lengths),
        PrimitiveKind::Pyramid {
            bottom,
            top,
            offset,
            height,
        } => tessellate_pyramid(bottom, top, offset, height),
        PrimitiveKind::Cylinder { radius, height } => tessellate_cylinder(radius, height, cfg),
        PrimitiveKind::Snout {
            radius_bottom,
            radius_top,
            height,
            offset,
            bottom_shear,
            top_shear,
        } => tessellate_snout(
            radius_bottom,
            radius_top,
            height,
            offset,
            bottom_shear,
            top_shear,
            cfg,
        ),
        PrimitiveKind::CircularTorus {
            offset,
            radius,
            angle_rad,
        } => tessellate_circular_torus(offset, radius, angle_rad, cfg),
        PrimitiveKind::RectangularTorus {
            inner_radius,
            outer_radius,
            height,
            angle_rad,
        } => tessellate_rectangular_torus(inner_radius, outer_radius, height, angle_rad, cfg),
        PrimitiveKind::EllipticalDish {
            base_radius,
            height,
        } => tessellate_elliptical_dish(base_radius, height, cfg),
        PrimitiveKind::SphericalDish {
            base_radius,
            height,
        } => tessellate_spherical_dish(base_radius, height, cfg),
        PrimitiveKind::Sphere { radius } => tessellate_sphere(radius, cfg),
    };
    sub.material = material;
    sub
}

fn push_quad_flat(
    positions: &mut Vec<[f64; 3]>,
    normals: &mut Vec<[f32; 3]>,
    indices: &mut Vec<u32>,
    p0: DVec3,
    p1: DVec3,
    p2: DVec3,
    p3: DVec3,
) {
    let n = (p1 - p0).cross(p2 - p0).normalize_or_zero();
    let n = if n.length_squared() < 1e-12 {
        (p2 - p0).cross(p3 - p0).normalize_or_zero()
    } else {
        n
    };
    if n.length_squared() < 1e-12 {
        return;
    }
    let nf = n.as_vec3().to_array();
    let base = positions.len() as u32;
    positions.extend_from_slice(&[p0.to_array(), p1.to_array(), p2.to_array(), p3.to_array()]);
    normals.extend_from_slice(&[nf, nf, nf, nf]);
    indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
}

pub fn tessellate_box(lengths: [f64; 3]) -> SubMesh {
    let hx = lengths[0].abs() * 0.5;
    let hy = lengths[1].abs() * 0.5;
    let hz = lengths[2].abs() * 0.5;
    if hx <= 1e-12 || hy <= 1e-12 || hz <= 1e-12 {
        return SubMesh::default();
    }

    let c000 = DVec3::new(-hx, -hy, -hz);
    let c100 = DVec3::new(hx, -hy, -hz);
    let c110 = DVec3::new(hx, hy, -hz);
    let c010 = DVec3::new(-hx, hy, -hz);
    let c001 = DVec3::new(-hx, -hy, hz);
    let c101 = DVec3::new(hx, -hy, hz);
    let c111 = DVec3::new(hx, hy, hz);
    let c011 = DVec3::new(-hx, hy, hz);

    let mut positions = Vec::with_capacity(24);
    let mut normals = Vec::with_capacity(24);
    let mut indices = Vec::with_capacity(36);

    push_quad_flat(&mut positions, &mut normals, &mut indices, c001, c101, c111, c011);
    push_quad_flat(&mut positions, &mut normals, &mut indices, c000, c010, c110, c100);
    push_quad_flat(&mut positions, &mut normals, &mut indices, c100, c110, c111, c101);
    push_quad_flat(&mut positions, &mut normals, &mut indices, c000, c001, c011, c010);
    push_quad_flat(&mut positions, &mut normals, &mut indices, c010, c011, c111, c110);
    push_quad_flat(&mut positions, &mut normals, &mut indices, c000, c100, c101, c001);

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_pyramid(
    bottom: [f64; 2],
    top: [f64; 2],
    offset: [f64; 2],
    height: f64,
) -> SubMesh {
    let hz = height.abs() * 0.5;
    if hz <= 1e-12 {
        return SubMesh::default();
    }
    let bx = bottom[0].abs() * 0.5;
    let by = bottom[1].abs() * 0.5;
    let tx = top[0].abs() * 0.5;
    let ty = top[1].abs() * 0.5;
    let ox = offset[0] * 0.5;
    let oy = offset[1] * 0.5;

    let b0 = DVec3::new(-bx - ox, -by - oy, -hz);
    let b1 = DVec3::new(bx - ox, -by - oy, -hz);
    let b2 = DVec3::new(bx - ox, by - oy, -hz);
    let b3 = DVec3::new(-bx - ox, by - oy, -hz);

    let t0 = DVec3::new(-tx + ox, -ty + oy, hz);
    let t1 = DVec3::new(tx + ox, -ty + oy, hz);
    let t2 = DVec3::new(tx + ox, ty + oy, hz);
    let t3 = DVec3::new(-tx + ox, ty + oy, hz);

    let mut positions = Vec::with_capacity(24);
    let mut normals = Vec::with_capacity(24);
    let mut indices = Vec::with_capacity(36);

    if bx > 1e-12 && by > 1e-12 {
        push_quad_flat(&mut positions, &mut normals, &mut indices, b0, b3, b2, b1);
    }
    if tx > 1e-12 && ty > 1e-12 {
        push_quad_flat(&mut positions, &mut normals, &mut indices, t0, t1, t2, t3);
    }

    push_quad_flat(&mut positions, &mut normals, &mut indices, b0, b1, t1, t0);
    push_quad_flat(&mut positions, &mut normals, &mut indices, b1, b2, t2, t1);
    push_quad_flat(&mut positions, &mut normals, &mut indices, b2, b3, t3, t2);
    push_quad_flat(&mut positions, &mut normals, &mut indices, b3, b0, t0, t3);

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_cylinder(radius: f64, height: f64, cfg: TessellationConfig) -> SubMesh {
    let r = radius.abs();
    let hz = height.abs() * 0.5;
    if r <= 1e-12 || hz <= 1e-12 {
        return SubMesh::default();
    }

    let segs = arc_segments_clamped(r, TAU, cfg.tolerance, cfg.min_segments, cfg.max_segments);
    let mut positions = Vec::with_capacity(segs * 4 + 2);
    let mut normals = Vec::with_capacity(segs * 4 + 2);
    let mut indices = Vec::with_capacity(segs * 12);

    let side_base = positions.len() as u32;
    for i in 0..segs {
        let theta = (i as f64 / segs as f64) * TAU;
        let (s, c) = theta.sin_cos();
        let x = r * c;
        let y = r * s;
        let n = [c as f32, s as f32, 0.0];
        positions.push([x, y, -hz]);
        normals.push(n);
        positions.push([x, y, hz]);
        normals.push(n);
    }

    for i in 0..segs {
        let next = (i + 1) % segs;
        let b0 = side_base + (i * 2) as u32;
        let t0 = b0 + 1;
        let b1 = side_base + (next * 2) as u32;
        let t1 = b1 + 1;
        indices.extend_from_slice(&[b0, b1, t1, b0, t1, t0]);
    }

    let top_center = positions.len() as u32;
    positions.push([0.0, 0.0, hz]);
    normals.push([0.0, 0.0, 1.0]);
    let top_ring = positions.len() as u32;
    for i in 0..segs {
        let theta = (i as f64 / segs as f64) * TAU;
        let (s, c) = theta.sin_cos();
        positions.push([r * c, r * s, hz]);
        normals.push([0.0, 0.0, 1.0]);
    }
    for i in 0..segs {
        let next = (i + 1) % segs;
        indices.extend_from_slice(&[top_center, top_ring + i as u32, top_ring + next as u32]);
    }

    let bot_center = positions.len() as u32;
    positions.push([0.0, 0.0, -hz]);
    normals.push([0.0, 0.0, -1.0]);
    let bot_ring = positions.len() as u32;
    for i in 0..segs {
        let theta = (i as f64 / segs as f64) * TAU;
        let (s, c) = theta.sin_cos();
        positions.push([r * c, r * s, -hz]);
        normals.push([0.0, 0.0, -1.0]);
    }
    for i in 0..segs {
        let next = (i + 1) % segs;
        indices.extend_from_slice(&[bot_center, bot_ring + next as u32, bot_ring + i as u32]);
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_snout(
    radius_bottom: f64,
    radius_top: f64,
    height: f64,
    offset: [f64; 2],
    bottom_shear: [f64; 2],
    top_shear: [f64; 2],
    cfg: TessellationConfig,
) -> SubMesh {
    let rb = radius_bottom.abs();
    let rt = radius_top.abs();
    let hz = height.abs() * 0.5;
    let max_r = rb.max(rt);
    if max_r <= 1e-12 || hz <= 1e-12 {
        return SubMesh::default();
    }

    let segs = arc_segments_clamped(max_r, TAU, cfg.tolerance, cfg.min_segments, cfg.max_segments);
    let ox = offset[0] * 0.5;
    let oy = offset[1] * 0.5;

    let tb_x = bottom_shear[0].clamp(-1.45, 1.45).tan();
    let tb_y = bottom_shear[1].clamp(-1.45, 1.45).tan();
    let tt_x = top_shear[0].clamp(-1.45, 1.45).tan();
    let tt_y = top_shear[1].clamp(-1.45, 1.45).tan();

    let mut bot_pts = Vec::with_capacity(segs);
    let mut top_pts = Vec::with_capacity(segs);

    for i in 0..segs {
        let theta = (i as f64 / segs as f64) * TAU;
        let (s, c) = theta.sin_cos();

        let bx = rb * c;
        let by = rb * s;
        let bz = -hz + bx * tb_x + by * tb_y;
        bot_pts.push(DVec3::new(bx - ox, by - oy, bz));

        let tx = rt * c;
        let ty = rt * s;
        let tz = hz + tx * tt_x + ty * tt_y;
        top_pts.push(DVec3::new(tx + ox, ty + oy, tz));
    }

    let mut positions = Vec::with_capacity(segs * 4 + 2);
    let mut normals = Vec::with_capacity(segs * 4 + 2);
    let mut indices = Vec::with_capacity(segs * 12);

    let side_base = positions.len() as u32;
    for i in 0..segs {
        let prev = (i + segs - 1) % segs;
        let next = (i + 1) % segs;

        let tang_b = bot_pts[next] - bot_pts[prev];
        let tang_t = top_pts[next] - top_pts[prev];
        let slope = top_pts[i] - bot_pts[i];

        let mut nb = tang_b.cross(slope).normalize_or_zero();
        let mut nt = tang_t.cross(slope).normalize_or_zero();
        if nb.length_squared() < 1e-12 {
            nb = nt;
        }
        if nt.length_squared() < 1e-12 {
            nt = nb;
        }
        if nb.length_squared() < 1e-12 {
            let theta = (i as f64 / segs as f64) * TAU;
            nb = DVec3::new(theta.cos(), theta.sin(), 0.0);
            nt = nb;
        }

        positions.push(bot_pts[i].to_array());
        normals.push(nb.as_vec3().to_array());
        positions.push(top_pts[i].to_array());
        normals.push(nt.as_vec3().to_array());
    }

    for i in 0..segs {
        let next = (i + 1) % segs;
        let b0 = side_base + (i * 2) as u32;
        let t0 = b0 + 1;
        let b1 = side_base + (next * 2) as u32;
        let t1 = b1 + 1;
        indices.extend_from_slice(&[b0, b1, t1, b0, t1, t0]);
    }

    if rt > 1e-12 {
        let cap_n = DVec3::new(-tt_x, -tt_y, 1.0).normalize().as_vec3().to_array();
        let center_idx = positions.len() as u32;
        positions.push([ox, oy, hz]);
        normals.push(cap_n);
        let ring = positions.len() as u32;
        for p in &top_pts {
            positions.push(p.to_array());
            normals.push(cap_n);
        }
        for i in 0..segs {
            let next = (i + 1) % segs;
            indices.extend_from_slice(&[center_idx, ring + i as u32, ring + next as u32]);
        }
    }

    if rb > 1e-12 {
        let cap_n = DVec3::new(tb_x, tb_y, -1.0).normalize().as_vec3().to_array();
        let center_idx = positions.len() as u32;
        positions.push([-ox, -oy, -hz]);
        normals.push(cap_n);
        let ring = positions.len() as u32;
        for p in &bot_pts {
            positions.push(p.to_array());
            normals.push(cap_n);
        }
        for i in 0..segs {
            let next = (i + 1) % segs;
            indices.extend_from_slice(&[center_idx, ring + next as u32, ring + i as u32]);
        }
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_circular_torus(
    offset: f64,
    radius: f64,
    angle_rad: f64,
    cfg: TessellationConfig,
) -> SubMesh {
    let major = offset.abs();
    let minor = radius.abs();
    let sweep = angle_rad.clamp(-TAU, TAU);
    if minor <= 1e-12 || sweep.abs() <= 1e-9 {
        return SubMesh::default();
    }

    let closed = (TAU - sweep.abs()).abs() < 1e-4;
    let u_segs = arc_segments_clamped(
        major + minor,
        sweep,
        cfg.tolerance,
        cfg.min_segments.min(4),
        cfg.max_segments,
    );
    let v_segs = arc_segments_clamped(minor, TAU, cfg.tolerance, cfg.min_segments, cfg.max_segments);

    let ring_count = if closed { u_segs } else { u_segs + 1 };
    let mut positions = Vec::with_capacity(ring_count * v_segs + 2 * (v_segs + 1));
    let mut normals = Vec::with_capacity(positions.capacity());
    let mut indices = Vec::with_capacity(u_segs * v_segs * 6 + v_segs * 6);

    for i in 0..ring_count {
        let u = (i as f64 / u_segs as f64) * sweep;
        let (su, cu) = u.sin_cos();
        for j in 0..v_segs {
            let v = (j as f64 / v_segs as f64) * TAU;
            let (sv, cv) = v.sin_cos();
            let r = major + minor * cv;
            let pos = [r * cu, r * su, minor * sv];
            let n = [(cv * cu) as f32, (cv * su) as f32, sv as f32];
            positions.push(pos);
            normals.push(n);
        }
    }

    let flip = sweep < 0.0;
    for i in 0..u_segs {
        let next_i = if closed { (i + 1) % u_segs } else { i + 1 };
        let r0 = (i * v_segs) as u32;
        let r1 = (next_i * v_segs) as u32;
        for j in 0..v_segs {
            let next_j = (j + 1) % v_segs;
            let a = r0 + j as u32;
            let b = r1 + j as u32;
            let c = r1 + next_j as u32;
            let d = r0 + next_j as u32;
            if flip {
                indices.extend_from_slice(&[a, c, b, a, d, c]);
            } else {
                indices.extend_from_slice(&[a, b, c, a, c, d]);
            }
        }
    }

    if !closed {
        let cap_angles = [
            (0.0_f64, if flip { 1.0 } else { -1.0 }),
            (sweep, if flip { -1.0 } else { 1.0 }),
        ];
        for (u, dir_sign) in cap_angles {
            let (su, cu) = u.sin_cos();
            let cap_n = [(-su * dir_sign) as f32, (cu * dir_sign) as f32, 0.0];
            let center_idx = positions.len() as u32;
            positions.push([major * cu, major * su, 0.0]);
            normals.push(cap_n);
            let ring_start = positions.len() as u32;
            for j in 0..v_segs {
                let v = (j as f64 / v_segs as f64) * TAU;
                let (sv, cv) = v.sin_cos();
                let r = major + minor * cv;
                positions.push([r * cu, r * su, minor * sv]);
                normals.push(cap_n);
            }
            for j in 0..v_segs {
                let next_j = (j + 1) % v_segs;
                if dir_sign > 0.0 {
                    indices.extend_from_slice(&[
                        center_idx,
                        ring_start + j as u32,
                        ring_start + next_j as u32,
                    ]);
                } else {
                    indices.extend_from_slice(&[
                        center_idx,
                        ring_start + next_j as u32,
                        ring_start + j as u32,
                    ]);
                }
            }
        }
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_rectangular_torus(
    inner_radius: f64,
    outer_radius: f64,
    height: f64,
    angle_rad: f64,
    cfg: TessellationConfig,
) -> SubMesh {
    let r_in = inner_radius.min(outer_radius).max(0.0);
    let r_out = inner_radius.max(outer_radius).max(0.0);
    let hz = height.abs() * 0.5;
    let sweep = angle_rad.clamp(-TAU, TAU);
    if (r_out - r_in) <= 1e-12 || hz <= 1e-12 || sweep.abs() <= 1e-9 {
        return SubMesh::default();
    }

    let closed = (TAU - sweep.abs()).abs() < 1e-4;
    let segs = arc_segments_clamped(
        r_out,
        sweep,
        cfg.tolerance,
        cfg.min_segments.min(4),
        cfg.max_segments,
    );
    let flip = sweep < 0.0;

    let mut positions = Vec::with_capacity(segs * 16 + 8);
    let mut normals = Vec::with_capacity(segs * 16 + 8);
    let mut indices = Vec::with_capacity(segs * 24 + 12);

    let ring_corners = |u: f64| -> [DVec3; 4] {
        let (su, cu) = u.sin_cos();
        [
            DVec3::new(r_in * cu, r_in * su, -hz),
            DVec3::new(r_out * cu, r_out * su, -hz),
            DVec3::new(r_out * cu, r_out * su, hz),
            DVec3::new(r_in * cu, r_in * su, hz),
        ]
    };

    for i in 0..segs {
        let u0 = (i as f64 / segs as f64) * sweep;
        let u1 = ((i + 1) as f64 / segs as f64) * sweep;
        let c0 = ring_corners(u0);
        let c1 = ring_corners(u1);

        let faces = [
            (c0[1], c1[1], c1[2], c0[2]),
            (c0[2], c1[2], c1[3], c0[3]),
            (c0[3], c1[3], c1[0], c0[0]),
            (c0[0], c1[0], c1[1], c0[1]),
        ];
        for (a, b, c, d) in faces {
            if flip {
                push_quad_flat(&mut positions, &mut normals, &mut indices, a, d, c, b);
            } else {
                push_quad_flat(&mut positions, &mut normals, &mut indices, a, b, c, d);
            }
        }
    }

    if !closed {
        let c_start = ring_corners(0.0);
        let c_end = ring_corners(sweep);
        if flip {
            push_quad_flat(&mut positions, &mut normals, &mut indices, c_start[0], c_start[1], c_start[2], c_start[3]);
            push_quad_flat(&mut positions, &mut normals, &mut indices, c_end[0], c_end[3], c_end[2], c_end[1]);
        } else {
            push_quad_flat(&mut positions, &mut normals, &mut indices, c_start[0], c_start[3], c_start[2], c_start[1]);
            push_quad_flat(&mut positions, &mut normals, &mut indices, c_end[0], c_end[1], c_end[2], c_end[3]);
        }
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_elliptical_dish(
    base_radius: f64,
    height: f64,
    cfg: TessellationConfig,
) -> SubMesh {
    let r = base_radius.abs();
    let h = height.abs();
    if r <= 1e-12 || h <= 1e-12 {
        return SubMesh::default();
    }

    let slices = arc_segments_clamped(r, TAU, cfg.tolerance, cfg.min_segments, cfg.max_segments);
    let stacks = arc_segments_clamped(r.max(h), FRAC_PI_2, cfg.tolerance, 4, cfg.max_segments / 2);

    let mut positions = Vec::with_capacity((stacks + 1) * slices + slices + 2);
    let mut normals = Vec::with_capacity(positions.capacity());
    let mut indices = Vec::with_capacity(stacks * slices * 6 + slices * 3);

    for s in 0..stacks {
        let phi = (s as f64 / stacks as f64) * FRAC_PI_2;
        let (sp, cp) = phi.sin_cos();
        let ring_r = r * cp;
        let z = h * sp;
        for i in 0..slices {
            let theta = (i as f64 / slices as f64) * TAU;
            let (st, ct) = theta.sin_cos();
            let pos = [ring_r * ct, ring_r * st, z];
            let n = DVec3::new((cp * ct) / r, (cp * st) / r, sp / h)
                .normalize_or_zero()
                .as_vec3()
                .to_array();
            positions.push(pos);
            normals.push(n);
        }
    }

    let apex_idx = positions.len() as u32;
    positions.push([0.0, 0.0, h]);
    normals.push([0.0, 0.0, 1.0]);

    for s in 0..(stacks - 1) {
        let r0 = (s * slices) as u32;
        let r1 = ((s + 1) * slices) as u32;
        for i in 0..slices {
            let next = (i + 1) % slices;
            let a = r0 + i as u32;
            let b = r0 + next as u32;
            let c = r1 + next as u32;
            let d = r1 + i as u32;
            indices.extend_from_slice(&[a, b, c, a, c, d]);
        }
    }

    let last_ring = ((stacks - 1) * slices) as u32;
    for i in 0..slices {
        let next = (i + 1) % slices;
        indices.extend_from_slice(&[last_ring + i as u32, last_ring + next as u32, apex_idx]);
    }

    let base_center = positions.len() as u32;
    positions.push([0.0, 0.0, 0.0]);
    normals.push([0.0, 0.0, -1.0]);
    let base_ring = positions.len() as u32;
    for i in 0..slices {
        let theta = (i as f64 / slices as f64) * TAU;
        let (st, ct) = theta.sin_cos();
        positions.push([r * ct, r * st, 0.0]);
        normals.push([0.0, 0.0, -1.0]);
    }
    for i in 0..slices {
        let next = (i + 1) % slices;
        indices.extend_from_slice(&[base_center, base_ring + next as u32, base_ring + i as u32]);
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_spherical_dish(
    base_radius: f64,
    height: f64,
    cfg: TessellationConfig,
) -> SubMesh {
    let r = base_radius.abs();
    let h = height.abs();
    if r <= 1e-12 || h <= 1e-12 {
        return SubMesh::default();
    }

    let sphere_r = (r * r + h * h) / (2.0 * h);
    let center_z = h - sphere_r;
    let max_polar = (r / sphere_r).clamp(-1.0, 1.0).asin();
    let polar_sweep = if h > sphere_r { PI - max_polar } else { max_polar };

    let slices = arc_segments_clamped(r, TAU, cfg.tolerance, cfg.min_segments, cfg.max_segments);
    let stacks = arc_segments_clamped(sphere_r, polar_sweep, cfg.tolerance, 4, cfg.max_segments / 2);

    let mut positions = Vec::with_capacity(stacks * slices + slices + 2);
    let mut normals = Vec::with_capacity(positions.capacity());
    let mut indices = Vec::with_capacity(stacks * slices * 6 + slices * 3);

    for s in 0..stacks {
        let t = s as f64 / stacks as f64;
        let polar = polar_sweep * (1.0 - t);
        let (sp, cp) = polar.sin_cos();
        let ring_r = sphere_r * sp;
        let z = center_z + sphere_r * cp;
        for i in 0..slices {
            let theta = (i as f64 / slices as f64) * TAU;
            let (st, ct) = theta.sin_cos();
            positions.push([ring_r * ct, ring_r * st, z]);
            normals.push([(sp * ct) as f32, (sp * st) as f32, cp as f32]);
        }
    }

    let apex_idx = positions.len() as u32;
    positions.push([0.0, 0.0, h]);
    normals.push([0.0, 0.0, 1.0]);

    for s in 0..(stacks - 1) {
        let r0 = (s * slices) as u32;
        let r1 = ((s + 1) * slices) as u32;
        for i in 0..slices {
            let next = (i + 1) % slices;
            let a = r0 + i as u32;
            let b = r0 + next as u32;
            let c = r1 + next as u32;
            let d = r1 + i as u32;
            indices.extend_from_slice(&[a, b, c, a, c, d]);
        }
    }

    let last_ring = ((stacks - 1) * slices) as u32;
    for i in 0..slices {
        let next = (i + 1) % slices;
        indices.extend_from_slice(&[last_ring + i as u32, last_ring + next as u32, apex_idx]);
    }

    let base_center = positions.len() as u32;
    positions.push([0.0, 0.0, 0.0]);
    normals.push([0.0, 0.0, -1.0]);
    let base_ring = positions.len() as u32;
    for i in 0..slices {
        let theta = (i as f64 / slices as f64) * TAU;
        let (st, ct) = theta.sin_cos();
        positions.push([r * ct, r * st, 0.0]);
        normals.push([0.0, 0.0, -1.0]);
    }
    for i in 0..slices {
        let next = (i + 1) % slices;
        indices.extend_from_slice(&[base_center, base_ring + next as u32, base_ring + i as u32]);
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

pub fn tessellate_sphere(radius: f64, cfg: TessellationConfig) -> SubMesh {
    let r = radius.abs();
    if r <= 1e-12 {
        return SubMesh::default();
    }

    let slices = arc_segments_clamped(r, TAU, cfg.tolerance, cfg.min_segments, cfg.max_segments);
    let stacks = (slices / 2).max(4);

    let mut positions = Vec::with_capacity((stacks - 1) * slices + 2);
    let mut normals = Vec::with_capacity(positions.capacity());
    let mut indices = Vec::with_capacity(stacks * slices * 6);

    let north_idx = 0u32;
    positions.push([0.0, 0.0, r]);
    normals.push([0.0, 0.0, 1.0]);

    for s in 1..stacks {
        let polar = (s as f64 / stacks as f64) * PI;
        let (sp, cp) = polar.sin_cos();
        for i in 0..slices {
            let theta = (i as f64 / slices as f64) * TAU;
            let (st, ct) = theta.sin_cos();
            let nx = sp * ct;
            let ny = sp * st;
            let nz = cp;
            positions.push([r * nx, r * ny, r * nz]);
            normals.push([nx as f32, ny as f32, nz as f32]);
        }
    }

    let south_idx = positions.len() as u32;
    positions.push([0.0, 0.0, -r]);
    normals.push([0.0, 0.0, -1.0]);

    for i in 0..slices {
        let next = (i + 1) % slices;
        indices.extend_from_slice(&[north_idx, 1 + i as u32, 1 + next as u32]);
    }

    for s in 0..(stacks - 2) {
        let r0 = 1 + (s * slices) as u32;
        let r1 = 1 + ((s + 1) * slices) as u32;
        for i in 0..slices {
            let next = (i + 1) % slices;
            let a = r0 + i as u32;
            let b = r1 + i as u32;
            let c = r1 + next as u32;
            let d = r0 + next as u32;
            indices.extend_from_slice(&[a, b, c, a, c, d]);
        }
    }

    let last_ring = 1 + ((stacks - 2) * slices) as u32;
    for i in 0..slices {
        let next = (i + 1) % slices;
        indices.extend_from_slice(&[south_idx, last_ring + next as u32, last_ring + i as u32]);
    }

    SubMesh {
        positions,
        normals,
        uvs: Vec::new(),
        indices,
        material: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn assert_valid_mesh(sub: &SubMesh, label: &str) {
        assert!(!sub.positions.is_empty(), "{label}: empty positions");
        assert_eq!(sub.positions.len(), sub.normals.len(), "{label}: normal count mismatch");
        assert!(!sub.indices.is_empty(), "{label}: empty indices");
        assert_eq!(sub.indices.len() % 3, 0, "{label}: indices not multiple of 3");
        let n = sub.positions.len() as u32;
        for &idx in &sub.indices {
            assert!(idx < n, "{label}: index {idx} out of bounds {n}");
        }
    }

    #[test]
    fn tessellates_all_nine_parametric_primitives_cleanly() {
        let cfg = TessellationConfig::default();
        let samples = [
            ("Box", PrimitiveKind::Box { lengths: [2.0, 1.5, 3.0] }),
            (
                "Pyramid",
                PrimitiveKind::Pyramid {
                    bottom: [2.0, 2.0],
                    top: [0.8, 0.8],
                    offset: [0.2, -0.1],
                    height: 1.5,
                },
            ),
            ("Cylinder", PrimitiveKind::Cylinder { radius: 0.5, height: 4.0 }),
            (
                "Snout",
                PrimitiveKind::Snout {
                    radius_bottom: 0.6,
                    radius_top: 0.25,
                    height: 1.2,
                    offset: [0.15, 0.0],
                    bottom_shear: [0.1, 0.0],
                    top_shear: [0.0, -0.1],
                },
            ),
            (
                "CircularTorus",
                PrimitiveKind::CircularTorus {
                    offset: 1.0,
                    radius: 0.2,
                    angle_rad: FRAC_PI_2,
                },
            ),
            (
                "RectangularTorus",
                PrimitiveKind::RectangularTorus {
                    inner_radius: 0.6,
                    outer_radius: 1.1,
                    height: 0.4,
                    angle_rad: FRAC_PI_2,
                },
            ),
            (
                "EllipticalDish",
                PrimitiveKind::EllipticalDish {
                    base_radius: 1.0,
                    height: 0.5,
                },
            ),
            (
                "SphericalDish",
                PrimitiveKind::SphericalDish {
                    base_radius: 1.0,
                    height: 0.35,
                },
            ),
            ("Sphere", PrimitiveKind::Sphere { radius: 0.75 }),
        ];

        for (name, kind) in samples {
            let sub = tessellate_primitive(&kind, cfg, Some(0));
            assert_valid_mesh(&sub, name);
        }
    }
}
