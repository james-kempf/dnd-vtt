// Server check for the GM's health bar setting. Starts the real server on a fresh database (temp dir, own port) and
// checks over HTTP and socket.io: the default shows every bar, a player's tokens lose hp/maxHp for a hidden kind
// (scene:state on the toggle and token:updated on a later HP change), the GM always keeps them, hideAll overrides
// the per-kind flags, and only the GM may change the setting. Usage: npx tsx tools/hpbars-check.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import type { CampaignSummary, Scene, Token } from '../shared/types';

const REPO = process.cwd();
const PORT = 3990 + Math.floor(Math.random() * 9);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0, checks = 0;
function assert(ok: boolean, msg: string) { checks++; if (!ok) { failures++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); }

const dir = mkdtempSync(join(tmpdir(), 'hpbars-check-'));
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
const sock = (campaignId: number, role: 'gm' | 'player', name: string) => new Promise<Socket>((resolve, reject) => {
  const s = connect(BASE, { transports: ['websocket'] });
  s.on('connect', () => s.emit('session:join', { campaignId, role, name }, (r: { ok: boolean; error?: string }) => (r.ok ? resolve(s) : reject(new Error(r.error)))));
  s.on('connect_error', reject);
});
const waitFor = <T>(s: Socket, event: string, ms = 5000) => new Promise<T | null>(r => {
  const t = setTimeout(() => r(null), ms);
  s.once(event, (x: T) => { clearTimeout(t); r(x); });
});
const setBars = (s: Socket, bars: unknown) => new Promise<{ ok: boolean; error?: string }>(r => s.emit('campaign:hpBars', bars, r));
const token = (id: string, kind: Token['kind']): Token => ({
  id, kind, name: id, x: 0, y: 0, size: 1, faction: kind === 'monster' ? 'enemy' : 'ally', hp: 7, maxHp: 10,
  conditions: [], portrait: null, refId: null, hidden: false, layer: 'token',
});
const hpOf = (scene: Scene | null, id: string) => {
  const t = scene?.tokens.find(x => x.id === id);
  return t ? `${t.hp}/${t.maxHp}` : 'missing';
};

async function main() {
  const server = await start();
  const camp = await (await fetch(`${BASE}/api/campaigns`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'Bars' }) })).json() as CampaignSummary;
  assert(JSON.stringify(camp.hpBars) === JSON.stringify({ pc: true, npc: true, monster: true, hideAll: false }), `new campaign shows every bar (${JSON.stringify(camp.hpBars)})`);

  const gm = await sock(camp.id, 'gm', 'GM');
  const scene = await new Promise<Scene>((res, rej) => gm.emit('scene:create', { name: 'S' }, (r: { ok: boolean; scene?: Scene }) => (r.scene ? res(r.scene) : rej(new Error('no scene')))));
  gm.emit('scene:activate', { sceneId: scene.id });
  for (const k of ['pc', 'npc', 'monster'] as const) gm.emit('token:upsert', { sceneId: scene.id, token: token(k, k) });
  await new Promise(r => setTimeout(r, 300));

  const player = await sock(camp.id, 'player', 'Pat');
  let pScene = waitFor<Scene>(player, 'scene:state');
  player.emit('scene:view', { sceneId: scene.id });
  let ps = await pScene;
  assert(['pc', 'npc', 'monster'].every(id => hpOf(ps, id) === '7/10'), 'default: player sees hp on every kind');

  const refused = await setBars(player, { pc: false, npc: false, monster: false, hideAll: true });
  assert(!refused.ok, 'player may not change the setting');

  // Hide monsters only.
  pScene = waitFor<Scene>(player, 'scene:state');
  const gmUpdated = waitFor<{ campaign: CampaignSummary }>(gm, 'campaign:updated');
  const ok = await setBars(gm, { pc: true, npc: true, monster: false, hideAll: false });
  ps = await pScene;
  assert(ok.ok && (await gmUpdated)?.campaign.hpBars.monster === false, 'GM sets monster bars off; campaign:updated carries it');
  assert(hpOf(ps, 'monster') === 'null/null' && hpOf(ps, 'pc') === '7/10' && hpOf(ps, 'npc') === '7/10', `player's resent scene: monster stripped, others kept (${hpOf(ps, 'monster')})`);

  // A later HP change: the player gets the token without hp, the GM with it.
  const pTok = waitFor<{ token: Token }>(player, 'token:updated');
  const gTok = waitFor<{ token: Token }>(gm, 'token:updated');
  gm.emit('token:patch', { sceneId: scene.id, id: 'monster', patch: { hp: 3 } });
  const [pt, gt] = [await pTok, await gTok];
  assert(pt?.token.hp === null && pt?.token.maxHp === null, 'token:updated to player: hidden kind carries no hp');
  assert(gt?.token.hp === 3 && gt?.token.maxHp === 10, 'token:updated to GM: hp kept');

  // hideAll overrides the per-kind flags.
  pScene = waitFor<Scene>(player, 'scene:state');
  await setBars(gm, { pc: true, npc: true, monster: true, hideAll: true });
  ps = await pScene;
  assert(['pc', 'npc', 'monster'].every(id => hpOf(ps, id) === 'null/null'), 'hideAll strips every kind for the player');

  // Malformed input falls back to defaults per field; turning hideAll off restores the kinds.
  pScene = waitFor<Scene>(player, 'scene:state');
  await setBars(gm, { pc: 'yes', npc: false, hideAll: false });
  ps = await pScene;
  assert(hpOf(ps, 'pc') === '7/10' && hpOf(ps, 'npc') === 'null/null' && hpOf(ps, 'monster') === '3/10', `per-kind flags apply again after hideAll off (${['pc', 'npc', 'monster'].map(id => hpOf(ps, id))})`);

  // The GM's own scene is never stripped.
  const gScene = waitFor<Scene>(gm, 'scene:state');
  gm.emit('scene:view', { sceneId: scene.id });
  assert(hpOf(await gScene, 'npc') === '7/10', 'GM view keeps hp on hidden kinds');

  gm.close(); player.close();
  await stop(server);
}

main()
  .catch(e => { failures++; console.error(e); })
  .finally(() => {
    rmSync(dir, { recursive: true, force: true });
    console.log(`${checks} checks, ${failures} failures`);
    process.exit(failures ? 1 : 0);
  });

