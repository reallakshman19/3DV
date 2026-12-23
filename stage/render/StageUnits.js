/**
 * Functionality: converts and formats lengths in a StageModel's own units.
 * Parameters: a numeric length and a unit name such as 'mm' or 'm'.
 * Outputs: metres-per-unit factors and display text for measurements.
 * Fallback: unknown units are shown as given, without a metric conversion.
 */

const METRES_PER_UNIT = Object.freeze({ mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048 });

export function metresPerUnit(units) {
  return METRES_PER_UNIT[String(units || '').trim().toLowerCase()] || null;
}

export function formatStageDistance(distance, units) {
  const label = String(units || '').trim() || 'units';
  const factor = metresPerUnit(units);
  const value = `${distance.toFixed(factor === 1 ? 3 : 2)} ${label}`;
  if (!factor) return value;
  return factor === 1 ? `${value} (${(distance * 1000).toFixed(0)} mm)` : `${value} (${(distance * factor).toFixed(3)} m)`;
}
