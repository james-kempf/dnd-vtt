// Entry point: Express (REST + uploads + static client) and Socket.io (live table sync).
// Binds 0.0.0.0 so other devices on the LAN can open http://<host-ip>:3001.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import multer from 'multer';
import { Server, type Socket } from 'socket.io';
import { db, json, ROOT, UPLOAD_DIR } from './db';
import { seedReference } from './seed';
import { campaignRefs, forgetCampaignRefs, getHomebrew, listCustomMonsters, listHomebrew, loadRefs } from './refs';
import * as game from './game';
import { roll, describe, isValidExpression, type RollMode, type RollResult } from '../shared/dice';
import { deriveCharacter, newCharacterData, normalizeCharacter } from '../shared/character';
import { applyXpAward, guardCharacterSave, parseXpAward } from '../shared/rules';
import { isRuleset, monstersForRuleset, withRuleset } from '../shared/ruleset';
import { isDrawColor, legacyDrawColor } from '../shared/drawColors';
import { chatListing, isListingType } from '../shared/listing';
import { CONTENT_SCHEMAS, isContentType, newHomebrewId, validateContent } from '../shared/content';
import { addToCombat, bundleKey, dropMembers, emptyCombat, isDown, moveTurn, playerCombat, rejoinMember, setInitiative, splitMember, stepTurn, turnName } from '../shared/initiative';
import type {
  CampaignSummary, CharacterData, ChatEntry, ClassDef, Combat, CombatTurn, ContentEntry, ContentType, Drawing, FogOp, HomebrewOptionGroup, HomebrewSubclass, MonsterDef, Role,
  Scene, SoundAsset, Snapshot, Token, Wall,
} from '../shared/types';
import { isDiceThemeId } from '../shared/types';
import { doorTolerance, fillDoor, placeDoor } from '../shared/walls';

const PORT = Number(process.env.PORT ?? 3001);
const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5e6, cors: { origin: true } });

// First-run: populate reference tables from data/seed/*.json.
seedReference(false);
const refs = loadRefs();
/** The reference data a campaign plays with: the SRD plus its homebrew, FULL (never the ruleset view: derivation must
 *  not change when the ruleset does) and stamped with the campaign's ruleset for the engine's rule switches. */
const refsOf = (campaignId: number | null) => withRuleset(campaignRefs(refs, campaignId), campaignId ? campaignSummary(campaignId)?.ruleset : undefined);

app.use(express.json({ limit: '5mb' }));

// ----- uploads (battlemaps, portraits, audio) -----
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (_req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase()),
  }),
  limits: { fileSize: 60 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /^(image|audio)\//.test(file.mimetype)),
});
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '1h' }));
app.post('/api/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Only image or audio files are accepted.' });
  res.json({ url: `/uploads/${req.file.filename}`, kind: req.file.mimetype.split('/')[0] });
});

// ----- reference + monsters -----
// With ?campaignId, that campaign's homebrew is merged in (marked source: 'homebrew').
app.get('/api/ref', (req, res) => {
  const cid = Number(req.query.campaignId) || null;
  // Full refs without the ruleset stamp: the client stamps from its campaign, so campaign:updated never leaves it stale.
  res.json(campaignRefs(refs, cid && campaignSummary(cid) ? cid : null));
});
app.get('/api/derive/:id', (req, res) => {
  const rec = game.getCharacter(Number(req.params.id));
  if (!rec) return res.status(404).json({ error: 'Not found' });
  res.json(deriveCharacter(rec.data, refsOf(rec.campaignId)));
});
app.get('/api/monsters', (req, res) => {
  const campaignId = req.query.campaignId ? Number(req.query.campaignId) : null;
  const rows = db.prepare('SELECT id, campaign_id, data FROM monsters WHERE campaign_id IS NULL OR campaign_id = ? ORDER BY id')
    .all(campaignId) as { id: string; campaign_id: number | null; data: string }[];
  const q = String(req.query.q ?? '').toLowerCase();
  const cr = req.query.cr ? String(req.query.cr) : '';
  const type = String(req.query.type ?? '').toLowerCase();
  // The campaign's ruleset decides which seed monsters are listed (2014: no 2024 books; 2024: -2024 twins); custom ones always are.
  const ruleset = campaignId ? campaignSummary(campaignId)?.ruleset : undefined;
  const list = monstersForRuleset(rows.map(r => ({ ...json<MonsterDef>(r.data), id: r.id, campaignId: r.campaign_id })), ruleset)
    .filter(m => !q || m.name.toLowerCase().includes(q))
    .filter(m => !cr || m.cr === cr)
    .filter(m => !type || m.type.toLowerCase().startsWith(type))
    // By name (ties keep id order): custom ids are random and some seed ids differ from their names.
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }));
  res.json(list);
});
app.post('/api/campaigns/:id/monsters', (req, res) => {
  const campaignId = Number(req.params.id);
  if (!campaignSummary(campaignId)) return res.status(404).json({ error: 'Campaign not found' });
  const r = writeContent(campaignId, 'monster', null, req.body);
  if ('errors' in r) return res.status(400).json({ error: 'Some fields need fixing.', errors: r.errors });
  res.json(r.entry.data);
});
app.delete('/api/campaigns/:id/monsters/:mid', (req, res) => {
  const campaignId = Number(req.params.id);
  const info = db.prepare('DELETE FROM monsters WHERE id = ? AND campaign_id = ?').run(req.params.mid, campaignId);
  if (info.changes) contentChanged(campaignId, 'monster', req.params.mid);
  res.json({ ok: true });
});

// ----- homebrew content (shared/content.ts) -----
// Open to everyone at the table, like custom monsters: identity is self-declared, so a role check would not
// protect anything. Every write is validated with the shared schema; ids are assigned here.
type Written = { entry: ContentEntry } | { errors: Record<string, string> };

/** Validates and stores one entry (new when `id` is null). Monsters go to the monsters table. */
function writeContent(campaignId: number, type: ContentType, id: string | null, data: unknown): Written {
  const entryId = id ?? (type === 'monster' ? `custom-${crypto.randomUUID().slice(0, 8)}` : newHomebrewId());
  const r = validateContent(type, data, { id: entryId, refs: refsOf(campaignId) });
  if (!r.ok) return { errors: r.errors };
  const now = Date.now();
  if (type === 'monster') {
    const m = { ...(r.value as MonsterDef), campaignId };
    db.prepare(`INSERT INTO monsters (id, campaign_id, data) VALUES (?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET data = excluded.data`).run(entryId, campaignId, JSON.stringify(m));
  } else {
    // A homebrew class takes its subclasses from subclass entries; a copied seed list would be dead weight.
    const value: Record<string, unknown> = { ...r.value };
    if (type === 'class') delete value.subclasses;
    db.prepare(`INSERT INTO homebrew (id, campaign_id, type, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET name = excluded.name, data = excluded.data, updated_at = excluded.updated_at`)
      .run(entryId, campaignId, type, value.name, JSON.stringify(value), now, now);
  }
  contentChanged(campaignId, type, entryId);
  const entry = type === 'monster'
    ? listCustomMonsters(campaignId).find(e => e.id === entryId)!
    : getHomebrew(campaignId, entryId)!;
  return { entry };
}

/** Drops the campaign's merged refs and tells its table to refetch them. */
function contentChanged(campaignId: number, type: ContentType, id: string) {
  forgetCampaignRefs(campaignId);
  io.to(`campaign:${campaignId}`).emit('content:changed', { type, id });
}

/** Who uses an entry: characters, and (for an option group) other homebrew entries. Deleting it would leave them without it. */
interface InUse { characters: string[]; entries: string[] }

/** Option ids a character has chosen at any level (Fighting Style, invocations). */
const chosenOptions = (d: CharacterData) => new Set((d.levels ?? []).flatMap(l => Object.values(l.options ?? {}).flat()));

function contentInUse(campaignId: number, e: ContentEntry): InUse {
  const chars = game.getCharacters(campaignId);
  const names = (cs: typeof chars) => cs.map(c => c.data.name || 'Unnamed');
  if (e.type === 'option') {
    // A character's chosen options, a homebrew feature's choice naming this group, or entries joining it.
    const ids = new Set((e.data as HomebrewOptionGroup).options.map(o => o.id));
    const entries = listHomebrew(campaignId).filter(x => x.id !== e.id && (
      x.type === 'option' ? (x.data as HomebrewOptionGroup).group === e.id
        : x.type === 'class' || x.type === 'subclass'
          ? ((x.type === 'class' ? (x.data as ClassDef).progression : (x.data as HomebrewSubclass).features) ?? []).some(f => f.choice?.group === e.id)
          : false
    )).map(x => `${x.name} (${CONTENT_SCHEMAS[x.type].label.toLowerCase()})`);
    return { characters: names(chars.filter(c => [...chosenOptions(c.data)].some(id => ids.has(id)))), entries };
  }
  if (e.type === 'condition') {
    // Active on a sheet or on a token: neither could take it off once the condition is gone.
    const characters = names(chars.filter(c => c.data.conditions?.includes(e.id)));
    const rows = db.prepare('SELECT data FROM scenes WHERE campaign_id = ?').all(campaignId) as { data: string }[];
    const tokens = rows.flatMap(r => {
      const sc = json<Scene>(r.data);
      return sc.tokens.filter(t => t.conditions?.includes(e.id) && !(t.kind === 'pc' && characters.includes(t.name))).map(t => `${t.name} (token in ${sc.name})`);
    });
    return { characters, entries: [...new Set(tokens)] };
  }
  // Equipment sits in a character's inventory by id (or as the base of a generic magic item).
  if (e.type === 'weapon' || e.type === 'armor' || e.type === 'gear') return { characters: names(chars.filter(c => c.data.inventory?.some(i => i.ref === e.id || i.base === e.id))), entries: [] };
  const field = ({ class: 'className', race: 'race', background: 'background', subclass: 'subclass' } as Partial<Record<ContentType, keyof CharacterData>>)[e.type];
  if (!field) return { characters: [], entries: [] };
  // A later class (multiclassing) and its subclass are on the level records.
  const onRecord = (c: CharacterData) => (c.levels ?? []).some(r => (e.type === 'class' && r.classId === e.id) || (e.type === 'subclass' && r.subclass === e.id));
  return { characters: names(chars.filter(c => c.data[field] === e.id || ((e.type === 'class' || e.type === 'subclass') && onRecord(c.data)))), entries: [] };
}

/** "Aria, Bo use this race. Change those characters first." `null` when nothing uses it. */
function inUseError(u: InUse, label: string, tail = ''): string | null {
  const all = [...u.characters, ...u.entries];
  if (!all.length) return null;
  const one = all.length === 1;
  const what = u.entries.length ? (one ? 'it' : 'them') : one ? 'that character' : 'those characters';
  return `${all.join(', ')} ${one ? 'uses' : 'use'} this ${label}. Change ${what} first${tail}.`;
}

/** The campaign's entry with this id, homebrew or custom monster. */
const findContent = (campaignId: number, id: string): ContentEntry | null =>
  getHomebrew(campaignId, id) ?? listCustomMonsters(campaignId).find(m => m.id === id) ?? null;

app.get('/api/campaigns/:id/content', (req, res) => {
  const campaignId = Number(req.params.id);
  if (!campaignSummary(campaignId)) return res.status(404).json({ error: 'Campaign not found' });
  res.json([...listHomebrew(campaignId), ...listCustomMonsters(campaignId)]);
});
app.post('/api/campaigns/:id/content', (req, res) => {
  const campaignId = Number(req.params.id);
  if (!campaignSummary(campaignId)) return res.status(404).json({ error: 'Campaign not found' });
  const type = req.body?.type;
  if (!isContentType(type)) return res.status(400).json({ error: 'Unknown content type.' });
  const r = writeContent(campaignId, type, null, req.body?.data);
  if ('errors' in r) return res.status(400).json({ error: 'Some fields need fixing.', errors: r.errors });
  res.json(r.entry);
});
app.put('/api/campaigns/:id/content/:eid', (req, res) => {
  const campaignId = Number(req.params.id);
  const existing = findContent(campaignId, req.params.eid);
  if (!existing) return res.status(404).json({ error: 'That entry no longer exists.' });
  // A character's subclass must belong to its class: moving a subclass in use to another class would drop its
  // features from their sheets (the same rule as deleting it).
  if (existing.type === 'subclass' && req.body?.data?.classId !== (existing.data as HomebrewSubclass).classId) {
    const error = inUseError(contentInUse(campaignId, existing), 'subclass', ', or keep its class');
    if (error) return res.status(409).json({ error });
  }
  if (existing.type === 'option') {
    // Moving the options to another group (or making a group a joiner) takes them from where they are used.
    const old = existing.data as HomebrewOptionGroup;
    const group: unknown = req.body?.data?.group;
    if ((typeof group === 'string' && group ? group : undefined) !== (old.group || undefined)) {
      const error = inUseError(contentInUse(campaignId, existing), 'class option group', ', or keep its group');
      if (error) return res.status(409).json({ error });
    }
    // Removing an option a character chose would leave the raw id on their sheet.
    const kept = new Set((Array.isArray(req.body?.data?.options) ? req.body.data.options as unknown[] : [])
      .map(o => (o && typeof o === 'object' ? (o as { id?: unknown }).id : undefined)).filter((id): id is string => typeof id === 'string'));
    const chars = game.getCharacters(campaignId).map(c => ({ name: c.data.name || 'Unnamed', chosen: chosenOptions(c.data) }));
    const lost = old.options.filter(o => !kept.has(o.id) && chars.some(c => c.chosen.has(o.id)));
    const users = chars.filter(c => lost.some(o => c.chosen.has(o.id))).map(c => c.name);
    if (users.length) {
      const one = users.length === 1;
      return res.status(409).json({ error: `${users.join(', ')} ${one ? 'has' : 'have'} chosen ${lost.map(o => o.name).join(', ')}. Change ${one ? 'that character' : 'those characters'} first, or keep ${lost.length === 1 ? 'that option' : 'those options'}.` });
    }
    // A homebrew feature whose choice lists a removed option would offer fewer at Level Up and fail its next save.
    const removed = old.options.filter(o => !kept.has(o.id));
    const entries = listHomebrew(campaignId).filter(x => x.type === 'class' || x.type === 'subclass')
      .filter(x => ((x.type === 'class' ? (x.data as ClassDef).progression : (x.data as HomebrewSubclass).features) ?? [])
        .some(f => f.choice?.options?.some(id => removed.some(o => o.id === id))))
      .map(x => `${x.name} (${CONTENT_SCHEMAS[x.type].label.toLowerCase()})`);
    const error = inUseError({ characters: [], entries }, 'class option group', `, or keep ${removed.map(o => o.name).join(', ')}`);
    if (error) return res.status(409).json({ error });
  }
  const r = writeContent(campaignId, existing.type, existing.id, req.body?.data);
  if ('errors' in r) return res.status(400).json({ error: 'Some fields need fixing.', errors: r.errors });
  res.json(r.entry);
});
app.delete('/api/campaigns/:id/content/:eid', (req, res) => {
  const campaignId = Number(req.params.id);
  const e = findContent(campaignId, req.params.eid);
  if (!e) return res.json({ ok: true });
  const error = inUseError(contentInUse(campaignId, e), CONTENT_SCHEMAS[e.type].label.toLowerCase());
  if (error) return res.status(409).json({ error });
  if (e.type === 'class') {
    const subs = listHomebrew(campaignId).filter(s => s.type === 'subclass' && (s.data as { classId: string }).classId === e.id);
    if (subs.length) return res.status(409).json({ error: `Delete its subclasses first: ${subs.map(s => s.name).join(', ')}.` });
  }
  if (e.type === 'monster') db.prepare('DELETE FROM monsters WHERE id = ? AND campaign_id = ?').run(e.id, campaignId);
  else db.prepare('DELETE FROM homebrew WHERE id = ? AND campaign_id = ?').run(e.id, campaignId);
  contentChanged(campaignId, e.type, e.id);
  res.json({ ok: true });
});

// ----- campaigns -----
function campaignSummary(id: number): CampaignSummary | null {
  const r = db.prepare('SELECT id, name, created_at, active_scene_id, ruleset, hp_bars FROM campaigns WHERE id = ?')
    .get(id) as { id: number; name: string; created_at: number; active_scene_id: number | null; ruleset: string; hp_bars: string } | undefined;
  return r ? {
    id: r.id, name: r.name, createdAt: r.created_at, activeSceneId: r.active_scene_id,
    ruleset: isRuleset(r.ruleset) ? r.ruleset : '2014', hpBars: game.parseHpBars(r.hp_bars),
  } : null;
}
app.get('/api/campaigns', (_req, res) => {
  const rows = db.prepare('SELECT id FROM campaigns ORDER BY created_at DESC').all() as { id: number }[];
  res.json(rows.map(r => campaignSummary(r.id)));
});
app.post('/api/campaigns', (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 80) || 'New Campaign';
  // New campaigns default to the 2024 rules; the column default '2014' is only for rows that predate the column.
  const ruleset = req.body?.ruleset ?? '2024';
  if (!isRuleset(ruleset)) return res.status(400).json({ error: "Ruleset must be '2014' or '2024'." });
  const info = db.prepare('INSERT INTO campaigns (name, created_at, ruleset) VALUES (?, ?, ?)').run(name, Date.now(), ruleset);
  const id = Number(info.lastInsertRowid);
  const scene = game.createScene(id, 'Opening Scene', null);
  db.prepare('UPDATE campaigns SET active_scene_id = ? WHERE id = ?').run(scene.id, id);
  res.json(campaignSummary(id));
});
app.delete('/api/campaigns/:id', (req, res) => {
  const id = Number(req.params.id);
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(id);
  forgetCampaignRefs(id);
  // Anyone still at that table is sent out: their session no longer points at a campaign, so later
  // actions get "Join a campaign first." instead of writing rows for a campaign that is gone.
  for (const s of campaignSessions(id)) s.campaignId = null;
  io.to(`campaign:${id}`).emit('campaign:deleted', { campaignId: id });
  io.in(`campaign:${id}`).socketsLeave(`campaign:${id}`);
  res.json({ ok: true });
});
app.get('/api/campaigns/:id', (req, res) => {
  const id = Number(req.params.id);
  const c = campaignSummary(id);
  if (!c) return res.status(404).json({ error: 'Campaign not found' });
  res.json({
    campaign: c,
    // Unauthenticated, so no role: send the player view.
    scenes: game.listScenesFor(id, 'player'),
    characters: game.getCharacters(id),
    sounds: db.prepare('SELECT id, campaign_id AS campaignId, name, url FROM sounds WHERE campaign_id = ? ORDER BY id').all(id),
  });
});

// Scenes, character deletion and sounds are changed over the socket only, where the caller's role is known.
// ----- characters (REST create; live edits and deletion go through the socket) -----
app.post('/api/campaigns/:id/characters', (req, res) => {
  const campaignId = Number(req.params.id);
  // No auth here, so the level and XP the client sends are ignored: level 1, 0 XP; XP then comes from the GM.
  const data: CharacterData = newCharacterData(req.body?.data);
  const derived = deriveCharacter(data, refsOf(campaignId));
  data.hpCurrent = derived.maxHp;
  const info = db.prepare('INSERT INTO characters (campaign_id, owner, updated_at, data) VALUES (?, ?, ?, ?)')
    .run(campaignId, String(req.body?.owner ?? 'Unknown'), Date.now(), JSON.stringify(data));
  const rec = game.getCharacter(Number(info.lastInsertRowid));
  res.json(rec);
  broadcastCharacters(campaignId);
});

// ----- static client (production build) -----
const clientDist = path.join(ROOT, 'client', 'dist');
if (fs.existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get(/^\/(?!api|uploads|socket\.io).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
}

// =====================================================================
// Live session (Socket.io)
// =====================================================================
interface Session { socket: Socket; campaignId: number | null; role: Role; name: string; characterId: number | null; /** The combat view last sent, as JSON. */ combatSent?: string }
const sessions = new Map<string, Session>();

const campaignSessions = (campaignId: number) =>
  [...sessions.values()].filter(s => s.campaignId === campaignId);

function presence(campaignId: number) {
  return campaignSessions(campaignId).map(s => ({ name: s.name, role: s.role }));
}
function broadcastPresence(campaignId: number) {
  io.to(`campaign:${campaignId}`).emit('presence', presence(campaignId));
}
function broadcastCharacters(campaignId: number) {
  const list = game.getCharacters(campaignId);
  io.to(`campaign:${campaignId}`).emit('characters:list', list);
}

function broadcastSounds(campaignId: number) {
  io.to(`campaign:${campaignId}`).emit('sounds:list', listSounds(campaignId));
}
const listSounds = (campaignId: number) =>
  db.prepare('SELECT id, campaign_id AS campaignId, name, url FROM sounds WHERE campaign_id = ? ORDER BY id').all(campaignId) as SoundAsset[];

/** Who receives changes to a scene: the GM always, players only while it is the active scene. */
function sceneViewers(campaignId: number, sceneId: number): Session[] {
  const activeId = campaignSummary(campaignId)?.activeSceneId ?? null;
  return campaignSessions(campaignId).filter(s => s.role === 'gm' || sceneId === activeId);
}

/** Send a scene to everyone in the campaign, filtered by their role. */
function broadcastScene(campaignId: number, sceneId: number) {
  const scene = game.getScene(sceneId);
  for (const s of campaignSessions(campaignId)) {
    const isActive = s.role === 'gm' || (campaignSummary(campaignId)?.activeSceneId === sceneId);
    if (!isActive) continue;
    s.socket.emit('scene:state', scene ? viewOf(scene, s) : null);
  }
  syncCombat(campaignId, scene ?? undefined);
}

function broadcastSceneList(campaignId: number) {
  const active = campaignSummary(campaignId)?.activeSceneId ?? null;
  const byRole = { gm: game.listScenesFor(campaignId, 'gm'), player: game.listScenesFor(campaignId, 'player') };
  for (const s of campaignSessions(campaignId)) {
    s.socket.emit('scene:list', { activeSceneId: active, scenes: byRole[s.role] });
  }
}

/** A scene as one session may receive it (game.viewFor with the campaign's refs, for darkvision). */
const viewOf = (scene: Scene, s: Session): Scene => game.viewFor(scene, s.role, s.characterId, refsOf(scene.campaignId));
/** Every viewer's sight in a scene (game.sceneSights with the campaign's refs). */
const sightsOf = (scene: Scene) => game.sceneSights(scene, refsOf(scene.campaignId));
type Sights = ReturnType<typeof sightsOf>;
/** Fields of a scene:update patch that can change a player's sight (see shared/vision.ts). */
const SIGHT_KEYS = new Set<keyof Scene>(['vision', 'lighting', 'walls', 'gridPx', 'gridType', 'ftPerCell', 'mapWidth', 'mapHeight']);
const sameSight = (a: number[][] | null, b: number[][] | null) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Adds the sight of the given characters (default: all in the scene) to the explored areas and sends every viewer what
 * is new: cells only, never another player's sight, whose outline traces the walls. Only while the scene is the live
 * one, so preparing another scene explores nothing.
 */
function recordExplored(scene: Scene, ids = game.partyIds(scene), sights = sightsOf(scene)) {
  if (!scene.vision || campaignSummary(scene.campaignId)?.activeSceneId !== scene.id) return;
  const explored = game.addExplored(scene, ids.flatMap(sights.shared));
  if (explored) for (const s of sceneViewers(scene.campaignId, scene.id)) s.socket.emit('explored:added', { sceneId: scene.id, explored });
}

/** A character's sight is explored once it has stayed the same this long (a token at rest, not mid-drag). */
const EXPLORED_SETTLE_MS = 300;
/** Sight waiting to settle, by `${sceneId}:${characterId}`: per character, so one drag does not hold up another's. */
const settling = new Map<string, ReturnType<typeof setTimeout>>();
function settleExplored(sceneId: number, ids: number[]) {
  for (const id of ids) {
    const k = `${sceneId}:${id}`;
    clearTimeout(settling.get(k));
    settling.set(k, setTimeout(() => {
      settling.delete(k);
      // Timers run outside the socket handler's try: an error here must not end the process.
      try {
        const scene = game.getScene(sceneId);
        if (scene) recordExplored(scene, [id]);
      } catch (e) {
        console.error('[socket] recording explored areas failed:', e);
      }
    }, EXPLORED_SETTLE_MS));
  }
}

/**
 * Sends one token's change instead of the whole scene. `before` is the token as it was (null when new), `after`
 * as it is now (null when removed); `moved` sends a position-only change as token:moved where the viewer already had
 * the token. Each viewer gets the token while they may see it, a removal when it just left their view (hidden,
 * moved to the secret layer, out of sight, or deleted), and nothing when they never saw it. Under dynamic fog the
 * change can also move sight: a player's (see syncSight), and with it the GM's and the explored areas. `before` in the payload is the id of the next token this
 * viewer has, so a token coming into view lands at the same place in the draw order as in a fresh scene.
 */
function broadcastToken(campaignId: number, scene: Scene, before: Token | null, after: Token | null, moved = false, step?: { glide: number }) {
  // The scene as it was: the token's old state in its place (a removed one at the end: order does not matter here).
  const prev: Scene = {
    ...scene,
    tokens: after
      ? (before ? scene.tokens.map(t => (t.id === after.id ? before : t)) : scene.tokens.filter(t => t.id !== after.id))
      : [...scene.tokens, ...(before ? [before] : [])],
  };
  const bars = game.campaignHpBars(campaignId);
  const id = (after ?? before)?.id;
  const sightsWas = sightsOf(prev), sightsNow = sightsOf(scene);
  // In the dark, a token carrying light (before or after: covers lighting, dousing, hiding and moving it) changes
  // what it lights, and so every player's sight. Otherwise only the player whose own token it is.
  const lights = (scene.lighting ?? 'bright') === 'dark' && ((before?.light ?? 0) > 0 || (after?.light ?? 0) > 0);
  const own = (t: Token | null, s: Session) => !!t && t.kind === 'pc' && s.characterId !== null && t.refId === String(s.characterId);
  // The characters whose shared sight this may change, and those for whom it did.
  const may = !scene.vision ? [] : lights
    ? [...new Set([...game.partyIds(prev), ...game.partyIds(scene)])]
    : [...new Set([before, after].filter(t => t?.kind === 'pc' && t.refId).map(t => Number(t!.refId)))];
  const changed = may.filter(c => !sameSight(sightsWas.shared(c), sightsNow.shared(c)));
  for (const s of sceneViewers(campaignId, scene.id)) {
    const player = s.role !== 'gm' && !!scene.vision;
    // Sight that cannot have changed is computed once; the token itself is still checked against it below.
    const moves = player && (lights || own(before, s) || own(after, s));
    const now = player ? sightsNow.own(s.characterId) : null;
    const was = moves ? sightsWas.own(s.characterId) : now;
    const sawIt = !!before && (s.role === 'gm' || game.playerCanSee(prev, before, was));
    const seesIt = !!after && (s.role === 'gm' || game.playerCanSee(scene, after, now));
    if (seesIt && moved && sawIt) {
      s.socket.emit('token:moved', { sceneId: scene.id, id: after!.id, x: after!.x, y: after!.y, ...(step?.glide ? { glide: step.glide } : {}) });
    } else if (seesIt) {
      s.socket.emit('token:updated', { sceneId: scene.id, token: game.tokenFor(after!, s.role, bars), before: nextSeen(scene, after!.id, s, now) });
    } else if (sawIt) {
      s.socket.emit('token:removed', { sceneId: scene.id, id: before!.id });
    }
    if (moves) syncSight(s, prev, scene, was, now, id);
    if (s.role === 'gm' && changed.length) s.socket.emit('scene:updated', { sceneId: scene.id, patch: { sight: sightsNow.party() } });
  }
  // The token does not rest at the steps of a route, but each of them counts as explored.
  if (step) recordExplored(scene, may, sightsNow);
  else settleExplored(scene.id, changed);
  syncCombat(campaignId, scene, sightsNow);
}

/** token:path: time between steps of a route, and the most positions one route may hold. */
const PATH_STEP_MS = 150;
const PATH_MAX = 32;
/** Routes still running, by `${sceneId}:${tokenId}`: the timer of the next step. */
const paths = new Map<string, ReturnType<typeof setTimeout>>();
function stopPath(sceneId: number, tokenId: string) {
  const k = `${sceneId}:${tokenId}`;
  clearTimeout(paths.get(k));
  paths.delete(k);
}

/** Moves a token through `steps` one at a time, broadcast like token:move, each after the first gliding there. */
function runPath(campaignId: number, sceneId: number, tokenId: string, steps: { x: number; y: number }[]) {
  stopPath(sceneId, tokenId);
  const k = `${sceneId}:${tokenId}`;
  const step = (i: number) => {
    paths.delete(k);
    // Timers run outside the socket handler's try: an error here must not end the process.
    try {
      const scene = game.getScene(sceneId);
      const t = scene?.tokens.find(x => x.id === tokenId);
      if (!scene || scene.campaignId !== campaignId || !t) return;
      const before = { ...t };
      t.x = steps[i].x; t.y = steps[i].y;
      game.saveScene(scene);
      broadcastToken(campaignId, scene, before, t, true, { glide: i === 0 ? 0 : PATH_STEP_MS });
    } catch (e) {
      console.error('[socket] token:path step failed:', e);
      return;
    }
    if (i + 1 < steps.length) paths.set(k, setTimeout(() => step(i + 1), PATH_STEP_MS));
  };
  step(0);
}

/** The id of the first token after `id` in the scene's draw order that a viewer has (null: none, draw on top). */
function nextSeen(scene: Scene, id: string, s: Session, vision: number[][] | null): string | null {
  const i = scene.tokens.findIndex(t => t.id === id);
  const next = i < 0 ? undefined : scene.tokens.slice(i + 1).find(t => s.role === 'gm' || game.playerCanSee(scene, t, vision));
  return next?.id ?? null;
}

/**
 * Brings one player up to date after a change to a scene with dynamic fog (before or after it): their new sight
 * when it changed, and every token (but `skip`, sent by the caller) that came into or went out of it.
 */
function syncSight(s: Session, prev: Scene, scene: Scene, was: number[][] | null, now: number[][] | null, skip?: string) {
  if (!prev.vision && !scene.vision) return;
  if (!sameSight(was, now)) s.socket.emit('scene:updated', { sceneId: scene.id, patch: { sight: now } });
  const bars = game.campaignHpBars(scene.campaignId);
  const old = new Map(prev.tokens.map(t => [t.id, t]));
  for (const t of scene.tokens) {
    if (t.id === skip) continue;
    const o = old.get(t.id);
    const saw = !!o && game.playerCanSee(prev, o, was);
    const sees = game.playerCanSee(scene, t, now);
    if (sees && !saw) s.socket.emit('token:updated', { sceneId: scene.id, token: game.tokenFor(t, s.role, bars), before: nextSeen(scene, t.id, s, now) });
    else if (!sees && saw) s.socket.emit('token:removed', { sceneId: scene.id, id: t.id });
  }
}

/** The tokens of a combat by id, with their scenes. */
const combatTokens = (campaignId: number, c: Combat, known?: Scene) =>
  game.findTokens(campaignId, c.turns.flatMap(t => t.members.map(m => m.tokenId)), known);
/** A turn is passed over when everyone in it is down. */
const turnOut = (at: Map<string, game.Placed>) => (turn: CombatTurn) =>
  turn.members.every(m => { const f = at.get(m.tokenId); return !!f && isDown(f.token); });

/** The combat as each session may receive it. `known` and `sights`: a scene of the campaign, when the caller has it. */
function combatViews(campaignId: number, known?: Scene, sights?: Sights): (s: Session) => Combat {
  const c = game.getCombat(campaignId);
  if (!c.turns.length) return () => emptyCombat();
  const at = combatTokens(campaignId, c, known);
  const activeId = campaignSummary(campaignId)?.activeSceneId ?? null;
  let live = known?.id === activeId ? sights : undefined;
  const sees = (s: Session) => (id: string) => {
    const f = at.get(id);
    if (!f) return false;
    // Of another scene's tokens a player knows only the player characters.
    if (f.scene.id !== activeId) return f.token.kind === 'pc' && game.trackerShows(f.scene, f.token, null);
    return game.trackerShows(f.scene, f.token, f.scene.vision ? (live ??= sightsOf(f.scene)).own(s.characterId) : null);
  };
  const dressed = (v: Combat): Combat => ({
    ...v,
    turns: v.turns.map(t => ({
      ...t,
      members: t.members.map(m => {
        const token = at.get(m.tokenId)?.token;
        return token ? { ...m, name: token.name, kind: token.kind, faction: token.faction, portrait: token.portrait } : m;
      }),
    })),
  });
  return s => dressed(s.role === 'gm' ? c : playerCombat(c, sees(s)));
}

/** Sends everyone whose view of the combat changed their new view. Called after any change to the combat, or to what
 *  tokens a player sees; a player is sent nothing when only something unseen changed. */
function syncCombat(campaignId: number, known?: Scene, sights?: Sights) {
  const view = combatViews(campaignId, known, sights);
  for (const s of campaignSessions(campaignId)) {
    const c = view(s), sent = JSON.stringify(c);
    if (sent === s.combatSent) continue;
    s.combatSent = sent;
    s.socket.emit('combat:state', c);
  }
}

/** Applies a change to the campaign's combat and sends it. */
function changeCombat(campaignId: number, fn: (c: Combat, at: Map<string, game.Placed>) => Combat) {
  const c = game.getCombat(campaignId);
  const next = fn(c, combatTokens(campaignId, c));
  if (next === c) return;
  game.saveCombat(campaignId, next);
  syncCombat(campaignId);
}

function gmOnly(s: Session | undefined): boolean {
  return !!s && s.role === 'gm' && s.campaignId !== null;
}

/** The dice of a roll as sent to clients, so the 3D dice can land on the server's values. */
function diceOf(r: RollResult): ChatEntry['dice'] {
  return r.groups.map(g => ({ sides: g.sides, rolls: g.rolls, kept: g.kept }));
}

function postChat(campaignId: number, entry: Parameters<typeof game.addChat>[1]) {
  const saved = game.addChat(campaignId, entry);
  for (const s of campaignSessions(campaignId)) {
    if (!game.canSeeChat(saved, s.role, s.name)) continue;
    s.socket.emit('chat:entry', saved);
  }
}

/** Loads, changes and saves a scene of the given campaign; a scene of another campaign (or none) gives null. */
const updateScene = (campaignId: number, sceneId: number, fn: (s: Scene) => void): Scene | null => {
  const scene = game.getScene(sceneId);
  if (!scene || scene.campaignId !== campaignId) return null;
  fn(scene);
  game.saveScene(scene);
  return scene;
};

// ----- payload checks: socket payloads come straight from clients, so shape them before they are stored or re-broadcast -----
type Payload = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
type Ack = (r: { ok: boolean; error?: string } & Payload) => void;
const isObj = (v: unknown): v is Payload => typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** Coordinates are map pixels: whole numbers are exact enough and keep stored fog and drawings small. */
const intPoints = (v: unknown): number[] | null =>
  Array.isArray(v) && v.length % 2 === 0 && v.every(isFiniteNum) ? v.map(n => Math.round(n)) : null;

function cleanFogOp(op: unknown): FogOp | null {
  if (!isObj(op) || (op.kind !== 'reveal' && op.kind !== 'hide') || !isObj(op.shape)) return null;
  const sh = op.shape;
  if (sh.type === 'circle') {
    if (![sh.x, sh.y, sh.r].every(isFiniteNum)) return null;
    return { kind: op.kind, shape: { type: 'circle', x: Math.round(sh.x), y: Math.round(sh.y), r: Math.round(sh.r) } };
  }
  const points = intPoints(sh.points);
  if (!points || points.length < 2) return null;
  if (sh.type === 'poly') return points.length >= 6 ? { kind: op.kind, shape: { type: 'poly', points } } : null;
  if (sh.type === 'stroke' && isFiniteNum(sh.r)) return { kind: op.kind, shape: { type: 'stroke', points, r: Math.round(sh.r) } };
  return null;
}

const LIGHTING = new Set<unknown>(['bright', 'dim', 'dark']);
const WALL_CAP = 2000;
/** Walls from a client, or null when the list is malformed. Coordinates are rounded like fog and drawings. */
function cleanWalls(v: unknown): Wall[] | null {
  if (!Array.isArray(v) || v.length > WALL_CAP) return null;
  const out: Wall[] = [];
  for (const w of v) {
    if (!isObj(w) || ![w.x1, w.y1, w.x2, w.y2].every(isFiniteNum)) return null;
    const wall: Wall = { id: typeof w.id === 'string' && w.id ? w.id.slice(0, 40) : game.newTokenId(), x1: Math.round(w.x1), y1: Math.round(w.y1), x2: Math.round(w.x2), y2: Math.round(w.y2) };
    if (wall.x1 === wall.x2 && wall.y1 === wall.y2) continue;
    if (w.door === true) { wall.door = true; wall.open = w.open === true; }
    out.push(wall);
  }
  return out;
}
/**
 * A scene's new walls, with each door that is gone from between two of them filled by a wall, then each door that was not
 * there before replacing the walls it is placed on. Null past the cap.
 */
function applyDoors(scene: Scene, next: Wall[]): Wall[] | null {
  const had = new Set(scene.walls?.map(w => w.id));
  const has = new Set(next.map(w => w.id));
  const tol = doorTolerance(scene.gridPx);
  const isNew = (w: Wall) => !!w.door && !had.has(w.id);
  const kept = next.filter(w => !isNew(w));
  const fills = (scene.walls ?? []).filter(w => w.door && !has.has(w.id)).flatMap(w => fillDoor(kept, w, tol) ?? []);
  const out = next.filter(isNew).reduce((walls, door) => placeDoor(walls, door, tol, game.newTokenId), [...kept, ...fills]);
  return out.length > WALL_CAP ? null : out;
}
/** A token's carried light in feet: a whole number 0..300, or undefined (none) for anything else. */
const cleanLight = (v: unknown): number | undefined => (isFiniteNum(v) && v > 0 ? Math.min(300, Math.round(v)) : undefined);

const DRAWING_CAP = 400;
const DRAWING_KINDS = new Set<Drawing['kind']>(['freehand', 'ping', 'ruler', 'cone', 'circle', 'cube', 'line']);
function cleanDrawing(d: unknown): Drawing | null {
  if (!isObj(d) || !DRAWING_KINDS.has(d.kind)) return null;
  const points = intPoints(d.points);
  if (!points || points.length < 2) return null;
  return {
    id: typeof d.id === 'string' ? d.id.slice(0, 40) : '',
    kind: d.kind, points,
    color: typeof d.color === 'string' ? d.color : '',
    gmOnly: d.gmOnly === true,
    author: '',
    ...(isFiniteNum(d.size) && { size: d.size }),
    ...(isFiniteNum(d.width) && { width: d.width }),
    ...(isFiniteNum(d.angle) && { angle: d.angle }),
  };
}

/** A token from a client, or null when it lacks a position. Fields the canvas iterates are coerced to their types. */
function cleanToken(t: unknown): Token | null {
  if (!isObj(t) || !isFiniteNum(t.x) || !isFiniteNum(t.y)) return null;
  return game.clampToken({
    ...t,
    id: typeof t.id === 'string' ? t.id : '',
    name: String(t.name ?? '').slice(0, 60),
    hp: isFiniteNum(t.hp) ? t.hp : null,
    maxHp: isFiniteNum(t.maxHp) ? t.maxHp : null,
    conditions: Array.isArray(t.conditions) ? t.conditions.map(String) : [],
    light: cleanLight(t.light),
  } as Token);
}

io.on('connection', (socket) => {
  const sess: Session = { socket, campaignId: null, role: 'player', name: 'Guest', characterId: null };
  sessions.set(socket.id, sess);

  const fail = (message: string) => socket.emit('error:msg', { message });
  /** Report a refusal through the ack when the client asked for one, else as a toast. */
  const refuse = (ack: Ack | undefined, message: string) => (ack ? ack({ ok: false, error: message }) : fail(message));
  const withCampaign = (fn: (campaignId: number) => void, ack?: Ack) => {
    if (sess.campaignId === null) return refuse(ack, 'Join a campaign first.');
    fn(sess.campaignId);
  };
  /** Registers a handler that cannot take the server down: socket.io runs handlers outside any try, so one
   *  malformed payload or database error would otherwise end the process for every table. A payload that is
   *  not an object arrives as {}. */
  const on = (event: string, fn: (p: Payload, ack?: Ack) => void) => {
    socket.on(event, (...args: unknown[]) => {
      const last = args[args.length - 1];
      const ack = typeof last === 'function' ? (last as Ack) : undefined;
      try {
        fn(isObj(args[0]) ? args[0] : {}, ack);
      } catch (e) {
        console.error(`[socket] ${event} failed:`, e);
        refuse(ack, 'Server error — action not applied.');
      }
    });
  };

  /** Takes this socket out of its campaign room and tells the rest of that table it left. */
  const leaveCampaign = () => {
    const old = sess.campaignId;
    if (old === null) return;
    socket.leave(`campaign:${old}`);
    sess.campaignId = null; // before the presence broadcast, so the list no longer includes this socket
    broadcastPresence(old);
  };

  on('session:join', (p, ack) => {
    const campaignId = Number(p.campaignId);
    if (!campaignSummary(campaignId)) return ack?.({ ok: false, error: 'Campaign not found.' });
    const role: Role = p.role === 'gm' ? 'gm' : 'player';
    const name = String(p.name ?? 'Guest').trim().slice(0, 40) || 'Guest';
    // A character that is gone or belongs to another campaign claims nothing, so a stale choice does not lock its player out.
    const claimed = p.characterId ? game.getCharacter(Number(p.characterId)) : null;
    const character = claimed?.campaignId === campaignId ? claimed : null;
    if (role === 'player' && character && character.owner !== name) {
      return ack?.({ ok: false, error: 'You can only play a character you created.' });
    }
    leaveCampaign();
    sess.campaignId = campaignId;
    sess.role = role;
    sess.name = name;
    sess.characterId = character?.id ?? null;
    socket.join(`campaign:${campaignId}`);

    const campaign = campaignSummary(campaignId)!;
    const activeId = campaign.activeSceneId;
    // Nothing stored yet (a scene from before explored areas were): start from what is in sight now.
    const live = activeId ? game.getScene(activeId) : null;
    if (live?.vision && !game.exploredOf(live)) recordExplored(live);
    // A GM rejoining after a reconnect asks for the scene they had on screen; otherwise everyone starts on the live scene.
    const wanted = sess.role === 'gm' && p.viewSceneId != null ? game.getScene(Number(p.viewSceneId)) : null;
    const shown = wanted?.campaignId === campaignId ? wanted : live;
    const combat = combatViews(campaignId, live ?? undefined)(sess);
    sess.combatSent = JSON.stringify(combat);
    const snapshot: Snapshot = {
      role: sess.role,
      campaign,
      scenes: game.listScenesFor(campaignId, sess.role),
      scene: shown ? viewOf(shown, sess) : null,
      characters: game.getCharacters(campaignId),
      combat,
      chat: game.chatRows(campaignId, sess.role, sess.name),
      sounds: listSounds(campaignId),
      presence: presence(campaignId),
      me: { name: sess.name, characterId: sess.characterId },
    };
    broadcastPresence(campaignId);
    ack?.({ ok: true, snapshot });
  });

  on('session:leave', () => leaveCampaign());

  socket.on('disconnect', () => {
    const cid = sess.campaignId;
    sessions.delete(socket.id);
    if (cid !== null) broadcastPresence(cid);
  });

  function viewOrNull(sceneId: number, s: Session): Scene | null {
    const scene = game.getScene(sceneId);
    return scene ? viewOf(scene, s) : null;
  }

  // ----- dice and chat -----
  on('roll:post', (p) => withCampaign((cid) => {
    const expr = String(p.expression ?? '').trim();
    if (!isValidExpression(expr)) return fail(`Invalid dice: ${expr}`);
    const mode: RollMode = p.mode === 'advantage' || p.mode === 'disadvantage' ? p.mode : 'normal';
    const r = roll(expr, { mode });
    postChat(cid, {
      author: sess.name, role: sess.role, kind: 'roll', label: String(p.label ?? '').slice(0, 60),
      expression: expr, total: r.total, detail: describe(r), natural: r.natural,
      crit: r.crit, fumble: r.fumble, dice: diceOf(r),
      visibility: p.whisper ? 'gm' : 'public',
      // Client-supplied: kept only when it names a known theme, otherwise viewers fall back to their own.
      ...(isDiceThemeId(p.diceTheme) ? { diceTheme: p.diceTheme } : {}),
    });
  }));

  on('chat:send', (p) => withCampaign((cid) => {
    const text = String(p.text ?? '').trim().slice(0, 500);
    if (!text) return;
    postChat(cid, { author: sess.name, role: sess.role, kind: 'message', text, visibility: p.whisper ? 'gm' : 'public' });
  }));

  // Everyone at the table can read every sheet, so anyone may post from one. The client only names the entry; its text
  // comes from the stored character and the campaign's reference data.
  on('chat:listing', (p, ack) => withCampaign((cid) => {
    const rec = game.getCharacter(Number(p.characterId));
    if (!rec || rec.campaignId !== cid) return refuse(ack, 'Character not found.');
    const listing = isListingType(p.type) && typeof p.id === 'string' ? chatListing(p.type, p.id, rec.data, refsOf(cid)) : null;
    if (!listing) return refuse(ack, 'That entry is no longer on the sheet.');
    postChat(cid, { author: sess.name, role: sess.role, kind: 'listing', listing, visibility: 'public' });
    ack?.({ ok: true });
  }, ack));

  // ----- scenes (GM) -----
  on('scene:view', (p) => withCampaign((cid) => {
    const id = Number(p.sceneId);
    const active = campaignSummary(cid)?.activeSceneId ?? null;
    if (sess.role !== 'gm' && id !== active) return;
    const scene = game.getScene(id);
    // Another campaign's scene answers like a missing one.
    socket.emit('scene:state', scene && scene.campaignId === cid ? viewOf(scene, sess) : null);
  }));
  on('scene:activate', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can change the scene.');
    const scene = game.getScene(Number(p.sceneId));
    if (!scene || scene.campaignId !== cid) return fail('That scene no longer exists.');
    db.prepare('UPDATE campaigns SET active_scene_id = ? WHERE id = ?').run(scene.id, cid);
    recordExplored(scene);
    for (const s of campaignSessions(cid)) {
      if (s.role === 'gm') continue;
      s.socket.emit('scene:state', viewOf(scene, s));
    }
    syncCombat(cid, scene);
    broadcastSceneList(cid);
  }));

  on('scene:create', (p, ack) => withCampaign((cid) => {
    if (!gmOnly(sess)) return refuse(ack, 'Only the GM can create scenes.');
    const scene = game.createScene(cid, String(p.name ?? '').trim().slice(0, 60) || 'New Scene', null);
    ack?.({ ok: true, scene });
    broadcastSceneList(cid);
  }, ack));

  on('scene:delete', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can delete scenes.');
    const id = Number(p.sceneId);
    // Tokens, fog and drawings live in the scene row, so one DELETE removes them all. The combat tracker is a
    // separate row: its entries for the scene's tokens go in the same transaction.
    const removed = db.transaction(() => {
      const scene = game.getScene(id);
      if (db.prepare('DELETE FROM scenes WHERE id = ? AND campaign_id = ?').run(id, cid).changes === 0) return null;
      const wasActive = campaignSummary(cid)?.activeSceneId === id;
      if (wasActive) db.prepare('UPDATE campaigns SET active_scene_id = ? WHERE id = ?').run(game.listScenes(cid)[0]?.id ?? null, cid);
      const combat = game.getCombat(cid);
      const next = dropMembers(combat, game.tokensOnlyIn(scene, cid), turnOut(combatTokens(cid, combat)));
      if (next !== combat) game.saveCombat(cid, next);
      return { wasActive };
    })();
    if (!removed) return;
    syncCombat(cid);
    // List first so a GM whose screen is cleared below falls back to the new active scene.
    broadcastSceneList(cid);
    const active = campaignSummary(cid)?.activeSceneId ?? null;
    const live = removed.wasActive && active ? game.getScene(active) : null;
    if (live) recordExplored(live);
    for (const s of campaignSessions(cid)) {
      s.socket.emit('scene:deleted', { sceneId: id });
      if (removed.wasActive && s.role !== 'gm') s.socket.emit('scene:state', active ? viewOrNull(active, s) : null);
    }
  }));

  on('scene:update', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit the map.');
    if (!isObj(p.patch)) return;
    const patch = p.patch;
    const applied: (keyof Scene)[] = [];
    let prev = null as Scene | null;
    const scene = updateScene(cid, Number(p.sceneId), (s) => {
      prev = structuredClone(s);
      const allowed = ['name', 'mapUrl', 'mapWidth', 'mapHeight', 'gridPx', 'offsetX', 'offsetY', 'ftPerCell', 'gridType', 'gridColor', 'gridOpacity', 'layers', 'vision', 'lighting', 'walls'] as const;
      for (const k of allowed) if (k in patch) {
        // The grid colour picker offers palette values only (all #rrggbb); stored legacy values are left alone.
        if (k === 'gridColor' && !isDrawColor(patch[k])) continue;
        let v = patch[k];
        if (k === 'vision' && typeof v !== 'boolean') continue;
        if (k === 'lighting' && !LIGHTING.has(v)) continue;
        if (k === 'walls') {
          const next = cleanWalls(v);
          if (!next || !(v = applyDoors(s, next))) continue;
        }
        (s as any)[k] = v;
        applied.push(k);
      }
    });
    if (!scene || !prev || !applied.length) return;
    // Only the changed fields travel (grid sliders send many updates); tokens, fog and drawings are untouched.
    const changed = Object.fromEntries(applied.map(k => [k, scene[k]])) as Partial<Scene>;
    const { walls: _walls, ...forPlayers } = changed;
    const sightMay = applied.some(k => SIGHT_KEYS.has(k));
    const was = sightsOf(prev), now = sightsOf(scene);
    const newMap = prev.mapUrl !== scene.mapUrl || prev.mapWidth !== scene.mapWidth || prev.mapHeight !== scene.mapHeight;
    const toggled = !!prev.vision !== !!scene.vision;
    // The areas explored on another map would show parts of this one.
    if (newMap) game.clearExplored(scene.id);
    if (toggled) recordExplored(scene, undefined, now);
    const explored = newMap || toggled ? { explored: game.exploredOf(scene) } : {};
    for (const s of sceneViewers(cid, scene.id)) {
      if (s.role === 'gm') {
        const sight = sightMay && !sameSight(was.party(), now.party()) ? { sight: now.party() } : {};
        s.socket.emit('scene:updated', { sceneId: scene.id, patch: { ...changed, ...sight, ...explored } });
        continue;
      }
      // Players never see walls, as in game.viewFor.
      const forRole = { ...forPlayers, ...explored };
      if (Object.keys(forRole).length) s.socket.emit('scene:updated', { sceneId: scene.id, patch: forRole });
      // Walls, lighting, grid scale or turning dynamic fog on or off can change what the player sees.
      if (sightMay) syncSight(s, prev, scene, was.own(s.characterId), now.own(s.characterId));
    }
    if (scene.vision && (newMap || sightMay)) {
      settleExplored(scene.id, game.partyIds(scene).filter(c => newMap || !sameSight(was.shared(c), now.shared(c))));
    }
    // The list carries only id, name and map: grid tweaks (sliders send many) need not resend it.
    if ('name' in patch || 'mapUrl' in patch) broadcastSceneList(cid);
    syncCombat(cid, scene, now);
  }));

  // ----- tokens -----
  on('token:upsert', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can place tokens.');
    const t = cleanToken(p.token);
    if (!t) return;
    let before = null as Token | null;
    const scene = updateScene(cid, Number(p.sceneId), (s) => {
      t.id = t.id || game.newTokenId();
      const i = s.tokens.findIndex(x => x.id === t.id);
      if (i >= 0) { before = s.tokens[i]; s.tokens[i] = t; } else s.tokens.push(t);
    });
    if (scene) broadcastToken(cid, scene, before, t);
  }));

  on('token:move', (p) => withCampaign((cid) => {
    const sceneId = Number(p.sceneId);
    if (!isFiniteNum(p.x) || !isFiniteNum(p.y)) return;
    const scene = game.getScene(sceneId);
    if (!scene || scene.campaignId !== cid) return;
    const t = scene.tokens.find(x => x.id === p.id);
    if (!t) return;
    const ownsIt = t.kind === 'pc' && sess.characterId !== null && t.refId === String(sess.characterId);
    if (!gmOnly(sess) && !ownsIt) return fail('You can only move your own character.');
    stopPath(sceneId, t.id); // a drag (or a cancelled one) wins over a route still running
    const before = { ...t };
    t.x = Math.round(p.x); t.y = Math.round(p.y);
    game.saveScene(scene);
    // Under dynamic fog a move can also bring tokens into or out of a player's sight.
    broadcastToken(cid, scene, before, t, true);
  }));

  on('token:path', (p) => withCampaign((cid) => {
    const sceneId = Number(p.sceneId);
    const path: unknown = p.path;
    if (!Array.isArray(path) || path.length < 2 || path.length > PATH_MAX || !path.every(q => isObj(q) && isFiniteNum(q.x) && isFiniteNum(q.y))) {
      return fail('Invalid route.');
    }
    const scene = game.getScene(sceneId);
    if (!scene || scene.campaignId !== cid) return;
    const t = scene.tokens.find(x => x.id === p.id);
    if (!t) return;
    const ownsIt = t.kind === 'pc' && sess.characterId !== null && t.refId === String(sess.characterId);
    if (!gmOnly(sess) && !ownsIt) return fail('You can only move your own character.');
    runPath(cid, sceneId, t.id, path.map(q => ({ x: Math.round(q.x), y: Math.round(q.y) })));
  }));

  on('token:remove', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can remove tokens.');
    let before = null as Token | null;
    const scene = updateScene(cid, Number(p.sceneId), (s) => {
      before = s.tokens.find(t => t.id === p.id) ?? null;
      s.tokens = s.tokens.filter(t => t.id !== p.id);
    });
    if (!scene || !before) return;
    // Its place in the fight goes with it (unless another scene has it too).
    const gone = game.tokensOnlyIn({ ...scene, tokens: [before] }, cid);
    const combat = game.getCombat(cid);
    const next = dropMembers(combat, gone, turnOut(combatTokens(cid, combat, scene)));
    if (next !== combat) game.saveCombat(cid, next);
    broadcastToken(cid, scene, before, null);
  }));

  on('token:patch', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit tokens.');
    if (!isObj(p.patch)) return;
    const patch = { ...p.patch } as Partial<Token>;
    delete (patch as any).id;
    // Fields the canvas does arithmetic on or iterates must keep their types.
    if (('x' in patch && !isFiniteNum(patch.x)) || ('y' in patch && !isFiniteNum(patch.y))) return;
    if ('hp' in patch && patch.hp !== null && !isFiniteNum(patch.hp)) return;
    if ('maxHp' in patch && patch.maxHp !== null && !isFiniteNum(patch.maxHp)) return;
    if ('conditions' in patch && !Array.isArray(patch.conditions)) return;
    if ('light' in patch) patch.light = cleanLight(patch.light);
    let before = null as Token | null;
    let after = null as Token | null;
    const scene = updateScene(cid, Number(p.sceneId), (s) => {
      const t = s.tokens.find(x => x.id === p.id);
      if (!t) return;
      before = { ...t };
      after = t;
      Object.assign(t, patch);
      game.clampToken(t);
      // HP stays within 0..max, as character:save keeps a sheet's (temporary HP are not token HP).
      if (t.hp !== null) t.hp = Math.max(0, t.maxHp !== null ? Math.min(t.hp, t.maxHp) : t.hp);
      // Keep PC sheets in step with the token (HP changes from the table end up on the sheet).
      if (t.kind === 'pc' && t.refId && 'hp' in patch) {
        const rec = game.getCharacter(Number(t.refId));
        if (rec && t.hp !== null) {
          rec.data.hpCurrent = t.hp;
          game.saveCharacter(rec.id, rec.data);
          // The fresh record: open sheets adopt server data only when updatedAt changes.
          io.to(`campaign:${cid}`).emit('character:state', game.getCharacter(rec.id)!);
        }
      }
    });
    if (scene && after) broadcastToken(cid, scene, before, after);
  }));

  // ----- fog, drawings -----
  on('fog:op', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit fog.');
    const op = cleanFogOp(p.op);
    if (!op) return;
    const sceneId = Number(p.sceneId);
    const scene = updateScene(cid, sceneId, (s) => { s.fog.push(op); });
    // Only the new op travels: resending the whole scene for every brush stroke grows with the session.
    if (scene) for (const s of sceneViewers(cid, sceneId)) s.socket.emit('fog:added', { sceneId, op });
    // Fog painted over explored ground takes it back for everyone.
    if (scene && op.kind === 'hide' && game.hideExplored(scene, op.shape) && scene.vision) {
      const patch = { explored: game.exploredOf(scene) };
      for (const s of sceneViewers(cid, sceneId)) s.socket.emit('scene:updated', { sceneId, patch });
    }
    if (scene) syncCombat(cid, scene);
  }));

  on('fog:reset', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit fog.');
    const scene = updateScene(cid, Number(p.sceneId), (s) => {
      // Full fog is the default; "reveal all" is a single reveal of the map bounds.
      s.fog = p.revealAll
        ? [{ kind: 'reveal', shape: { type: 'poly', points: [0, 0, s.mapWidth, 0, s.mapWidth, s.mapHeight, 0, s.mapHeight] } }]
        : [];
    });
    if (!scene) return;
    // Covering the map also takes back the explored areas, but for what is in sight now.
    if (!p.revealAll) { game.clearExplored(scene.id); recordExplored(scene); }
    broadcastScene(cid, scene.id);
  }));

  on('drawing:add', (p) => withCampaign((cid) => {
    const d = cleanDrawing(p.drawing);
    if (!d) return;
    // Colour is painted on every client's canvas: refuse anything but #rrggbb; an old client that sends none gets the pre-picker colour.
    if (d.color === '') d.color = legacyDrawColor(gmOnly(sess));
    else if (!isDrawColor(d.color)) return;
    if (d.kind === 'ping') {
      // Pings are a moment, not a fixture: broadcast to the scene's viewers and do not store.
      const activeId = campaignSummary(cid)?.activeSceneId ?? null;
      for (const s of campaignSessions(cid)) {
        if (s.role !== 'gm' && Number(p.sceneId) !== activeId) continue;
        s.socket.emit('ping:show', { sceneId: Number(p.sceneId), drawing: { ...d, author: sess.name } });
      }
      return;
    }
    const sceneId = Number(p.sceneId);
    const scene = updateScene(cid, sceneId, (s) => {
      d.id = d.id || game.newTokenId();
      d.author = sess.name;
      if (!gmOnly(sess)) d.gmOnly = false;
      s.drawings.push(d);
      if (s.drawings.length > DRAWING_CAP) s.drawings = s.drawings.slice(-DRAWING_CAP);
    });
    if (!scene) return;
    // Only the new drawing travels; clients apply the same cap.
    for (const s of sceneViewers(cid, sceneId)) {
      if (d.gmOnly && s.role !== 'gm') continue;
      s.socket.emit('drawing:added', { sceneId, drawing: d });
    }
  }));

  on('drawing:clear', (p) => withCampaign((cid) => {
    const scene = updateScene(cid, Number(p.sceneId), (s) => {
      s.drawings = p.onlyMine
        ? s.drawings.filter(d => d.author !== sess.name)
        : (gmOnly(sess) ? [] : s.drawings.filter(d => d.author !== sess.name));
    });
    if (scene) broadcastScene(cid, scene.id);
  }));

  on('drawing:remove', (p) => withCampaign((cid) => {
    const id = String(p.id ?? '');
    if (!id) return;
    const current = game.getScene(Number(p.sceneId));
    if (!current || current.campaignId !== cid) return;
    const target = current.drawings.find(d => d.id === id);
    if (!target) return;
    // Names are self-chosen, so a matching author alone must not let a player erase GM-only drawings.
    if (!gmOnly(sess) && (target.author !== sess.name || target.gmOnly)) return fail('You can only erase your own drawings.');
    const scene = updateScene(cid, current.id, (s) => { s.drawings = s.drawings.filter(d => d.id !== id); });
    if (scene) broadcastScene(cid, scene.id);
  }));

  // Same rule as drawing:remove: the GM moves any drawing, a player only their own non-GM-only ones. No grid snap:
  // drawings and templates are placed freely, unlike tokens.
  on('drawing:move', (p) => withCampaign((cid) => {
    const sceneId = Number(p.sceneId);
    const scene = game.getScene(sceneId);
    if (!scene || scene.campaignId !== cid) return;
    const d = scene.drawings.find(x => x.id === String(p.id ?? ''));
    if (!d || d.points.length < 2) return;
    if (!gmOnly(sess) && (d.author !== sess.name || d.gmOnly)) return fail('You can only move your own drawings.');
    const x = Math.round(Number(p.x)), y = Math.round(Number(p.y));
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const dx = x - d.points[0], dy = y - d.points[1];
    d.points = d.points.map((v, i) => v + (i % 2 ? dy : dx));
    game.saveScene(scene);
    const activeId = campaignSummary(cid)?.activeSceneId ?? null;
    for (const s of campaignSessions(cid)) {
      if (s.role !== 'gm' && (sceneId !== activeId || d.gmOnly)) continue;
      s.socket.emit('drawing:moved', { sceneId, id: d.id, x, y });
    }
  }));

  // ----- combat -----
  const onCombat = (event: string, fn: (cid: number, p: Payload) => void) =>
    on(event, (p) => withCampaign((cid) => (gmOnly(sess) ? fn(cid, p) : fail('Only the GM runs combat.'))));

  // Server rolls initiative (d20 + bonus) so the table can't forge it: once per turn, so a bundle of creatures is one
  // roll. Each roll is posted to the log, to the GM alone when the players may not know who it is for.
  onCombat('combat:add', (cid, p) => {
    const asked = (Array.isArray(p.entries) ? p.entries : []).filter(isObj);
    const at = game.findTokens(cid, asked.map(e => String(e.tokenId)));
    const activeId = campaignSummary(cid)?.activeSceneId ?? null;
    // Under dynamic fog each player sees something else, and the log is the same for all: only player characters there.
    const known = (id: string) => {
      const f = at.get(id);
      return !!f && (f.token.kind === 'pc' || (f.scene.id === activeId && !f.scene.vision)) && game.trackerShows(f.scene, f.token, null);
    };
    const joining = asked.flatMap((e) => {
      const token = at.get(String(e.tokenId))?.token;
      return token ? [{ tokenId: token.id, name: token.name, key: bundleKey(token), bonus: Math.max(-10, Math.min(20, Math.trunc(Number(e.bonus)) || 0)) }] : [];
    });
    if (!joining.length) return;
    changeCombat(cid, c => addToCombat(c, joining, (turn, bonus) => {
      const r = roll('1d20', { mode: 'normal' });
      const total = r.total + bonus;
      const plus = bonus ? `${bonus > 0 ? '+' : ''}${bonus}` : '';
      const open = turn.members.filter(m => known(m.tokenId));
      postChat(cid, {
        author: sess.name, role: 'gm', kind: 'roll', label: `Initiative: ${turnName(open.length ? { members: open } : turn)}`,
        expression: `1d20${plus}`, total, detail: describe(r) + (plus && ` ${plus}`), natural: r.natural, crit: r.crit, fumble: r.fumble,
        dice: diceOf(r), visibility: open.length ? 'public' : 'gm',
      });
      return total;
    }, game.newTokenId));
  });
  onCombat('combat:remove', (cid, p) => {
    const ids = new Set((Array.isArray(p.tokenIds) ? p.tokenIds : []).map(String));
    changeCombat(cid, (c, at) => dropMembers(c, ids, turnOut(at)));
  });
  onCombat('combat:initiative', (cid, p) => {
    if (isFiniteNum(p.initiative)) changeCombat(cid, c => setInitiative(c, String(p.turnId), Math.max(-99, Math.min(99, Math.trunc(p.initiative)))));
  });
  onCombat('combat:move', (cid, p) => {
    if (p.dir === 1 || p.dir === -1) changeCombat(cid, c => moveTurn(c, String(p.turnId), p.dir));
  });
  onCombat('combat:split', (cid, p) => changeCombat(cid, (c, at) => {
    const id = String(p.tokenId);
    const token = at.get(id)?.token;
    return p.split === false ? rejoinMember(c, id, token ? bundleKey(token) : null) : splitMember(c, id, game.newTokenId);
  }));
  onCombat('combat:next', cid => changeCombat(cid, (c, at) => stepTurn(c, 1, turnOut(at))));
  onCombat('combat:prev', cid => changeCombat(cid, (c, at) => stepTurn(c, -1, turnOut(at))));
  onCombat('combat:end', cid => changeCombat(cid, () => emptyCombat()));

  // ----- characters -----
  on('character:save', (p) => withCampaign((cid) => {
    const rec = game.getCharacter(Number(p.characterId));
    if (!rec || rec.campaignId !== cid) return fail('Character not found.');
    const owns = sess.role === 'gm' || rec.owner === sess.name;
    if (!owns) return fail('You can only edit your own character.');
    if (!isObj(p.data)) return;
    // Guard the raw payload first (stored XP kept, level gate), then normalize (level clamp, XP floor).
    const guard = guardCharacterSave(rec.data, p.data, sess.role === 'gm');
    if (!guard.ok) return fail(guard.error);
    const data: CharacterData = normalizeCharacter(guard.data);
    const derived = deriveCharacter(data, refsOf(cid));
    data.hpCurrent = Math.max(0, Math.min(data.hpCurrent, derived.maxHp));
    // One transaction: a sheet the token sync cannot handle is not left half-saved.
    const { next, changed } = db.transaction(() => {
      game.saveCharacter(rec.id, data);
      const saved = game.getCharacter(rec.id)!;
      return { next: saved, changed: game.syncCharacterTokens(saved, refsOf(cid)) };
    })();
    io.to(`campaign:${cid}`).emit('character:state', next);
    for (const sceneId of changed) broadcastScene(cid, sceneId);
    // A new race can change darkvision: under dynamic fog in the dark, players' sight follows it.
    const active = campaignSummary(cid)?.activeSceneId ?? null;
    if (rec.data.race !== data.race && active !== null && game.getScene(active)?.vision) {
      if (!changed.includes(active)) broadcastScene(cid, active);
      settleExplored(active, [rec.id]);
    }
  }));

  // GM only. Every listed character gets the full amount, floored at its level's threshold. All or nothing.
  on('xp:award', (p, ack) => withCampaign((cid) => {
    if (!gmOnly(sess)) return refuse(ack, 'Only the GM can award XP.');
    const award = parseXpAward(p);
    if (!award.ok) return refuse(ack, award.error);
    const recs = award.ids.map(id => game.getCharacter(id));
    if (recs.some(r => !r || r.campaignId !== cid)) return refuse(ack, 'Character not found.');
    const applied = db.transaction(() => recs.map(r => {
      const rec = r!;
      const xp = applyXpAward(rec.data, award.amount);
      const delta = xp - rec.data.xp;
      if (delta) game.saveCharacter(rec.id, { ...rec.data, xp });
      return { id: rec.id, delta };
    }))();
    ack?.({ ok: true, applied });
    for (const a of applied) if (a.delta) io.to(`campaign:${cid}`).emit('character:state', game.getCharacter(a.id)!);
  }, ack));

  // The GM deletes any character, a player only their own. Their tokens stay on the map.
  on('character:delete', (p, ack) => withCampaign((cid) => {
    const rec = game.getCharacter(Number(p.characterId));
    if (!rec || rec.campaignId !== cid) return refuse(ack, 'Character not found.');
    if (sess.role !== 'gm' && rec.owner !== sess.name) return refuse(ack, 'You can only delete your own character.');
    db.prepare('DELETE FROM characters WHERE id = ?').run(rec.id);
    ack?.({ ok: true });
    broadcastCharacters(cid);
  }, ack));

  // ----- campaign settings -----
  on('campaign:update', (p, ack) => withCampaign((cid) => {
    if (!gmOnly(sess)) return refuse(ack, 'Only the GM changes the ruleset.');
    if (!isRuleset(p.ruleset)) return refuse(ack, "Ruleset must be '2014' or '2024'.");
    // The new ruleset can change max HP (R4): clamp current HP and resync tokens in the same transaction.
    const { clamped, scenes } = db.transaction(() => {
      db.prepare('UPDATE campaigns SET ruleset = ? WHERE id = ?').run(p.ruleset, cid);
      forgetCampaignRefs(cid);
      const r = refsOf(cid);
      let clamped = false;
      const scenes = new Set<number>();
      for (const rec of game.getCharacters(cid)) {
        const max = deriveCharacter(rec.data, r).maxHp;
        if (rec.data.hpCurrent > max) {
          rec.data.hpCurrent = Math.max(0, max);
          game.saveCharacter(rec.id, rec.data);
          clamped = true;
        }
        for (const id of game.syncCharacterTokens(rec, r)) scenes.add(id);
      }
      return { clamped, scenes };
    })();
    ack?.({ ok: true });
    io.to(`campaign:${cid}`).emit('campaign:updated', { campaign: campaignSummary(cid)! });
    if (clamped) broadcastCharacters(cid);
    for (const sceneId of scenes) broadcastScene(cid, sceneId);
  }, ack));

  on('campaign:hpBars', (p, ack) => withCampaign((cid) => {
    if (!gmOnly(sess)) return refuse(ack, 'Only the GM changes who sees health bars.');
    if (!isObj(p)) return refuse(ack, 'Invalid health bar setting.');
    const bars = game.parseHpBars(JSON.stringify(p));
    db.prepare('UPDATE campaigns SET hp_bars = ? WHERE id = ?').run(JSON.stringify(bars), cid);
    ack?.({ ok: true });
    io.to(`campaign:${cid}`).emit('campaign:updated', { campaign: campaignSummary(cid)! });
    // Players' tokens gain or lose hp: resend the active scene, filtered per viewer (the GM's view is unchanged).
    const active = campaignSummary(cid)?.activeSceneId ?? null;
    if (active !== null) broadcastScene(cid, active);
  }, ack));

  // ----- sound -----
  on('sound:cue', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM controls the soundboard.');
    const sound = db.prepare('SELECT id, campaign_id AS campaignId, name, url FROM sounds WHERE id = ? AND campaign_id = ?')
      .get(Number(p.soundId), cid) as SoundAsset | undefined;
    io.to(`campaign:${cid}`).emit('sound:cue', { action: p.action, sound, volume: p.volume });
  }));

  on('sound:add', (p, ack) => withCampaign((cid) => {
    if (!gmOnly(sess)) return refuse(ack, 'Only the GM manages the soundboard.');
    // Every client plays this URL, so only files uploaded to this server are accepted.
    const url = typeof p.url === 'string' ? p.url : '';
    if (!/^\/uploads\/[\w.-]+$/.test(url)) return refuse(ack, 'Upload the audio file first.');
    const name = String(p.name ?? '').trim().slice(0, 60) || 'Track';
    const info = db.prepare('INSERT INTO sounds (campaign_id, name, url) VALUES (?, ?, ?)').run(cid, name, url);
    ack?.({ ok: true, sound: { id: Number(info.lastInsertRowid), campaignId: cid, name, url } });
    broadcastSounds(cid);
  }, ack));

  on('sound:delete', (p, ack) => withCampaign((cid) => {
    if (!gmOnly(sess)) return refuse(ack, 'Only the GM manages the soundboard.');
    db.prepare('DELETE FROM sounds WHERE id = ? AND campaign_id = ?').run(Number(p.soundId), cid);
    ack?.({ ok: true });
    broadcastSounds(cid);
  }, ack));
});

const PORT_LISTEN = PORT;
server.listen(PORT_LISTEN, '0.0.0.0', () => {
  console.log(`D&D VTT server on http://localhost:${PORT_LISTEN} (LAN: use this machine's IP, port ${PORT_LISTEN})`);
});

// A busy port leaves the page up with no API behind it, so say so clearly and stop.
server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT_LISTEN} is already in use, so the VTT server did not start.\nStop the other process using it (find it with: lsof -i :${PORT_LISTEN}), then run npm run dev again.\n`);
    process.exit(1);
  }
  throw err;
});
