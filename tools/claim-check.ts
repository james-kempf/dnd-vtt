// Server check for claiming a character on join. Starts the real server on a fresh database (temp dir, own port) and
// checks over HTTP and socket.io: a player joins with a character they created or none, is refused with someone else's,
// and a refused join neither seats the socket nor replaces the seat it had. A character that is gone, or from another
// campaign, claims nothing but does not lock the player out. Usage: npx tsx tools/claim-check.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import type { CampaignSummary, CharacterRecord, Snapshot } from '../shared/types';

const REPO = process.cwd();
const PORT = 3970 + Math.floor(Math.random() * 9);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0, checks = 0;
function assert(ok: boolean, msg: string) { checks++; if (!ok) { failures++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); }

const dir = mkdtempSync(join(tmpdir(), 'claim-check-'));
mkdirSync(join(dir, 'data'));
symlinkSync(join(REPO, 'data', 'seed'), join(dir, 'data', 'seed'));

let server: ChildProcess | null = null;
const start = () => new Promise<void>((resolve, reject) => {
  const p = server = spawn(join(REPO, 'node_modules', '.bin', 'tsx'), [join(REPO, 'server', 'index.ts')], { cwd: dir, env: { ...process.env, PORT: String(PORT) } });
  let out = '';
  const t = setTimeout(() => reject(new Error(`server did not start: ${out}`)), 120000);
  const onData = (b: Buffer) => { out += b; if (out.includes('VTT server on')) { clearTimeout(t); resolve(); } };
  p.stdout.on('data', onData); p.stderr.on('data', onData);
  p.on('exit', code => { clearTimeout(t); reject(new Error(`server exited ${code}: ${out}`)); });
});
const stop = () => new Promise<void>(r => {
  if (!server || server.exitCode !== null) return r();
  server.on('exit', () => r());
  server.kill('SIGTERM');
});
const post = async <T>(url: string, body: unknown) =>
  await (await fetch(`${BASE}${url}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as T;

const sockets: Socket[] = [];
const sock = () => new Promise<Socket>((resolve, reject) => {
  const s = connect(BASE, { transports: ['websocket'] });
  sockets.push(s);
  s.on('connect', () => resolve(s));
  s.on('connect_error', reject);
});
type Ack = { ok: boolean; error?: string; snapshot?: Snapshot };
const ask = (s: Socket, event: string, p: unknown) => new Promise<Ack>((resolve, reject) =>
  s.timeout(5000).emit(event, p, (err: unknown, r: Ack) => (err ? reject(new Error(`${event}: no answer`)) : resolve(r))));

async function main() {
  await start();
  const camp = await post<CampaignSummary>('/api/campaigns', { name: 'Claims' });
  const other = await post<CampaignSummary>('/api/campaigns', { name: 'Elsewhere' });
  const make = (campaignId: number, owner: string) => post<CharacterRecord>(`/api/campaigns/${campaignId}/characters`, { owner, data: { name: `${owner}'s hero` } });
  const [pats, sams, away] = [await make(camp.id, 'Pat'), await make(camp.id, 'Sam'), await make(other.id, 'Pat')];
  const seat = (name: string, characterId: number | null, role = 'player') => ({ campaignId: camp.id, role, name, characterId });

  const pat = await sock();
  let r = await ask(pat, 'session:join', seat('Pat', sams.id));
  assert(!r.ok && !!r.error && !r.snapshot, `another player's character is refused, with a reason and no snapshot (${r.error})`);
  r = await ask(pat, 'character:delete', { characterId: pats.id });
  assert(!r.ok, 'a refused join does not seat the socket at the table');

  r = await ask(pat, 'session:join', seat('Pat', pats.id));
  assert(r.ok && r.snapshot?.me.characterId === pats.id, 'own character is claimed');
  r = await ask(pat, 'session:join', seat('Sam ', pats.id));
  assert(!r.ok, 'a different name cannot take it');
  r = await ask(pat, 'character:delete', { characterId: sams.id });
  assert(!r.ok, 'the refused name does not replace the one the socket is seated with');

  r = await ask(pat, 'session:join', seat('Pat', null));
  assert(r.ok && r.snapshot?.me.characterId === null, 'joining without a character observes');
  r = await ask(pat, 'session:join', seat('Pat', away.id));
  assert(r.ok && r.snapshot?.me.characterId === null, 'a character from another campaign claims nothing');

  await ask(pat, 'session:join', seat('Pat', pats.id));
  assert((await ask(pat, 'character:delete', { characterId: pats.id })).ok, 'a player deletes their own character');
  r = await ask(pat, 'session:join', seat('Pat', pats.id));
  assert(r.ok && r.snapshot?.me.characterId === null, 'rejoining after deleting it still works, as an observer');

  r = await ask(await sock(), 'session:join', seat('GM', null, 'gm'));
  assert(r.ok && r.snapshot?.role === 'gm', 'the GM joins as before');
}

main()
  .catch(e => { failures++; console.error(e); })
  .finally(async () => {
    for (const s of sockets) s.close();
    server?.removeAllListeners('exit');
    await stop();
    rmSync(dir, { recursive: true, force: true });
    console.log(`${checks} checks, ${failures} failures`);
    process.exit(failures ? 1 : 0);
  });
