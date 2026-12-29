//! Shared geometry math kernels reused across GLB, RVM, and FBX frontends.

pub mod primitives;

use glam::{DVec2, DVec3, Vec3};

pub fn compute_smooth_normals(positions: &[[f64; 3]], indices: &[u32]) -> Vec<[f32; 3]> {
    let mut accum = vec![Vec3::ZERO; positions.len()];

    for tri in indices.chunks_exact(3) {
        let (i0, i1, i2) = (tri[0] as usize, tri[1] as usize, tri[2] as usize);
        if i0 >= positions.len() || i1 >= positions.len() || i2 >= positions.len() {
            continue;
        }
        let p0 = DVec3::from_array(positions[i0]);
        let p1 = DVec3::from_array(positions[i1]);
        let p2 = DVec3::from_array(positions[i2]);
        let face_n = (p1 - p0).cross(p2 - p0).as_vec3();
        accum[i0] += face_n;
        accum[i1] += face_n;
        accum[i2] += face_n;
    }

    accum
        .into_iter()
        .map(|n| {
            let unit = n.normalize_or_zero();
            if unit.length_squared() < 1e-8 {
                [0.0, 1.0, 0.0]
            } else {
                unit.to_array()
            }
        })
        .collect()
}

pub fn strip_to_triangles(strip: &[u32]) -> Vec<u32> {
    if strip.len() < 3 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity((strip.len() - 2) * 3);
    for i in 0..(strip.len() - 2) {
        let (a, b, c) = if i % 2 == 0 {
            (strip[i], strip[i + 1], strip[i + 2])
        } else {
            (strip[i + 1], strip[i], strip[i + 2])
        };
        if a != b && b != c && a != c {
            out.extend_from_slice(&[a, b, c]);
        }
    }
    out
}

pub fn fan_to_triangles(fan: &[u32]) -> Vec<u32> {
    if fan.len() < 3 {
        return Vec::new();
    }
    let mut out = Vec::with_capacity((fan.len() - 2) * 3);
    let anchor = fan[0];
    for i in 1..(fan.len() - 1) {
        out.extend_from_slice(&[anchor, fan[i], fan[i + 1]]);
    }
    out
}

pub fn triangulate_polygon_3d(poly: &[[f64; 3]]) -> Vec<u32> {
    let n = poly.len();
    if n < 3 {
        return Vec::new();
    }
    if n == 3 {
        return vec![0, 1, 2];
    }

    let mut normal = DVec3::ZERO;
    for i in 0..n {
        let curr = DVec3::from_array(poly[i]);
        let next = DVec3::from_array(poly[(i + 1) % n]);
        normal.x += (curr.y - next.y) * (curr.z + next.z);
        normal.y += (curr.z - next.z) * (curr.x + next.x);
        normal.z += (curr.x - next.x) * (curr.y + next.y);
    }
    if normal.length_squared() < 1e-18 {
        return fan_to_triangles(&(0..n as u32).collect::<Vec<_>>());
    }
    let n_unit = normal.normalize();

    let ref_axis = if n_unit.x.abs() < 0.9 {
        DVec3::X
    } else {
        DVec3::Y
    };
    let u = n_unit.cross(ref_axis).normalize();
    let v = n_unit.cross(u);
    let origin = DVec3::from_array(poly[0]);

    let pts2d: Vec<DVec2> = poly
        .iter()
        .map(|p| {
            let d = DVec3::from_array(*p) - origin;
            DVec2::new(d.dot(u), d.dot(v))
        })
        .collect();

    let signed_area2: f64 = (0..n)
        .map(|i| {
            let a = pts2d[i];
            let b = pts2d[(i + 1) % n];
            a.x * b.y - b.x * a.y
        })
        .sum();
    let winding = if signed_area2 >= 0.0 { 1.0 } else { -1.0 };

    let mut remaining: Vec<usize> = (0..n).collect();
    let mut tris = Vec::with_capacity((n - 2) * 3);
    let mut guard = n * n;

    while remaining.len() > 3 && guard > 0 {
        guard -= 1;
        let len = remaining.len();
        let mut clipped = false;

        for i in 0..len {
            let prev = remaining[(i + len - 1) % len];
            let curr = remaining[i];
            let next = remaining[(i + 1) % len];

            let a = pts2d[prev];
            let b = pts2d[curr];
            let c = pts2d[next];

            if cross_2d(b - a, c - a) * winding <= 1e-12 {
                continue;
            }

            let mut contains_other = false;
            for &other in &remaining {
                if other == prev || other == curr || other == next {
                    continue;
                }
                if point_in_triangle_2d(pts2d[other], a, b, c, winding) {
                    contains_other = true;
                    break;
                }
            }

            if !contains_other {
                tris.extend_from_slice(&[prev as u32, curr as u32, next as u32]);
                remaining.remove(i);
                clipped = true;
                break;
            }
        }

        if !clipped {
            for i in 1..(remaining.len() - 1) {
                tris.extend_from_slice(&[
                    remaining[0] as u32,
                    remaining[i] as u32,
                    remaining[i + 1] as u32,
                ]);
            }
            return tris;
        }
    }

    if remaining.len() == 3 {
        tris.extend_from_slice(&[
            remaining[0] as u32,
            remaining[1] as u32,
            remaining[2] as u32,
        ]);
    }

    tris
}

#[inline]
fn cross_2d(a: DVec2, b: DVec2) -> f64 {
    a.x * b.y - a.y * b.x
}

#[inline]
fn point_in_triangle_2d(p: DVec2, a: DVec2, b: DVec2, c: DVec2, winding: f64) -> bool {
    let c1 = cross_2d(b - a, p - a) * winding;
    let c2 = cross_2d(c - b, p - b) * winding;
    let c3 = cross_2d(a - c, p - c) * winding;
    c1 >= -1e-12 && c2 >= -1e-12 && c3 >= -1e-12
}

/// Triangulates a 3D planar polygon with zero or more hole contours.
/// Returns triangle indices into the concatenated slice `contours[0] ++ contours[1] ++ ...`.
pub fn triangulate_polygon_with_holes_3d(contours: &[&[[f64; 3]]]) -> Vec<u32> {
    if contours.is_empty() {
        return Vec::new();
    }
    if contours.len() == 1 {
        return triangulate_polygon_3d(contours[0]);
    }

    // Compute Newell vector for each contour; the contour with the largest area is the outer loop.
    let area_vecs: Vec<DVec3> = contours
        .iter()
        .map(|c| {
            let mut sum = DVec3::ZERO;
            for i in 0..c.len() {
                let curr = DVec3::from_array(c[i]);
                let next = DVec3::from_array(c[(i + 1) % c.len()]);
                sum.x += (curr.y - next.y) * (curr.z + next.z);
                sum.y += (curr.z - next.z) * (curr.x + next.x);
                sum.z += (curr.x - next.x) * (curr.y + next.y);
            }
            sum
        })
        .collect();

    let (outer_idx, outer_vec) = area_vecs
        .iter()
        .enumerate()
        .max_by(|(_, a), (_, b)| a.length_squared().total_cmp(&b.length_squared()))
        .unwrap();

    if outer_vec.length_squared() < 1e-18 || contours[outer_idx].len() < 3 {
        return Vec::new();
    }

    let n_unit = outer_vec.normalize();
    let ref_axis = if n_unit.x.abs() < 0.9 { DVec3::X } else { DVec3::Y };
    let u = n_unit.cross(ref_axis).normalize();
    let v = n_unit.cross(u);
    let origin = DVec3::from_array(contours[outer_idx][0]);

    let mut offsets = Vec::with_capacity(contours.len());
    let mut acc = 0usize;
    for c in contours {
        offsets.push(acc);
        acc += c.len();
    }

    let to_2d = |p: [f64; 3]| -> DVec2 {
        let d = DVec3::from_array(p) - origin;
        DVec2::new(d.dot(u), d.dot(v))
    };

    let signed_area = |pts: &[DVec2]| -> f64 {
        (0..pts.len())
            .map(|i| {
                let a = pts[i];
                let b = pts[(i + 1) % pts.len()];
                a.x * b.y - b.x * a.y
            })
            .sum()
    };

    let mut outer_pts: Vec<(usize, DVec2)> = contours[outer_idx]
        .iter()
        .enumerate()
        .map(|(i, &p)| (offsets[outer_idx] + i, to_2d(p)))
        .collect();
    let outer_2d: Vec<DVec2> = outer_pts.iter().map(|(_, p)| *p).collect();
    if signed_area(&outer_2d) < 0.0 {
        outer_pts.reverse();
    }

    // Collect holes ordered by descending max-X for bridge insertion
    let mut holes: Vec<Vec<(usize, DVec2)>> = Vec::new();
    for (ci, &c) in contours.iter().enumerate() {
        if ci == outer_idx || c.len() < 3 {
            continue;
        }
        let mut h_pts: Vec<(usize, DVec2)> = c
            .iter()
            .enumerate()
            .map(|(i, &p)| (offsets[ci] + i, to_2d(p)))
            .collect();
        let h_2d: Vec<DVec2> = h_pts.iter().map(|(_, p)| *p).collect();
        // Holes must have opposite (CW) winding relative to CCW outer loop
        if signed_area(&h_2d) > 0.0 {
            h_pts.reverse();
        }
        holes.push(h_pts);
    }

    holes.sort_by(|a, b| {
        let max_x = |h: &Vec<(usize, DVec2)>| {
            h.iter().map(|(_, p)| p.x).fold(f64::NEG_INFINITY, f64::max)
        };
        max_x(b).total_cmp(&max_x(a))
    });

    for hole in holes {
        let Some((h_best_pos, (_, m_pt))) = hole
            .iter()
            .enumerate()
            .max_by(|(_, (_, a)), (_, (_, b))| a.x.total_cmp(&b.x))
        else {
            continue;
        };
        let m_pt = *m_pt;

        // Cast ray +X from m_pt against outer_pts edges to find visible vertex
        let mut best_x = f64::INFINITY;
        let mut edge_end_idx = 0usize;
        let len = outer_pts.len();
        for i in 0..len {
            let p1 = outer_pts[i].1;
            let p2 = outer_pts[(i + 1) % len].1;
            if (p1.y <= m_pt.y && p2.y > m_pt.y) || (p2.y <= m_pt.y && p1.y > m_pt.y) {
                let t = (m_pt.y - p1.y) / (p2.y - p1.y);
                let ix = p1.x + t * (p2.x - p1.x);
                if ix >= m_pt.x - 1e-9 && ix < best_x {
                    best_x = ix;
                    edge_end_idx = if p1.x >= p2.x { i } else { (i + 1) % len };
                }
            }
        }
        if !best_x.is_finite() {
            // Fallback to nearest outer vertex if degenerate
            edge_end_idx = outer_pts
                .iter()
                .enumerate()
                .min_by(|(_, (_, a)), (_, (_, b))| {
                    a.distance_squared(m_pt).total_cmp(&b.distance_squared(m_pt))
                })
                .map(|(i, _)| i)
                .unwrap_or(0);
        } else {
            // Pick closest vertex inside triangle (m_pt, (best_x, m_pt.y), P) if reflex vertices exist
            let p_pt = outer_pts[edge_end_idx].1;
            let i_pt = DVec2::new(best_x, m_pt.y);
            let mut best_ang = f64::INFINITY;
            let mut chosen = edge_end_idx;
            for (vi, (_, q)) in outer_pts.iter().enumerate() {
                if *q == p_pt {
                    continue;
                }
                if point_in_triangle_2d(*q, m_pt, i_pt, p_pt, 1.0)
                    || point_in_triangle_2d(*q, m_pt, p_pt, i_pt, 1.0)
                {
                    let d = *q - m_pt;
                    let ang = d.y.abs().atan2(d.x.max(1e-12));
                    if ang < best_ang {
                        best_ang = ang;
                        chosen = vi;
                    }
                }
            }
            edge_end_idx = chosen;
        }

        let mut merged = Vec::with_capacity(outer_pts.len() + hole.len() + 2);
        merged.extend_from_slice(&outer_pts[..=edge_end_idx]);
        for k in 0..=hole.len() {
            merged.push(hole[(h_best_pos + k) % hole.len()]);
        }
        merged.push(outer_pts[edge_end_idx]);
        merged.extend_from_slice(&outer_pts[edge_end_idx + 1..]);
        outer_pts = merged;
    }

    // Ear-clip the bridged 2D polygon directly in outer_pts order
    let mut rem: Vec<usize> = (0..outer_pts.len()).collect();
    let mut tris = Vec::with_capacity(rem.len().saturating_sub(2) * 3);
    let mut guard = rem.len() * rem.len();
    while rem.len() > 3 && guard > 0 {
        guard -= 1;
        let len = rem.len();
        let mut clipped = false;
        for i in 0..len {
            let prev = rem[(i + len - 1) % len];
            let curr = rem[i];
            let next = rem[(i + 1) % len];
            let a = outer_pts[prev].1;
            let b = outer_pts[curr].1;
            let c = outer_pts[next].1;
            if cross_2d(b - a, c - a) <= 1e-12 {
                continue;
            }
            let mut inside = false;
            for &other in &rem {
                if other == prev || other == curr || other == next {
                    continue;
                }
                let p = outer_pts[other].1;
                if (p - a).length_squared() < 1e-16
                    || (p - b).length_squared() < 1e-16
                    || (p - c).length_squared() < 1e-16
                {
                    continue;
                }
                if point_in_triangle_2d(p, a, b, c, 1.0) {
                    inside = true;
                    break;
                }
            }
            if !inside {
                tris.extend_from_slice(&[
                    outer_pts[prev].0 as u32,
                    outer_pts[curr].0 as u32,
                    outer_pts[next].0 as u32,
                ]);
                rem.remove(i);
                clipped = true;
                break;
            }
        }
        if !clipped {
            break;
        }
    }
    if rem.len() == 3 {
        tris.extend_from_slice(&[
            outer_pts[rem[0]].0 as u32,
            outer_pts[rem[1]].0 as u32,
            outer_pts[rem[2]].0 as u32,
        ]);
    }
    tris
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ear_clips_concave_l_shape() {
        let poly = [
            [0.0, 0.0, 0.0],
            [2.0, 0.0, 0.0],
            [2.0, 0.0, 1.0],
            [1.0, 0.0, 1.0],
            [1.0, 0.0, 2.0],
            [0.0, 0.0, 2.0],
        ];
        let tris = triangulate_polygon_3d(&poly);
        assert_eq!(tris.len(), 4 * 3);
    }

    #[test]
    fn ear_clips_polygon_with_hole() {
        let outer = [
            [-2.0, -2.0, 0.0],
            [2.0, -2.0, 0.0],
            [2.0, 2.0, 0.0],
            [-2.0, 2.0, 0.0],
        ];
        let inner = [
            [-1.0, -1.0, 0.0],
            [-1.0, 1.0, 0.0],
            [1.0, 1.0, 0.0],
            [1.0, -1.0, 0.0],
        ];
        let tris = triangulate_polygon_with_holes_3d(&[&outer, &inner]);
        assert_eq!(tris.len(), 8 * 3);
    }

    #[test]
    fn computes_upward_normal_for_xz_triangle() {
        let pos = [[0.0, 0.0, 0.0], [0.0, 0.0, 1.0], [1.0, 0.0, 0.0]];
        let normals = compute_smooth_normals(&pos, &[0, 1, 2]);
        assert!((normals[0][1] - 1.0).abs() < 1e-5);
    }
}
