// Wall geometry for dynamic fog: placing a door on walls that are already drawn, and closing the gap when a door between
// two walls is erased. Pure: the server applies it when it saves a scene's walls, the client uses
// nearestOnWall to snap doors onto walls.
import type { Wall } from './types';

type P = { x: number; y: number };

/** sin of 10 degrees: a wall at a wider angle to a door crosses or meets it and is never cut. */
const MAX_SIN = 0.17;
/** Wall coordinates are whole pixels, so a point meant to be on a slanted wall may be up to this far off its line. */
const ROUNDING = 1;

/** How far off a wall's line a door may be drawn and still replace that wall, in map pixels. */
export const doorTolerance = (gridPx: number): number => Math.max(2, gridPx / 12);

/** The point of a wall nearest to p. */
export function nearestOnWall(p: P, w: Wall): P {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1, len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - w.x1) * dx + (p.y - w.y1) * dy) / len2)) : 0;
  return { x: w.x1 + dx * t, y: w.y1 + dy * t };
}

/** A point in the frame of a door a-b: `t` pixels along it from a, `off` pixels beside its line. */
function along(a: P, b: P, p: P): { t: number; off: number } {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy);
  return { t: ((p.x - a.x) * dx + (p.y - a.y) * dy) / len, off: ((p.y - a.y) * dx - (p.x - a.x) * dy) / len };
}

const ends = (w: Wall): [P, P] => [{ x: w.x1, y: w.y1 }, { x: w.x2, y: w.y2 }];

/** Length of the section of wall w that door a-b lies on; 0 when it only crosses, meets or passes beside it. */
function covered(a: P, b: P, w: Wall, tol: number): number {
  const [p, q] = ends(w).map(e => along(a, b, e));
  if (Math.abs(q.off - p.off) > MAX_SIN * Math.hypot(w.x2 - w.x1, w.y2 - w.y1)) return 0;
  const from = Math.max(0, Math.min(p.t, q.t)), to = Math.min(Math.hypot(b.x - a.x, b.y - a.y), Math.max(p.t, q.t));
  if (to - from <= ROUNDING) return 0;
  const offAt = (t: number) => p.off + ((q.off - p.off) * (t - p.t)) / (q.t - p.t);
  return Math.abs(offAt(from)) <= tol && Math.abs(offAt(to)) <= tol ? to - from : 0;
}

/**
 * `walls` with a new door added and the walls under it removed there. What is left of a wall on either side ends exactly
 * at the door's end, so sight cannot slip through the joint; the first piece keeps the wall's id, a second gets `newId()`.
 * For the same reason the door itself moves by up to `tol`: onto the line of the wall it replaces (an end that already
 * joins another wall stays), and out to a wall's end when less than `tol` of that wall would be left. Doors are not cut.
 */
export function placeDoor(walls: Wall[], door: Wall, tol: number, newId: () => string): Wall[] {
  let [a, b] = ends(door);
  tol = Math.min(tol, Math.hypot(b.x - a.x, b.y - a.y) / 4); // keeps a short door's ends apart
  const under = new Map(walls.filter(w => !w.door).map(w => [w, covered(a, b, w, tol)] as const).filter(([, n]) => n > 0));
  if (!under.size) return [...walls, door];

  // Onto the line of the wall it covers most of.
  const [main] = [...under].reduce((m, e) => (e[1] > m[1] ? e : m));
  const [m1, m2] = ends(main);
  const onLine = (p: P): P => {
    const { t, off } = along(m1, m2, p);
    if (Math.abs(off) <= ROUNDING || walls.some(w => ends(w).some(e => e.x === p.x && e.y === p.y))) return p;
    const len = Math.hypot(m2.x - m1.x, m2.y - m1.y);
    return { x: Math.round(m1.x + ((m2.x - m1.x) * t) / len), y: Math.round(m1.y + ((m2.y - m1.y) * t) / len) };
  };
  const [pa, pb] = [onLine(a), onLine(b)];
  if (pa.x !== pb.x || pa.y !== pb.y) [a, b] = [pa, pb];

  // Out to the farthest wall end just past each end of the door.
  const past = (from: P, to: P): P => {
    const len = Math.hypot(to.x - from.x, to.y - from.y);
    let best = to, bestT = len;
    for (const w of under.keys()) for (const e of ends(w)) {
      const { t } = along(from, to, e);
      if (t > bestT && t <= len + tol) { best = e; bestT = t; }
    }
    return best;
  };
  [a, b] = [past(b, a), past(a, b)];

  const len = Math.hypot(b.x - a.x, b.y - a.y);
  const out = walls.flatMap(w => {
    if (!under.has(w)) return [w];
    const [p, q] = ends(w);
    const [tp, tq] = [along(a, b, p).t, along(a, b, q).t];
    const [first, last] = tp < tq ? [a, b] : [b, a]; // the door's ends in the wall's direction
    const pieces: Wall[] = [];
    if (tp < 0 || tp > len) pieces.push({ ...w, x2: first.x, y2: first.y });
    if (tq < 0 || tq > len) pieces.push({ ...w, x1: last.x, y1: last.y });
    return pieces
      .filter(s => Math.hypot(s.x2 - s.x1, s.y2 - s.y1) > ROUNDING)
      .map((s, i) => (i ? { ...s, id: newId() } : s));
  });
  return [...out, { ...door, x1: a.x, y1: a.y, x2: b.x, y2: b.y }];
}

/** Twice the signed area of p, q, r: which side of the line p-q r is on. Exact for whole-pixel points. */
const side = (p: P, q: P, r: P): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);

const distTo = (p: P, w: Wall): number => {
  const q = nearestOnWall(p, w);
  return Math.hypot(q.x - p.x, q.y - p.y);
};

/** Whether the segment from-p leaves no gap at wall w: p is on w, or the two cross or touch. */
function meets(from: P, p: P, w: Wall): boolean {
  const [c, d] = ends(w);
  const [sf, sp] = [side(c, d, from), side(c, d, p)];
  if (sp === 0 && distTo(p, w) < 1e-6) return true;
  return sf !== sp && sf * sp <= 0 && side(from, p, c) * side(from, p, d) <= 0;
}

/** The whole-pixel point nearest to p at which a segment from `from` closes against wall w; p when none is within reach. */
function closeOn(from: P, p: P, w: Wall, tol: number): P {
  if (meets(from, p, w)) return p;
  const reach = Math.ceil(tol) + 2; // a point on a slanted wall may round to just short of it
  let best = p, bestD = Infinity;
  for (let dx = -reach; dx <= reach; dx++) for (let dy = -reach; dy <= reach; dy++) {
    const q = { x: p.x + dx, y: p.y + dy }, d = Math.hypot(dx, dy);
    if (d < bestD && meets(from, q, w)) { best = q; bestD = d; }
  }
  return best;
}

/**
 * The wall that takes the place of an erased door, or null when the door did not stand between two walls. `walls` are
 * those left after the change; each end of the door must be within `tol` of a different one, anywhere along it (doors do
 * not count). An end that falls short of its wall is moved onto it, so sight cannot slip through. Keeps the door's id.
 */
export function fillDoor(walls: Wall[], door: Wall, tol: number): Wall | null {
  const [a, b] = ends(door);
  tol = Math.min(tol, Math.hypot(b.x - a.x, b.y - a.y) / 4); // as in placeDoor
  const near = (from: P, p: P) => walls.filter(w => !w.door && distTo(p, w) <= tol)
    .map(w => ({ w, gap: meets(from, p, w) ? 0 : distTo(p, w) }));
  const atB = near(a, b);
  const pairs = near(b, a).flatMap(m => atB.filter(n => n.w !== m.w).map(n => ({ a: m.w, b: n.w, gap: m.gap + n.gap })));
  if (!pairs.length) return null;
  const best = pairs.reduce((m, x) => (x.gap < m.gap ? x : m));
  let [p, q] = [closeOn(b, a, best.a, tol), b];
  q = closeOn(p, q, best.b, tol);
  p = closeOn(q, p, best.a, tol); // moving the other end may have swung this one off its wall
  return { id: door.id, x1: p.x, y1: p.y, x2: q.x, y2: q.y };
}
