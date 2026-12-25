// Server check for sheet entries posted to the log (chat:listing). Starts the real server on a fresh database (temp dir,
// own port) and checks over HTTP and socket.io: spells, items (custom, generic with its base, one whose entry is gone)
// and features are built from the stored sheet, reach everyone, survive a rejoin and the removal of what they show; bad
// payloads and entries not on the sheet are refused; client text is never stored. Usage: npx tsx tools/listing-check.ts
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { io as connect, type Socket } from 'socket.io-client';
import { itemListing, spellClassNames } from '../shared/listing';
import { rulesetRefs } from '../shared/ruleset';
import type { CampaignSummary, CharacterRecord, ChatEntry, RefData, Snapshot } from '../shared/types';

const REPO = process.cwd();
const PORT = 3980 + Math.floor(Math.random() * 9);
const BASE = `http://127.0.0.1:${PORT}`;
let failures = 0, checks = 0;
function assert(ok: boolean, msg: string) { checks++; if (!ok) { failures++; console.error(`FAIL ${msg}`); } else console.log(`ok   ${msg}`); }

const dir = mkdtempSync(join(tmpdir(), 'listing-check-'));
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
  const camp = await post<CampaignSummary>('/api/campaigns', { name: 'Listings' });
  const other = await post<CampaignSummary>('/api/campaigns', { name: 'Elsewhere' });
  const refs = await (await fetch(`${BASE}/api/ref?campaignId=${camp.id}`)).json() as RefData;
  const generic = refs.equipment.weapons.find(w => w.generic)!;
  const homebrew = await post<{ id: string }>(`/api/campaigns/${camp.id}/content`, { type: 'spell', data: {
    name: 'Zap Test', level: 1, school: 'Evocation', castingTime: '1 action', range: '60 ft', components: 'V', duration: 'Instantaneous',
    classes: ['wizard'], description: 'Homebrew zap.',
  } });
  const zapId = homebrew.id;
  const item = (uid: string, more: object) => ({ uid, name: uid, kind: 'custom', qty: 1, weight: 1, equipped: false, ...more });
  const data = {
    name: 'Mira', race: 'elf', className: 'wizard', background: refs.backgrounds[0].id, spellsKnown: ['fireball', zapId],
    inventory: [
      item('dagger', { kind: 'weapon', ref: 'dagger' }), item('sword', { kind: 'weapon', ref: generic.id, base: 'longsword' }),
      item('Lucky coin', { notes: '<b>Heads</b>' }), item('gone', { kind: 'gear', ref: 'hb-gone', name: 'Lost relic' }),
      item('long', { name: 'x'.repeat(5000), notes: 'y'.repeat(50000) }), item('odd', { name: { a: 1 }, weight: 'heavy' }),
    ],
  };
  const make = (campaignId: number) => post<CharacterRecord>(`/api/campaigns/${campaignId}/characters`, { owner: 'Pat', data });
  const [mira, away] = [await make(camp.id), await make(other.id)];

  const pat = await sock(), sam = await sock(), stray = await sock();
  const seen: ChatEntry[] = [];
  sam.on('chat:entry', (e: ChatEntry) => seen.push(e));
  const send = (type: unknown, id: unknown, more: object = {}, s = pat) => ask(s, 'chat:listing', { characterId: mira.id, type, id, ...more });
  assert(!(await send('spell', 'fireball', {}, stray)).ok, 'a socket in no campaign is refused');
  await ask(pat, 'session:join', { campaignId: camp.id, role: 'player', name: 'Pat', characterId: mira.id });
  await ask(sam, 'session:join', { campaignId: camp.id, role: 'player', name: 'Sam', characterId: null });
  /** Posts an entry and returns what another player received for it. */
  const posted = async (type: string, id: string, more: object = {}) => {
    const n = seen.length;
    const r = await send(type, id, more);
    await ask(sam, 'chat:listing', {}); // answered after everything already sent to Sam
    return r.ok && seen.length === n + 1 ? seen[n] : undefined;
  };

  const fire = await posted('spell', 'fireball', { author: 'GM', listing: { type: 'spell', spell: { name: 'Forged' } } });
  assert(fire?.kind === 'listing' && fire.author === 'Pat' && fire.role === 'player' && fire.visibility === 'public', 'another player receives the entry, from the name the socket is seated with');
  assert(fire?.listing?.type === 'spell' && fire.listing.spell.name === 'Fireball' && fire.listing.classNames.some(n => n.startsWith('Wizard')), 'a spell comes from the reference data, not from the payload');
  const zap = await posted('spell', zapId);
  assert(zap?.listing?.type === 'spell' && zap.listing.spell.source === 'homebrew', 'a homebrew spell is posted');

  const dagger = (await posted('item', 'dagger'))?.listing;
  assert(dagger?.type === 'item' && dagger.item.kind === 'weapon' && dagger.item.def.id === 'dagger', 'a weapon carries its catalogue entry');
  const sword = (await posted('item', 'sword'))?.listing;
  assert(sword?.type === 'item' && sword.item.kind === 'weapon' && sword.item.def.id === generic.id && sword.item.base?.id === 'longsword', 'a generic magic weapon carries the base chosen for it');
  const coin = (await posted('item', 'Lucky coin'))?.listing;
  assert(coin?.type === 'item' && coin.item.kind === 'custom' && coin.item.def.description === '<b>Heads</b>', 'a custom item is described by the sheet');
  const gone = (await posted('item', 'gone'))?.listing;
  assert(gone?.type === 'item' && gone.item.kind === 'custom' && gone.item.def.name === 'Lost relic', 'an item whose entry is gone keeps its name');
  const long = (await posted('item', 'long'))?.listing;
  assert(long?.type === 'item' && JSON.stringify(long).length < 9000, 'long text from a sheet is cut');
  const odd = (await posted('item', 'odd'))?.listing;
  assert(odd?.type === 'item' && odd.item.def.name === 'Item' && odd.item.def.weight === 0, 'a sheet with values of the wrong type posts text and numbers only');

  const derived = await (await fetch(`${BASE}/api/derive/${mira.id}`)).json() as { features: { id: string; name: string; kind: string }[] };
  for (const kind of ['class', 'race', 'background']) {
    const f = derived.features.find(x => x.kind === kind)!;
    const l = (await posted('feature', f.id))?.listing;
    assert(l?.type === 'feature' && l.feature.name === f.name && l.feature.kind === kind, `a ${kind} feature is posted (${f.name})`);
  }

  const before = seen.length;
  const refused: [string, unknown, unknown, object?][] = [
    ['an unknown type', 'monster', 'goblin'], ['an entry that is not on the sheet', 'spell', 'wish'], ['an id that is not text', 'item', { uid: 'dagger' }],
    ['a missing id', 'feature', undefined], ["another campaign's character", 'spell', 'fireball', { characterId: away.id }],
  ];
  for (const [what, type, id, more] of refused) { const r = await send(type, id, more); assert(!r.ok && !!r.error, `${what} is refused (${r.error})`); }
  assert(seen.length === before, 'a refused post reaches nobody');

  // The snapshot outlives the item and the homebrew entry.
  pat.emit('character:save', { characterId: mira.id, data: { ...mira.data, spellsKnown: [], inventory: [] } });
  await send('item', 'dagger').then(r => assert(!r.ok, 'an item dropped from the sheet can no longer be posted'));
  const del = await fetch(`${BASE}/api/campaigns/${camp.id}/content/${zapId}`, { method: 'DELETE' });
  assert(del.ok, 'the homebrew spell is deleted');
  pat.emit('chat:send', { text: 'hello' });
  const late = await ask(await sock(), 'session:join', { campaignId: camp.id, role: 'player', name: 'Late', characterId: null });
  const chat = late.snapshot?.chat ?? [];
  assert(chat.filter(e => e.kind === 'listing').length === before, 'someone who joins later gets every listing');
  assert(chat.some(e => e.listing?.type === 'spell' && e.listing.spell.description === 'Homebrew zap.'), 'a posted homebrew spell reads the same after it is deleted');

  const fireball = refs.spells.find(s => s.id === 'fireball')!;
  for (const r of ['2014', '2024'] as const) {
    const names = spellClassNames(fireball, rulesetRefs(refs, r));
    assert(names.some(n => n.startsWith('Wizard')) && names.every(n => n !== n.toLowerCase()) && new Set(names).size === names.length, `${r}: classes are listed by name, once (${names.join(', ')})`);
  }
  const unset = itemListing({ uid: 'u', name: 'x', kind: 'weapon', ref: generic.id, qty: 1, weight: 0, equipped: false }, refs);
  assert(unset.kind === 'weapon' && !unset.base, 'a generic weapon with no base chosen has none');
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
