// The single live connection. Same origin as the page (Vite proxies in dev, Express in prod),
// so it works from any device on the LAN with no configuration.
import { io, type Socket } from 'socket.io-client';
import type { CharacterData, ChatEntry, ClientToServer, Drawing, FogOp, ListingType, Token, HpBars, Role, Ruleset, Scene, Snapshot, SoundAsset } from '../../../shared/types';
import { useStore } from './store';
import { bus } from './bus';
import { playTrack, stopTrack, stopAll } from './audio';
import { api } from './api';

export const socket: Socket = io({ autoConnect: false, transports: ['websocket', 'polling'] });

type Emit = <K extends keyof ClientToServer>(event: K, ...args: Parameters<ClientToServer[K]>) => void;

// socket.io-client would buffer offline emits and flush them on reconnect *before* the rejoin, so the server
// (a fresh session, not in any campaign yet) would refuse every one. Instead actions wait here while this tab
// is not joined, and go out right after the rejoin succeeds.
let joined = false;
/** The campaign this tab means to be in: reconnects (and a server that was down at page load) rejoin it. */
let wantCampaignId: number | null = null;
let joining: Promise<JoinResult> | null = null;
let warnedOffline = false;
const held: { event: string; args: unknown[] }[] = [];
const HELD_MAX = 200;

const emit: Emit = (event, ...args) => {
  if (joined && socket.connected) { socket.emit(event as string, ...(args as unknown[])); return; }
  if (wantCampaignId === null) return;
  // Each sheet save carries the whole sheet, so only the newest one per character needs to go.
  if (event === 'character:save') {
    const id = (args[0] as { characterId: number }).characterId;
    const i = held.findIndex(h => h.event === event && (h.args[0] as { characterId: number }).characterId === id);
    if (i >= 0) held.splice(i, 1);
  }
  // Likewise a token's newest position: a group being dragged would push everything else out of the queue.
  if (event === 'token:move') {
    const { sceneId, id } = args[0] as { sceneId: number; id: string };
    const i = held.findIndex(h => h.event === event && (h.args[0] as { sceneId: number; id: string }).sceneId === sceneId && (h.args[0] as { id: string }).id === id);
    if (i >= 0) held.splice(i, 1);
  }
  held.push({ event, args });
  if (held.length > HELD_MAX) held.shift();
  if (!warnedOffline) {
    warnedOffline = true;
    useStore.getState().showToast('Connection lost. Your changes will be sent when it is back.', 'error');
  }
};

function flushHeld() {
  warnedOffline = false;
  for (const h of held.splice(0)) socket.emit(h.event, ...h.args);
}

/** An action whose result the caller waits for (create, delete). Refused at once while not joined. */
function request<T extends object>(event: string, payload: unknown): Promise<T> {
  if (!joined || !socket.connected) return Promise.reject(new Error('Not connected to the table. Try again when the connection is back.'));
  return new Promise((resolve, reject) => {
    socket.timeout(8000).emit(event, payload, (err: unknown, res?: { ok: boolean; error?: string } & T) => {
      if (err || !res) return reject(new Error('The server did not answer. Try again.'));
      if (!res.ok) return reject(new Error(res.error ?? 'The server refused that.'));
      resolve(res);
    });
  });
}

export const live = {
  roll: (p: { expression: string; label?: string; mode?: 'normal' | 'advantage' | 'disadvantage'; whisper?: boolean }) =>
    emit('roll:post', { ...p, diceTheme: useStore.getState().diceTheme }),
  chat: (text: string, whisper = false) => emit('chat:send', { text, whisper }),
  /** Posts a spell (its id), item (its inventory uid) or feature (its id) of a character's sheet to the log. */
  postListing: (characterId: number, type: ListingType, id: string) => request<object>('chat:listing', { characterId, type, id }),
  /** GM: put a scene on screen. The current one stays until the requested one arrives (see the scene:state handler). */
  viewScene: (sceneId: number) => {
    useStore.getState().setPendingScene(sceneId);
    // While not joined the rejoin asks for it instead (session:join carries viewSceneId).
    if (joined && socket.connected) socket.emit('scene:view', { sceneId });
  },
  activateScene: (sceneId: number) => emit('scene:activate', { sceneId }),
  createScene: (name: string) => request<{ scene: Scene }>('scene:create', { name }).then(r => r.scene),
  deleteScene: (sceneId: number) => emit('scene:delete', { sceneId }),
  updateScene: (sceneId: number, patch: Parameters<ClientToServer['scene:update']>[0]['patch']) => emit('scene:update', { sceneId, patch }),
  upsertToken: (sceneId: number, token: Token) => emit('token:upsert', { sceneId, token }),
  moveToken: (sceneId: number, id: string, x: number, y: number) => emit('token:move', { sceneId, id, x, y }),
  pathToken: (sceneId: number, id: string, path: { x: number; y: number }[]) => emit('token:path', { sceneId, id, path }),
  removeToken: (sceneId: number, id: string) => emit('token:remove', { sceneId, id }),
  patchToken: (sceneId: number, id: string, patch: Partial<Token>) => emit('token:patch', { sceneId, id, patch }),
  fogOp: (sceneId: number, op: FogOp) => emit('fog:op', { sceneId, op }),
  fogReset: (sceneId: number, revealAll: boolean) => emit('fog:reset', { sceneId, revealAll }),
  addDrawing: (sceneId: number, drawing: Drawing) => emit('drawing:add', { sceneId, drawing }),
  clearDrawings: (sceneId: number, onlyMine = false) => emit('drawing:clear', { sceneId, onlyMine }),
  removeDrawing: (sceneId: number, id: string) => emit('drawing:remove', { sceneId, id }),
  moveDrawing: (sceneId: number, id: string, x: number, y: number) => emit('drawing:move', { sceneId, id, x, y }),
  addToCombat: (entries: { tokenId: string; bonus: number }[]) => emit('combat:add', { entries }),
  removeFromCombat: (tokenIds: string[]) => emit('combat:remove', { tokenIds }),
  setInitiative: (turnId: string, initiative: number) => emit('combat:initiative', { turnId, initiative }),
  moveTurn: (turnId: string, dir: 1 | -1) => emit('combat:move', { turnId, dir }),
  splitFromTurn: (tokenId: string, split: boolean) => emit('combat:split', { tokenId, split }),
  nextTurn: () => emit('combat:next'),
  prevTurn: () => emit('combat:prev'),
  endCombat: () => emit('combat:end'),
  saveCharacter: (characterId: number, data: CharacterData) => emit('character:save', { characterId, data }),
  deleteCharacter: (characterId: number) => request<object>('character:delete', { characterId }),
  /** GM: add (or remove, if negative) XP on each character. `applied` holds the real delta per id after the level floor. */
  awardXp: (characterIds: number[], amount: number) =>
    request<{ applied?: { id: number; delta: number }[] }>('xp:award', { characterIds, amount }).then(r => r.applied ?? []),
  soundCue: (p: { action: 'play' | 'stop' | 'stopAll'; soundId?: number; volume?: number }) => emit('sound:cue', p),
  addSound: (name: string, url: string) => request<{ sound: SoundAsset }>('sound:add', { name, url }).then(r => r.sound),
  deleteSound: (soundId: number) => request<object>('sound:delete', { soundId }),
  /** GM: switch the campaign's ruleset. Everyone at the table, this tab included, gets campaign:updated. */
  setRuleset: (ruleset: Ruleset) => request<object>('campaign:update', { ruleset }),
  /** GM: choose which tokens' HP bars players see. Everyone at the table gets campaign:updated. */
  setHpBars: (bars: HpBars) => request<object>('campaign:hpBars', bars),
};

type JoinResult = { ok: boolean; error?: string };
/** The error:msg texts the server sends when it refuses a character:save (server/index.ts, guardCharacterSave). */
const SAVE_REFUSALS = new Set(['Invalid level.', 'Not enough XP to level up.', 'Character not found.', 'You can only edit your own character.']);
const LEFT = 'Left the campaign.';

/** Join (or rejoin after a reconnect) the campaign with the current identity. */
export function joinCampaign(campaignId: number): Promise<JoinResult> {
  const st = useStore.getState();
  const { identity } = st;
  if (!identity) return Promise.resolve({ ok: false, error: 'Choose a name first.' });
  if (wantCampaignId !== campaignId) {
    held.length = 0; // actions held for another campaign must not land in this one
    stopAll(); // the previous campaign's looping tracks would never get their stop cue once its room is left
  }
  wantCampaignId = campaignId;
  joined = false;
  // Rejoining the same campaign: a GM keeps the scene they had on screen (or were opening).
  const viewSceneId = identity.role === 'gm' && st.joinedCampaignId === campaignId ? (st.pendingSceneId ?? st.scene?.id ?? null) : null;
  const attempt = new Promise<JoinResult>((resolve) => {
    socket.timeout(5000).emit('session:join', {
      campaignId, role: identity.role as Role, name: identity.name, characterId: identity.characterId, viewSceneId,
    }, (err: unknown, res: { ok: boolean; error?: string; snapshot?: Snapshot }) => {
      // Left (or moved on) while this was in flight: the later session:leave/join wins on the server too.
      if (wantCampaignId !== campaignId) return resolve({ ok: false, error: LEFT });
      if (err || !res) {
        useStore.getState().setJoined(false);
        return resolve({ ok: false, error: 'Cannot reach the VTT server. If you started it with npm run dev, check that terminal: a port already in use (3001) stops the server while the page still loads.' });
      }
      if (res.ok && res.snapshot) {
        useStore.getState().applySnapshot(res.snapshot, campaignId);
        joined = true;
        useStore.getState().setJoined(true);
        flushHeld();
      } else {
        // The server refused (campaign gone): stop retrying on every reconnect.
        wantCampaignId = null;
        held.length = 0;
        useStore.getState().setJoined(false);
      }
      resolve(res);
    });
  });
  joining = attempt;
  void attempt.then(() => { if (joining === attempt) joining = null; });
  return attempt;
}

/** Back to the lobby: leave the campaign room and forget it, so a reconnect does not rejoin it. */
export function leaveCampaign(): void {
  wantCampaignId = null;
  joined = false;
  held.length = 0;
  warnedOffline = false;
  stopAll(); // outside the room the GM's stop cue can no longer arrive, so looping tracks would never end
  if (socket.connected) socket.emit('session:leave');
  useStore.getState().clearJoin();
}

let bound = false;
export function bindSocket(): void {
  if (bound) return;
  bound = true;
  const st = () => useStore.getState();

  socket.on('connect', () => {
    st().setConnected(true);
    // A join still in flight was buffered by socket.io and has just been sent; do not send a second one.
    const cid = wantCampaignId;
    if (cid === null || joining) return;
    void joinCampaign(cid).then(r => {
      if (!r.ok && r.error !== LEFT) st().showToast(`Could not rejoin the table: ${r.error ?? 'unknown error'}`, 'error');
    });
  });
  socket.on('disconnect', () => {
    joined = false;
    st().setConnected(false);
    st().setJoined(false);
  });
  // a roll entry joins rollQueue; DiceOverlay throws the dice and plays their sound
  socket.on('chat:entry', (e: ChatEntry) => st().addChat(e));
  socket.on('scene:state', (s: Scene | null) => {
    // A player only ever receives the active scene.
    const { identity, scene: cur, pendingSceneId: pending } = st();
    if (identity?.role !== 'gm') return st().setScene(s);
    // A GM receives updates for every scene they might have on screen. While a scene:view is pending, only its
    // answer (null if that scene is gone) switches the screen: a broadcast about the live scene in that window must not.
    if (pending !== null) {
      if (s === null || s.id === pending) useStore.setState({ scene: s, pendingSceneId: null });
      else if (cur?.id === s.id) st().setScene(s);
      return;
    }
    if (!cur || !s || cur.id === s.id) st().setScene(s);
  });
  socket.on('scene:list', (p) => st().setSceneList(p.activeSceneId, p.scenes));
  // Drop a scene that no longer exists; the Table then opens the active scene, if any.
  socket.on('scene:deleted', (p) => {
    if (st().scene?.id === p.sceneId) st().setScene(null);
    if (st().pendingSceneId === p.sceneId) st().setPendingScene(null);
  });
  // A step of a route glides (MapCanvas tweens the token): told before the store changes, so the canvas knows when it
  // renders the new position.
  socket.on('token:moved', (p) => {
    if (p.glide) bus.emit('token:glide', { id: p.id, ms: p.glide });
    st().moveToken(p.sceneId, p.id, p.x, p.y);
  });
  socket.on('token:updated', (p) => st().putToken(p.sceneId, p.token, p.before));
  socket.on('token:removed', (p) => st().dropToken(p.sceneId, p.id));
  socket.on('scene:updated', (p) => st().patchScene(p.sceneId, p.patch));
  socket.on('explored:added', (p) => st().addExplored(p.sceneId, p.explored));
  socket.on('drawing:moved', (p) => st().moveDrawing(p.sceneId, p.id, p.x, p.y));
  socket.on('fog:added', (p) => st().addFog(p.sceneId, p.op));
  socket.on('drawing:added', (p) => st().addDrawing(p.sceneId, p.drawing));
  socket.on('sounds:list', (s) => st().setSounds(s));
  socket.on('campaign:deleted', () => {
    leaveCampaign();
    bus.emit('campaign:deleted');
  });
  socket.on('combat:state', (c) => st().setCombat(c));
  socket.on('character:state', (c) => st().upsertCharacter(c));
  socket.on('characters:list', (c) => st().setCharacters(c));
  socket.on('presence', (p) => st().setPresence(p));
  // Homebrew changed at this table: reload the merged reference data, and let open lists (homebrew, bestiary) refresh.
  socket.on('content:changed', (p) => {
    const cid = wantCampaignId;
    if (cid === null) return;
    api.refs(cid).then(r => { if (wantCampaignId === cid) st().setRefs(r, cid); }).catch(() => undefined);
    bus.emit('content:changed', p);
  });
  // The GM switched the ruleset: refs carry no ruleset (pages stamp it from store.campaign), so updating the
  // campaign is what re-filters every offer list; the refetch only picks up anything the server re-read.
  socket.on('campaign:updated', (p) => {
    const cid = wantCampaignId;
    if (cid === null || p.campaign.id !== cid) return;
    st().setCampaign(p.campaign);
    api.refs(cid).then(r => { if (wantCampaignId === cid) st().setRefs(r, cid); }).catch(() => undefined);
    bus.emit('campaign:updated', p.campaign);
  });
  socket.on('ping:show', (p) => bus.emit('ping', p));
  socket.on('error:msg', (p) => {
    st().showToast(p.message, 'error');
    // character:save has no ack: a refusal (also of a save held offline and flushed on rejoin) arrives here, and open
    // sheets drop their optimistic draft for the stored record.
    if (SAVE_REFUSALS.has(p.message)) bus.emit('character:saveRefused');
  });
  socket.on('sound:cue', (p) => {
    if (p.action === 'stopAll') return stopAll();
    if (!p.sound) return;
    if (p.action === 'play') playTrack(String(p.sound.id), p.sound.url, true, p.volume ?? 0.6);
    if (p.action === 'stop') stopTrack(String(p.sound.id));
  });
}
