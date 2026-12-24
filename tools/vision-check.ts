// Dynamic fog check. Pure part: visibility polygons against walls (open doors let sight through), sight range from
// lighting and darkvision. Server part: starts the real server on a fresh database (temp dir, own port) and checks over
// socket.io that a player never receives walls, nor tokens outside their characters' sight (behind a wall, past their
// darkvision in the dark), that doors, token moves, lighting and carried light (any token's, not a hidden one's) bring
// tokens in and out of view, and that sight polygons are whole pixels without collinear runs and measured in hex steps.
// Routes (token:path): refused for another's token and for malformed routes, sight sent at every
// waypoint, each step to every viewer, and a token:move (a cancelled drag) stops a route and leaves the token at its start.
// Explored areas: shared by all players and the GM, live, on join and after a server restart; what a drag passes is not
// recorded, every waypoint of a route is; nothing behind a wall or seen by a hidden PC; the GM's sight is the party's;
// covering the map, hide strokes and a new map take explored areas back.
// Doors placed on walls: the wall under the door goes, the rest stays joined to it (closed blocks all, open its section
// only); crossing walls and other doors stay; the server does it once, for a new door, in the one update of that save.
// Doors erased between two walls: a wall of its own takes the door's place, whatever the angle, and lets no sight through;
// not beside a door, at one wall only, or when the walls go in the same change. A second erase removes that wall.
// Usage: npx tsx tools/vision-check.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import type { CampaignSummary, CharacterRecord, Explored, Scene, Token, Wall } from '../shared/types';
import { blockingWalls, emptyMask, encodeMask, fillFogShape, fillPolygon, mergeExplored, playerSight, pointInPolygon, sightRangePx, tokenInSight, visibilityPolygon } from '../shared/vision';
import { fillDoor, placeDoor } from '../shared/walls';

const REPO = process.cwd();
const PORT = 4010 + Math.floor(Math.random() * 9);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0, checks = 0;
function assert(ok: boolean, msg: string) { checks++; if (!ok) { failures++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); }

const area = (pts: number[]) => {
  let a = 0;
  for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) a += pts[j] * pts[i + 1] - pts[i] * pts[j + 1];
  return Math.abs(a) / 2;
};

/** Whether the cell at a map position is explored. */
function hasCell(ex: Explored | null | undefined, mapWidth: number, mapHeight: number, x: number, y: number): boolean {
  if (!ex) return false;
  const i = Math.floor((y * ex.h) / mapHeight) * ex.w + Math.floor((x * ex.w) / mapWidth);
  for (let k = 0; k < ex.runs.length; k += 2) if (i >= ex.runs[k] && i < ex.runs[k] + ex.runs[k + 1]) return true;
  return false;
}

function pure() {
  const open = visibilityPolygon({ x: 50, y: 50 }, [], 100, 100);
  assert(Math.abs(area(open) - 10000) < 1, `no walls: sight fills the map (${area(open).toFixed(1)})`);

  const wall: Wall = { id: 'w', x1: 60, y1: -10, x2: 60, y2: 110 };
  const cut = visibilityPolygon({ x: 30, y: 50 }, blockingWalls([wall]), 100, 100);
  assert(pointInPolygon(40, 50, cut) && pointInPolygon(59, 5, cut), 'wall: this side is in sight');
  assert(!pointInPolygon(80, 50, cut) && !pointInPolygon(61, 95, cut), 'wall: the far side is not');
  assert(Math.abs(area(cut) - 6000) < 1, `wall: sight stops at the wall (${area(cut).toFixed(1)})`);

  // A short wall casts a shadow; points beside it stay visible.
  const short = visibilityPolygon({ x: 10, y: 50 }, [[50, 40, 50, 60]], 100, 100);
  assert(!pointInPolygon(90, 50, short) && pointInPolygon(90, 10, short) && pointInPolygon(90, 90, short), 'short wall: shadow behind it only');

  const door: Wall = { ...wall, door: true, open: false };
  assert(blockingWalls([door]).length === 1 && blockingWalls([{ ...door, open: true }]).length === 0, 'closed doors block, open doors do not');

  const r = 30;
  const circle = visibilityPolygon({ x: 50, y: 50 }, [], 100, 100, r);
  assert(Math.abs(area(circle) - Math.PI * r * r) / (Math.PI * r * r) < 0.01, `limited range: sight is a circle (${area(circle).toFixed(0)} vs ${(Math.PI * r * r).toFixed(0)})`);
  assert(visibilityPolygon({ x: 50, y: 50 }, [], 100, 100, 0).length === 0, 'zero range: no sight');

  const scene = { gridPx: 70, ftPerCell: 5, lighting: 'dark' } as Scene;
  const tok = { light: 0 } as Token;
  assert(sightRangePx(scene, 60, tok) === 840, 'darkness: 60 ft darkvision is 12 cells of 70 px');
  assert(sightRangePx(scene, 0, tok) === 56, 'darkness without darkvision or light: sees a 4 ft radius');
  assert(sightRangePx(scene, 0, { light: 40 } as Token) === 560, 'darkness: carried light sets the range');
  assert(sightRangePx(scene, 60, { light: 120 } as Token) === 1680, 'darkness: the farther of darkvision and light');
  assert(sightRangePx({ ...scene, lighting: 'dim' }, 0, tok) === Infinity && sightRangePx({ ...scene, lighting: undefined }, 0, tok) === Infinity, 'dim and bright (and unset): unlimited');

  // Hex: cell centres are √3·R = 0.866·gridPx apart, so 60 ft is 12 of those, not 12 gridPx.
  const hex = sightRangePx({ ...scene, gridType: 'hex' }, 60, tok);
  assert(Math.abs(hex - 12 * 70 * Math.sqrt(3) / 2) < 1e-9, `hex: range in hex steps (${hex.toFixed(1)} px)`);

  // Output is whole pixels without the collinear points the rays either side of each wall end produce.
  assert(cut.every(Number.isInteger) && cut.length <= 12, `wall: whole pixels, no collinear runs (${cut.length / 2} vertices)`);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const many: [number, number, number, number][] = Array.from({ length: 150 }, () => {
    const x = rnd() * 2000, y = rnd() * 2000, a = rnd() * Math.PI * 2, l = 20 + rnd() * 120;
    return [x, y, x + Math.cos(a) * l, y + Math.sin(a) * l];
  });
  const busy = visibilityPolygon({ x: 1000, y: 1000 }, many, 2000, 2000);
  let flatRuns = 0;
  for (let i = 0, n = busy.length / 2; i < n; i++) {
    const [ax, ay, bx, by, cx, cy] = [0, 1, 2].flatMap(k => [busy[((i + k) % n) * 2], busy[((i + k) % n) * 2 + 1]]);
    const len = Math.hypot(cx - ax, cy - ay);
    if (len && Math.abs((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / len <= 0.5 && (bx - ax) * (cx - bx) + (by - ay) * (cy - by) > 0) flatRuns++;
  }
  assert(busy.every(Number.isInteger) && flatRuns === 0 && busy.length / 2 < 150 * 2 * 3, `150 walls: ${busy.length / 2} whole-pixel vertices (of up to 900), no collinear runs`);

  // Light carried by other tokens in the dark: seen where it falls within the viewer's line of sight.
  const dark = {
    gridPx: 70, ftPerCell: 5, lighting: 'dark', mapWidth: 1400, mapHeight: 700,
    walls: [{ id: 'w', x1: 700, y1: 0, x2: 700, y2: 300 }] as Wall[], tokens: [] as Token[],
  } as Scene;
  const t = (id: string, kind: Token['kind'], x: number, y: number, extra: Partial<Token> = {}): Token =>
    ({ id, kind, x, y, size: 1, refId: kind === 'pc' ? '1' : null, hidden: false, layer: 'token', ...extra } as Token);
  const at = (x: number, y: number) => ({ x: x - 35, y: y - 35 });
  // Viewer (no darkvision) at (100,500). Ally torch at (900,500), 40 ft = 560 px. Wall x=700 from y 0..300.
  const viewer = t('me', 'pc', at(100, 500).x, at(100, 500).y);
  const torch = t('ally', 'pc', at(900, 500).x, at(900, 500).y, { refId: '2', light: 40 });
  const target = t('orc', 'monster', at(1000, 600).x, at(1000, 600).y);
  const shaded = t('orc2', 'monster', at(800, 100).x, at(800, 100).y); // lit, but behind the wall from the viewer
  const sight = playerSight({ ...dark, tokens: [viewer, torch, target, shaded] }, 1, 0);
  assert(sight.length > 0 && tokenInSight(dark, target, sight), 'dark: another token\'s light shows what it lights in the viewer\'s line of sight');
  assert(!tokenInSight(dark, shaded, sight), 'dark: lit but behind a wall from the viewer: not seen');
  assert(!sight.some(p => pointInPolygon(250, 500, p)), 'dark: unlit ground between viewer and light stays dark');
  const monsterTorch = playerSight({ ...dark, tokens: [viewer, { ...target, light: 20 }] }, 1, 0);
  assert(tokenInSight(dark, target, monsterTorch), 'dark: a monster carrying light is seen from afar');
  const hiddenTorch = playerSight({ ...dark, tokens: [viewer, target, { ...torch, kind: 'npc', refId: null, hidden: true }] }, 1, 0);
  const secretTorch = playerSight({ ...dark, tokens: [viewer, target, { ...torch, kind: 'npc', refId: null, layer: 'secret' }] }, 1, 0);
  assert(hiddenTorch.length > 0 && secretTorch.length > 0, 'dark: no-light fallback still gives the character a 4 ft radius');
  assert(!tokenInSight(dark, target, hiddenTorch) && !tokenInSight(dark, target, secretTorch), 'dark: hidden and secret tokens\' light lights nothing');
  assert(playerSight({ ...dark, lighting: 'bright', tokens: [viewer, torch] }, 1, 0).length === 1, 'bright: one unlimited polygon, lights add nothing');

  // Explored mask: cells whose centre is in the shape, against a point-by-point test.
  const mask = emptyMask(2000, 1000);
  assert(mask.w === 512 && mask.h === 256, `mask: longer side capped at 512 cells (${mask.w}x${mask.h})`);
  fillPolygon(mask, busy, 2000, 1000);
  let wrong = 0;
  for (let i = 0; i < mask.w * mask.h; i++) {
    const inside = pointInPolygon(((i % mask.w) + 0.5) * 2000 / mask.w, (Math.floor(i / mask.w) + 0.5) * 1000 / mask.h, busy);
    if (inside !== !!((mask.bits[i >> 3] >> (i & 7)) & 1)) wrong++;
  }
  assert(wrong <= 5, `mask: a sight polygon sets the cells whose centre it holds (${wrong} differ)`);
  const strip = emptyMask(100, 10);
  fillFogShape(strip, { type: 'stroke', points: [20, 5, 60, 5], r: 3 }, 100, 10);
  const enc = encodeMask(strip);
  assert(hasCell(enc, 100, 10, 18, 5) && hasCell(enc, 100, 10, 40, 7) && !hasCell(enc, 100, 10, 40, 9) && !hasCell(enc, 100, 10, 70, 5), 'mask: a stroke covers what is within its radius');
  assert(JSON.stringify(mergeExplored(enc, { w: 100, h: 10, runs: [0, 2, 998, 2] }).runs) === JSON.stringify([0, 2, ...enc.runs, 998, 2]), 'mask: merging keeps both parts');

  const s2 = { gridPx: 70 } as Scene;
  const big = { x: 0, y: 0, size: 2 } as Token;
  assert(tokenInSight(s2, big, [[30, 30, 40, 30, 40, 40, 30, 40]]) && !tokenInSight(s2, big, [[0, 0, 5, 0, 5, 5, 0, 5]]), 'token in sight by its centre or quarter points');
}

function doors() {
  const TOL = 6;
  type S = [number, number, number, number];
  const wall = (id: string, [x1, y1, x2, y2]: S): Wall => ({ id, x1, y1, x2, y2 });
  const place = (walls: Wall[], d: S) => {
    let n = 0;
    const out = placeDoor(walls, { ...wall('door', d), door: true, open: false }, TOL, () => `new${n++}`);
    assert(new Set(out.map(w => w.id)).size === out.length, `door ${d}: ids stay unique`);
    return out;
  };
  const show = (ws: Wall[]) => ws.map(w => `${w.id}:${w.x1},${w.y1},${w.x2},${w.y2}`).join(' ');
  const is = (out: Wall[], want: string, msg: string) => assert(show(out) === want, `${msg} (${show(out)})`);
  const long = wall('w', [0, 100, 400, 100]);

  is(place([long], [100, 100, 170, 100]), 'w:0,100,100,100 new0:170,100,400,100 door:100,100,170,100', 'door mid-wall: wall left on both sides');
  is(place([long], [170, 100, 100, 100]), 'w:0,100,100,100 new0:170,100,400,100 door:170,100,100,100', 'door drawn backwards: same pieces');
  is(place([wall('w', [400, 100, 0, 100])], [100, 100, 170, 100]), 'w:400,100,170,100 new0:100,100,0,100 door:100,100,170,100', 'wall drawn backwards: same pieces');
  is(place([long], [0, 100, 70, 100]), 'w:70,100,400,100 door:0,100,70,100', 'door at a wall\'s end: one piece left');
  is(place([long], [-40, 100, 70, 100]), 'w:70,100,400,100 door:-40,100,70,100', 'door past a wall\'s end: one piece left');
  is(place([long], [0, 100, 400, 100]), 'door:0,100,400,100', 'door over the whole wall: nothing left');
  is(place([long], [3, 100, 70, 100]), 'w:70,100,400,100 door:0,100,70,100', 'a sliver at the wall\'s end is dropped and the door closes it');
  is(place([wall('a', [0, 100, 100, 100]), wall('b', [150, 100, 100, 100]), wall('c', [150, 100, 400, 100])], [60, 100, 220, 100]),
    'a:0,100,60,100 c:220,100,400,100 door:60,100,220,100', 'door over three walls: ends cut, the middle one goes');
  is(place([long], [100, 104, 170, 97]), 'w:0,100,100,100 new0:170,100,400,100 door:100,100,170,100', 'door slightly off: moved onto the wall');
  is(place([long], [100, 110, 170, 110]), 'w:0,100,400,100 door:100,110,170,110', 'door beside the wall: wall intact');
  is(place([wall('w', [135, 0, 135, 200])], [100, 100, 170, 100]), 'w:135,0,135,200 door:100,100,170,100', 'crossing wall intact');
  is(place([wall('w', [100, 100, 100, 300]), wall('v', [170, 100, 240, 170])], [100, 100, 170, 100]),
    'w:100,100,100,300 v:170,100,240,170 door:100,100,170,100', 'walls meeting the door at an angle intact');
  is(place([wall('w', [0, 80, 400, 200])], [100, 110, 170, 131]), 'w:0,80,100,110 new0:170,131,400,200 door:100,110,170,131', 'slanted wall: cut to the door\'s ends');
  const old: Wall = { ...long, id: 'old', door: true, open: true };
  is(place([old], [100, 100, 170, 100]), 'old:0,100,400,100 door:100,100,170,100', 'an existing door is not cut');
  const extra = place([{ ...long, note: 'x' } as Wall], [100, 100, 170, 100]).slice(0, 2);
  assert(extra.length === 2 && extra.every(w => (w as Wall & { note?: string }).note === 'x'), 'both pieces keep the wall\'s other properties');

  // Sight from above a wall across the whole map: straight, slanted, and with a door drawn slightly off it.
  const cases: [string, S, S][] = [
    ['straight', [0, 100, 400, 100], [150, 100, 220, 100]],
    ['slanted', [0, 73, 400, 131], [150, 95, 220, 105]],
    ['off the line', [0, 100, 400, 100], [150, 105, 220, 103]],
  ];
  for (const [name, w, d] of cases) {
    const out = place([wall('w', w)], d);
    const x = 185, y = 40;
    const lit = (ws: Wall[], px: number, py: number) => pointInPolygon(px, py, visibilityPolygon({ x, y }, blockingWalls(ws), 400, 300));
    const below = visibilityPolygon({ x, y }, blockingWalls(out), 400, 300);
    let lowest = 0;
    for (let i = 1; i < below.length; i += 2) lowest = Math.max(lowest, below[i]);
    assert(lowest <= Math.max(w[1], w[3]), `${name}: closed door and wall let nothing through (lowest ${lowest})`);
    const open = out.map(s => (s.door ? { ...s, open: true } : s));
    assert(lit(open, 185, 250) && !lit(open, 20, 250) && !lit(open, 380, 250) && !lit(open, 100, 140) && !lit(open, 270, 140), `${name}: open door shows its section only`);
  }
  // A wall standing on the covered section, and one at the corner past it, still meet the door.
  const tee = place([long, wall('t', [135, 100, 135, 300]), wall('k', [400, 100, 400, 300])], [100, 104, 398, 104]);
  is(tee, 'w:0,100,100,100 t:135,100,135,300 k:400,100,400,300 door:100,100,400,100', 'walls joined to the covered section stay joined to the door');
}

function fills() {
  type S = [number, number, number, number];
  const wall = (id: string, [x1, y1, x2, y2]: S): Wall => ({ id, x1, y1, x2, y2 });
  const D: S = [150, 100, 220, 100];
  const fill = (walls: Wall[], d: S = D) => fillDoor(walls, { ...wall('door', d), door: true, open: true }, 6);
  const is = (out: Wall | null, want: S | null, msg: string) =>
    assert(JSON.stringify(out) === JSON.stringify(want && wall('door', want)), `fill: ${msg} (${JSON.stringify(out)})`);
  const left = wall('l', [0, 100, 150, 100]), right = wall('r', [220, 100, 400, 100]);

  is(fill([left, right]), D, 'door between two walls, a plain wall with no door or open state');
  is(fill([wall('l', [150, 100, 150, 300]), wall('r', [220, 100, 290, 30])]), D, 'neighbours at an angle');
  is(fill([wall('l', [150, 0, 150, 300]), wall('r', [220, 20, 220, 180])]), D, 'door ends on the middle of walls');
  is(fill([left]), null, 'wall at one end only: nothing');
  is(fill([left, { ...right, door: true, open: false }]), null, 'door at the other end: nothing');
  is(fill([wall('w', [0, 100, 400, 100])]), null, 'one wall at both ends: nothing');
  is(fill([wall('l', [0, 100, 140, 100]), right]), null, 'wall too far from the end: nothing');
  is(fill([]), null, 'no walls left: nothing');
  is(fill([wall('l', [0, 100, 146, 100]), wall('r', [223, 102, 400, 102])]), [146, 100, 223, 102], 'small gaps at the joints are closed');

  // From above, nothing below the walls is seen: joints that meet, fall short, and end in the middle of slanted walls.
  const cases: [string, Wall[], S][] = [
    ['straight', [left, right], D],
    ['short of the walls', [wall('l', [0, 100, 146, 100]), wall('r', [223, 102, 400, 102])], D],
    ['slanted walls', [wall('l', [0, 83, 163, 131]), wall('r', [400, 71, 209, 137])], [151, 126, 223, 131]],
    ['slanted walls, ends on the near side', [wall('l', [0, 83, 163, 131]), wall('r', [400, 71, 209, 137])], [151, 123, 221, 129]],
  ];
  for (const [name, walls, d] of cases) {
    const out = fill(walls, d);
    let lowest = 0;
    for (let x = 20; x < 400; x += 15) {
      const seen = visibilityPolygon({ x, y: 20 }, blockingWalls([...walls, ...(out ? [out] : [])]), 400, 300);
      for (let i = 1; i < seen.length; i += 2) lowest = Math.max(lowest, seen[i]);
    }
    assert(!!out && lowest < 145, `fill, ${name}: no sight through or beside it (lowest ${lowest})`);
  }
}

// ---------------------------------------------------------------------------------------------------------------
const dir = mkdtempSync(join(tmpdir(), 'vision-check-'));
mkdirSync(join(dir, 'data'));
symlinkSync(join(REPO, 'data', 'seed'), join(dir, 'data', 'seed'));

function start(): Promise<ChildProcess> {
  return new Promise((resolve, reject) => {
    const p = spawn(join(REPO, 'node_modules', '.bin', 'tsx'), [join(REPO, 'server', 'index.ts')], { cwd: dir, env: { ...process.env, PORT: String(PORT) } });
    let out = '';
    const t = setTimeout(() => reject(new Error(`server did not start: ${out}`)), 120000);
    const onData = (b: Buffer) => { out += b; if (out.includes('VTT server on')) { clearTimeout(t); resolve(p); } };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('exit', code => { clearTimeout(t); reject(new Error(`server exited ${code}: ${out}`)); });
  });
}
const stop = (p: ChildProcess) => new Promise<void>(r => { p.removeAllListeners('exit'); p.on('exit', () => r()); p.kill('SIGTERM'); });

/** A joined socket that mirrors its scene the way the client store does, so checks read what the viewer holds. */
interface Viewer { s: Socket; scene: Scene | null }
const join_ = (campaignId: number, role: 'gm' | 'player', name: string, characterId: number | null = null) => new Promise<Viewer>((resolve, reject) => {
  const s = connect(BASE, { transports: ['websocket'] });
  const v: Viewer = { s, scene: null };
  const mine = (id: number) => v.scene && v.scene.id === id;
  s.on('scene:state', (sc: Scene | null) => { v.scene = sc; });
  s.on('scene:updated', (p: { sceneId: number; patch: Partial<Scene> }) => { if (mine(p.sceneId)) v.scene = { ...v.scene!, ...p.patch }; });
  s.on('explored:added', (p: { sceneId: number; explored: Explored }) => {
    if (mine(p.sceneId)) v.scene = { ...v.scene!, explored: mergeExplored(v.scene!.explored, p.explored) };
  });
  s.on('token:updated', (p: { sceneId: number; token: Token }) => {
    if (!mine(p.sceneId)) return;
    const has = v.scene!.tokens.some(t => t.id === p.token.id);
    v.scene!.tokens = has ? v.scene!.tokens.map(t => (t.id === p.token.id ? p.token : t)) : [...v.scene!.tokens, p.token];
  });
  s.on('token:moved', (p: { sceneId: number; id: string; x: number; y: number }) => {
    if (mine(p.sceneId)) v.scene!.tokens = v.scene!.tokens.map(t => (t.id === p.id ? { ...t, x: p.x, y: p.y } : t));
  });
  s.on('token:removed', (p: { sceneId: number; id: string }) => { if (mine(p.sceneId)) v.scene!.tokens = v.scene!.tokens.filter(t => t.id !== p.id); });
  s.on('connect', () => s.emit('session:join', { campaignId, role, name, characterId }, (r: { ok: boolean; error?: string; snapshot?: { scene: Scene | null } }) => {
    if (!r.ok) return reject(new Error(r.error));
    v.scene = r.snapshot?.scene ?? null;
    resolve(v);
  }));
  s.on('connect_error', reject);
});
const settle = () => new Promise(r => setTimeout(r, 250));
const ids = (v: Viewer) => (v.scene?.tokens.map(t => t.id) ?? []).sort().join(',');
const token = (id: string, kind: Token['kind'], x: number, y: number, refId: string | null = null): Token => ({
  id, kind, name: id, x, y, size: 1, faction: kind === 'monster' ? 'enemy' : 'ally', hp: 7, maxHp: 10,
  conditions: [], portrait: null, refId, hidden: false, layer: 'token',
});

async function server() {
  const srv = await start();
  const post = async (path: string, body: unknown) => (await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  const camp = await post('/api/campaigns', { name: 'Vision' }) as CampaignSummary;
  const dwarf = await post(`/api/campaigns/${camp.id}/characters`, { owner: 'Dana', data: { name: 'Dana', race: 'dwarf' } }) as CharacterRecord;
  const human = await post(`/api/campaigns/${camp.id}/characters`, { owner: 'Hal', data: { name: 'Hal', race: 'human' } }) as CharacterRecord;

  const gm = await join_(camp.id, 'gm', 'GM');
  const scene = await new Promise<Scene>((res, rej) => gm.s.emit('scene:create', { name: 'Cave' }, (r: { ok: boolean; scene?: Scene }) => (r.scene ? res(r.scene) : rej(new Error('no scene')))));
  const sceneId = scene.id;
  gm.s.emit('scene:activate', { sceneId });
  gm.s.emit('scene:view', { sceneId });
  // Map 1400x1000, 70 px cells of 5 ft. A wall (a closed door) at x=1050 splits it.
  const door: Wall = { id: 'door', x1: 1050, y1: 0, x2: 1050, y2: 1000, door: true, open: false };
  gm.s.emit('scene:update', { sceneId, patch: { vision: true, walls: [door] } });
  // Viewers stand at centre (105,105). near: 10 ft. mid: 50 ft. far: ~85 ft, same side. behind: past the wall.
  for (const t of [
    token('pcD', 'pc', 70, 70, String(dwarf.id)), token('pcH', 'pc', 70, 70, String(human.id)),
    token('near', 'monster', 210, 70), token('mid', 'monster', 770, 70), token('far', 'monster', 910, 910),
    token('behind', 'monster', 1200, 70), token('hiddenOne', 'npc', 210, 210),
  ]) gm.s.emit('token:upsert', { sceneId, token: t });
  gm.s.emit('token:patch', { sceneId, id: 'hiddenOne', patch: { hidden: true } });
  await settle();

  const pd = await join_(camp.id, 'player', 'Dana', dwarf.id);
  const ph = await join_(camp.id, 'player', 'Hal', human.id);
  assert(pd.scene?.walls === undefined && ph.scene?.walls === undefined, 'players never receive walls');
  assert(Array.isArray(pd.scene?.sight) && pd.scene!.sight!.length === 1, 'player gets one sight polygon per own token');
  assert(ids(pd) === 'far,mid,near,pcD,pcH', `bright: everything this side of the wall, not behind it or hidden (${ids(pd)})`);
  assert(ids(gm) === 'behind,far,hiddenOne,mid,near,pcD,pcH' && gm.scene?.walls?.length === 1, 'GM sees every token and the walls');

  // Opening the door lets sight through; closing it takes the token away again.
  gm.s.emit('scene:update', { sceneId, patch: { walls: [{ ...door, open: true }] } });
  await settle();
  assert(ids(pd).includes('behind'), 'open door: the token behind it comes into view');
  assert(pd.scene?.walls === undefined, 'wall changes do not reach players');
  gm.s.emit('scene:update', { sceneId, patch: { walls: [door] } });
  await settle();
  assert(!ids(pd).includes('behind'), 'closed door: it leaves view again');

  // A monster walking past the wall into sight, and back.
  gm.s.emit('token:move', { sceneId, id: 'behind', x: 980, y: 70 });
  await settle();
  assert(ids(pd).includes('behind'), 'moved into sight: player receives it');
  gm.s.emit('token:move', { sceneId, id: 'behind', x: 1200, y: 70 });
  await settle();
  assert(!ids(pd).includes('behind'), 'moved behind the wall: player loses it');

  // Darkness: darkvision 60 ft (840 px) sees near and mid, not far; no darkvision sees only its 4-ft radius plus PCs.
  gm.s.emit('scene:update', { sceneId, patch: { lighting: 'dark' } });
  await settle();
  assert(ids(pd) === 'mid,near,pcD,pcH', `dark, dwarf (60 ft darkvision): near and mid only (${ids(pd)})`);
  assert(ids(ph) === 'pcD,pcH', `dark, human: no darkvision, no light, only PC tokens (${ids(ph)})`);
  assert(Array.isArray(ph.scene?.sight) && ph.scene!.sight!.length === 1, 'dark, human: 4 ft sight around the own token');

  // The GM moves an unlit monster (sight unchanged for everyone) into the dwarf's darkvision and back out.
  const dwarfSight = JSON.stringify(pd.scene?.sight);
  gm.s.emit('token:move', { sceneId, id: 'far', x: 490, y: 70 });
  await settle();
  assert(ids(pd) === 'far,mid,near,pcD,pcH' && ids(ph) === 'pcD,pcH', `dark, unlit monster moved into darkvision: dwarf gets it, human not (${ids(pd)} / ${ids(ph)})`);
  assert(JSON.stringify(pd.scene?.sight) === dwarfSight, 'dark, unlit monster moved: sight unchanged');
  gm.s.emit('token:move', { sceneId, id: 'far', x: 910, y: 910 });
  await settle();
  assert(ids(pd) === 'mid,near,pcD,pcH', `dark, unlit monster moved out of darkvision: dwarf loses it (${ids(pd)})`);

  // A grid colour change cannot change sight: players get the colour only.
  const patches: Partial<Scene>[] = [];
  const grab = (p: { patch: Partial<Scene> }) => patches.push(p.patch);
  pd.s.on('scene:updated', grab);
  gm.s.emit('scene:update', { sceneId, patch: { gridColor: '#e3b95f' } });
  await settle();
  pd.s.off('scene:updated', grab);
  assert(patches.length === 1 && Object.keys(patches[0]).join() === 'gridColor', `grid colour: players get only the colour (${JSON.stringify(patches.map(Object.keys))})`);

  // A monster carrying light is lit for everyone; a hidden token's light shows nothing.
  gm.s.emit('token:patch', { sceneId, id: 'mid', patch: { light: 10 } });
  gm.s.emit('token:patch', { sceneId, id: 'hiddenOne', patch: { light: 60 } });
  await settle();
  assert(ids(ph) === 'mid,pcD,pcH', `dark, human: sees the monster carrying light, not past it (${ids(ph)})`);
  assert(ph.scene!.sight!.length > 0, 'dark, human: sight is what the light shows');
  gm.s.emit('token:patch', { sceneId, id: 'mid', patch: { light: 0 } });
  await settle();
  assert(ids(ph) === 'pcD,pcH', `dark, human: the light goes out, so does the monster (${ids(ph)})`);

  // A torch (40 ft) lets the human see near (10 ft) but not mid (50 ft).
  gm.s.emit('token:patch', { sceneId, id: 'pcH', patch: { light: 40 } });
  await settle();
  assert(ids(ph) === 'near,pcD,pcH', `dark, human with a torch: near only (${ids(ph)})`);

  // The player moves their own token toward far: sight follows the token.
  const before = JSON.stringify(pd.scene?.sight);
  pd.s.emit('token:move', { sceneId, id: 'pcD', x: 700, y: 700 });
  await settle();
  assert(JSON.stringify(pd.scene?.sight) !== before, 'own move: new sight arrives');
  assert(ids(pd).includes('far'), `own move: far comes within darkvision (${ids(pd)})`);

  // A new door replaces the wall under it: one update to the GM, none of it to players; toggling it cuts nothing more.
  const kept = structuredClone(gm.scene!.walls!);
  const long: Wall = { id: 'long', x1: 0, y1: 2000, x2: 700, y2: 2000 };
  gm.s.emit('scene:update', { sceneId, patch: { walls: [...kept, long] } });
  await settle();
  let updates = 0, playerGotWalls = false;
  const count = () => { updates++; };
  const leak = (u: { patch: Partial<Scene> }) => { playerGotWalls ||= 'walls' in u.patch; };
  gm.s.on('scene:updated', count); pd.s.on('scene:updated', leak);
  gm.s.emit('scene:update', { sceneId, patch: { walls: [...gm.scene!.walls!, { id: 'cutter', x1: 140, y1: 2000, x2: 210, y2: 2000, door: true, open: false }] } });
  await settle();
  const cutTo = gm.scene!.walls!.slice(kept.length);
  assert(cutTo.map(w => `${w.x1}-${w.x2}${w.door ? 'd' : ''}`).join() === '0-140,210-700,140-210d' && new Set(cutTo.map(w => w.id)).size === 3,
    `server: a new door replaces the wall under it (${JSON.stringify(cutTo)})`);
  assert(updates === 1 && !playerGotWalls, `server: one update to the GM (${updates}), no walls to players`);
  gm.s.off('scene:updated', count); pd.s.off('scene:updated', leak);
  // An existing door over a wall (drawn afterwards) is no new door: opening it cuts nothing.
  gm.s.emit('scene:update', { sceneId, patch: { walls: [...gm.scene!.walls!.map(w => (w.id === 'cutter' ? { ...w, open: true } : w)), { ...long, id: 'over' }] } });
  await settle();
  assert(gm.scene!.walls!.some(w => w.id === 'over' && w.x1 === 0 && w.x2 === 700), 'server: only a door being placed cuts walls');

  // Erasing doors. Segments on y=2000 as from-to, `d` for a door; each save is one update to the GM.
  type Part = [id: string, x1: number, x2: number, door?: boolean];
  const parts = (ps: Part[]): Wall[] => ps.map(([id, x1, x2, d]) => ({ id, x1, y1: 2000, x2, y2: 2000, ...(d && { door: true, open: true }) }));
  const row = () => gm.scene!.walls!.filter(w => w.y1 === 2000).map(w => `${w.id}:${w.x1}-${w.x2}${w.door ? 'd' : ''}`).sort().join(' ');
  const save = async (walls: Wall[]) => { gm.s.emit('scene:update', { sceneId, patch: { walls } }); await settle(); };
  const erase = (...gone: string[]) => save(gm.scene!.walls!.filter(w => !gone.includes(w.id)));
  const opening: Part[] = [['l', 0, 140], ['d', 140, 210, true], ['r', 210, 700]];

  await save([...kept, ...parts([['w', 0, 700]])]);
  await save([...gm.scene!.walls!, ...parts([['d', 140, 210, true]])]);
  updates = 0; playerGotWalls = false;
  gm.s.on('scene:updated', count); pd.s.on('scene:updated', leak);
  await erase('d');
  assert(/^d:140-210 \S+:210-700 w:0-140$|^\S+:210-700 d:140-210 w:0-140$/.test(row()), `server: erasing a door that cut a wall fills the gap (${row()})`);
  assert(gm.scene!.walls!.every(w => w.id !== 'd' || !('door' in w || 'open' in w)), 'server: the filled wall has no door state');
  assert(updates === 1 && !playerGotWalls, `server: filled in one update to the GM (${updates}), no walls to players`);
  gm.s.off('scene:updated', count); pd.s.off('scene:updated', leak);
  await erase('d');
  assert(gm.scene!.walls!.length === kept.length + 2 && !row().includes('140-210'), `server: a second erase removes the filled wall (${row()})`);

  await save([...kept, ...parts(opening)]);
  await erase('d');
  assert(row() === 'd:140-210 l:0-140 r:210-700', `server: erasing a door drawn in an opening fills it (${row()})`);
  await save([...kept, ...parts(opening)]);
  await erase('d', 'r');
  assert(row() === 'l:0-140', `server: a door erased with its neighbour leaves no wall (${row()})`);
  await save([...kept, ...parts([['l', 0, 140], ['d', 140, 210, true], ['e', 210, 280, true], ['r', 280, 700]])]);
  await erase('d');
  assert(row() === 'e:210-280d l:0-140 r:280-700', `server: a door beside another door is just erased (${row()})`);
  await save([...kept, ...parts(opening)]);
  await save([...gm.scene!.walls!.filter(w => w.id !== 'd'), ...parts([['n', 160, 210, true]])]);
  assert(row() === 'd:140-160 l:0-140 n:160-210d r:210-700', `server: a door swapped for a narrower one: wall in what it leaves (${row()})`);
  await save([...kept, ...parts(opening)]);
  await save(gm.scene!.walls!.map(w => (w.id === 'd' ? { ...w, open: false } : w)));
  assert(row() === 'd:140-210d l:0-140 r:210-700', `server: closing a door changes no walls (${row()})`);
  await save([]);
  assert(gm.scene!.walls!.length === 0, 'server: clearing all walls leaves none');
  await save(kept);

  // A player may not move another character's token, nor edit walls.
  pd.s.emit('token:move', { sceneId, id: 'pcH', x: 980, y: 70 });
  pd.s.emit('scene:update', { sceneId, patch: { walls: [] } });
  await settle();
  assert(gm.scene?.walls?.length === 1 && gm.scene.tokens.find(t => t.id === 'pcH')?.x === 70, 'players cannot move others or change walls');

  // token:path (a drag with waypoints). Refusals: another's token, and malformed routes, each with an error toast.
  const errors: string[] = [];
  const onError = (p: { message: string }) => errors.push(p.message);
  pd.s.on('error:msg', onError);
  const pos = (v: Viewer, id: string) => { const t = v.scene?.tokens.find(x => x.id === id); return t ? `${t.x},${t.y}` : 'none'; };
  pd.s.emit('token:path', { sceneId, id: 'pcH', path: [{ x: 70, y: 70 }, { x: 980, y: 70 }] });
  const bad: unknown[] = [
    undefined, 'x', [], [{ x: 70, y: 70 }], [{ x: 70, y: 70 }, { x: 'a', y: 70 }], [{ x: 70, y: 70 }, { x: NaN, y: 70 }],
    [{ x: 70, y: 70 }, null], Array.from({ length: 33 }, (_, i) => ({ x: i * 10, y: 70 })),
  ];
  for (const path of bad) pd.s.emit('token:path', { sceneId, id: 'pcD', path });
  await settle();
  pd.s.off('error:msg', onError);
  assert(pos(gm, 'pcH') === '70,70' && pos(gm, 'pcD') === '700,700', `path: refused routes move nothing (${pos(gm, 'pcH')} / ${pos(gm, 'pcD')})`);
  assert(errors.length === 1 + bad.length && errors[0].includes('your own'), `path: each refusal is reported (${errors.length} of ${1 + bad.length})`);

  // A route under dynamic fog: the player gets sight at every waypoint, every viewer
  // gets each step, the later ones as glides; the token ends at the last position.
  const route = [{ x: 140, y: 140 }, { x: 490, y: 70 }, { x: 140, y: 630 }];
  const sights: { sight: number[][] }[] = [];
  const onSight = (p: { patch: Partial<Scene> }) => { if (p.patch.sight) sights.push({ sight: p.patch.sight }); };
  const steps: { x: number; y: number; glide?: number }[] = [];
  const onStep = (p: { id: string; x: number; y: number; glide?: number }) => { if (p.id === 'pcD') steps.push(p); };
  pd.s.on('scene:updated', onSight);
  gm.s.on('token:moved', onStep);
  pd.s.emit('token:path', { sceneId, id: 'pcD', path: route });
  await new Promise(r => setTimeout(r, 150 * route.length + 400));
  pd.s.off('scene:updated', onSight);
  gm.s.off('token:moved', onStep);
  const inSight = (s: number[][], p: { x: number; y: number }) => s.some(poly => pointInPolygon(p.x + 35, p.y + 35, poly));
  assert(sights.length === route.length && sights.every((s, i) => inSight(s.sight, route[i])),
    `path: sight from each waypoint, in order (${sights.length} of ${route.length})`);
  assert(steps.map(s => `${s.x},${s.y}:${s.glide ?? 0}`).join(' ') === '140,140:0 490,70:150 140,630:150', `path: GM gets every step, gliding after the first (${steps.map(s => `${s.x},${s.y}:${s.glide ?? 0}`).join(' ')})`);
  assert(pos(gm, 'pcD') === '140,630' && pos(pd, 'pcD') === '140,630', 'path: token ends at the last position for everyone');

  // A cancelled drag: positions sent while dragging, then the start again. A route still running is stopped by it.
  pd.s.emit('token:path', { sceneId, id: 'pcD', path: [{ x: 140, y: 630 }, { x: 700, y: 70 }, { x: 700, y: 700 }] });
  pd.s.emit('token:move', { sceneId, id: 'pcD', x: 400, y: 400 });
  pd.s.emit('token:move', { sceneId, id: 'pcD', x: 140, y: 630 });
  await new Promise(r => setTimeout(r, 700));
  assert(pos(gm, 'pcD') === '140,630' && pos(pd, 'pcD') === '140,630' && pos(ph, 'pcD') === '140,630', `cancel: token back at its start for every viewer (${pos(gm, 'pcD')} / ${pos(pd, 'pcD')} / ${pos(ph, 'pcD')})`);
  assert(JSON.stringify(pd.scene?.sight) === JSON.stringify(sights[sights.length - 1]?.sight), 'cancel: the player\'s sight is from the start again');

  // The GM may run anyone's route.
  gm.s.emit('token:path', { sceneId, id: 'pcD', path: [{ x: 140, y: 630 }, { x: 700, y: 700 }] });
  await new Promise(r => setTimeout(r, 500));
  assert(pos(pd, 'pcD') === '700,700', `path: the GM moves a player's token along a route (${pos(pd, 'pcD')})`);

  // Turning dynamic fog off: every non-hidden token is back, sight cleared.
  gm.s.emit('scene:update', { sceneId, patch: { vision: false } });
  await settle();
  assert(ids(ph) === 'behind,far,mid,near,pcD,pcH' && ph.scene?.sight === null, `vision off: plain rules again (${ids(ph)})`);

  // A fresh join while dynamic fog is on gets the same filtered view.
  gm.s.emit('scene:update', { sceneId, patch: { vision: true } });
  await settle();
  const ph2 = await join_(camp.id, 'player', 'Hal', human.id);
  assert(ids(ph2) === 'near,pcD,pcH', `fresh join: filtered snapshot (${ids(ph2)})`);

  for (const v of [pd, ph, ph2]) v.s.close();
  gm.s.close();
  await exploredAreas(srv, post);
}

type Post = (path: string, body: unknown) => Promise<unknown>;
/** Explored areas on a dark 1400x1000 map, where everyone sees 10 ft (140 px) by the light they carry. */
async function exploredAreas(srv: ChildProcess, post: Post) {
  const camp = await post('/api/campaigns', { name: 'Explored' }) as CampaignSummary;
  const make = (name: string) => post(`/api/campaigns/${camp.id}/characters`, { owner: name, data: { name, race: 'human' } }) as Promise<CharacterRecord>;
  const [a, b, c] = [await make('Ann'), await make('Ben'), await make('Cat')];
  let gm = await join_(camp.id, 'gm', 'GM');
  const create = (name: string) => new Promise<number>((res, rej) => gm.s.emit('scene:create', { name }, (r: { scene?: Scene }) => (r.scene ? res(r.scene.id) : rej(new Error('no scene')))));
  const sceneId = await create('Maze');
  const other = await create('Other');
  const at = (id: string, x: number, y: number, refId: string, extra: Partial<Token> = {}) => ({ ...token(id, 'pc', x - 35, y - 35, refId), light: 10, ...extra });
  const move = (v: Viewer, id: string, x: number, y: number) => v.s.emit('token:move', { sceneId, id, x: x - 35, y: y - 35 });
  const known = (v: Viewer, x: number, y: number) => hasCell(v.scene?.explored, v.scene?.mapWidth ?? 1, v.scene?.mapHeight ?? 1, x, y);
  const sees = (v: Viewer, x: number, y: number) => !!v.scene?.sight?.some(p => pointInPolygon(x, y, p));
  const rest = () => new Promise(r => setTimeout(r, 550));
  const count = (v: Viewer) => (v.scene?.explored?.runs ?? []).reduce((n, r, i) => n + (i % 2 ? r : 0), 0);

  gm.s.emit('scene:view', { sceneId });
  const wall: Wall = { id: 'w', x1: 300, y1: 0, x2: 300, y2: 1000 };
  // The live scene is another one while the GM prepares this one: nothing is explored.
  gm.s.emit('scene:update', { sceneId, patch: { vision: true, lighting: 'dark', walls: [wall] } });
  gm.s.emit('token:upsert', { sceneId, token: at('A', 1200, 500, String(a.id)) });
  await rest();
  assert(sees(gm, 1200, 500) && !gm.scene?.explored, 'explored: preparing a scene that is not live records nothing');
  move(gm, 'A', 200, 200);
  gm.s.emit('token:upsert', { sceneId, token: at('B', 700, 500, String(b.id)) });
  gm.s.emit('token:upsert', { sceneId, token: at('C', 1200, 850, String(c.id), { hidden: true }) });
  await settle();
  gm.s.emit('scene:activate', { sceneId });
  await settle();
  let pa = await join_(camp.id, 'player', 'Ann', a.id);
  let pb = await join_(camp.id, 'player', 'Ben', b.id);
  assert(known(pa, 200, 200) && known(pa, 700, 500) && known(pb, 200, 200), 'explored: the sight of every player character is recorded when the scene goes live, and shared');
  assert(!known(gm, 1200, 500) && known(gm, 200, 200), 'explored: the GM gets the same areas');
  assert(sees(pa, 200, 200) && !sees(pa, 700, 500), 'explored: a player\'s sight stays their own');
  assert(sees(gm, 200, 200) && sees(gm, 700, 500) && !sees(gm, 1200, 850), 'GM: sight is that of all player characters together, but hidden ones');
  assert(known(pa, 290, 200) && !known(pa, 304, 200) && !known(pa, 330, 200), 'explored: nothing behind a wall');
  assert(!known(pa, 1200, 850) && !known(gm, 1200, 850), 'explored: a hidden player token adds nothing');
  move(gm, 'C', 1200, 700);
  await rest();
  assert(!known(pa, 1200, 700), 'explored: moving a hidden player token adds nothing');

  // A drag: positions less than 300 ms apart, then rest.
  const added: Explored[] = [];
  const onAdded = (p: { explored: Explored }) => added.push(p.explored);
  pb.s.on('explored:added', onAdded);
  for (const y of [300, 400, 500, 600, 700, 800]) { move(pa, 'A', 150, y); await new Promise(r => setTimeout(r, 60)); }
  assert(sees(gm, 150, 800) && !sees(gm, 200, 200), 'GM: sight follows a player\'s move');
  await rest();
  assert(known(pb, 150, 800) && added.length === 1, `explored: another player gets where a drag ends, live and once (${added.length})`);
  assert(!known(pb, 150, 500) && !known(gm, 150, 500), 'explored: what a drag only passes is not recorded');
  move(pa, 'A', 150, 801); move(pa, 'A', 150, 800);
  await rest();
  assert(added.length === 1, `explored: known ground sends nothing (${added.length})`);
  pa.s.emit('token:path', { sceneId, id: 'A', path: [[150, 800], [150, 500], [150, 350]].map(([x, y]) => ({ x: x - 35, y: y - 35 })) });
  await rest();
  pb.s.off('explored:added', onAdded);
  assert(known(pb, 150, 500) && known(pb, 150, 350), 'explored: every waypoint of a route is recorded');
  assert(pa.scene?.walls === undefined && pb.scene?.walls === undefined, 'explored: players still get no walls');

  // One player at rest while another keeps dragging: the first is recorded, the drag is not.
  move(pa, 'A', 150, 650);
  for (let i = 0; i < 9; i++) { move(pb, 'B', 700 + i * 50, 200); await new Promise(r => setTimeout(r, 60)); }
  assert(known(pb, 150, 650) && !known(pb, 900, 200), 'explored: another player\'s drag neither holds up a token at rest nor is recorded with it');
  move(pa, 'A', 150, 350); move(pb, 'B', 700, 500);
  await rest();

  // Rejoin, a player on another character, and a server restart on the same database.
  const cells = count(gm);
  pa.s.close();
  pa = await join_(camp.id, 'player', 'Cat', c.id);
  assert(count(pa) === cells && known(pa, 150, 800), `explored: a player joining with another character gets it all (${count(pa)} of ${cells} cells)`);
  for (const v of [gm, pa, pb]) v.s.close();
  await stop(srv);
  srv = await start();
  gm = await join_(camp.id, 'gm', 'GM');
  gm.s.emit('scene:view', { sceneId });
  pa = await join_(camp.id, 'player', 'Ann', a.id);
  pb = await join_(camp.id, 'player', 'Ben', b.id);
  await settle();
  assert(count(pa) === cells && count(gm) === cells, `explored: it survives a server restart (${count(pa)} / ${count(gm)} of ${cells})`);
  gm.s.emit('scene:activate', { sceneId: other });
  await settle();
  assert(pa.scene?.id === other && !pa.scene.explored, 'explored: another scene has its own');
  gm.s.emit('scene:activate', { sceneId });
  await settle();
  assert(count(pa) === cells, 'explored: it is back with its scene');

  // Dynamic fog off and on keeps it; so does a new grid scale.
  gm.s.emit('scene:update', { sceneId, patch: { vision: false } });
  await settle();
  assert(!pa.scene?.explored && !gm.scene?.explored && gm.scene?.sight === null, 'explored: not sent without dynamic fog');
  gm.s.emit('scene:update', { sceneId, patch: { vision: true } });
  await settle();
  assert(count(pa) === cells && count(gm) === cells && sees(gm, 700, 500), 'explored: switching dynamic fog off and on keeps it');

  // Only the server writes explored areas.
  gm.s.emit('scene:update', { sceneId, patch: { explored: null, sight: null } });
  await settle();
  assert(count(await join_(camp.id, 'player', 'Ann', a.id).then(v => { v.s.close(); return v; })) === cells, 'explored: clients cannot write it');

  // Taking it back: a hide stroke, covering the whole map, another map.
  gm.s.emit('fog:op', { sceneId, op: { kind: 'hide', shape: { type: 'circle', x: 150, y: 800, r: 60 } } });
  await settle();
  assert(!known(pa, 150, 800) && !known(gm, 150, 800) && known(pa, 150, 880), 'hide: explored cells inside the shape are taken back, those outside stay');
  gm.s.emit('fog:reset', { sceneId, revealAll: true });
  await settle();
  assert(known(pa, 150, 500), 'reveal all: explored areas stay');
  gm.s.emit('fog:reset', { sceneId, revealAll: false });
  await settle();
  assert(!known(pa, 150, 550) && !known(gm, 150, 550) && known(pa, 150, 350) && known(pa, 700, 500), 'cover the whole map: only what is in sight now stays explored');
  move(pb, 'B', 900, 500);
  await rest();
  assert(known(pa, 700, 500) && known(pa, 900, 500), 'explored: the way so far is kept when a token moves on');
  gm.s.emit('scene:update', { sceneId, patch: { mapUrl: '/uploads/new.png' } });
  await rest();
  assert(!known(pa, 700, 500) && !known(gm, 700, 500) && known(pa, 900, 500), 'new map: explored areas of the old one are gone, sight is recorded anew');

  for (const v of [gm, pa, pb]) v.s.close();
  await stop(srv);
}

async function main() {
  pure();
  doors();
  fills();
  await server();
}

main()
  .catch(e => { failures++; console.error(e); })
  .finally(() => {
    rmSync(dir, { recursive: true, force: true });
    console.log(`${checks} checks, ${failures} failures`);
    process.exit(failures ? 1 : 0);
  });
