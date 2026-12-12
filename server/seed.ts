// Loads data/seed/*.json into SQLite. Runs automatically on first start;
// `npm run seed` forces a reload (custom monsters and campaigns are kept).
import fs from 'node:fs';
import path from 'node:path';
import { db, ROOT } from './db';

const SEED = path.join(ROOT, 'data', 'seed');
const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(SEED, f), 'utf8')) as T;

export function seedReference(force = false): number {
  const count = (db.prepare('SELECT COUNT(*) AS n FROM ref_items').get() as { n: number }).n;
  if (count > 0 && !force) return 0;

  const classes = read<any[]>('classes.json');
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
      ['condition', conditions], ['spell', spells],
      ['weapon', equipment.weapons], ['armor', equipment.armor], ['gear', equipment.gear],
    ];
    for (const [kind, rows] of groups) for (const r of rows) { putRef.run(kind, r.id, JSON.stringify(r)); n++; }
    for (const m of monsters) { putMonster.run(m.id, JSON.stringify(m)); n++; }
  })();
  return n;
}

if (process.argv[1] && process.argv[1].endsWith('seed.ts')) {
  const n = seedReference(true);
  console.log(`Seeded ${n} SRD records into data/vtt.db`);
}
