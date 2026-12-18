// Loads data/seed (top-level SRD files and the expanded/ tree) into SQLite. Runs on every start and reloads when the seed files change
// (a hash of them is kept in `meta`), so existing installs pick up new reference data;
// `npm run seed` forces a reload. Only reference rows and SRD monsters are replaced: campaigns,
// characters and custom monsters are kept.
import path from 'node:path';
import { db, ROOT } from './db';
import { loadSeed, seedHash } from './seedFiles';

const SEED = path.join(ROOT, 'data', 'seed');

export function seedReference(force = false): number {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM ref_items').get() as { n: number }).n;
  const hash = seedHash(SEED);
  const stored = (db.prepare("SELECT value FROM meta WHERE key = 'seed_hash'").get() as { value: string } | undefined)?.value;
  if (count > 0 && !force && stored === hash) return 0;

  // SRD files plus the expanded (non-SRD) tree: see server/seedFiles.ts for the layout.
  const { refs, monsters } = loadSeed(SEED);
  const { classes, races, backgrounds, conditions, spells, options, feats, equipment, magicItems } = refs;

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
      ['magicItem', magicItems],
    ];
    for (const [kind, rows] of groups) for (const r of rows) { putRef.run(kind, r.id, JSON.stringify(r)); n++; }
    for (const m of monsters) { putMonster.run(m.id, JSON.stringify(m)); n++; }
    db.prepare("INSERT OR REPLACE INTO meta (key, value) VALUES ('seed_hash', ?)").run(hash);
  })();
  return n;
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  const n = seedReference(true);
  console.log(`Seeded ${n} reference records into data/vtt.db`);
}
