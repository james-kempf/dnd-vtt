// Turn order check. First the pure rules in shared/initiative.ts (bundling, stepping, removal, reading old rows), then
// a real server on a fresh database (temp dir, own port) over socket.io: creatures of one stat block share one roll and
// one turn, player characters never do, and a player learns nothing of tokens they cannot see (hidden, secret layer,
// under manual fog, out of sight) from names, counts, ids, the marker, the round, the log or the timing of updates.
// Usage: npx tsx tools/initiative-check.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { io as connect, type Socket } from 'socket.io-client';
import { addToCombat, bundleKey, dropMembers, emptyCombat, isDown, moveTurn, playerCombat, readCombat, rejoinMember, setInitiative, splitMember, stepTurn, turnName, type Joining } from '../shared/initiative';
import { clearOfFog } from '../shared/vision';
import type { CampaignSummary, ChatEntry, Combat, FogOp, Scene, Snapshot, Token } from '../shared/types';

const REPO = process.cwd();
const PORT = 3970 + Math.floor(Math.random() * 9);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0, checks = 0;
function assert(ok: boolean, msg: string) { checks++; if (!ok) { failures++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); }
const same = (a: unknown, b: unknown, msg: string) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg} (${JSON.stringify(a)})`);

const token = (id: string, over: Partial<Token> = {}): Token => ({
  id, kind: 'monster', name: id, x: 0, y: 0, size: 1, faction: 'enemy', hp: 7, maxHp: 10,
  conditions: [], portrait: null, refId: null, hidden: false, layer: 'token', ...over,
});
/** The order as "member+member=initiative", the turn that is up in brackets. */
const show = (c: Combat) => c.turns.map(t => { const s = `${t.members.map(m => m.tokenId).join('+')}=${t.initiative}`; return t.id === c.current ? `[${s}]` : s; }).join(' ');

function pure() {
  let n = 0;
  const id = () => `x${n++}`;
  const join1 = (tokenId: string, key: string | null = null): Joining => ({ tokenId, name: tokenId, bonus: 0, key });
  const order = (...inits: number[]) => { let i = 0; return () => inits[i++]; };

  same(bundleKey(token('a', { kind: 'pc', refId: '3' })), null, 'a player character has no bundle key');
  same(bundleKey(token('a')), null, 'a token with no stat block has no bundle key');
  assert(bundleKey(token('a', { refId: 'goblin' })) !== bundleKey(token('b', { refId: 'goblin', faction: 'ally' })), 'the same stat block on two sides is two bundles');

  let rolls = 0;
  const inits = order(18, 12, 5);
  let c = addToCombat(emptyCombat(), [join1('p1'), join1('g1', 'g'), join1('g2', 'g'), join1('o1', 'o')], () => { rolls++; return inits(); }, id);
  same(show(c), '[p1=18] g1+g2=12 o1=5', 'three turns for four tokens');
  same(rolls, 3, 'one roll per turn');
  same(show(addToCombat(c, [join1('z')], () => 30, id)), '[z=30] p1=18 g1+g2=12 o1=5', 'before anyone acted, a higher newcomer is up');

  c = stepTurn(c, 1);
  same([show(c), c.round], ['p1=18 [g1+g2=12] o1=5', 1], 'next steps over the whole bundle');
  same(show(addToCombat(c, [join1('z')], () => 30, id)), 'z=30 p1=18 [g1+g2=12] o1=5', 'a newcomer mid-fight does not take the turn');
  same(show(addToCombat(c, [join1('g3', 'g')], () => 99, id)), 'p1=18 [g1+g2+g3=12] o1=5', 'a reinforcement joins its bundle without a roll');
  same(show(addToCombat(c, [join1('g2', 'g')], () => 3, id)), 'p1=18 o1=5 [g1+g2=3]', 'rolling a member again rolls its bundle and keeps the turn');
  const wrapped = stepTurn(stepTurn(c, 1), 1);
  same([show(wrapped), wrapped.round], ['[p1=18] g1+g2=12 o1=5', 2], 'the last turn wraps into round 2');
  same([show(stepTurn(wrapped, -1)), stepTurn(wrapped, -1).round], ['p1=18 g1+g2=12 [o1=5]', 1], 'previous wraps back into round 1');
  const first = stepTurn(c, -1);
  assert(stepTurn(first, -1) === first, 'nothing before the first turn of round 1');
  same(show(stepTurn(c, 1, t => t.members[0].tokenId === 'o1')), '[p1=18] g1+g2=12 o1=5', 'a turn whose members are all down is passed over');
  same(show(stepTurn(c, 1, () => true)), 'p1=18 g1+g2=12 [o1=5]', 'with everyone down the order still steps');

  same(show(dropMembers(c, new Set(['g1']))), 'p1=18 [g2=12] o1=5', 'removing one member keeps the bundle up');
  same(show(dropMembers(c, new Set(['g1', 'g2']))), 'p1=18 [o1=5]', 'removing the whole bundle that is up passes to the next turn');
  same(show(dropMembers(c, new Set(['p1']))), '[g1+g2=12] o1=5', 'removing an earlier turn keeps the marker');
  const atEnd = dropMembers(stepTurn(c, 1), new Set(['o1']));
  same([show(atEnd), atEnd.round], ['[p1=18] g1+g2=12', 2], 'removing the last turn while it is up starts the next round');
  assert(dropMembers(c, new Set(['nobody'])) === c, 'removing a stranger changes nothing');
  same(dropMembers(c, new Set(['p1', 'g1', 'g2', 'o1'])), emptyCombat(), 'the last one out ends the fight');

  same(show(setInitiative(c, c.turns[2].id, 20)), 'o1=20 p1=18 [g1+g2=12]', 'editing initiative re-sorts and keeps the marker');
  same(show(moveTurn(c, c.turns[2].id, -1)), 'p1=18 o1=12 [g1+g2=12]', 'moving a turn earlier takes the neighbour\'s initiative');
  const split = splitMember(c, 'g2', id);
  same(show(split), 'p1=18 [g1=12] g2=12 o1=5', 'a split creature acts right after its bundle');
  same(show(rejoinMember(stepTurn(split, 1), 'g2', 'g')), 'p1=18 [g1+g2=12] o1=5', 'rejoining while up keeps the turn with the bundle');

  same(turnName({ members: [{ tokenId: '1', name: 'Goblin 1' }, { tokenId: '2', name: 'Goblin 2' }] }), 'Goblin', 'numbered members share a name');
  assert(isDown(token('a', { hp: 0 })) && !isDown(token('a', { hp: 0, kind: 'pc' })) && !isDown(token('a', { hp: null })), 'only a creature at 0 HP is down');

  // Rows from before bundling: one entry per token, the turn as an index.
  const old = { active: true, round: 3, turn: 2, entries: [{ tokenId: 'p1', name: 'P', initiative: 20 }, { tokenId: 'g1', name: 'G', initiative: 15 }, { tokenId: 'g2', name: 'G', initiative: 9 }, { tokenId: 'lost', name: 'L', initiative: 2 }] };
  const tokens = [token('p1', { kind: 'pc', refId: '1' }), token('g1', { refId: 'goblin' }), token('g2', { refId: 'goblin' })];
  const read = readCombat(old, x => tokens.find(t => t.id === x));
  same([show(read), read.round, read.active], ['p1=20 [g1+g2=15] lost=2', 3, true], 'an old row is bundled and keeps its round and turn');
  same(readCombat({ active: false, round: 0, turn: 0, entries: [] }, () => undefined), emptyCombat(), 'an old idle row reads as no fight');

  // What a player may know.
  const three = addToCombat(emptyCombat(), [join1('a'), join1('h'), join1('b')], order(20, 15, 10), id);
  const sees = (...ids: string[]) => (x: string) => ids.includes(x);
  const upHidden = stepTurn(three, 1);
  same(JSON.stringify(playerCombat(upHidden, sees('a', 'b'))), JSON.stringify(playerCombat({ ...three, begun: true }, sees('a', 'b'))), 'an unseen turn looks like the turn before it');
  const round2 = stepTurn(stepTurn(upHidden, 1), 1);
  const early = playerCombat(round2, sees('h', 'b'));
  same([show(early), early.round], ['h=15 [b=10]', 1], 'an unseen turn at the top of round 2 still shows round 1');
  same(playerCombat(three, () => false), emptyCombat(), 'no visible turn, no fight');

  const fog = (...ops: FogOp[]) => ({ gridPx: 70, layers: { fog: true }, fog: ops } as unknown as Scene);
  const at = token('t', { x: 100, y: 100 });
  const reveal: FogOp = { kind: 'reveal', shape: { type: 'circle', x: 135, y: 135, r: 90 } };
  const hide: FogOp = { kind: 'hide', shape: { type: 'stroke', points: [0, 135, 300, 135], r: 80 } };
  same([clearOfFog(fog(), at), clearOfFog(fog(reveal), at), clearOfFog(fog(reveal, hide), at)], [false, true, false], 'manual fog: covered by default, revealed, covered again');
}

const dir = mkdtempSync(join(tmpdir(), 'initiative-check-'));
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

interface Seat { s: Socket; combat: Combat; states: number; log: ChatEntry[] }
const seat = (campaignId: number, role: 'gm' | 'player', name: string, characterId: number | null = null) => new Promise<Seat>((resolve, reject) => {
  const s = connect(BASE, { transports: ['websocket'] });
  const me: Seat = { s, combat: emptyCombat(), states: 0, log: [] };
  s.on('combat:state', (c: Combat) => { me.combat = c; me.states++; });
  s.on('chat:entry', (e: ChatEntry) => me.log.push(e));
  s.on('connect', () => s.emit('session:join', { campaignId, role, name, characterId }, (r: { ok: boolean; error?: string; snapshot?: Snapshot }) => {
    if (!r.ok || !r.snapshot) return reject(new Error(r.error));
    me.combat = r.snapshot.combat;
    resolve(me);
  }));
  s.on('connect_error', reject);
});
/** Waits until everything sent on these sockets so far has been handled and answered. */
const settled = async (...seats: Seat[]) => {
  for (let i = 0; i < 2; i++) for (const x of seats) await new Promise<void>(r => x.s.emit('campaign:update', {}, () => r()));
};
const names = (c: Combat) => c.turns.map(t => `${turnName(t)}x${t.members.length}`).sort();
const up = (c: Combat) => c.turns.find(t => t.id === c.current)?.members.map(m => m.tokenId).join('+') ?? null;

async function main() {
  pure();
  let server = await start();
  const post = async <T>(path: string, body: unknown) => (await (await fetch(`${BASE}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json()) as T;
  const camp = await post<CampaignSummary>('/api/campaigns', { name: 'Fight' });
  const hero = await post<{ id: number }>(`/api/campaigns/${camp.id}/characters`, { owner: 'Pat', data: { name: 'Aria' } });
  const sceneId = camp.activeSceneId!;
  const gm = await seat(camp.id, 'gm', 'GM');
  const pat = await seat(camp.id, 'player', 'Pat', hero.id);
  const all = () => settled(gm, pat);
  const put = (t: Token) => gm.s.emit('token:upsert', { sceneId, token: t });
  const patch = (id: string, p: Partial<Token>) => gm.s.emit('token:patch', { sceneId, id, patch: p });
  const init = (id: string, initiative: number) => gm.s.emit('combat:initiative', { turnId: gm.combat.turns.find(t => t.members.some(m => m.tokenId === id))!.id, initiative });

  gm.s.emit('fog:reset', { sceneId, revealAll: true });
  put(token('pc1', { kind: 'pc', refId: String(hero.id), name: 'Aria', faction: 'ally' }));
  put(token('pc2', { kind: 'pc', refId: String(hero.id), name: 'Aria', faction: 'ally' }));
  for (let i = 1; i <= 4; i++) put(token(`gob${i}`, { refId: 'goblin', name: 'Goblin', hidden: i === 4 }));
  put(token('ogre', { refId: 'ogre', name: 'Ogre' }));
  put(token('spy', { refId: 'spy', name: 'Secret Spy', hidden: true }));
  put(token('crate', { name: 'Crate' }));
  put(token('crate2', { name: 'Crate' }));
  const every = ['pc1', 'pc2', 'gob1', 'gob2', 'gob3', 'gob4', 'ogre', 'spy', 'crate', 'crate2'];

  pat.s.emit('combat:add', { entries: [{ tokenId: 'pc1', bonus: 20 }] });
  await all();
  same(gm.combat.turns.length, 0, 'a player cannot start a fight');

  gm.s.emit('combat:add', { entries: every.map(tokenId => ({ tokenId, bonus: 2 })) });
  await all();
  same(names(gm.combat), ['Ariax1', 'Ariax1', 'Cratex1', 'Cratex1', 'Goblinx4', 'Ogrex1', 'Secret Spyx1'], 'GM: goblins bundle; characters and one-offs do not');
  same(names(pat.combat), ['Ariax1', 'Ariax1', 'Cratex1', 'Cratex1', 'Goblinx3', 'Ogrex1'], 'player: the hidden goblin is not counted, the hidden spy is not listed');
  assert(!/spy|gob4|\|/i.test(JSON.stringify(pat.combat)), 'player: no hidden token id, name or bundle key in the payload');
  same(gm.log.filter(e => e.label?.startsWith('Initiative')).length, 7, 'one logged roll per turn');
  assert(gm.log.some(e => e.label === 'Initiative: Secret Spy') && !pat.log.some(e => /spy/i.test(e.label ?? '')), 'the hidden spy\'s roll is logged for the GM only');

  // A fixed order: Aria 20, spy 18, goblins 15, ogre 10, the rest below; the spy acts unseen.
  for (const [id, v] of [['pc1', 20], ['spy', 18], ['gob1', 15], ['ogre', 10], ['pc2', 5], ['crate', 4], ['crate2', 3]] as const) init(id, v);
  await all();
  same([up(gm.combat), up(pat.combat)], ['pc1', 'pc1'], 'both start on Aria');
  const before = pat.states;
  gm.s.emit('combat:next');
  await all();
  same([up(gm.combat), up(pat.combat), pat.states - before], ['spy', 'pc1', 0], 'the spy is up: the player keeps the old marker and is sent nothing');
  gm.s.emit('combat:next');
  await all();
  same([up(gm.combat), up(pat.combat)], ['gob1+gob2+gob3+gob4', 'gob1+gob2+gob3'], 'next: the whole bundle is up at once');
  gm.s.emit('combat:next');
  await all();
  same(up(gm.combat), 'ogre', 'one step leaves the bundle');
  gm.s.emit('combat:prev');
  await all();
  same(up(gm.combat), 'gob1+gob2+gob3+gob4', 'previous returns to the bundle');
  for (let i = 0; i < 4; i++) gm.s.emit('combat:next');
  await all();
  same([up(gm.combat), gm.combat.round], ['crate2', 1], 'the last turn is still round 1');
  gm.s.emit('combat:next');
  await all();
  same([up(gm.combat), gm.combat.round, pat.combat.round], ['pc1', 2, 2], 'round 2 after every turn, not every token');
  pat.s.emit('combat:next');
  await all();
  same(up(gm.combat), 'pc1', 'a player cannot advance the turn');

  // Visibility changes reach the tracker.
  patch('gob4', { hidden: false });
  await all();
  same(pat.combat.turns.find(t => t.id === 'gob1')?.members.length, 4, 'revealing a goblin adds it to the player\'s count');
  patch('gob4', { layer: 'secret' });
  await all();
  same(pat.combat.turns.find(t => t.id === 'gob1')?.members.length, 3, 'moving it to the secret layer takes it out');
  gm.s.emit('fog:reset', { sceneId, revealAll: false });
  await all();
  same(names(pat.combat), ['Ariax1', 'Ariax1'], 'manual fog over the map leaves the player only the characters');
  gm.s.emit('fog:op', { sceneId, op: { kind: 'reveal', shape: { type: 'poly', points: [0, 0, 500, 0, 500, 500, 0, 500] } } });
  await all();
  same(pat.combat.turns.length, 6, 'revealing the area brings them back');
  gm.s.emit('token:move', { sceneId, id: 'ogre', x: 900, y: 700 });
  await all();
  assert(!pat.combat.turns.some(t => t.id === 'ogre'), 'an ogre that walks under the fog leaves the player\'s order');
  gm.s.emit('fog:reset', { sceneId, revealAll: true });

  // Dynamic fog: the ogre is behind a wall.
  gm.s.emit('scene:update', { sceneId, patch: { vision: true, walls: [{ id: 'w', x1: 600, y1: -10, x2: 600, y2: 1010 }] } });
  await all();
  assert(!pat.combat.turns.some(t => t.id === 'ogre') && pat.combat.turns.some(t => t.id === 'gob1'), 'dynamic fog: out of sight is out of the order, in sight is in it');
  let logged = pat.log.length;
  gm.s.emit('combat:add', { entries: [{ tokenId: 'gob1', bonus: 0 }] });
  await all();
  same(pat.log.length - logged, 0, 'dynamic fog: a creature\'s roll is not logged for players');
  gm.s.emit('scene:update', { sceneId, patch: { vision: false } });
  init('gob1', 15);
  await all();

  // Down and removed.
  gm.s.emit('combat:next'); gm.s.emit('combat:next');
  await all();
  same(up(gm.combat), 'gob1+gob2+gob3+gob4', 'round 2, the goblins are up');
  gm.s.emit('token:remove', { sceneId, id: 'gob1' });
  await all();
  same([up(gm.combat), up(pat.combat)], ['gob2+gob3+gob4', 'gob2+gob3'], 'deleting a member\'s token keeps the bundle up');
  gm.s.emit('combat:split', { tokenId: 'gob3', split: true });
  await all();
  same(gm.combat.turns.filter(t => turnName(t) === 'Goblin').map(t => t.members.length), [2, 1], 'a goblin split off has its own turn');
  gm.s.emit('combat:split', { tokenId: 'gob3', split: false });
  patch('ogre', { hp: 0 });
  await all();
  same(up(gm.combat), 'gob2+gob4+gob3', 'and goes back');
  gm.s.emit('combat:next');
  await all();
  same(up(gm.combat), 'pc2', 'the ogre at 0 HP is passed over');
  patch('gob2', { hp: 0 });
  gm.s.emit('combat:prev');
  await all();
  same(up(gm.combat), 'gob2+gob4+gob3', 'a bundle with someone standing is not');
  gm.s.emit('combat:remove', { tokenIds: ['gob2', 'gob3', 'gob4'] });
  await all();
  same([up(gm.combat), gm.combat.round], ['pc2', 2], 'removing the bundle that is up passes to the next one standing');

  // Many tokens.
  gm.s.emit('combat:end');
  await all();
  same([gm.combat, pat.combat], [emptyCombat(), emptyCombat()], 'ending the fight clears it for everyone');
  const crowd: string[] = [];
  for (let k = 0; k < 16; k++) for (let i = 0; i < 4; i++) { crowd.push(`m${k}-${i}`); put(token(`m${k}-${i}`, { refId: `kind${k}`, name: `Kind ${k}` })); }
  gm.s.emit('combat:add', { entries: crowd.map(tokenId => ({ tokenId, bonus: 0 })) });
  await all();
  same([gm.combat.turns.length, gm.combat.turns.reduce((n, t) => n + t.members.length, 0)], [16, 64], '64 tokens of 16 kinds are 16 turns');
  for (let i = 0; i < 16; i++) gm.s.emit('combat:next');
  await all();
  same(gm.combat.round, 2, '16 steps are one round');

  // A database from before bundling, with a fight running.
  gm.s.close(); pat.s.close();
  await stop(server);
  const db = new Database(join(dir, 'data', 'vtt.db'));
  db.prepare('UPDATE combat SET data = ? WHERE campaign_id = ?').run(JSON.stringify({
    active: true, round: 4, turn: 3,
    entries: [['pc1', 'Aria', 19], ['m0-0', 'Kind 0', 17], ['pc2', 'Aria', 12], ['m0-1', 'Kind 0', 8], ['m1-0', 'Kind 1', 3], ['deleted', 'Ghost', 1]]
      .map(([tokenId, name, initiative]) => ({ tokenId, name, initiative })),
  }), camp.id);
  db.close();
  server = await start();
  const gm2 = await seat(camp.id, 'gm', 'GM');
  const pat2 = await seat(camp.id, 'player', 'Pat', hero.id);
  same([show(gm2.combat).replace(/=\d+/g, ''), gm2.combat.round], ['pc1 [m0-0+m0-1] pc2 m1-0 deleted', 4], 'an old fight loads bundled, on the same creature\'s turn');
  same(names(pat2.combat), ['Ariax1', 'Ariax1', 'Kind 0x2', 'Kind 1x1'], 'the player is not shown an entry whose token is gone');
  gm2.s.emit('combat:next');
  await settled(gm2, pat2);
  same(up(gm2.combat), 'pc2', 'and it goes on from there');
  gm2.s.close(); pat2.s.close();
  await stop(server);
}

main()
  .catch(e => { failures++; console.error(e); })
  .finally(() => {
    rmSync(dir, { recursive: true, force: true });
    console.log(`${checks} checks, ${failures} failures`);
    process.exit(failures ? 1 : 0);
  });
