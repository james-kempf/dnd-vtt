// Loads data/seed/*.json into SQLite. Runs on every start and reloads when the seed files change
// (a hash of them is kept in `meta`), so existing installs pick up new reference data;
// `npm run seed` forces a reload. Only reference rows and SRD monsters are replaced: campaigns,
// characters and custom monsters are kept.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { db, ROOT } from './db';

const SEED = path.join(ROOT, 'data', 'seed');
const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(SEED, f), 'utf8')) as T;

function seedHash(): string {
  const h = crypto.createHash('sha256');
  for (const f of fs.readdirSync(SEED).filter(f => f.endsWith('.json')).sort()) {
    h.update(f);
    h.update(fs.readFileSync(path.join(SEED, f)));
  }
  return h.digest('hex');
}

export function seedReference(force = false): number {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM ref_items').get() as { n: number }).n;
  const hash = seedHash();
  const stored = (db.prepare("SELECT value FROM meta WHERE key = 'seed_hash'").get() as { value: string } | undefined)?.value;
  if (count > 0 && !force && stored === hash) return 0;

  // Class progression (subclasses, features, spell tables) lives beside classes.json and is merged in.
  const progression = read<Record<string, object>>('class-progression.json');
  const classes = read<any[]>('classes.json').map(c => ({ ...c, ...(progression[c.id] ?? {}) }));
  const options = read<any[]>('class-options.json');
  const feats = read<any[]>('feats.json');
  const races = read<any[]>('races.json');
  const backgrounds = read<any[]>('backgrounds.json');
  const conditions = read<any[]>('conditions.json');
  const spells = read<any[]>('spells.json');
  const equipment = read<{ weapons: any[]; armor: any[]; gear: any[] }>('equipment.json');
  const monsters = read<any[]>('monsters.json');

  const putRef = db.prepare('INSERT OR REPLACE INTO ref_items (kind, id, data) VALUES (?, ?, ?)');
  const putMonster = db.prepare('INSERT OR REPLACE INTO monsters (id, campaign_id, data) VALUES (?, NULL, ?)');

  let n = 0;
  db.transaction(() => {
    db.prepare('DELETE FROM ref_items').run();
    db.prepare('DELETE FROM monsters WHERE campaign_id IS NULL').run();
    const groups: [string, any[]][] = [
      ['class', classes], ['race', races], ['background', backgrounds],
      ['condition', conditions], ['spell', spells], ['option', options], ['feat', feats],
      ['weapon', equipment.weapons], ['armor', equipment.armor], ['gear', equipment.gear],
    ];
    for (const [kind, rows] of groups) for (const r of rows) { putRef.run(kind, r.id, JSON.stringify(r)); n++; }
    for (const m of monsters) { putMonster.run(m.id, JSON.stringify(m)); n++; }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seed_hash', ?)").run(hash);
  })();
  return n;
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  const n = seedReference(true);
  console.log(`Seeded ${n} SRD records into data/vtt.db`);
}
