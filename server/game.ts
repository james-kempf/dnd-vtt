// Campaign state operations shared by REST and socket handlers, plus the
// per-role view filter (the server, not the client, decides what a player may see).
import { db, json } from './db';
import type {
  Scene, SceneSummary, Token, Role, Combat, ChatEntry, CharacterRecord, CharacterData,
  RefData, CombatEntry,
} from '../shared/types';
import { CHAT_CAP } from '../shared/types';
import { deriveCharacter, normalizeCharacter } from '../shared/character';

export const sceneRow = (id: number) =>
  db.prepare('SELECT data FROM scenes WHERE id = ?').get(id) as { data: string } | undefined;

export function getScene(id: number): Scene | null {
  const row = sceneRow(id);
  return row ? json<Scene>(row.data) : null;
}

export function saveScene(scene: Scene): void {
  db.prepare('UPDATE scenes SET name = ?, data = ? WHERE id = ?')
    .run(scene.name, JSON.stringify(scene), scene.id);
}

export function listScenes(campaignId: number): SceneSummary[] {
  return db.prepare("SELECT id, name, json_extract(data, '$.mapUrl') AS mapUrl FROM scenes WHERE campaign_id = ? ORDER BY id")
    .all(campaignId) as SceneSummary[];
}

/** The scene list a given role may receive: only the GM gets map URLs, so players can't load maps of scenes not yet shown. */
export function listScenesFor(campaignId: number, role: Role): SceneSummary[] {
  const scenes = listScenes(campaignId);
  return role === 'gm' ? scenes : scenes.map(s => ({ ...s, mapUrl: null }));
}

export function createScene(campaignId: number, name: string, mapUrl: string | null, width = 1400, height = 1000): Scene {
  const base: Scene = {
    id: 0, campaignId, name, mapUrl, mapWidth: width, mapHeight: height,
    gridPx: 70, offsetX: 0, offsetY: 0, ftPerCell: 5, gridType: 'square', gridColor: '#c9a85c', gridOpacity: 0.35,
    layers: { map: true, grid: true, secret: true, tokens: true, fog: true },
    fog: [], tokens: [], drawings: [],
  };
  const info = db.prepare('INSERT INTO scenes (campaign_id, name, data) VALUES (?, ?, ?)')
    .run(campaignId, name, JSON.stringify(base));
  const scene = { ...base, id: Number(info.lastInsertRowid) };
  saveScene(scene);
  return scene;
}

/** What a given viewer may receive. Players never get GM-only tokens, secret-layer
 *  items, whisper-only drawings; the fog stays as the GM painted it. */
export function viewFor(scene: Scene, role: Role, characterId: number | null): Scene {
  if (role === 'gm') return scene;
  return {
    ...scene,
    tokens: scene.tokens.filter(t => !t.hidden && t.layer !== 'secret'),
    drawings: scene.drawings.filter(d => !d.gmOnly),
    layers: { ...scene.layers, secret: false },
  };
}

/** Whether a viewer may receive a chat entry: GMs see everything; a whisper ('gm') reaches a player only if they wrote it. */
export function canSeeChat(entry: ChatEntry, role: Role, name: string): boolean {
  return entry.visibility !== 'gm' || role === 'gm' || name === entry.author;
}

/** A campaign's chat history as one viewer may see it: of the newest CHAT_CAP rows, the visible ones, oldest first. */
export function chatRows(campaignId: number, role: Role, name: string, limit = CHAT_CAP): ChatEntry[] {
  const rows = db.prepare('SELECT data FROM chat WHERE campaign_id = ? ORDER BY id DESC LIMIT ?')
    .all(campaignId, limit) as { data: string }[];
  return rows.map(r => json<ChatEntry>(r.data)).filter(e => canSeeChat(e, role, name)).reverse();
}

export function addChat(campaignId: number, entry: Omit<ChatEntry, 'id' | 'ts'>): ChatEntry {
  return db.transaction(() => {
    const full = { ...entry, id: 0, ts: Date.now() } as ChatEntry;
    const info = db.prepare('INSERT INTO chat (campaign_id, data) VALUES (?, ?)').run(campaignId, JSON.stringify(full));
    full.id = Number(info.lastInsertRowid);
    db.prepare('UPDATE chat SET data = ? WHERE id = ?').run(JSON.stringify(full), full.id);
    // Keep only the campaign's newest CHAT_CAP rows; both placeholders get the same campaign so others are untouched.
    db.prepare('DELETE FROM chat WHERE campaign_id = ? AND id NOT IN (SELECT id FROM chat WHERE campaign_id = ? ORDER BY id DESC LIMIT ?)')
      .run(campaignId, campaignId, CHAT_CAP);
    return full;
  })();
}

export function getCombat(campaignId: number): Combat {
  const row = db.prepare('SELECT data FROM combat WHERE campaign_id = ?').get(campaignId) as { data: string } | undefined;
  return row ? json<Combat>(row.data) : { active: false, round: 0, turn: 0, entries: [] };
}

export function saveCombat(campaignId: number, c: Combat): void {
  db.prepare(`INSERT INTO combat (campaign_id, data) VALUES (?, ?)
              ON CONFLICT(campaign_id) DO UPDATE SET data = excluded.data`)
    .run(campaignId, JSON.stringify(c));
}

/** Ids of a scene's tokens that no other scene of the campaign holds (the scene itself may already be deleted). */
export function tokensOnlyIn(scene: Scene | null, campaignId: number): Set<string> {
  const ids = new Set((scene?.tokens ?? []).map(t => t.id));
  const rows = db.prepare('SELECT data FROM scenes WHERE campaign_id = ? AND id != ?').all(campaignId, scene?.id ?? 0) as { data: string }[];
  for (const r of rows) for (const t of json<Scene>(r.data).tokens) ids.delete(t.id);
  return ids;
}

/**
 * Combat without the entries of the given tokens; the same object when none of them is in it. The current turn
 * stays with the same combatant; if that one is removed it passes to the next remaining entry, wrapping to the
 * top of the order (and the next round) as combat:next does.
 */
export function dropCombatants(c: Combat, tokenIds: Set<string>): Combat {
  const entries = c.entries.filter(e => !tokenIds.has(e.tokenId));
  if (entries.length === c.entries.length) return c;
  const current = c.entries[c.turn];
  // Entries before the current one that remain: the current entry's new index, or the next remaining one's.
  let turn = c.entries.slice(0, c.turn).filter(e => !tokenIds.has(e.tokenId)).length;
  let round = c.round;
  if (current && tokenIds.has(current.tokenId) && turn >= entries.length && entries.length) { turn = 0; round += 1; }
  return { ...c, round, turn: entries.length ? Math.min(turn, entries.length - 1) : 0, entries };
}

/** Highest initiative first; ties keep insertion order (SRD suggests DEX tie-break, we keep it simple). */
export function sortEntries(entries: CombatEntry[]): CombatEntry[] {
  return [...entries].sort((a, b) => b.initiative - a.initiative);
}

export function getCharacters(campaignId: number): CharacterRecord[] {
  const rows = db.prepare('SELECT id, campaign_id, owner, updated_at, data FROM characters WHERE campaign_id = ? ORDER BY id')
    .all(campaignId) as { id: number; campaign_id: number; owner: string; updated_at: number; data: string }[];
  return rows.map(toRecord);
}

export function getCharacter(id: number): CharacterRecord | null {
  const r = db.prepare('SELECT id, campaign_id, owner, updated_at, data FROM characters WHERE id = ?')
    .get(id) as { id: number; campaign_id: number; owner: string; updated_at: number; data: string } | undefined;
  return r ? toRecord(r) : null;
}

function toRecord(r: { id: number; campaign_id: number; owner: string; updated_at: number; data: string }): CharacterRecord {
  return { id: r.id, campaignId: r.campaign_id, owner: r.owner, updatedAt: r.updated_at, data: normalizeCharacter(json<Partial<CharacterData>>(r.data)) };
}

export function saveCharacter(id: number, data: CharacterData): void {
  db.prepare('UPDATE characters SET data = ?, updated_at = ? WHERE id = ?')
    .run(JSON.stringify(data), Date.now(), id);
}

/** Keeps every token that represents a character in step with the sheet (HP, AC, name, portrait).
 *  Returns the ids of scenes that changed so the caller can broadcast them. */
export function syncCharacterTokens(rec: CharacterRecord, refs: RefData): number[] {
  const derived = deriveCharacter(rec.data, refs);
  const rows = db.prepare('SELECT id, data FROM scenes WHERE campaign_id = ?')
    .all(rec.campaignId) as { id: number; data: string }[];
  const changed: number[] = [];
  for (const row of rows) {
    const scene = json<Scene>(row.data);
    let dirty = false;
    for (const t of scene.tokens) {
      if (t.kind !== 'pc' || t.refId !== String(rec.id)) continue;
      const next = { name: rec.data.name || t.name, hp: rec.data.hpCurrent, maxHp: derived.maxHp, portrait: rec.data.portrait, conditions: [...rec.data.conditions] };
      // Most sheet edits (notes, spells, inventory) leave the token as it was: then the scene is not resent.
      if (next.name === t.name && next.hp === t.hp && next.maxHp === t.maxHp && next.portrait === t.portrait
        && next.conditions.join('\u0000') === (t.conditions ?? []).join('\u0000')) continue;
      Object.assign(t, next);
      dirty = true;
    }
    if (dirty) {
      db.prepare('UPDATE scenes SET data = ? WHERE id = ?').run(JSON.stringify(scene), row.id);
      changed.push(row.id);
    }
  }
  return changed;
}

export function newTokenId(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function clampToken(t: Token): Token {
  t.size = (t.size === 2 || t.size === 3 ? t.size : 1) as 1 | 2 | 3;
  t.x = Math.round(t.x);
  t.y = Math.round(t.y);
  return t;
}
