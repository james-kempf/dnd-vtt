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
import { loadRefs } from './refs';
import * as game from './game';
import { roll, describe, isValidExpression, type RollMode } from '../shared/dice';
import { deriveCharacter, normalizeCharacter } from '../shared/character';
import { isDrawColor, legacyDrawColor } from '../shared/drawColors';
import type {
  CampaignSummary, CharacterData, Combat, CombatEntry, Drawing, FogOp, MonsterDef, Role,
  Scene, SoundAsset, Snapshot, Token,
} from '../shared/types';

const PORT = Number(process.env.PORT ?? 3001);
const app = express();
const server = http.createServer(app);
const io = new Server(server, { maxHttpBufferSize: 5e6, cors: { origin: true } });

// First-run: populate reference tables from data/seed/*.json.
seedReference(false);
let refs = loadRefs();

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
app.get('/api/ref', (_req, res) => res.json(refs));
app.get('/api/derive/:id', (req, res) => {
  const rec = game.getCharacter(Number(req.params.id));
  if (!rec) return res.status(404).json({ error: 'Not found' });
  res.json(deriveCharacter(rec.data, refs));
});
app.get('/api/monsters', (req, res) => {
  const campaignId = req.query.campaignId ? Number(req.query.campaignId) : null;
  const rows = db.prepare('SELECT id, campaign_id, data FROM monsters WHERE campaign_id IS NULL OR campaign_id = ? ORDER BY id')
    .all(campaignId) as { id: string; campaign_id: number | null; data: string }[];
  const q = String(req.query.q ?? '').toLowerCase();
  const cr = req.query.cr ? String(req.query.cr) : '';
  const type = String(req.query.type ?? '').toLowerCase();
  const list = rows.map(r => ({ ...json<MonsterDef>(r.data), id: r.id, campaignId: r.campaign_id }))
    .filter(m => !q || m.name.toLowerCase().includes(q))
    .filter(m => !cr || m.cr === cr)
    .filter(m => !type || m.type.toLowerCase().startsWith(type))
    // By name (ties keep id order): custom ids are random and some seed ids differ from their names.
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base', numeric: true }));
  res.json(list);
});
app.post('/api/campaigns/:id/monsters', (req, res) => {
  const campaignId = Number(req.params.id);
  const m = { ...(req.body as MonsterDef) };
  const id = `custom-${crypto.randomUUID().slice(0, 8)}`;
  m.id = id; m.campaignId = campaignId;
  db.prepare('INSERT INTO monsters (id, campaign_id, data) VALUES (?, ?, ?)').run(id, campaignId, JSON.stringify(m));
  res.json(m);
});
app.delete('/api/campaigns/:id/monsters/:mid', (req, res) => {
  db.prepare('DELETE FROM monsters WHERE id = ? AND campaign_id = ?').run(req.params.mid, Number(req.params.id));
  res.json({ ok: true });
});

// ----- campaigns -----
function campaignSummary(id: number): CampaignSummary | null {
  const r = db.prepare('SELECT id, name, created_at, active_scene_id FROM campaigns WHERE id = ?')
    .get(id) as { id: number; name: string; created_at: number; active_scene_id: number | null } | undefined;
  return r ? { id: r.id, name: r.name, createdAt: r.created_at, activeSceneId: r.active_scene_id } : null;
}
app.get('/api/campaigns', (_req, res) => {
  const rows = db.prepare('SELECT id FROM campaigns ORDER BY created_at DESC').all() as { id: number }[];
  res.json(rows.map(r => campaignSummary(r.id)));
});
app.post('/api/campaigns', (req, res) => {
  const name = String(req.body?.name ?? '').trim().slice(0, 80) || 'New Campaign';
  const info = db.prepare('INSERT INTO campaigns (name, created_at) VALUES (?, ?)').run(name, Date.now());
  const id = Number(info.lastInsertRowid);
  const scene = game.createScene(id, 'Opening Scene', null);
  db.prepare('UPDATE campaigns SET active_scene_id = ? WHERE id = ?').run(scene.id, id);
  res.json(campaignSummary(id));
});
app.delete('/api/campaigns/:id', (req, res) => {
  db.prepare('DELETE FROM campaigns WHERE id = ?').run(Number(req.params.id));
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

// ----- scenes (GM create; viewing, editing and deleting go through the socket, which knows the role) -----
app.post('/api/campaigns/:id/scenes', (req, res) => {
  const campaignId = Number(req.params.id);
  const scene = game.createScene(campaignId, String(req.body?.name ?? 'New Scene').slice(0, 60), req.body?.mapUrl ?? null, Number(req.body?.mapWidth) || 1400, Number(req.body?.mapHeight) || 1000);
  res.json(scene);
  broadcastSceneList(campaignId);
});
// ----- characters (REST create; live edits go through the socket) -----
app.post('/api/campaigns/:id/characters', (req, res) => {
  const campaignId = Number(req.params.id);
  const data: CharacterData = normalizeCharacter(req.body?.data ?? {});
  const derived = deriveCharacter(data, refs);
  data.hpCurrent = derived.maxHp;
  const info = db.prepare('INSERT INTO characters (campaign_id, owner, updated_at, data) VALUES (?, ?, ?, ?)')
    .run(campaignId, String(req.body?.owner ?? 'Unknown'), Date.now(), JSON.stringify(data));
  const rec = game.getCharacter(Number(info.lastInsertRowid));
  res.json(rec);
  broadcastCharacters(campaignId);
});
app.delete('/api/campaigns/:id/characters/:cid', (req, res) => {
  db.prepare('DELETE FROM characters WHERE id = ? AND campaign_id = ?').run(Number(req.params.cid), Number(req.params.id));
  res.json({ ok: true });
  broadcastCharacters(Number(req.params.id));
});

// ----- sounds -----
app.post('/api/campaigns/:id/sounds', (req, res) => {
  const { name, url } = req.body ?? {};
  if (!url) return res.status(400).json({ error: 'url required' });
  const info = db.prepare('INSERT INTO sounds (campaign_id, name, url) VALUES (?, ?, ?)')
    .run(Number(req.params.id), String(name ?? 'Track').slice(0, 60), String(url));
  res.json({ id: Number(info.lastInsertRowid), campaignId: Number(req.params.id), name, url });
});
app.delete('/api/campaigns/:id/sounds/:sid', (req, res) => {
  db.prepare('DELETE FROM sounds WHERE id = ? AND campaign_id = ?').run(Number(req.params.sid), Number(req.params.id));
  res.json({ ok: true });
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
interface Session { socket: Socket; campaignId: number | null; role: Role; name: string; characterId: number | null }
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

/** Send a scene to everyone in the campaign, filtered by their role. */
function broadcastScene(campaignId: number, sceneId: number) {
  const scene = game.getScene(sceneId);
  for (const s of campaignSessions(campaignId)) {
    const isActive = s.role === 'gm' || (campaignSummary(campaignId)?.activeSceneId === sceneId);
    if (!isActive) continue;
    s.socket.emit('scene:state', scene ? game.viewFor(scene, s.role, s.characterId) : null);
  }
}

function broadcastSceneList(campaignId: number) {
  const active = campaignSummary(campaignId)?.activeSceneId ?? null;
  const byRole = { gm: game.listScenesFor(campaignId, 'gm'), player: game.listScenesFor(campaignId, 'player') };
  for (const s of campaignSessions(campaignId)) {
    s.socket.emit('scene:list', { activeSceneId: active, scenes: byRole[s.role] });
  }
}

function broadcastCombat(campaignId: number) {
  io.to(`campaign:${campaignId}`).emit('combat:state', game.getCombat(campaignId));
}

function gmOnly(s: Session | undefined): boolean {
  return !!s && s.role === 'gm' && s.campaignId !== null;
}

function postChat(campaignId: number, entry: Parameters<typeof game.addChat>[1]) {
  const saved = game.addChat(campaignId, entry);
  for (const s of campaignSessions(campaignId)) {
    if (saved.visibility === 'gm' && s.role !== 'gm' && s.name !== saved.author) continue;
    s.socket.emit('chat:entry', saved);
  }
}

const updateScene = (sceneId: number, fn: (s: Scene) => void): Scene | null => {
  const scene = game.getScene(sceneId);
  if (!scene) return null;
  fn(scene);
  game.saveScene(scene);
  return scene;
};

io.on('connection', (socket) => {
  const sess: Session = { socket, campaignId: null, role: 'player', name: 'Guest', characterId: null };
  sessions.set(socket.id, sess);

  socket.on('session:join', (p, ack) => {
    const campaignId = Number(p.campaignId);
    if (!campaignSummary(campaignId)) return ack?.({ ok: false, error: 'Campaign not found.' });
    if (sess.campaignId !== null) {
      socket.leave(`campaign:${sess.campaignId}`);
      broadcastPresence(sess.campaignId);
    }
    sess.campaignId = campaignId;
    sess.role = p.role === 'gm' ? 'gm' : 'player';
    sess.name = String(p.name ?? 'Guest').trim().slice(0, 40) || 'Guest';
    sess.characterId = p.characterId ? Number(p.characterId) : null;
    socket.join(`campaign:${campaignId}`);

    const campaign = campaignSummary(campaignId)!;
    const activeId = campaign.activeSceneId;
    const scene = sess.role === 'gm' ? null : (activeId ? game.getScene(activeId) : null);
    const snapshot: Snapshot = {
      role: sess.role,
      campaign,
      scenes: game.listScenesFor(campaignId, sess.role),
      scene: scene ? game.viewFor(scene, sess.role, sess.characterId) : (activeId ? viewOrNull(activeId, sess) : null),
      characters: game.getCharacters(campaignId),
      combat: game.getCombat(campaignId),
      chat: game.chatRows(campaignId),
      sounds: db.prepare('SELECT id, campaign_id AS campaignId, name, url FROM sounds WHERE campaign_id = ?').all(campaignId) as SoundAsset[],
      presence: presence(campaignId),
      me: { name: sess.name, characterId: sess.characterId },
    };
    broadcastPresence(campaignId);
    ack?.({ ok: true, snapshot });
  });

  socket.on('disconnect', () => {
    const cid = sess.campaignId;
    sessions.delete(socket.id);
    if (cid !== null) broadcastPresence(cid);
  });

  const withCampaign = (fn: (campaignId: number) => void) => {
    if (sess.campaignId === null) return socket.emit('error:msg', { message: 'Join a campaign first.' });
    fn(sess.campaignId);
  };
  const fail = (message: string) => socket.emit('error:msg', { message });

  function viewOrNull(sceneId: number, s: Session): Scene | null {
    const scene = game.getScene(sceneId);
    return scene ? game.viewFor(scene, s.role, s.characterId) : null;
  }

  // ----- dice and chat -----
  socket.on('roll:post', (p) => withCampaign((cid) => {
    const expr = String(p.expression ?? '').trim();
    if (!isValidExpression(expr)) return fail(`Invalid dice: ${expr}`);
    const mode: RollMode = p.mode === 'advantage' || p.mode === 'disadvantage' ? p.mode : 'normal';
    const r = roll(expr, { mode });
    postChat(cid, {
      author: sess.name, role: sess.role, kind: 'roll', label: p.label?.slice(0, 60) ?? '',
      expression: expr, total: r.total, detail: describe(r), natural: r.natural,
      crit: r.crit, fumble: r.fumble,
      visibility: p.whisper ? 'gm' : 'public',
    });
  }));

  socket.on('chat:send', (p) => withCampaign((cid) => {
    const text = String(p.text ?? '').trim().slice(0, 500);
    if (!text) return;
    postChat(cid, { author: sess.name, role: sess.role, kind: 'message', text, visibility: p.whisper ? 'gm' : 'public' });
  }));

  // ----- scenes (GM) -----
  socket.on('scene:view', (p) => withCampaign((cid) => {
    const id = Number(p.sceneId);
    const active = campaignSummary(cid)?.activeSceneId ?? null;
    if (sess.role !== 'gm' && id !== active) return;
    const scene = game.getScene(id);
    socket.emit('scene:state', scene ? game.viewFor(scene, sess.role, sess.characterId) : null);
  }));
  socket.on('scene:activate', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can change the scene.');
    db.prepare('UPDATE campaigns SET active_scene_id = ? WHERE id = ?').run(Number(p.sceneId), cid);
    for (const s of campaignSessions(cid)) {
      if (s.role === 'gm') continue;
      const scene = game.getScene(Number(p.sceneId));
      s.socket.emit('scene:state', scene ? game.viewFor(scene, s.role, s.characterId) : null);
    }
    broadcastSceneList(cid);
  }));

  socket.on('scene:delete', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can delete scenes.');
    const id = Number(p.sceneId);
    // Tokens, fog and drawings live in the scene row, so one DELETE removes them all.
    const removed = db.transaction(() => {
      if (db.prepare('DELETE FROM scenes WHERE id = ? AND campaign_id = ?').run(id, cid).changes === 0) return null;
      const wasActive = campaignSummary(cid)?.activeSceneId === id;
      if (wasActive) db.prepare('UPDATE campaigns SET active_scene_id = ? WHERE id = ?').run(game.listScenes(cid)[0]?.id ?? null, cid);
      return { wasActive };
    })();
    if (!removed) return;
    // List first so a GM whose screen is cleared below falls back to the new active scene.
    broadcastSceneList(cid);
    const active = campaignSummary(cid)?.activeSceneId ?? null;
    for (const s of campaignSessions(cid)) {
      s.socket.emit('scene:deleted', { sceneId: id });
      if (removed.wasActive && s.role !== 'gm') s.socket.emit('scene:state', active ? viewOrNull(active, s) : null);
    }
  }));

  socket.on('scene:update', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit the map.');
    const scene = updateScene(Number(p.sceneId), (s) => {
      const allowed = ['name', 'mapUrl', 'mapWidth', 'mapHeight', 'gridPx', 'offsetX', 'offsetY', 'ftPerCell', 'gridType', 'gridColor', 'gridOpacity', 'layers'] as const;
      for (const k of allowed) if (k in (p.patch ?? {})) {
        // The grid colour picker offers palette values only (all #rrggbb); stored legacy values are left alone.
        if (k === 'gridColor' && !isDrawColor((p.patch as any)[k])) continue;
        (s as any)[k] = (p.patch as any)[k];
      }
    });
    if (scene) { broadcastScene(cid, scene.id); broadcastSceneList(cid); }
  }));

  // ----- tokens -----
  socket.on('token:upsert', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can place tokens.');
    const scene = updateScene(Number(p.sceneId), (s) => {
      const t = game.clampToken({ ...p.token }) as Token;
      t.id = t.id || game.newTokenId();
      const i = s.tokens.findIndex(x => x.id === t.id);
      if (i >= 0) s.tokens[i] = t; else s.tokens.push(t);
    });
    if (scene) broadcastScene(cid, scene.id);
  }));

  socket.on('token:move', (p) => withCampaign((cid) => {
    const sceneId = Number(p.sceneId);
    const scene = game.getScene(sceneId);
    if (!scene) return;
    const t = scene.tokens.find(x => x.id === p.id);
    if (!t) return;
    const ownsIt = t.kind === 'pc' && sess.characterId !== null && t.refId === String(sess.characterId);
    if (!gmOnly(sess) && !ownsIt) return fail('You can only move your own character.');
    t.x = Math.round(Number(p.x)); t.y = Math.round(Number(p.y));
    game.saveScene(scene);
    const activeId = campaignSummary(cid)?.activeSceneId ?? null;
    for (const s of campaignSessions(cid)) {
      if (s.role !== 'gm' && (sceneId !== activeId || t.hidden || t.layer === 'secret')) continue;
      s.socket.emit('token:moved', { sceneId, id: t.id, x: t.x, y: t.y });
    }
  }));

  socket.on('token:remove', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can remove tokens.');
    const scene = updateScene(Number(p.sceneId), (s) => { s.tokens = s.tokens.filter(t => t.id !== p.id); });
    if (scene) broadcastScene(cid, scene.id);
  }));

  socket.on('token:patch', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit tokens.');
    const scene = updateScene(Number(p.sceneId), (s) => {
      const t = s.tokens.find(x => x.id === p.id);
      if (!t) return;
      const patch = { ...p.patch } as Partial<Token>;
      delete (patch as any).id;
      Object.assign(t, patch);
      game.clampToken(t);
      if (t.hp !== null && t.maxHp !== null) t.hp = Math.max(0, Math.min(t.hp, t.maxHp + 999));
      // Keep PC sheets in step with the token (HP changes from the table end up on the sheet).
      if (t.kind === 'pc' && t.refId && 'hp' in patch) {
        const rec = game.getCharacter(Number(t.refId));
        if (rec && t.hp !== null) {
          rec.data.hpCurrent = t.hp;
          game.saveCharacter(rec.id, rec.data);
          io.to(`campaign:${cid}`).emit('character:state', rec);
        }
      }
    });
    if (scene) broadcastScene(cid, scene.id);
  }));

  // ----- fog, drawings -----
  socket.on('fog:op', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit fog.');
    const op = p.op as FogOp;
    const scene = updateScene(Number(p.sceneId), (s) => { s.fog.push(op); });
    if (scene) broadcastScene(cid, scene.id);
  }));

  socket.on('fog:reset', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM can edit fog.');
    const scene = updateScene(Number(p.sceneId), (s) => {
      // Full fog is the default; "reveal all" is a single reveal of the map bounds.
      s.fog = p.revealAll
        ? [{ kind: 'reveal', shape: { type: 'poly', points: [0, 0, s.mapWidth, 0, s.mapWidth, s.mapHeight, 0, s.mapHeight] } }]
        : [];
    });
    if (scene) broadcastScene(cid, scene.id);
  }));

  socket.on('drawing:add', (p) => withCampaign((cid) => {
    const d = p.drawing as Drawing;
    // Colour is painted on every client's canvas: refuse anything but #rrggbb; an old client that sends none gets the pre-picker colour.
    if (d.color === undefined || d.color === null || d.color === '') d.color = legacyDrawColor(gmOnly(sess));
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
    const scene = updateScene(Number(p.sceneId), (s) => {
      d.id = d.id || game.newTokenId();
      d.author = sess.name;
      if (!gmOnly(sess)) d.gmOnly = false;
      s.drawings.push(d);
      if (s.drawings.length > 400) s.drawings = s.drawings.slice(-400);
    });
    if (scene) broadcastScene(cid, scene.id);
  }));

  socket.on('drawing:clear', (p) => withCampaign((cid) => {
    if (game.getScene(Number(p.sceneId))?.campaignId !== cid) return;
    const scene = updateScene(Number(p.sceneId), (s) => {
      s.drawings = p.onlyMine
        ? s.drawings.filter(d => d.author !== sess.name)
        : (gmOnly(sess) ? [] : s.drawings.filter(d => d.author !== sess.name));
    });
    if (scene) broadcastScene(cid, scene.id);
  }));

  socket.on('drawing:remove', (p) => withCampaign((cid) => {
    const id = String(p.id ?? '');
    if (!id) return;
    const current = game.getScene(Number(p.sceneId));
    if (!current || current.campaignId !== cid) return;
    const target = current.drawings.find(d => d.id === id);
    if (!target) return;
    // Names are self-chosen, so a matching author alone must not let a player erase GM-only drawings.
    if (!gmOnly(sess) && (target.author !== sess.name || target.gmOnly)) return fail('You can only erase your own drawings.');
    const scene = updateScene(current.id, (s) => { s.drawings = s.drawings.filter(d => d.id !== id); });
    if (scene) broadcastScene(cid, scene.id);
  }));

  // Same rule as drawing:remove: the GM moves any drawing, a player only their own non-GM-only ones. No grid snap:
  // drawings and templates are placed freely, unlike tokens.
  socket.on('drawing:move', (p) => withCampaign((cid) => {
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
  socket.on('combat:set', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM runs combat.');
    const prev = game.getCombat(cid);
    const entries = (p.entries ?? []).map((e: CombatEntry) => ({ tokenId: String(e.tokenId), name: String(e.name).slice(0, 60), initiative: Number(e.initiative) || 0 }));
    const next: Combat = {
      active: entries.length > 0 || prev.active,
      round: prev.round || (entries.length ? 1 : 0),
      turn: 0,
      entries: game.sortEntries(entries),
    };
    game.saveCombat(cid, next);
    broadcastCombat(cid);
  }));

  // Server rolls initiative (d20 + bonus) so the table can't forge it. Each roll is posted to the log.
  socket.on('combat:add', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM runs combat.');
    const c = game.getCombat(cid);
    const byId = new Map(c.entries.map(e => [e.tokenId, e]));
    for (const e of p.entries ?? []) {
      const bonus = Math.max(-10, Math.min(20, Math.trunc(Number(e.bonus)) || 0));
      const r = roll('1d20', { mode: 'normal' });
      const total = r.total + bonus;
      byId.set(String(e.tokenId), { tokenId: String(e.tokenId), name: String(e.name).slice(0, 60), initiative: total });
      postChat(cid, { author: sess.name, role: 'gm', kind: 'roll', label: `Initiative: ${e.name}`, expression: bonus ? `1d20${bonus >= 0 ? '+' : ''}${bonus}` : '1d20', total, detail: describe(r) + (bonus ? ` ${bonus >= 0 ? '+' : ''}${bonus}` : ''), natural: r.natural, crit: r.crit, fumble: r.fumble, visibility: 'public' });
    }
    const entries = game.sortEntries([...byId.values()]);
    const next: Combat = { active: true, round: c.round || 1, turn: 0, entries };
    game.saveCombat(cid, next);
    broadcastCombat(cid);
  }));

  socket.on('combat:next', () => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM advances turns.');
    const c = game.getCombat(cid);
    if (!c.entries.length) return;
    let turn = c.turn + 1;
    let round = c.round || 1;
    if (turn >= c.entries.length) { turn = 0; round += 1; }
    const next = { ...c, active: true, round, turn };
    game.saveCombat(cid, next);
    broadcastCombat(cid);
  }));

  socket.on('combat:end', () => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM ends combat.');
    game.saveCombat(cid, { active: false, round: 0, turn: 0, entries: [] });
    broadcastCombat(cid);
  }));

  // ----- characters -----
  socket.on('character:save', (p) => withCampaign((cid) => {
    const rec = game.getCharacter(Number(p.characterId));
    if (!rec || rec.campaignId !== cid) return fail('Character not found.');
    const owns = sess.role === 'gm' || rec.owner === sess.name;
    if (!owns) return fail('You can only edit your own character.');
    const data: CharacterData = normalizeCharacter(p.data);
    const derived = deriveCharacter(data, refs);
    data.hpCurrent = Math.max(0, Math.min(data.hpCurrent, derived.maxHp));
    game.saveCharacter(rec.id, data);
    const next = game.getCharacter(rec.id)!;
    io.to(`campaign:${cid}`).emit('character:state', next);
    for (const sceneId of game.syncCharacterTokens(next, refs)) broadcastScene(cid, sceneId);
  }));

  // ----- sound -----
  socket.on('sound:cue', (p) => withCampaign((cid) => {
    if (!gmOnly(sess)) return fail('Only the GM controls the soundboard.');
    const sound = db.prepare('SELECT id, campaign_id AS campaignId, name, url FROM sounds WHERE id = ? AND campaign_id = ?')
      .get(Number(p.soundId), cid) as SoundAsset | undefined;
    io.to(`campaign:${cid}`).emit('sound:cue', { action: p.action, sound, volume: p.volume });
  }));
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
