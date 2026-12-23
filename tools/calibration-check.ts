// Check for grid calibration (`calibrateGrid` in client/src/vtt/geometry.ts): the clicked corner lands on the new grid,
// for square and flat-top hex, with the offset in the range the grid is drawn from. Pure code only: no server.
// Usage: npx tsx tools/calibration-check.ts (exits non-zero on any failure).
import { SQRT3, calibrateGrid, hexGeom, hexPoints, nearestHexCenter } from '../client/src/vtt/geometry';
import type { Scene } from '../shared/types';

let failures = 0;
let checks = 0;
function ok(pass: boolean, label: string) {
  checks++;
  if (!pass) { failures++; console.error(`FAIL ${label}`); }
}
const near = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
const scene = (gridType: Scene['gridType'], ftPerCell = 5) => ({ gridType, ftPerCell, gridPx: 70, offsetX: 3, offsetY: 4 }) as Scene;
/** Distance from `v` to the nearest multiple of `g` past `o`. */
const offLine = (v: number, o: number, g: number) => Math.abs(v - o - Math.round((v - o) / g) * g);

const POINTS = [[0, 0], [23, 41], [1013.4, 777.7], [-55.2, -130], [140, 140]] as const;

for (const [x, y] of POINTS) {
  // 6 cells of 63.8px: the size rounds to 64 and the offset must follow the rounded size.
  const g = calibrateGrid(scene('square'), { x, y }, 6 * 63.8, 30);
  ok(g.gridPx === 64, `square ${x},${y}: size ${g.gridPx}`);
  ok(near(offLine(x, g.offsetX, 64), 0) && near(offLine(y, g.offsetY, 64), 0), `square ${x},${y}: a line crossing on the point`);
  ok(g.offsetX >= 0 && g.offsetX < 64 && g.offsetY >= 0 && g.offsetY < 64, `square ${x},${y}: offset in range`);

  // Hexes 80px corner to corner: straight down, 6 cells are 6 row heights.
  const h = calibrateGrid(scene('hex'), { x, y }, 6 * (SQRT3 / 2) * 80, 30);
  ok(h.gridPx === 80, `hex ${x},${y}: size ${h.gridPx}`);
  const s = { ...scene('hex'), ...h };
  const { R, colW, rowH } = hexGeom(s);
  const c = nearestHexCenter(x + R, y, s);
  const pts = hexPoints(c.x, c.y, R);
  ok(near(pts[6], x) && near(pts[7], y), `hex ${x},${y}: the left corner of a hex on the point`);
  ok(h.offsetX >= 0 && h.offsetX < colW && h.offsetY >= 0 && h.offsetY < rowH, `hex ${x},${y}: offset in range`);
}

// Size limits: the offset follows the clamped size, not the measured one.
for (const type of ['square', 'hex'] as const) {
  const small = calibrateGrid(scene(type), { x: 500, y: 500 }, 5, 30), large = calibrateGrid(scene(type), { x: 500, y: 500 }, 5000, 5);
  ok(small.gridPx === 20 && large.gridPx === 200, `${type}: size kept within 20-200`);
  ok(small.offsetX < 20 && large.offsetX < 200, `${type}: offset within the clamped cell`);
}
ok(near(offLine(500, calibrateGrid(scene('square'), { x: 500, y: 500 }, 5, 30).offsetX, 20), 0), 'clamped square: still on the point');
ok(calibrateGrid(scene('square', 10), { x: 0, y: 0 }, 300, 30).gridPx === 100, 'feet per cell is honoured');

// Not a check: how far lines run off a printed grid whose cell is not a whole number of pixels.
for (const [cells, px] of [[30, 70.5], [40, 70.5], [60, 100.5]]) {
  const g = calibrateGrid(scene('square'), { x: 0, y: 0 }, 6 * px, 30).gridPx;
  console.log(`rounding drift: ${cells} cells of ${px}px -> ${Math.abs(g - px) * cells}px at the far edge`);
}

console.log(`${checks} checks, ${failures} failed`);
if (failures) process.exit(1);
