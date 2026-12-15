// Client state. The server is the source of truth: every field here is either a snapshot
// from `session:join` or a broadcast. Identity is the only thing persisted locally.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type {
  CampaignSummary, ChatEntry, Combat, CharacterRecord, RefData, Role, Scene, SceneSummary, SoundAsset, Snapshot,
} from '../../../shared/types';

export interface Identity { name: string; role: Role; characterId: number | null }

export type DockTab = 'log' | 'dice' | 'sound' | 'sheet';

interface State {
  identity: Identity | null;
  refs: RefData | null;
  connected: boolean;
  joinedCampaignId: number | null;
  campaign: CampaignSummary | null;
  scenes: SceneSummary[];
  activeSceneId: number | null;
  scene: Scene | null;           // the scene being shown (GM: the one being edited)
  characters: CharacterRecord[];
  combat: Combat;
  chat: ChatEntry[];
  sounds: SoundAsset[];
  presence: { name: string; role: Role }[];
  lastRoll: ChatEntry | null;    // drives the dice overlay
  toast: { id: number; text: string; tone: 'info' | 'error' } | null;

  setIdentity: (i: Identity | null) => void;
  setRefs: (r: RefData) => void;
  setConnected: (c: boolean) => void;
  applySnapshot: (s: Snapshot, campaignId: number) => void;
  dockTab: DockTab;
  dockSheetId: number | null;
  setDockTab: (t: DockTab) => void;
  openSheetInDock: (id: number | null) => void;
  setScene: (s: Scene | null) => void;
  setSceneList: (activeSceneId: number | null, scenes: SceneSummary[]) => void;
  moveToken: (sceneId: number, id: string, x: number, y: number) => void;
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
      connected: false,
      joinedCampaignId: null,
      campaign: null,
      scenes: [],
      activeSceneId: null,
      scene: null,
      characters: [],
      combat: { active: false, round: 0, turn: 0, entries: [] },
      chat: [],
      sounds: [],
      presence: [],
      lastRoll: null,
      toast: null,

      setIdentity: (identity) => set({ identity }),
      setRefs: (refs) => set({ refs }),
      setConnected: (connected) => set({ connected }),
      applySnapshot: (s, campaignId) => set({
        joinedCampaignId: campaignId,
        campaign: s.campaign,
        scenes: s.scenes,
        activeSceneId: s.campaign.activeSceneId,
        scene: s.scene,
        characters: s.characters,
        combat: s.combat,
        chat: s.chat,
        sounds: s.sounds,
        presence: s.presence,
      }),
      dockTab: 'log' as DockTab, dockSheetId: null,
      setDockTab: (dockTab) => set({ dockTab }),
      openSheetInDock: (dockSheetId) => set({ dockSheetId, dockTab: dockSheetId ? 'sheet' : 'log' }),
      setScene: (scene) => set({ scene }),
      setSceneList: (activeSceneId, scenes) => set({ activeSceneId, scenes }),
      moveToken: (sceneId, id, x, y) => {
        const sc = get().scene;
        if (!sc || sc.id !== sceneId) return;
        set({ scene: { ...sc, tokens: sc.tokens.map(t => (t.id === id ? { ...t, x, y } : t)) } });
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
        chat: [...st.chat.filter(x => x.id !== e.id), e].slice(-200),
        lastRoll: e.kind === 'roll' ? e : st.lastRoll,
      })),
      setPresence: (presence) => set({ presence }),
      setSounds: (sounds) => set({ sounds }),
      showToast: (text, tone = 'info') => {
        const id = ++toastSeq;
        set({ toast: { id, text, tone } });
        setTimeout(() => { if (get().toast?.id === id) set({ toast: null }); }, 3200);
      },
      clearJoin: () => set({ joinedCampaignId: null }),
    }),
    {
      name: 'grimoire.identity',
      partialize: (s) => ({ identity: s.identity }),
    },
  ),
);
