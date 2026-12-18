// Server check for the campaign ruleset (T19). Builds a database with the campaigns table as it was before the ruleset
// column, starts the real server on it (in a temp dir, own port), and checks over HTTP and socket.io: the migration
// (existing campaigns get '2014', a second start changes nothing), POST /api/campaigns defaults, /api/ref without a
// ruleset, /api/monsters filtering, derivation unchanged by a ruleset switch except the R4 rule (GET /api/derive and
// character:save), and campaign:update being GM-only and broadcast. Usage: npx tsx tools/ruleset-server-check.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { io as connect, type Socket } from 'socket.io-client';
import { deriveCharacter, emptyCharacter } from '../shared/character';
import { withRuleset, type Ruleset } from '../shared/ruleset';
import type { CampaignSummary, CharacterData, CharacterRecord, MonsterDef } from '../shared/types';
import { loadSeed } from '../server/seedFiles';
import { autoLevel } from './autolevel';

const REPO = process.cwd();
const PORT = 3900 + Math.floor(Math.random() * 90);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0, checks = 0;
function assert(ok: boolean, msg: string) { checks++; if (!ok) { failures++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); }

const dir = mkdtempSync(join(tmpdir(), 'ruleset-check-'));
mkdirSync(join(dir, 'data'));
symlinkSync(join(REPO, 'data', 'seed'), join(dir, 'data', 'seed'));
const dbFile = join(dir, 'data', 'vtt.db');

// The pre-change schema: campaigns without `ruleset`, with two campaigns.
{
  const old = new Database(dbFile);
  old.exec('CREATE TABLE campaigns (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, created_at INTEGER NOT NULL, active_scene_id INTEGER)');
  old.prepare('INSERT INTO campaigns (name, created_at) VALUES (?, ?)').run('Old One', 1);
  old.prepare('INSERT INTO campaigns (name, created_at) VALUES (?, ?)').run('Old Two', 2);
  old.close();
}
const rows = () => {
  const d = new Database(dbFile, { readonly: true });
  const r = d.prepare('SELECT id, ruleset FROM campaigns ORDER BY id').all() as { id: number; ruleset: string }[];
  const cols = (d.prepare('PRAGMA table_info(campaigns)').all() as { name: string }[]).map(c => c.name);
  d.close();
  return { r, cols };
};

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
const http = async (method: string, path: string, body?: unknown) => {
  const res = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, json: await res.json() as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
};
const sock = (campaignId: number, role: 'gm' | 'player', name: string) => new Promise<Socket>((resolve, reject) => {
  const s = connect(BASE, { transports: ['websocket'] });
  s.on('connect', () => s.emit('session:join', { campaignId, role, name }, (r: { ok: boolean; error?: string }) => (r.ok ? resolve(s) : reject(new Error(r.error)))));
  s.on('connect_error', reject);
});
const waitFor = <T>(s: Socket, event: string, ms = 5000) => new Promise<T | null>(r => {
  const t = setTimeout(() => r(null), ms);
  s.once(event, (x: T) => { clearTimeout(t); r(x); });
});
const setRuleset = (s: Socket, ruleset: unknown) => new Promise<{ ok: boolean; error?: string }>(r => s.emit('campaign:update', { ruleset }, r));

async function main() {
  // Static: no derive path uses the ruleset view.
  const serverSrc = readdirSync(join(REPO, 'server')).filter(f => f.endsWith('.ts')).map(f => readFileSync(join(REPO, 'server', f), 'utf8')).join('\n');
  assert(!/rulesetRefs\s*\(/.test(serverSrc), 'R2: no server code calls rulesetRefs (derivation uses full refs)');

  let server = await start();
  const after = rows();
  assert(after.cols.includes('ruleset') && after.r.length === 2 && after.r.every(x => x.ruleset === '2014'), `migration: existing campaigns get ruleset 2014 (${JSON.stringify(after.r)})`);

  // R6: POST defaults and validation; the stored row matches.
  const c24 = (await http('POST', '/api/campaigns', { name: 'New' })).json as CampaignSummary;
  const c14 = (await http('POST', '/api/campaigns', { name: 'Old rules', ruleset: '2014' })).json as CampaignSummary;
  const bad = await http('POST', '/api/campaigns', { name: 'Bad', ruleset: '1999' });
  const stored = Object.fromEntries(rows().r.map(x => [x.id, x.ruleset]));
  assert(c24.ruleset === '2024' && stored[c24.id] === '2024', 'R6: POST without ruleset stores 2024');
  assert(c14.ruleset === '2014' && stored[c14.id] === '2014', 'R6: POST with 2014 stores 2014');
  assert(bad.status === 400 && rows().r.length === 4, 'R6: invalid ruleset -> 400, no row');
  const listed = (await http('GET', '/api/campaigns')).json as CampaignSummary[];
  assert(listed.every(c => c.ruleset === '2014' || c.ruleset === '2024'), 'campaign summaries carry the ruleset');

  // /api/ref carries no ruleset.
  const ref = (await http('GET', `/api/ref?campaignId=${c24.id}`)).json;
  assert(!('ruleset' in ref) && Array.isArray(ref.classes), 'GET /api/ref sends full refs without ruleset');

  // Monsters: 2014 has no MM25; 2024 has MM25 and no SRD monster beside its -2024 twin.
  const m14 = (await http('GET', `/api/monsters?campaignId=${c14.id}`)).json as MonsterDef[];
  const m24 = (await http('GET', `/api/monsters?campaignId=${c24.id}`)).json as MonsterDef[];
  const ids24 = new Set(m24.map(m => m.id));
  assert(m14.length > 0 && !m14.some(m => m.book === 'mm25'), `GET /api/monsters 2014 campaign: no MM25 monsters (${m14.filter(m => m.book === 'mm25').map(m => m.id)})`);
  assert(m24.some(m => m.book === 'mm25') && !m24.some(m => ids24.has(m.id + '-2024')), 'GET /api/monsters 2024 campaign: MM25 listed, twins resolved to -2024');

  // R2: fixtures derive the same under 2014, after a switch to 2024 (R4 fixture excepted), and in-process with no ruleset.
  const { refs } = loadSeed(join(REPO, 'data', 'seed'));
  const fixtures: { name: string; r4: boolean; d2?: boolean; data: CharacterData }[] = [
    { name: 'srd fighter', r4: false, data: autoLevel(refs, 'fighter', 5).history[4] },
    { name: 'fighter-2024', r4: false, data: autoLevel(refs, 'fighter-2024', 5).history[4] },
    { name: 'srd race + PHB24 background with abilityOptions', r4: true, data: { ...emptyCharacter(), name: 'R4', race: 'half-orc', className: 'cleric', background: 'acolyte-2024', racialChoices: { wis: 2, int: 1 } } },
    // D2: CON 13 -> 14 under 2014 (+2 HP mod) but 13 under 2024, so max HP drops on the switch.
    { name: 'R4 with max HP drop', r4: true, d2: true, data: { ...emptyCharacter(), name: 'D2', race: 'half-orc', className: 'cleric', background: 'acolyte-2024', racialChoices: { wis: 2, int: 1 }, baseScores: { ...emptyCharacter().baseScores, con: 13 } } },
  ];
  const camp = after.r[0].id;
  const recs: CharacterRecord[] = [];
  for (const f of fixtures) recs.push((await http('POST', `/api/campaigns/${camp}/characters`, { owner: 'GM', data: f.data })).json as CharacterRecord);
  const derive = async () => Promise.all(recs.map(async r => JSON.stringify((await http('GET', `/api/derive/${r.id}`)).json)));
  const local = (r: Ruleset | undefined) => recs.map(rec => JSON.stringify(deriveCharacter(rec.data, withRuleset(refs, r))));
  const d14 = await derive();
  const gm = await sock(camp, 'gm', 'GM'), player = await sock(camp, 'player', 'Pat');

  // Socket: a player cannot change the ruleset; the GM can, and the whole room hears it.
  const refused = await setRuleset(player, '2024');
  assert(!refused.ok && rows().r.find(x => x.id === camp)!.ruleset === '2014', 'socket: campaign:update from a player is refused, row unchanged');
  const invalid = await setRuleset(gm, 'mixed');
  assert(!invalid.ok && rows().r.find(x => x.id === camp)!.ruleset === '2014', 'socket: invalid ruleset refused');
  // D2: a token for the R4 fixture, at the 2014 max HP the POST stored.
  const r4 = recs[fixtures.findIndex(f => f.d2)];
  const scene = await new Promise<{ id: number }>(r => gm.emit('scene:create', { name: 'D2' }, (x: { scene: { id: number } }) => r(x.scene)));
  gm.emit('token:upsert', { sceneId: scene.id, token: { id: 'd2-pc', kind: 'pc', name: 'R4', x: 0, y: 0, size: 1, faction: 'party', hp: r4.data.hpCurrent, maxHp: r4.data.hpCurrent, conditions: [], portrait: null, refId: String(r4.id) } });
  await waitFor(gm, 'token:updated', 1000);
  const heard = Promise.all([waitFor<{ campaign: CampaignSummary }>(gm, 'campaign:updated'), waitFor<{ campaign: CampaignSummary }>(player, 'campaign:updated')]);
  const charsHeard = waitFor<CharacterRecord[]>(gm, 'characters:list');
  const okGm = await setRuleset(gm, '2024');
  const [g, p] = await heard;
  assert(okGm.ok && rows().r.find(x => x.id === camp)!.ruleset === '2024', 'socket: GM campaign:update changes the row');
  assert(g?.campaign.ruleset === '2024' && p?.campaign.ruleset === '2024' && p.campaign.id === camp, 'socket: every socket in the room receives campaign:updated with the new ruleset');

  const d24 = await derive();
  // D2: the switch re-derives, clamps current HP to the new max, resyncs the token and broadcasts both.
  {
    const max24 = JSON.parse(d24[recs.indexOf(r4)]).maxHp as number;
    const list = await charsHeard;
    const d = new Database(dbFile, { readonly: true });
    const stored = (d.prepare('SELECT id, data FROM characters WHERE campaign_id = ?').all(camp) as { id: number; data: string }[]).map(c => ({ id: c.id, data: JSON.parse(c.data) as CharacterData }));
    const tok = JSON.parse((d.prepare('SELECT data FROM scenes WHERE id = ?').get(scene.id) as { data: string }).data).tokens.find((t: { id: string }) => t.id === 'd2-pc');
    d.close();
    assert(r4.data.hpCurrent > max24, `D2: fixture's 2014 HP (${r4.data.hpCurrent}) exceeds its 2024 max (${max24})`);
    assert(stored.find(c => c.id === r4.id)?.data.hpCurrent === max24 && list?.find(c => c.id === r4.id)?.data.hpCurrent === max24, 'D2: campaign:update clamps stored current HP to the new max and broadcasts characters:list');
    assert(tok?.hp === max24 && tok?.maxHp === max24, `D2: campaign:update resyncs the character token (${tok?.hp}/${tok?.maxHp})`);
    const other = stored.filter(c => c.id !== r4.id);
    assert(other.every(c => c.data.hpCurrent === recs.find(r => r.id === c.id)!.data.hpCurrent), 'D2: characters within the new max keep their current HP');
    r4.data = stored.find(c => c.id === r4.id)!.data;
  }
  // character:save derives (hp clamp, token sync) under the new ruleset; saving unchanged data keeps the sheet.
  for (const r of recs) {
    const st = waitFor<CharacterRecord>(gm, 'character:state');
    gm.emit('character:save', { characterId: r.id, data: r.data });
    await st;
  }
  const dSaved = await derive();
  fixtures.forEach((f, i) => {
    assert(d14[i] === local('2014')[i] && local('2014')[i] === local(undefined)[i], `R2: ${f.name}: GET /api/derive under 2014 equals derivation with no ruleset`);
    assert(d24[i] === local('2024')[i] && dSaved[i] === d24[i], `R2: ${f.name}: GET /api/derive after switch and after character:save matches 2024 derivation`);
    if (!f.r4) assert(d24[i] === d14[i], `R2: ${f.name}: byte-identical across the ruleset switch`);
    else if (!f.d2) {
      const s14 = JSON.parse(d14[i]).scores, s24 = JSON.parse(d24[i]).scores;
      assert(s14.str === 12 && s14.con === 11 && s24.str === 10 && s24.con === 10 && s24.wis === 12 && s24.int === 11, `R4: ${f.name}: race ASI dropped under 2024 only (${JSON.stringify(s14)} -> ${JSON.stringify(s24)})`);
    }
  });
  gm.close(); player.close();

  // Second start: migration is a no-op (columns and values unchanged, 2024 rows stay 2024).
  const before = JSON.stringify(rows());
  await stop(server);
  server = await start();
  assert(JSON.stringify(rows()) === before, 'migration: second start is a no-op');
  await stop(server);
}

main().catch(e => { failures++; console.error(e); }).finally(() => {
  rmSync(dir, { recursive: true, force: true });
  console.log(`${checks} checks, ${failures} failures`);
  process.exit(failures ? 1 : 0);
});
