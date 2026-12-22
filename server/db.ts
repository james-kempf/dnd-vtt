// SQLite persistence (better-sqlite3, synchronous: fine for a single local process).
// One file: data/vtt.db. Scenes, characters and chat store JSON documents keyed by id,
// so the schema stays small while the shapes live in shared/types.ts.
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export const ROOT = process.cwd();
export const DATA_DIR = path.join(ROOT, 'data');
export const UPLOAD_DIR = path.join(ROOT, 'uploads');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

export const db = new Database(path.join(DATA_DIR, 'vtt.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS ref_items (
  kind TEXT NOT NULL,
  id   TEXT NOT NULL,
  data TEXT NOT NULL,
  PRIMARY KEY (kind, id)
);
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS campaigns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  active_scene_id INTEGER
);
CREATE TABLE IF NOT EXISTS monsters (
  id TEXT PRIMARY KEY,
  campaign_id INTEGER REFERENCES campaigns(id) ON DELETE CASCADE,
  data TEXT NOT NULL
);
-- Homebrew content of a campaign (shared/content.ts): spells, feats, races, backgrounds, classes, subclasses, class
-- options, conditions and items in their reference shape. Ids start with hb-, so they never meet an SRD id; the seed
-- reload leaves them alone.
-- Custom monsters stay in the monsters table.
CREATE TABLE IF NOT EXISTS homebrew (
  id TEXT PRIMARY KEY,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS homebrew_campaign ON homebrew (campaign_id, type);
CREATE TABLE IF NOT EXISTS characters (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  owner TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scenes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data TEXT NOT NULL
);
-- What the player characters have explored of a scene under dynamic fog: a w x h bit mask over the map (shared/vision.ts).
-- Apart from the scene JSON, which is rewritten on every token move.
CREATE TABLE IF NOT EXISTS explored (
  scene_id INTEGER PRIMARY KEY REFERENCES scenes(id) ON DELETE CASCADE,
  w INTEGER NOT NULL,
  h INTEGER NOT NULL,
  bits BLOB NOT NULL
);
CREATE TABLE IF NOT EXISTS chat (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  data TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS chat_campaign ON chat (campaign_id, id);
CREATE TABLE IF NOT EXISTS sounds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  url TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS combat (
  campaign_id INTEGER PRIMARY KEY REFERENCES campaigns(id) ON DELETE CASCADE,
  data TEXT NOT NULL
);
`);

/** Adds columns introduced after a table was first created. Idempotent: each runs only when its column is missing.
 *  campaigns.ruleset: rows that predate it were created under SRD 5.1, so they get '2014' (the column default);
 *  new campaigns always write their ruleset explicitly (server/index.ts POST /api/campaigns). */
export function migrate(database: Database.Database): string[] {
  const done: string[] = [];
  const cols = (database.prepare('PRAGMA table_info(campaigns)').all() as { name: string }[]).map(c => c.name);
  if (!cols.includes('ruleset')) {
    database.exec("ALTER TABLE campaigns ADD COLUMN ruleset TEXT NOT NULL DEFAULT '2014'");
    done.push('campaigns.ruleset');
  }
  // campaigns.hp_bars: JSON HpBars; '{}' reads as the default (every bar shown), so older campaigns look as before.
  if (!cols.includes('hp_bars')) {
    database.exec("ALTER TABLE campaigns ADD COLUMN hp_bars TEXT NOT NULL DEFAULT '{}'");
    done.push('campaigns.hp_bars');
  }
  // Homebrew magic items were a content type of their own for a day; they are weapon, armor or gear entries now.
  // A weapon or armor of no single kind is `generic` (the character picks the base on the sheet).
  const old = database.prepare("SELECT id, data FROM homebrew WHERE type = 'magicItem'").all() as { id: string; data: string }[];
  const move = database.prepare('UPDATE homebrew SET type = ?, data = ? WHERE id = ?');
  for (const r of old) {
    const d = JSON.parse(r.data) as { itemType?: string };
    const t = /^weapon/i.test(d.itemType ?? '') ? 'weapon' : /^armor/i.test(d.itemType ?? '') ? 'armor' : 'gear';
    const stats = t === 'weapon' ? { damage: '', damageType: '', properties: [], category: '', generic: true }
      : t === 'armor' ? { type: 'light', ac: 0, dexCap: null, strReq: 0, stealthDisadv: false, generic: true } : {};
    move.run(t, JSON.stringify({ cost: '', weight: 0, ...stats, ...d }), r.id);
  }
  if (old.length) done.push('homebrew.magicItem');
  return done;
}
migrate(db);

export const json = <T>(s: string): T => JSON.parse(s) as T;
