// Group token move check (pure): where tokens dragged together land (snapGroup, client/src/vtt/geometry.ts). They keep
// their arrangement on square and hex grids with mixed sizes, tokens on the grid stay on it, repeated moves do not
// drift, and a single token lands exactly where snapTopLeft puts it.
// Usage: npx tsx tools/group-move-check.ts
import type { Scene } from '../shared/types';
import { snapGroup, snapTopLeft } from '../client/src/vtt/geometry';

let failures = 0, checks = 0;
function assert(ok: boolean, msg: string) { checks++; if (!ok) { failures++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); }

type T = { x: number; y: number; size: number };
const scenes: [string, Scene][] = [
  ['square', { gridType: 'square', gridPx: 70, offsetX: 13, offsetY: 7 } as Scene],
  ['hex', { gridType: 'hex', gridPx: 70, offsetX: 13, offsetY: 7 } as Scene],
  ['hex 53px', { gridType: 'hex', gridPx: 53, offsetX: 5, offsetY: 31 } as Scene],
];
const at = (s: Scene, x: number, y: number, size: number): T => ({ ...snapTopLeft(s, x, y, size), size });
const onGrid = (s: Scene, t: T) => { const q = snapTopLeft(s, t.x, t.y, t.size); return q.x === t.x && q.y === t.y; };
/** Largest change, over the group, of a token's offset from the first one. */
const bent = (a: T[], b: { x: number; y: number }[]) => Math.max(...a.map((t, i) =>
  Math.max(Math.abs((b[i].x - b[0].x) - (t.x - a[0].x)), Math.abs((b[i].y - b[0].y) - (t.y - a[0].y)))));

for (const [name, s] of scenes) {
  const start = [at(s, 300, 300, 1), at(s, 370, 300, 1), at(s, 420, 430, 2), at(s, 150, 480, 3)];
  let worst = 0, off = 0, now = start;
  // Every drop point over a few cells, in both column parities, one move after the other.
  for (let i = 0; i < 400; i++) {
    const to = snapGroup(s, now, ((i * 37) % 300) - 150, ((i * 53) % 260) - 130);
    now = now.map((t, k) => ({ ...t, ...to[k] }));
    worst = Math.max(worst, bent(start, now));
    off += now.filter(t => !onGrid(s, t)).length;
  }
  assert(worst <= 2, `${name}: arrangement kept over 400 moves, to the rounding of hex centres (${worst}px)`);
  assert(off === 0, `${name}: every token still on the grid`);

  const one = [{ x: 301, y: 222, size: 2 }];
  const want = snapTopLeft(s, 301 + 88, 222 - 47, 2), got = snapGroup(s, one, 88, -47)[0];
  assert(got.x === want.x && got.y === want.y, `${name}: a single token lands as before`);

  // The dragged token is off the grid (placed from the sheet): the others must not be pulled off it.
  const loose = [{ x: start[0].x + 20, y: start[0].y + 11, size: 1 }, start[1], start[2]];
  const to = snapGroup(s, loose, 95, 140).map((p, i) => ({ ...p, size: loose[i].size }));
  assert(bent(loose, to) <= 2 && onGrid(s, to[1]) && onGrid(s, to[2]), `${name}: dragged by an off-grid token, the rest stay on the grid`);
}
console.log(`${checks} checks, ${failures} failures`);
process.exit(failures ? 1 : 0);
