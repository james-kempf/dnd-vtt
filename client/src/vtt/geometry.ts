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
