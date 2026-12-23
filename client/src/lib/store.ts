// Client state. The server is the source of truth: every field here is either a snapshot
// from `session:join` or a broadcast. Only identity and per-viewer choices (dice theme, app theme, tour off) persist locally.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CampaignSummary, ChatEntry, Combat, CharacterRecord, Drawing, Explored, FogOp, RefData, Role, Scene, SceneSummary, SoundAsset, Snapshot, Token,
} from '../../../shared/types';
import { CHAT_CAP } from '../../../shared/types';
import { emptyCombat } from '../../../shared/initiative';
import { mergeExplored } from '../../../shared/vision';
import { DEFAULT_DICE_THEME, isDiceTheme, type DiceThemeId } from '../dice3d/themes';
import { DEFAULT_APP_THEME, applyAppTheme, isAppTheme, type AppThemeId } from './appTheme';

/** The server keeps a scene's newest 400 drawings; appended drawings are capped the same way here. */
const DRAWING_CAP = 400;
/** Rolls the dice overlay animates at the same time. */
const ROLL_LANES = 3;
/**
 * Rolls waiting for a free lane while the tab is hidden (where animations stall), so it does not replay a long
 * backlog on return: the oldest waiting rolls are dropped (they stay in the chat). A visible tab keeps every roll.
 */
const HIDDEN_ROLL_QUEUE_CAP = 12;

/** Puts the oldest waiting rolls into the free lanes, in lane order; pure, so filling is one atomic set. */
function fillLanes(lanes: (ChatEntry | null)[], queue: ChatEntry[]): { rollLanes: (ChatEntry | null)[]; rollQueue: ChatEntry[] } {
  let next = 0;
  const rollLanes = lanes.map(l => l ?? (next < queue.length ? queue[next++] : null));
  return { rollLanes, rollQueue: next ? queue.slice(next) : queue };
}

export interface Identity { name: string; role: Role; characterId: number | null }

export type DockTab = 'log' | 'tokens' | 'sound' | 'sheet';

interface State {
  identity: Identity | null;
  refs: RefData | null;
  /** The campaign whose homebrew `refs` includes (reference data differs per campaign). */
  refsCampaignId: number | null;
  connected: boolean;
  /** True from a successful join until the next disconnect or leave: actions sent meanwhile are held, not lost. */
  joined: boolean;
  joinedCampaignId: number | null;
  campaign: CampaignSummary | null;
  scenes: SceneSummary[];
  activeSceneId: number | null;
  scene: Scene | null;           // the scene being shown (GM: the one being edited)
  pendingSceneId: number | null; // GM: a scene asked for with scene:view whose state has not arrived yet
  characters: CharacterRecord[];
  combat: Combat;
  chat: ChatEntry[];
  sounds: SoundAsset[];
  presence: { name: string; role: Role }[];
  /** Rolls being thrown, one per DiceOverlay lane (null = free). */
  rollLanes: (ChatEntry | null)[];
  /** Rolls waiting for a free lane, oldest first (FIFO). */
  rollQueue: ChatEntry[];
  /** Ids of the rolls whose dice have not settled on this screen yet: the log leaves these entries out until they do. */
  heldRolls: number[];
  /** A DiceOverlay is on screen to throw the dice; without one no roll is held. */
  diceOverlay: boolean;
  toast: { id: number; text: string; tone: 'info' | 'error' } | null;
  diceTheme: DiceThemeId;
  appTheme: AppThemeId;
  /** The home page's tour no longer opens by itself ("Don't show again"). */
  hideTour: boolean;
  /** The tour is showing whenever the home page is. True when the app is opened unless `hideTour`; not persisted. */
  tourOpen: boolean;
  /** Which floating menu is open (the dice tray), if any. */
  floatMenu: 'dice' | null;

  setIdentity: (i: Identity | null) => void;
  setDiceTheme: (t: DiceThemeId) => void;
  setAppTheme: (t: AppThemeId) => void;
  setHideTour: (hide: boolean) => void;
  setTourOpen: (open: boolean) => void;
  setFloatMenu: (m: 'dice' | null) => void;
  /** Frees a lane once its roll has played (if it still holds that roll) and hands it the oldest waiting roll. */
  releaseLane: (slot: number, entry: ChatEntry) => void;
  /** Lets a roll into the log: its dice settled, or will not be seen to. */
  revealRoll: (id: number) => void;
  revealAllRolls: () => void;
  setDiceOverlay: (on: boolean) => void;
  setRefs: (r: RefData, campaignId: number) => void;
  setConnected: (c: boolean) => void;
  setJoined: (j: boolean) => void;
  applySnapshot: (s: Snapshot, campaignId: number) => void;
  setCampaign: (c: CampaignSummary) => void;
  dockTab: DockTab;
  setDockTab: (t: DockTab) => void;
  setScene: (s: Scene | null) => void;
  setPendingScene: (id: number | null) => void;
  addFog: (sceneId: number, op: FogOp) => void;
  addExplored: (sceneId: number, added: Explored) => void;
  addDrawing: (sceneId: number, d: Drawing) => void;
  setSceneList: (activeSceneId: number | null, scenes: SceneSummary[]) => void;
  moveToken: (sceneId: number, id: string, x: number, y: number) => void;
  putToken: (sceneId: number, token: Token, before: string | null) => void;
  dropToken: (sceneId: number, id: string) => void;
  patchScene: (sceneId: number, patch: Partial<Scene>) => void;
  moveDrawing: (sceneId: number, id: string, x: number, y: number) => void;
  setCharacters: (c: CharacterRecord[]) => void;
  upsertCharacter: (c: CharacterRecord) => void;
  setCombat: (c: Combat) => void;
  addChat: (e: ChatEntry) => void;
  setPresence: (p: { name: string; role: Role }[]) => void;
  setSounds: (s: SoundAsset[]) => void;
  showToast: (text: string, tone?: 'info' | 'error') => void;
  clearJoin: () => void;
}

let toastSeq = 0;

export const useStore = create<State>()(
  persist(
    (set, get) => ({
      identity: null,
      refs: null,
      refsCampaignId: null,
      connected: false,
      joined: false,
      joinedCampaignId: null,
      campaign: null,
      scenes: [],
      activeSceneId: null,
      scene: null,
      pendingSceneId: null,
      characters: [],
      combat: emptyCombat(),
      chat: [],
      sounds: [],
      presence: [],
      rollLanes: Array<ChatEntry | null>(ROLL_LANES).fill(null),
      rollQueue: [],
      heldRolls: [],
      diceOverlay: false,
      toast: null,
      diceTheme: DEFAULT_DICE_THEME,
      appTheme: DEFAULT_APP_THEME,
      hideTour: false,
      tourOpen: true,
      floatMenu: null,

      setIdentity: (identity) => set({ identity }),
      setDiceTheme: (diceTheme) => set({ diceTheme }),
      setAppTheme: (appTheme) => set({ appTheme }),
      setHideTour: (hideTour) => set({ hideTour }),
      setTourOpen: (tourOpen) => set({ tourOpen }),
      setFloatMenu: (floatMenu) => set({ floatMenu }),
      releaseLane: (slot, entry) => set(st => (st.rollLanes[slot] === entry
        ? { ...fillLanes(st.rollLanes.map((l, i) => (i === slot ? null : l)), st.rollQueue), heldRolls: st.heldRolls.filter(id => id !== entry.id) }
        : {})),
      revealRoll: (id) => set(st => (st.heldRolls.includes(id) ? { heldRolls: st.heldRolls.filter(x => x !== id) } : {})),
      revealAllRolls: () => set({ heldRolls: [] }),
      setDiceOverlay: (diceOverlay) => set(diceOverlay ? { diceOverlay } : { diceOverlay, heldRolls: [] }),
      setRefs: (refs, refsCampaignId) => set({ refs, refsCampaignId }),
      setConnected: (connected) => set({ connected }),
      setJoined: (joined) => set({ joined }),
      applySnapshot: (s, campaignId) => set({
        joinedCampaignId: campaignId,
        campaign: s.campaign,
        scenes: s.scenes,
        activeSceneId: s.campaign.activeSceneId,
        scene: s.scene,
        pendingSceneId: null,
        characters: s.characters,
        combat: s.combat,
        chat: s.chat.slice(-CHAT_CAP),
        sounds: s.sounds,
        presence: s.presence,
        // rolls left over from before this join (or from another campaign) are not replayed
        rollLanes: Array<ChatEntry | null>(ROLL_LANES).fill(null),
        rollQueue: [],
        heldRolls: [],
      }),
      setCampaign: (campaign) => set({ campaign }),
      dockTab: 'log' as DockTab,
      setDockTab: (dockTab) => set({ dockTab }),
      setScene: (scene) => set({ scene }),
      setPendingScene: (pendingSceneId) => set({ pendingSceneId }),
      addFog: (sceneId, op) => {
        const sc = get().scene;
        if (sc && sc.id === sceneId) set({ scene: { ...sc, fog: [...sc.fog, op] } });
      },
      addExplored: (sceneId, added) => {
        const sc = get().scene;
        if (sc && sc.id === sceneId) set({ scene: { ...sc, explored: mergeExplored(sc.explored, added) } });
      },
      addDrawing: (sceneId, d) => {
        const sc = get().scene;
        if (sc && sc.id === sceneId) set({ scene: { ...sc, drawings: [...sc.drawings, d].slice(-DRAWING_CAP) } });
      },
      setSceneList: (activeSceneId, scenes) => set({ activeSceneId, scenes }),
      moveToken: (sceneId, id, x, y) => {
        const sc = get().scene;
        if (!sc || sc.id !== sceneId) return;
        set({ scene: { ...sc, tokens: sc.tokens.map(t => (t.id === id ? { ...t, x, y } : t)) } });
      },
      // A known token is replaced in place; a new one goes under `before` (the server's draw order), else on top.
      putToken: (sceneId, token, before) => {
        const sc = get().scene;
        if (!sc || sc.id !== sceneId) return;
        let tokens: Token[];
        if (sc.tokens.some(t => t.id === token.id)) tokens = sc.tokens.map(t => (t.id === token.id ? token : t));
        else {
          const i = before === null ? -1 : sc.tokens.findIndex(t => t.id === before);
          tokens = i < 0 ? [...sc.tokens, token] : [...sc.tokens.slice(0, i), token, ...sc.tokens.slice(i)];
        }
        set({ scene: { ...sc, tokens } });
      },
      dropToken: (sceneId, id) => {
        const sc = get().scene;
        if (!sc || sc.id !== sceneId || !sc.tokens.some(t => t.id === id)) return;
        set({ scene: { ...sc, tokens: sc.tokens.filter(t => t.id !== id) } });
      },
      patchScene: (sceneId, patch) => {
        const sc = get().scene;
        if (sc && sc.id === sceneId) set({ scene: { ...sc, ...patch } });
      },
      // Same translation as the server's drawing:move: the anchor lands on x,y and the other points follow.
      moveDrawing: (sceneId, id, x, y) => {
        const sc = get().scene;
        if (!sc || sc.id !== sceneId) return;
        set({ scene: { ...sc, drawings: sc.drawings.map(d => {
          if (d.id !== id || d.points.length < 2) return d;
          const dx = x - d.points[0], dy = y - d.points[1];
          return { ...d, points: d.points.map((v, i) => v + (i % 2 ? dy : dx)) };
        }) } });
      },
      setCharacters: (characters) => set({ characters }),
      upsertCharacter: (c) => set(st => {
        const exists = st.characters.some(x => x.id === c.id);
        return { characters: exists ? st.characters.map(x => (x.id === c.id ? c : x)) : [...st.characters, c] };
      }),
      setCombat: (combat) => set({ combat }),
      addChat: (e) => set(st => ({
        chat: [...st.chat.filter(x => x.id !== e.id), e].slice(-CHAT_CAP),
        ...(e.kind === 'roll' && !st.rollLanes.some(l => l?.id === e.id)
          ? {
            ...fillLanes(st.rollLanes, [...st.rollQueue.filter(x => x.id !== e.id), e].slice(document.hidden ? -HIDDEN_ROLL_QUEUE_CAP : 0)),
            // held only where the viewer is about to watch these dice tumble
            ...(st.diceOverlay && !document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches ? { heldRolls: [...st.heldRolls, e.id] } : {}),
          }
          : {}),
      })),
      setPresence: (presence) => set({ presence }),
      setSounds: (sounds) => set({ sounds }),
      showToast: (text, tone = 'info') => {
        const id = ++toastSeq;
        set({ toast: { id, text, tone } });
        setTimeout(() => { if (get().toast?.id === id) set({ toast: null }); }, 3200);
      },
      // Every way to another table or character passes through the lobby, so each entry starts on the log.
      clearJoin: () => set({ dockTab: 'log', joinedCampaignId: null, joined: false, pendingSceneId: null, rollLanes: Array<ChatEntry | null>(ROLL_LANES).fill(null), rollQueue: [], heldRolls: [] }),
    }),
    {
      name: 'grimoire.identity',
      partialize: (s) => ({ identity: s.identity, diceTheme: s.diceTheme, appTheme: s.appTheme, hideTour: s.hideTour }),
      // a theme id saved by another build that no longer exists falls back to the default
      merge: (saved, current) => {
        const p = (saved ?? {}) as Partial<State>;
        return {
          ...current, ...p,
          diceTheme: isDiceTheme(p.diceTheme) ? p.diceTheme : current.diceTheme,
          appTheme: isAppTheme(p.appTheme) ? p.appTheme : current.appTheme,
          tourOpen: !p.hideTour,
        };
      },
    },
  ),
);

// Keep <html data-theme> in step with the stored choice (index.html set it before first paint).
applyAppTheme(useStore.getState().appTheme);
useStore.subscribe(s => applyAppTheme(s.appTheme));
