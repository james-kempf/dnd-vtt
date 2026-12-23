// Pure grid maths for the battlemap: square and flat-top hex grids, snapping, and the
// 5e distance rules (5-10-5 diagonals on squares, hex steps on hex grids).
import type { Scene } from '../../../shared/types';

export const SQRT3 = Math.sqrt(3);

/** Top-left of a token of `size` cells, snapped to the grid nearest (x, y). */
export function snapTopLeft(scene: Scene, x: number, y: number, size: number): { x: number; y: number } {
  const g = scene.gridPx;
  if (scene.gridType === 'hex') {
    // Snap the token's centre to a hex centre, then convert back to top-left.
    const half = (size * g) / 2;
    const c = nearestHexCenter(x + half, y + half, scene);
    return { x: Math.round(c.x - half), y: Math.round(c.y - half) };
  }
  return {
    x: Math.round(scene.offsetX + Math.round((x - scene.offsetX) / g) * g),
    y: Math.round(scene.offsetY + Math.round((y - scene.offsetY) / g) * g),
  };
}

/** Where tokens dragged together by (dx, dy) land; the first is the one held. All move by the same step, so they keep
 *  their arrangement (hex centres are a lattice, so the step between two of them fits every other). The step snaps the
 *  held token, or another one when the held one is off the grid, so tokens on the grid stay on it. */
export function snapGroup(scene: Scene, tokens: { x: number; y: number; size: number }[], dx: number, dy: number): { x: number; y: number }[] {
  // Positions are whole pixels, hex centres are not: this close to the grid is on it.
  const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2;
  const ref = tokens.find(t => near(snapTopLeft(scene, t.x, t.y, t.size), t)) ?? tokens[0];
  const to = snapTopLeft(scene, ref.x + dx, ref.y + dy, ref.size);
  return tokens.map(t => {
    const p = { x: t.x + to.x - ref.x, y: t.y + to.y - ref.y };
    const q = snapTopLeft(scene, p.x, p.y, t.size);
    return near(p, q) ? q : p; // takes out the rounding, which would add up over many moves
  });
}

/** Flat-top hexes: circumradius R = gridPx / 2; odd columns sit half a row lower. */
export function hexGeom(scene: Scene) {
  const R = scene.gridPx / 2;
  return { R, colW: 1.5 * R, rowH: SQRT3 * R };
}

export function nearestHexCenter(px: number, py: number, scene: Scene): { x: number; y: number } {
  const { colW, rowH } = hexGeom(scene);
  const col0 = Math.round((px - scene.offsetX) / colW);
  let best = { x: scene.offsetX, y: scene.offsetY };
  let bestD = Infinity;
  for (let c = col0 - 1; c <= col0 + 1; c++) {
    const yShift = isOdd(c) ? rowH / 2 : 0;
    const row0 = Math.round((py - scene.offsetY - yShift) / rowH);
    for (let r = row0 - 1; r <= row0 + 1; r++) {
      const cx = scene.offsetX + c * colW;
      const cy = scene.offsetY + yShift + r * rowH;
      const d = (cx - px) ** 2 + (cy - py) ** 2;
      if (d < bestD) { bestD = d; best = { x: cx, y: cy }; }
    }
  }
  return best;
}

export const isOdd = (n: number) => ((n % 2) + 2) % 2 === 1;

/** Grid size and offset from a line of `px` map pixels that spans `feet`, starting on a grid corner: a line crossing on
 *  squares, the left corner of a hex on flat-top hexes (a hex has corners of two kinds, so the rule names one). A cell
 *  is measured centre to centre, as movement counts it. The offset follows the rounded, clamped size. */
export function calibrateGrid(scene: Pick<Scene, 'gridType' | 'ftPerCell'>, corner: { x: number; y: number }, px: number, feet: number): Pick<Scene, 'gridPx' | 'offsetX' | 'offsetY'> {
  const pitch = (px * scene.ftPerCell) / feet;
  const hex = scene.gridType === 'hex';
  const gridPx = Math.max(20, Math.min(200, Math.round(hex ? pitch / (SQRT3 / 2) : pitch)));
  if (!hex) return { gridPx, offsetX: wrap(corner.x, gridPx), offsetY: wrap(corner.y, gridPx) };
  // The offset is a hex centre. One column over is half a row down, so moving it by whole columns keeps the same grid.
  const R = gridPx / 2, colW = 1.5 * R, rowH = SQRT3 * R;
  const x = corner.x + R;
  return { gridPx, offsetX: wrap(x, colW), offsetY: wrap(corner.y - Math.floor(x / colW) * (rowH / 2), rowH) };
}

/** `v` moved into [0, period). */
const wrap = (v: number, period: number) => { const o = ((v % period) + period) % period; return o < period ? o : 0; };

/** Hex cell coordinates (odd-q offset) for a point. */
export function hexCell(px: number, py: number, scene: Scene): { col: number; row: number } {
  const { colW, rowH } = hexGeom(scene);
  const col = Math.round((px - scene.offsetX) / colW);
  const yShift = isOdd(col) ? rowH / 2 : 0;
  const row = Math.round((py - scene.offsetY - yShift) / rowH);
  return { col, row };
}

function hexDistance(a: { col: number; row: number }, b: { col: number; row: number }): number {
  // Convert odd-q offset to cube coordinates.
  const ax = a.col, az = a.row - (a.col - (a.col & 1)) / 2, ay = -ax - az;
  const bx = b.col, bz = b.row - (b.col - (b.col & 1)) / 2, by = -bx - bz;
  return Math.max(Math.abs(ax - bx), Math.abs(az - bz), Math.abs(ay - by));
}

/** Distance in feet between two map points (centres of tokens or pointer positions). */
export function distanceFeet(scene: Scene, x1: number, y1: number, x2: number, y2: number): { feet: number; cells: number } {
  const g = scene.gridPx;
  if (scene.gridType === 'hex') {
    const a = hexCell(x1, y1, scene), b = hexCell(x2, y2, scene);
    const cells = hexDistance(a, b);
    return { cells, feet: cells * scene.ftPerCell };
  }
  const dx = Math.round(Math.abs(x2 - x1) / g);
  const dy = Math.round(Math.abs(y2 - y1) / g);
  const diag = Math.min(dx, dy);
  const straight = Math.max(dx, dy) - diag;
  // 5-10-5: the first diagonal costs 1 cell, the second 2, the third 1 ... so n diagonals cost n + floor(n/2).
  const cells = straight + diag + Math.floor(diag / 2);
  return { cells, feet: cells * scene.ftPerCell };
}

/** Pixel size (per side) of a template size expressed in feet. */
export function feetToPx(scene: Scene, feet: number): number {
  return (feet / scene.ftPerCell) * scene.gridPx;
}

/** Feet covered by a drag length (pixels), rounded to whole cells. */
export function pxToFeet(scene: Scene, px: number): number {
  const cells = Math.max(1, Math.round(px / scene.gridPx));
  return cells * scene.ftPerCell;
}

/** Points of a flat-top hex centred at (cx, cy). */
export function hexPoints(cx: number, cy: number, R: number): number[] {
  const pts: number[] = [];
  for (let k = 0; k < 6; k++) {
    const a = (Math.PI / 3) * k;
    pts.push(cx + R * Math.cos(a), cy + R * Math.sin(a));
  }
  return pts;
}
