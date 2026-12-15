// The single live connection. Same origin as the page (Vite proxies in dev, Express in prod),
// so it works from any device on the LAN with no configuration.
import { io, type Socket } from 'socket.io-client';
import type { CharacterData, ChatEntry, ClientToServer, CombatEntry, Drawing, FogOp, Token, Role } from '../../../shared/types';
import { useStore } from './store';
import { bus } from './bus';
import { playTrack, stopTrack, stopAll, playDiceClatter } from './audio';

export const socket: Socket = io({ autoConnect: false, transports: ['websocket', 'polling'] });

type Emit = <K extends keyof ClientToServer>(event: K, ...args: Parameters<ClientToServer[K]>) => void;
const emit: Emit = (event, ...args) => { socket.emit(event as string, ...(args as unknown[])); };

export const live = {
  roll: (p: { expression: string; label?: string; mode?: 'normal' | 'advantage' | 'disadvantage'; whisper?: boolean }) => emit('roll:post', p),
  chat: (text: string, whisper = false) => emit('chat:send', { text, whisper }),
  viewScene: (sceneId: number) => {
    // Clear first so the response (even for the same scene id) is accepted by the handler below.
    useStore.getState().setScene(null);
    socket.emit('scene:view', { sceneId });
  },
  activateScene: (sceneId: number) => emit('scene:activate', { sceneId }),
  deleteScene: (sceneId: number) => emit('scene:delete', { sceneId }),
  updateScene: (sceneId: number, patch: Parameters<ClientToServer['scene:update']>[0]['patch']) => emit('scene:update', { sceneId, patch }),
  upsertToken: (sceneId: number, token: Token) => emit('token:upsert', { sceneId, token }),
  moveToken: (sceneId: number, id: string, x: number, y: number) => emit('token:move', { sceneId, id, x, y }),
  removeToken: (sceneId: number, id: string) => emit('token:remove', { sceneId, id }),
  patchToken: (sceneId: number, id: string, patch: Partial<Token>) => emit('token:patch', { sceneId, id, patch }),
  fogOp: (sceneId: number, op: FogOp) => emit('fog:op', { sceneId, op }),
  fogReset: (sceneId: number, revealAll: boolean) => emit('fog:reset', { sceneId, revealAll }),
  addDrawing: (sceneId: number, drawing: Drawing) => emit('drawing:add', { sceneId, drawing }),
  clearDrawings: (sceneId: number, onlyMine = false) => emit('drawing:clear', { sceneId, onlyMine }),
  removeDrawing: (sceneId: number, id: string) => emit('drawing:remove', { sceneId, id }),
  moveDrawing: (sceneId: number, id: string, x: number, y: number) => emit('drawing:move', { sceneId, id, x, y }),
  setCombat: (entries: CombatEntry[]) => emit('combat:set', { entries }),
  addToCombat: (entries: { tokenId: string; name: string; bonus: number }[]) => emit('combat:add', { entries }),
  nextTurn: () => emit('combat:next'),
  endCombat: () => emit('combat:end'),
  saveCharacter: (characterId: number, data: CharacterData) => emit('character:save', { characterId, data }),
  soundCue: (p: { action: 'play' | 'stop' | 'stopAll'; soundId?: number; volume?: number }) => emit('sound:cue', p),
};

/** Join (or rejoin after a reconnect) the campaign with the current identity. */
export function joinCampaign(campaignId: number): Promise<{ ok: boolean; error?: string }> {
  const { identity } = useStore.getState();
  if (!identity) return Promise.resolve({ ok: false, error: 'Choose a name first.' });
  return new Promise((resolve) => {
    socket.timeout(5000).emit('session:join', {
      campaignId, role: identity.role as Role, name: identity.name, characterId: identity.characterId,
    }, (err: unknown, res: { ok: boolean; error?: string; snapshot?: import('../../../shared/types').Snapshot }) => {
      if (err || !res) return resolve({ ok: false, error: 'Cannot reach the VTT server. If you started it with npm run dev, check that terminal: a port already in use (3001) stops the server while the page still loads.' });
      if (res.ok && res.snapshot) useStore.getState().applySnapshot(res.snapshot, campaignId);
      resolve(res);
    });
  });
}

let bound = false;
export function bindSocket(): void {
  if (bound) return;
  bound = true;
  const st = () => useStore.getState();

  socket.on('connect', () => {
    st().setConnected(true);
    const cid = st().joinedCampaignId;
    if (cid !== null) void joinCampaign(cid);
  });
  socket.on('disconnect', () => st().setConnected(false));
  socket.on('chat:entry', (e: ChatEntry) => {
    st().addChat(e);
    if (e.kind === 'roll') playDiceClatter(Math.min(6, Math.max(2, (e.expression ?? '').split('d').length)));
  });
  socket.on('scene:state', (s) => {
    // A player only ever receives the active scene. A GM receives updates for the scene
    // on screen; a broadcast about any other scene is ignored here.
    const cur = st().scene;
    if (st().identity?.role === 'player' || !cur || !s || cur.id === s.id) st().setScene(s);
  });
  socket.on('scene:list', (p) => st().setSceneList(p.activeSceneId, p.scenes));
  // Drop a scene that no longer exists; the Table then opens the active scene, if any.
  socket.on('scene:deleted', (p) => { if (st().scene?.id === p.sceneId) st().setScene(null); });
  socket.on('token:moved', (p) => st().moveToken(p.sceneId, p.id, p.x, p.y));
  socket.on('drawing:moved', (p) => st().moveDrawing(p.sceneId, p.id, p.x, p.y));
  socket.on('combat:state', (c) => st().setCombat(c));
  socket.on('character:state', (c) => st().upsertCharacter(c));
  socket.on('characters:list', (c) => st().setCharacters(c));
  socket.on('presence', (p) => st().setPresence(p));
  socket.on('ping:show', (p) => bus.emit('ping', p));
  socket.on('error:msg', (p) => st().showToast(p.message, 'error'));
  socket.on('sound:cue', (p) => {
    if (p.action === 'stopAll') return stopAll();
    if (!p.sound) return;
    if (p.action === 'play') playTrack(String(p.sound.id), p.sound.url, true, p.volume ?? 0.6);
    if (p.action === 'stop') stopTrack(String(p.sound.id));
  });
}
