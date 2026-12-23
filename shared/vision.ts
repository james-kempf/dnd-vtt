// Line of sight for dynamic fog: visibility polygons cast against the GM's walls, sight range from the scene's
// lighting and a character's darkvision, and which tokens a player's characters can see. Pure: the server uses it to
// filter what each player receives. Also the mask of explored areas (stored per scene by server/game.ts).
import type { CharacterData, Explored, FogOp, RefData, Scene, Token, Wall } from './types';

type P = { x: number; y: number };
type Seg = [number, number, number, number];

/** Rays added around the sight circle when range is limited, so the polygon's edge follows the circle. */
const CIRCLE_RAYS = 72;
/** Angular nudge either side of a wall end, so rays slip past corners and reach the walls behind them. */
const EPS = 1e-4;

/** Distance along the ray (origin o, unit direction d) to segment s, or Infinity when it misses. */
function rayHit(o: P, dx: number, dy: number, s: Seg): number {
  const ex = s[2] - s[0], ey = s[3] - s[1];
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-12) return Infinity; // parallel
  const px = s[0] - o.x, py = s[1] - o.y;
  const t = (px * ey - py * ex) / den;
  const u = (px * dy - py * dx) / den;
  return t >= 0 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
}

/**
 * The area visible from `o`: flat [x0, y0, x1, y1, ...] points, angle-sorted. Walls block sight; the box
 * (0,0)-(w,h) bounds it (grown to contain `o`). `radius` limits range (Infinity: walls and box only).
 */
export function visibilityPolygon(o: P, walls: Seg[], w: number, h: number, radius = Infinity): number[] {
  if (radius <= 0) return [];
  const x0 = Math.min(0, o.x - 1), y0 = Math.min(0, o.y - 1), x1 = Math.max(w, o.x + 1), y1 = Math.max(h, o.y + 1);
  // Walls are clipped to the box, so a wall crossing its edge still yields a corner where they meet.
  const inside = walls.flatMap(s => { const c = clip(s, x0, y0, x1, y1); return c ? [c] : []; });
  const segs: Seg[] = [...inside, [x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]];
  const angles: number[] = [];
  for (const s of segs) {
    for (const [ex, ey] of [[s[0], s[1]], [s[2], s[3]]]) {
      // A wall end out of range cannot shape the polygon: the circle rays cover that direction.
      if (Number.isFinite(radius) && Math.hypot(ex - o.x, ey - o.y) > radius + 1) continue;
      const a = Math.atan2(ey - o.y, ex - o.x);
      angles.push(a - EPS, a, a + EPS);
    }
  }
  if (Number.isFinite(radius)) for (let i = 0; i < CIRCLE_RAYS; i++) angles.push(-Math.PI + (2 * Math.PI * i) / CIRCLE_RAYS);
  angles.sort((a, b) => a - b);
  const out: number[] = [];
  for (const a of angles) {
    const dx = Math.cos(a), dy = Math.sin(a);
    let t = radius;
    for (const s of segs) t = Math.min(t, rayHit(o, dx, dy, s));
    out.push(o.x + dx * t, o.y + dy * t);
  }
  return simplify(out);
}

/** Within this many pixels of the line through its neighbours, a vertex adds nothing to the shape and is dropped. */
const FLAT = 0.5;

/**
 * Rounds a flat-point polygon to whole pixels and drops repeated vertices and vertices on a straight run between their
 * neighbours (the rays either side of a wall end that hit the same wall). A vertex where the outline turns back on
 * itself stays. Fewer than three vertices left: [].
 */
export function simplify(pts: number[]): number[] {
  const r: number[] = [];
  const flat = (i: number, j: number, k: number) => straight(r[i], r[i + 1], r[j], r[j + 1], r[k], r[k + 1]);
  for (let i = 0; i < pts.length; i += 2) {
    const x = Math.round(pts[i]), y = Math.round(pts[i + 1]);
    if (r.length >= 2 && r[r.length - 2] === x && r[r.length - 1] === y) continue;
    r.push(x, y);
    // Dropping a vertex can make the one before it flat in turn.
    while (r.length >= 6 && flat(r.length - 6, r.length - 4, r.length - 2)) r.splice(r.length - 4, 2);
  }
  // The joint where the outline closes, last vertex to first.
  while (r.length >= 6) {
    const n = r.length;
    if (r[n - 2] === r[0] && r[n - 1] === r[1]) r.length -= 2;
    else if (flat(n - 4, n - 2, 0)) r.length -= 2;
    else if (flat(n - 2, 0, 2)) r.splice(0, 2);
    else break;
  }
  return r.length >= 6 ? r : [];
}

/** Whether b lies on the way from a to c: within FLAT of the line a-c and not turning back. */
function straight(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const lx = cx - ax, ly = cy - ay, len = Math.hypot(lx, ly);
  if (len === 0) return false;
  return Math.abs(lx * (by - ay) - ly * (bx - ax)) / len <= FLAT && (bx - ax) * (cx - bx) + (by - ay) * (cy - by) > 0;
}

/** Twice the signed area of a flat-point polygon (its sign is its winding). */
function area2(pts: number[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) a += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
  return a;
}

const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) => (bx - ax) * (cy - by) - (by - ay) * (cx - bx);

/**
 * Splits a polygon that is star-shaped around `c` (a visibilityPolygon from c) into convex pieces: fans from c over
 * runs of its outline, each grown while it stays convex.
 */
export function convexPieces(c: P, pts: number[]): number[][] {
  const n = pts.length / 2;
  if (n < 3) return [];
  const s = Math.sign(area2(pts));
  const turn = (a: P, b: P, d: P) => s * cross(a.x, a.y, b.x, b.y, d.x, d.y) >= -1e-9;
  const v = (i: number): P => ({ x: pts[(i % n) * 2], y: pts[(i % n) * 2 + 1] });
  const out: number[][] = [];
  let start = 0;
  let piece = [v(0)];
  for (let i = 1; i <= n; i++) {
    const next = v(i);
    const last = piece[piece.length - 1];
    const ok = piece.length < 2 || (turn(c, piece[0], piece[1]) && turn(piece[piece.length - 2], last, next) && turn(last, next, c) && turn(next, c, piece[0]));
    if (!ok) {
      out.push([c.x, c.y, ...piece.flatMap(q => [q.x, q.y])]);
      start = i - 1;
      piece = [v(start)];
    }
    piece.push(next);
  }
  if (piece.length >= 2) out.push([c.x, c.y, ...piece.flatMap(q => [q.x, q.y])]);
  return out;
}

/** The part of a polygon inside a convex one (Sutherland-Hodgman). A concave subject may come back with zero-width
 *  bridges along the clip edges between its parts; they cover nothing. */
export function clipConvex(subject: number[], clip: number[]): number[] {
  const s = Math.sign(area2(clip));
  if (!s) return [];
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i += 2) {
    const ax = clip[i], ay = clip[i + 1], bx = clip[(i + 2) % clip.length], by = clip[(i + 3) % clip.length];
    if (ax === bx && ay === by) continue;
    const side = (x: number, y: number) => s * ((bx - ax) * (y - ay) - (by - ay) * (x - ax));
    const src = out;
    out = [];
    for (let j = 0; j < src.length; j += 2) {
      const px = src[j], py = src[j + 1], qx = src[(j + 2) % src.length], qy = src[(j + 3) % src.length];
      const sp = side(px, py), sq = side(qx, qy);
      if (sp >= 0) out.push(px, py);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); out.push(px + (qx - px) * t, py + (qy - py) * t); }
    }
  }
  return out;
}

/** The part of a segment inside the box (Liang-Barsky), or null when none is. */
function clip(s: Seg, x0: number, y0: number, x1: number, y1: number): Seg | null {
  const dx = s[2] - s[0], dy = s[3] - s[1];
  let lo = 0, hi = 1;
  for (const [p, q] of [[-dx, s[0] - x0], [dx, x1 - s[0]], [-dy, s[1] - y0], [dy, y1 - s[1]]]) {
    if (p === 0) { if (q < 0) return null; continue; }
    const r = q / p;
    if (p < 0) lo = Math.max(lo, r); else hi = Math.min(hi, r);
    if (lo > hi) return null;
  }
  return [s[0] + dx * lo, s[1] + dy * lo, s[0] + dx * hi, s[1] + dy * hi];
}

/** Even-odd test of a point against a flat-point polygon. */
export function pointInPolygon(x: number, y: number, pts: number[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
    const xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Walls that block sight: every wall but an open door. */
export function blockingWalls(walls: Wall[] | undefined): Seg[] {
  return (walls ?? []).filter(w => !(w.door && w.open)).map(w => [w.x1, w.y1, w.x2, w.y2]);
}

/** A character's darkvision in feet, from its race (0 when unknown). */
export function darkvisionFeet(c: CharacterData | null | undefined, refs: RefData): number {
  if (!c) return 0;
  return refs.races.find(r => r.id === c.race)?.darkvision ?? 0;
}

/** Map pixels between neighbouring cell centres: gridPx on squares, √3·R on flat-top hexes (R = gridPx / 2). */
export function cellPitchPx(scene: Scene): number {
  return scene.gridType === 'hex' ? (Math.sqrt(3) / 2) * scene.gridPx : scene.gridPx;
}

/** A distance in feet as map pixels, measured in cells of the scene's grid. */
export const feetToPx = (scene: Scene, ft: number): number => (ft / scene.ftPerCell) * cellPitchPx(scene);

/**
 * How far a token sees on its own, in map pixels. Bright and dim light: unlimited (walls still block; in dim light 5e
 * only imposes disadvantage on Perception). Darkness: the farther of the viewer's darkvision and the light the token
 * itself carries (Token.light, feet); 0 means it sees nothing but what other tokens' light shows (playerSight).
 */
export function sightRangePx(scene: Scene, darkvisionFt: number, token: Token): number {
  if ((scene.lighting ?? 'bright') !== 'dark') return Infinity;
  const ft = Math.max(darkvisionFt, token.light ?? 0);
  return ft > 0 ? feetToPx(scene, ft) : 0;
}

const tokenCenter = (scene: Scene, t: Token): P => ({ x: t.x + (t.size * scene.gridPx) / 2, y: t.y + (t.size * scene.gridPx) / 2 });

/** The tokens a player looks through: PC tokens of their character. */
export function ownTokens(scene: Scene, characterId: number | null): Token[] {
  if (characterId === null) return [];
  return scene.tokens.filter(t => t.kind === 'pc' && t.refId === String(characterId));
}

/**
 * The areas tokens light in a dark scene: for each token carrying light, its id and the convex pieces of what its
 * light reaches past the walls. Hidden and secret-layer tokens light nothing, so their light cannot show players where
 * they are. Not dark: none (everything is lit).
 */
export function litAreas(scene: Scene, walls = blockingWalls(scene.walls)): { id: string; pieces: number[][] }[] {
  if ((scene.lighting ?? 'bright') !== 'dark') return [];
  return scene.tokens
    .filter(t => (t.light ?? 0) > 0 && !t.hidden && t.layer !== 'secret')
    .map(t => {
      const c = tokenCenter(scene, t);
      return { id: t.id, pieces: convexPieces(c, visibilityPolygon(c, walls, scene.mapWidth, scene.mapHeight, feetToPx(scene, t.light!))) };
    });
}

/**
 * A player's sight in a dynamic-fog scene, as polygons whose union is what they see. Per token they look through: its
 * visibility polygon within its own range (sightRangePx), plus, in the dark, its unlimited line of sight clipped to
 * each area another token lights. Empty polygons are dropped. `lit` is litAreas(scene), the same for every viewer: pass
 * it in when computing several players' sight of one scene.
 */
export function playerSight(scene: Scene, characterId: number | null, darkvisionFt: number, lit?: ReturnType<typeof litAreas>): number[][] {
  const walls = blockingWalls(scene.walls);
  lit ??= litAreas(scene, walls);
  const out: number[][] = [];
  for (const t of ownTokens(scene, characterId)) {
    const c = tokenCenter(scene, t);
    const own = visibilityPolygon(c, walls, scene.mapWidth, scene.mapHeight, sightRangePx(scene, darkvisionFt, t));
    if (own.length) out.push(own);
    const others = lit.filter(l => l.id !== t.id); // its own light is already in its range
    if (!others.length) continue;
    const los = visibilityPolygon(c, walls, scene.mapWidth, scene.mapHeight);
    for (const l of others) {
      for (const piece of l.pieces) {
        const p = simplify(clipConvex(los, piece));
        if (p.length) out.push(p);
      }
    }
  }
  return out;
}

/** A token's centre and four points around it: it shows when any of them does. */
function samplePoints(scene: Scene, t: Token): P[] {
  const s = t.size * scene.gridPx;
  const samples: P[] = [tokenCenter(scene, t)];
  for (const fx of [0.25, 0.75]) for (const fy of [0.25, 0.75]) samples.push({ x: t.x + s * fx, y: t.y + s * fy });
  return samples;
}

/** Whether any part of a token is in sight: its centre or a point a quarter in from each corner of its footprint. */
export function tokenInSight(scene: Scene, t: Token, sight: number[][]): boolean {
  const samples = samplePoints(scene, t);
  return sight.some(poly => samples.some(p => pointInPolygon(p.x, p.y, poly)));
}

/** Whether a point lies in a manual fog shape. */
function inFogShape(x: number, y: number, sh: FogOp['shape']): boolean {
  if (sh.type === 'poly') return pointInPolygon(x, y, sh.points);
  if (sh.type === 'circle') return Math.hypot(x - sh.x, y - sh.y) <= sh.r;
  const p = sh.points;
  if (p.length === 2) return Math.hypot(x - p[0], y - p[1]) <= sh.r;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const dx = p[i + 2] - p[i], dy = p[i + 3] - p[i + 1];
    const k = Math.max(0, Math.min(1, ((x - p[i]) * dx + (y - p[i + 1]) * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(x - p[i] - k * dx, y - p[i + 1] - k * dy) <= sh.r) return true;
  }
  return false;
}

/** Whether any part of a token (tokenInSight's samples) shows through the GM's manual fog: the newest shape over a
 *  point decides, and a map without any is covered. */
export function clearOfFog(scene: Scene, t: Token): boolean {
  if (!scene.layers.fog) return true;
  return samplePoints(scene, t).some(p => {
    for (let i = scene.fog.length - 1; i >= 0; i--) if (inFogShape(p.x, p.y, scene.fog[i].shape)) return scene.fog[i].kind === 'reveal';
    return false;
  });
}

// ----- explored areas -----
/** Cells on the longer side of an explored mask, at most: 32 KB per scene. */
const MASK_MAX = 512;

/** A grid laid over the whole map, one bit per cell, row by row (bit i & 7 of byte i >> 3). */
export interface Mask { w: number; h: number; bits: Uint8Array }

/** An empty mask for a map. */
export function emptyMask(mapWidth: number, mapHeight: number): Mask {
  const scale = Math.min(1, MASK_MAX / Math.max(mapWidth, mapHeight, 1));
  const w = Math.max(1, Math.round(mapWidth * scale) || 1), h = Math.max(1, Math.round(mapHeight * scale) || 1);
  return { w, h, bits: new Uint8Array(Math.ceil((w * h) / 8)) };
}

/** The first and last of `n` cells whose centre lies in [from, to), in cell units. */
const cellSpan = (from: number, to: number, n: number): [number, number] => [Math.max(0, Math.ceil(from - 0.5)), Math.min(n, Math.ceil(to - 0.5)) - 1];

/** Sets the cells whose centre is inside a flat-point polygon in map pixels (scanline, nonzero as canvas fills). */
export function fillPolygon(m: Mask, pts: number[], mapWidth: number, mapHeight: number): void {
  const sx = m.w / mapWidth, sy = m.h / mapHeight;
  let top = Infinity, bottom = -Infinity;
  for (let i = 1; i < pts.length; i += 2) { top = Math.min(top, pts[i] * sy); bottom = Math.max(bottom, pts[i] * sy); }
  const [r0, r1] = cellSpan(top, bottom, m.h);
  for (let row = r0; row <= r1; row++) {
    const y = row + 0.5;
    const hits: { x: number; dir: number }[] = [];
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const yi = pts[i + 1] * sy, yj = pts[j + 1] * sy;
      if ((yi > y) === (yj > y)) continue;
      hits.push({ x: (pts[i] + ((pts[j] - pts[i]) * (y - yi)) / (yj - yi)) * sx, dir: yi > y ? 1 : -1 });
    }
    hits.sort((a, b) => a.x - b.x);
    let winding = 0;
    for (let k = 0; k + 1 < hits.length; k++) {
      winding += hits[k].dir;
      if (!winding) continue;
      const [c0, c1] = cellSpan(hits[k].x, hits[k + 1].x, m.w);
      for (let i = row * m.w + c0; i <= row * m.w + c1; i++) m.bits[i >> 3] |= 1 << (i & 7);
    }
  }
}

/** Sets the cells whose centre is within `r` map pixels of the segment a-b. */
function fillCapsule(m: Mask, ax: number, ay: number, bx: number, by: number, r: number, mapWidth: number, mapHeight: number): void {
  const cw = mapWidth / m.w, ch = mapHeight / m.h;
  const [c0, c1] = cellSpan((Math.min(ax, bx) - r) / cw, (Math.max(ax, bx) + r) / cw, m.w);
  const [r0, r1] = cellSpan((Math.min(ay, by) - r) / ch, (Math.max(ay, by) + r) / ch, m.h);
  const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
  for (let row = r0; row <= r1; row++) {
    for (let col = c0; col <= c1; col++) {
      const px = (col + 0.5) * cw - ax, py = (row + 0.5) * ch - ay;
      const t = len2 ? Math.max(0, Math.min(1, (px * dx + py * dy) / len2)) : 0;
      if (Math.hypot(px - t * dx, py - t * dy) > r) continue;
      const i = row * m.w + col;
      m.bits[i >> 3] |= 1 << (i & 7);
    }
  }
}

/** Sets the cells a manual fog shape covers. */
export function fillFogShape(m: Mask, shape: FogOp['shape'], mapWidth: number, mapHeight: number): void {
  if (shape.type === 'poly') return fillPolygon(m, shape.points, mapWidth, mapHeight);
  if (shape.type === 'circle') return fillCapsule(m, shape.x, shape.y, shape.x, shape.y, shape.r, mapWidth, mapHeight);
  const p = shape.points;
  if (p.length === 2) fillCapsule(m, p[0], p[1], p[0], p[1], shape.r, mapWidth, mapHeight);
  for (let i = 0; i + 3 < p.length; i += 2) fillCapsule(m, p[i], p[i + 1], p[i + 2], p[i + 3], shape.r, mapWidth, mapHeight);
}

/** A mask as it travels: start,length pairs of the runs of set cells. */
export function encodeMask(m: Mask): Explored {
  const runs: number[] = [];
  for (let i = 0, n = m.w * m.h, start = -1; i <= n; i++) {
    const set = i < n && (m.bits[i >> 3] >> (i & 7)) & 1;
    if (set && start < 0) start = i;
    else if (!set && start >= 0) { runs.push(start, i - start); start = -1; }
  }
  return { w: m.w, h: m.h, runs };
}

/** Explored areas with newly explored ones added. Of another size (another map): only the new ones. */
export function mergeExplored(a: Explored | null | undefined, b: Explored): Explored {
  if (!a || a.w !== b.w || a.h !== b.h) return b;
  const m: Mask = { w: a.w, h: a.h, bits: new Uint8Array(Math.ceil((a.w * a.h) / 8)) };
  for (const { runs } of [a, b]) {
    for (let k = 0; k < runs.length; k += 2) for (let i = runs[k]; i < runs[k] + runs[k + 1]; i++) m.bits[i >> 3] |= 1 << (i & 7);
  }
  return encodeMask(m);
}
