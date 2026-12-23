// Campaign state operations shared by REST and socket handlers, plus the
// per-role view filter (the server, not the client, decides what a player may see).
import { db, json } from './db';
import type {
  Scene, SceneSummary, Token, Role, Combat, ChatEntry, CharacterRecord, CharacterData,
  RefData, HpBars, Explored, FogOp,
} from '../shared/types';
import { CHAT_CAP, DEFAULT_HP_BARS } from '../shared/types';
import { deriveCharacter, normalizeCharacter } from '../shared/character';
import { readCombat } from '../shared/initiative';
import { clearOfFog, darkvisionFeet, emptyMask, encodeMask, fillFogShape, fillPolygon, litAreas, playerSight, tokenInSight, type Mask } from '../shared/vision';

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
    layers: { map: true, grid: true, tokens: true, fog: true },
    fog: [], tokens: [], drawings: [],
  };
  const info = db.prepare('INSERT INTO scenes (campaign_id, name, data) VALUES (?, ?, ?)')
    .run(campaignId, name, JSON.stringify(base));
  const scene = { ...base, id: Number(info.lastInsertRowid) };
  saveScene(scene);
  return scene;
}

/** What a given viewer may receive. Players never get GM-only tokens, secret-layer items, whisper-only drawings or
 *  walls; the fog stays as the GM painted it. In a dynamic-fog scene a player also gets only the tokens in their
 *  characters' sight (PC tokens always), plus that sight as `sight`. The GM gets the scene with the sight of all
 *  player characters together. Both get the explored areas. `refs` gives the characters' darkvision. */
export function viewFor(scene: Scene, role: Role, characterId: number | null, refs?: RefData): Scene {
  const sights = sceneSights(scene, refs);
  const explored = exploredOf(scene);
  if (role === 'gm') return { ...scene, sight: sights.party(), explored };
  const bars = campaignHpBars(scene.campaignId);
  const vision = sights.own(characterId);
  const { walls: _walls, ...rest } = scene;
  return {
    ...rest,
    tokens: scene.tokens.filter(t => playerCanSee(scene, t, vision)).map(t => tokenFor(t, role, bars)),
    drawings: scene.drawings.filter(d => !d.gmOnly),
    sight: vision,
    explored,
  };
}

/** A player's visibility polygons in a dynamic-fog scene; null when the scene has no dynamic fog. `lit`: the scene's
 *  litAreas, when the caller computes it once for several players. */
export function playerVision(scene: Scene, characterId: number | null, refs?: RefData, lit?: ReturnType<typeof litAreas>): number[][] | null {
  if (!scene.vision) return null;
  const rec = characterId !== null && refs ? getCharacter(characterId) : null;
  const dv = rec && refs && rec.campaignId === scene.campaignId ? darkvisionFeet(rec.data, refs) : 0;
  return playerSight(scene, characterId, dv, lit);
}

/** Whether other viewers may learn what a PC token sees: not while it is hidden or on the secret layer. */
const sharesSight = (t: Token) => !t.hidden && t.layer !== 'secret';

/** Ids of the characters whose sight the GM is shown and whose explored areas everyone shares: those of the scene's
 *  PC tokens, whoever is connected. */
export function partyIds(scene: Scene): number[] {
  return [...new Set(scene.tokens.filter(t => t.kind === 'pc' && t.refId && sharesSight(t)).map(t => Number(t.refId)))].filter(Number.isInteger);
}

/**
 * Sight in one state of a scene, each character's computed on first use and kept, so one change computes it once for
 * all viewers. `own`: what a player gets (null: no dynamic fog). `shared`: a character's sight without its hidden and
 * secret-layer tokens. `party`: the shared sight of every player character (null: no dynamic fog).
 */
export function sceneSights(scene: Scene, refs?: RefData) {
  let lit: ReturnType<typeof litAreas> | undefined;
  const memo = (from: Scene) => {
    const known = new Map<number | null, number[][] | null>();
    return (id: number | null) => {
      if (!known.has(id)) known.set(id, playerVision(from, id, refs, scene.vision ? (lit ??= litAreas(scene)) : undefined));
      return known.get(id)!;
    };
  };
  const own: (id: number | null) => number[][] | null = memo(scene);
  const concealed = new Set(scene.tokens.filter(t => t.kind === 'pc' && !sharesSight(t)).map(t => t.refId));
  const open = memo({ ...scene, tokens: scene.tokens.filter(t => t.kind !== 'pc' || sharesSight(t)) });
  const shared = (id: number): number[][] => (concealed.has(String(id)) ? open(id) : own(id)) ?? [];
  return { own, shared, party: () => (scene.vision ? partyIds(scene).flatMap(shared) : null) };
}

// ----- explored areas (table `explored`) -----
/** A scene's stored mask; null when there is none, or it was made for a map of another size. */
function loadMask(scene: Scene): Mask | null {
  const row = db.prepare('SELECT w, h, bits FROM explored WHERE scene_id = ?').get(scene.id) as Mask | undefined;
  const size = emptyMask(scene.mapWidth, scene.mapHeight);
  return row && row.w === size.w && row.h === size.h ? row : null;
}

function saveMask(sceneId: number, m: Mask): void {
  db.prepare(`INSERT INTO explored (scene_id, w, h, bits) VALUES (?, ?, ?, ?)
              ON CONFLICT(scene_id) DO UPDATE SET w = excluded.w, h = excluded.h, bits = excluded.bits`)
    .run(sceneId, m.w, m.h, Buffer.from(m.bits));
}

/** A scene's explored areas as viewers receive them; null without dynamic fog or when nothing is explored. */
export function exploredOf(scene: Scene): Explored | null {
  const m = scene.vision ? loadMask(scene) : null;
  return m && encodeMask(m);
}

/** Adds sight to a scene's explored areas. Returns the newly explored cells, or null (nothing written) when there are none. */
export function addExplored(scene: Scene, sight: number[][]): Explored | null {
  if (!sight.length) return null;
  const fresh = emptyMask(scene.mapWidth, scene.mapHeight);
  for (const poly of sight) fillPolygon(fresh, poly, scene.mapWidth, scene.mapHeight);
  const all = loadMask(scene) ?? emptyMask(scene.mapWidth, scene.mapHeight);
  let any = false;
  for (let i = 0; i < fresh.bits.length; i++) {
    fresh.bits[i] &= ~all.bits[i];
    if (!fresh.bits[i]) continue;
    any = true;
    all.bits[i] |= fresh.bits[i];
  }
  if (!any) return null;
  saveMask(scene.id, all);
  return encodeMask(fresh);
}

/** Takes the area of a fog shape out of a scene's explored areas. Whether any of it was explored. */
export function hideExplored(scene: Scene, shape: FogOp['shape']): boolean {
  const all = loadMask(scene);
  if (!all) return false;
  const cut = emptyMask(scene.mapWidth, scene.mapHeight);
  fillFogShape(cut, shape, scene.mapWidth, scene.mapHeight);
  if (!cut.bits.some((b, i) => b & all.bits[i])) return false;
  for (let i = 0; i < all.bits.length; i++) all.bits[i] &= ~cut.bits[i];
  saveMask(scene.id, all);
  return true;
}

export function clearExplored(sceneId: number): void {
  db.prepare('DELETE FROM explored WHERE scene_id = ?').run(sceneId);
}

/** Whether a player receives a token: never hidden or secret ones; under dynamic fog (`vision` not null) only PC
 *  tokens and tokens in sight. */
export function playerCanSee(scene: Scene, t: Token, vision: number[][] | null): boolean {
  if (t.hidden || t.layer === 'secret') return false;
  return vision === null || t.kind === 'pc' || tokenInSight(scene, t, vision);
}

/** Reads a stored HP-bar setting; anything missing or malformed falls back to the default (bar shown). */
export function parseHpBars(raw: string | null | undefined): HpBars {
  let v: Record<string, unknown> = {};
  try { const o = JSON.parse(raw ?? '{}'); if (o && typeof o === 'object') v = o; } catch { /* default */ }
  const flag = (k: keyof HpBars) => typeof v[k] === 'boolean' ? v[k] as boolean : DEFAULT_HP_BARS[k];
  return { pc: flag('pc'), npc: flag('npc'), monster: flag('monster'), hideAll: flag('hideAll') };
}

export function campaignHpBars(campaignId: number): HpBars {
  const r = db.prepare('SELECT hp_bars FROM campaigns WHERE id = ?').get(campaignId) as { hp_bars: string } | undefined;
  return parseHpBars(r?.hp_bars);
}

/** A token as one viewer receives it: a player gets no hp or maxHp when the campaign hides that kind's HP bar. */
export function tokenFor(t: Token, role: Role, bars: HpBars): Token {
  if (role === 'gm' || (!bars.hideAll && bars[t.kind])) return t;
  return t.hp === null && t.maxHp === null ? t : { ...t, hp: null, maxHp: null };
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

export interface Placed { token: Token; scene: Scene }

/** The campaign's tokens with these ids and the scene each is in: `known` (a scene already loaded) first, then the live
 *  scene, then the others, no further than needed. */
export function findTokens(campaignId: number, ids: Iterable<string>, known?: Scene): Map<string, Placed> {
  const want = new Set(ids);
  const found = new Map<string, Placed>();
  const take = (scene: Scene) => {
    for (const token of scene.tokens) if (want.delete(token.id)) found.set(token.id, { token, scene });
  };
  if (known) take(known);
  if (!want.size) return found;
  const rows = db.prepare(`SELECT s.data FROM scenes s JOIN campaigns c ON c.id = s.campaign_id
                           WHERE s.campaign_id = ? AND s.id != ? ORDER BY s.id = c.active_scene_id DESC, s.id`);
  for (const r of rows.iterate(campaignId, known?.id ?? 0) as IterableIterator<{ data: string }>) {
    take(json<Scene>(r.data));
    if (!want.size) break;
  }
  return found;
}

export function getCombat(campaignId: number): Combat {
  const row = db.prepare('SELECT data FROM combat WHERE campaign_id = ?').get(campaignId) as { data: string } | undefined;
  const raw = row ? json<{ entries?: { tokenId: string }[] }>(row.data) : null;
  const legacy = raw?.entries?.length ? findTokens(campaignId, raw.entries.map(e => e.tokenId)) : null;
  return readCombat(raw, id => legacy?.get(id)?.token);
}

/** Whether the turn tracker may show a player this token: one they receive and that the manual fog, which only the
 *  canvas paints over tokens, does not cover. Player characters always, unless the GM hides them. */
export function trackerShows(scene: Scene, t: Token, vision: number[][] | null): boolean {
  if (!playerCanSee(scene, t, vision)) return false;
  return t.kind === 'pc' || (scene.layers.tokens && (vision !== null || clearOfFog(scene, t)));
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
