/**
 * Functionality: how far apart two straight pipes are.
 * Parameters: two centre lines as { from, to, radius }, with [x, y, z] for the points; at: where on the first one to show it, if they run
 * side by side.
 * Outputs: { distance, clear, isParallel, points }. Side by side it is the spacing of the two lines, otherwise the shortest way between
 * the two parts. clear is what is left between the walls, null where the way starts at the open end of a part or the radius varies.
 * Fallback: null for a line without a length.
 */

const PARALLEL = Math.sin((0.5 * Math.PI) / 180);
const minus = (a, b) => a.map((value, i) => value - b[i]), dot = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0), along = (a, d, t) => a.map((value, i) => value + d[i] * t), length = (a) => Math.hypot(...a), clamp = (t) => Math.min(1, Math.max(0, t));

export function betweenLines(first, second, at = first.from) {
  const u = minus(first.to, first.from), v = minus(second.to, second.from), a = dot(u, u), c = dot(v, v), b = dot(u, v);
  if (!a || !c) return null;
  const walls = first.radius > 0 && second.radius > 0 ? first.radius + second.radius : null, result = (points, isParallel, isBetweenWalls) => {
    const distance = length(minus(points[1], points[0]));
    return { distance, clear: walls !== null && isBetweenWalls ? Math.max(0, distance - walls) : null, isParallel, points };
  };
  const sine = Math.sqrt(Math.max(0, 1 - (b * b) / (a * c)));
  if (sine < PARALLEL) return result([at, along(second.from, v, dot(minus(at, second.from), v) / c)], true, true);
  const w = minus(first.from, second.from), d = dot(u, w), e = dot(v, w), whole = a * c - b * b;
  let s = clamp((b * e - c * d) / whole), t = (b * s + e) / c;
  if (t < 0 || t > 1) { t = clamp(t); s = clamp((b * t - d) / a); }
  return result([along(first.from, u, s), along(second.from, v, t)], false, s > 0 && s < 1 && t > 0 && t < 1);
}
