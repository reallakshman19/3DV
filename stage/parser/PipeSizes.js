/**
 * Functionality: pipe sizes of ASME B36.10M / B36.19M, and the outside diameter a pipe is drawn with.
 * Parameters: a nominal size (DN) or an outside diameter in mm, as a number or as text such as "100mm".
 * Outputs: the other one of the two in mm.
 * Fallback: null for what is no pipe size. drawnDiameter then gives the size as it is stated.
 */

// [NPS inches, DN mm, outside diameter mm]
export const PIPE_SIZES = Object.freeze([
  [0.125, 6, 10.3], [0.25, 8, 13.7], [0.375, 10, 17.1], [0.5, 15, 21.3], [0.75, 20, 26.7], [1, 25, 33.4],
  [1.25, 32, 42.2], [1.5, 40, 48.3], [2, 50, 60.3], [2.5, 65, 73.0], [3, 80, 88.9], [3.5, 90, 101.6], [4, 100, 114.3],
  [5, 125, 141.3], [6, 150, 168.3], [8, 200, 219.1], [10, 250, 273.0], [12, 300, 323.9],
  [14, 350, 355.6], [16, 400, 406.4], [18, 450, 457.0], [20, 500, 508.0], [22, 550, 559.0], [24, 600, 610.0],
  [26, 650, 660.0], [28, 700, 711.0], [30, 750, 762.0], [32, 800, 813.0], [34, 850, 864.0], [36, 900, 914.0],
  [38, 950, 965.0], [40, 1000, 1016.0], [42, 1050, 1067.0], [44, 1100, 1118.0], [46, 1150, 1168.0], [48, 1200, 1219.0],
]);
const DN_TO_OD_MM = new Map(PIPE_SIZES.map(([, dn, od]) => [dn, od]));

// 1 % covers the rounding between inches and mm.
export function dnForOutsideDiameter(od) { return PIPE_SIZES.find(([, , size]) => Math.abs(size - od) <= size / 100)?.[1] ?? null; }
export function outsideDiameterForDn(dn) { return DN_TO_OD_MM.get(dn) ?? null; }

// The stated outside diameter, else the one that belongs to the nominal size, else the size itself. Some files repeat the nominal
// size as the outside diameter, so one that is not larger than the nominal size does not count.
export function drawnDiameter(statedOd, nominalSize) {
  const od = millimetres(statedOd), size = millimetres(nominalSize);
  if (od && !(od <= size)) return od;
  return size && (outsideDiameterForDn(Math.round(size)) ?? size);
}

function millimetres(value) {
  const number = Number.parseFloat(/[\d.]+/.exec(String(value ?? ''))?.[0]);
  return number > 0 ? number : null;
}
