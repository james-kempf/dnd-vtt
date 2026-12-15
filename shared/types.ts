import type { Ability } from './rules';

// ---------- Reference (seed) data ----------
export interface ClassDef {
  id: string; name: string; hitDie: number; primary: Ability[]; saves: Ability[];
  caster: 'full' | 'half' | 'pact' | 'none'; spellAbility: Ability | null;
  armor: string[]; weapons: string[]; skillChoices: number; skills: string[];
  startingEquipment: string[]; features: string[];
}
export interface RaceDef {
  id: string; name: string; asi: Partial<Record<Ability, number>>; speed: number;
  size: string; darkvision: number; languages: string[]; traits: string[];
}
export interface BackgroundDef {
  id: string; name: string; skills: string[]; tools: string[]; languages: number; feature: string;
}
export interface ConditionDef { id: string; name: string; short: string; description: string }
export interface SpellDef {
  id: string; name: string; level: number; school: string; castingTime: string; range: string;
  components: string; duration: string; concentration: boolean; ritual: boolean; classes: string[];
  description: string; damage?: string; damageType?: string; healing?: string;
  save?: Ability; attack?: boolean; aoe?: { shape: 'cone' | 'circle' | 'cube' | 'line'; size: number; width?: number };
}
export interface WeaponDef {
  id: string; name: string; cost: string; damage: string; damageType: string; weight: number;
  properties: string[]; category: string;
}
export interface ArmorDef {
  id: string; name: string; type: 'light' | 'medium' | 'heavy' | 'shield'; cost: string;
  ac: number; dexCap: number | null; strReq: number; stealthDisadv: boolean; weight: number;
}
export interface GearDef { id: string; name: string; cost: string; weight: number }
export interface EquipmentRef { weapons: WeaponDef[]; armor: ArmorDef[]; gear: GearDef[] }

export interface MonsterAction {
  name: string; kind: 'attack' | 'other'; attackBonus?: number; reach?: string;
  damage?: string; damageType?: string; desc: string;
}
export interface MonsterDef {
  id: string; name: string; size: string; type: string; alignment: string; cr: string;
  ac: number; acNote: string; hp: number; hpFormula: string; speed: string;
  abilities: Record<Ability, number>; senses: string; languages: string;
  damageResistances?: string; damageImmunities?: string; damageVulnerabilities?: string;
  conditionImmunities?: string;
  traits: { name: string; desc: string }[]; actions: MonsterAction[];
  /** Set for GM-created monsters. */
  campaignId?: number | null; portrait?: string | null;
}

export interface RefData {
  classes: ClassDef[]; races: RaceDef[]; backgrounds: BackgroundDef[];
  conditions: ConditionDef[]; spells: SpellDef[]; equipment: EquipmentRef;
}

// ---------- Characters ----------
export interface InventoryItem {
  uid: string;            // stable local id
  name: string;
  kind: 'weapon' | 'armor' | 'gear' | 'custom';
  ref?: string;           // ref id for weapon/armor/gear
  qty: number;
  weight: number;
  equipped: boolean;
  notes?: string;
}

export interface CharacterData {
  name: string;
  race: string;
  className: string;
  subclass: string;
  level: number;
  background: string;
  alignment: string;
  baseScores: Record<Ability, number>;   // before racial bonuses
  racialChoices: Partial<Record<Ability, number>>; // e.g. half-elf / human free bonuses
  scoreMethod: 'standard' | 'pointbuy' | 'manual';
  skillProfs: string[];        // all proficient skill ids (class + background + race picks)
  skillExpertise: string[];
  toolProfs: string[];
  languages: string[];
  inventory: InventoryItem[];
  currency: { cp: number; sp: number; ep: number; gp: number; pp: number };
  spellsKnown: string[];
  spellsPrepared: string[];
  slotsUsed: number[];         // 9 entries
  hpGains: number[];           // HP rolled/chosen for levels 2..20 (index 0 = level 2); empty = average
  hpCurrent: number;
  hpTemp: number;
  hitDiceUsed: number;
  conditions: string[];
  exhaustion: number;
  deathSaves: { successes: number; failures: number };
  inspiration: boolean;
  xp: number;
  portrait: string | null;
  personality: { traits: string; ideals: string; bonds: string; flaws: string };
  notes: string;
}

export interface CharacterRecord {
  id: number;
  campaignId: number;
  owner: string;            // display name of the player who created it
  updatedAt: number;
  data: CharacterData;
}

/** Computed purely from CharacterData + RefData. Never stored. */
export interface Derived {
  scores: Record<Ability, number>;
  mods: Record<Ability, number>;
  prof: number;
  saves: Record<Ability, { value: number; proficient: boolean }>;
  skills: Record<string, { value: number; proficient: boolean; expertise: boolean; ability: Ability }>;
  ac: number;
  acSource: string;
  initiative: number;
  speed: number;
  passivePerception: number;
  maxHp: number;
  hitDice: { die: number; total: number; remaining: number };
  spellcasting: null | { ability: Ability; attack: number; saveDc: number; slots: number[]; slotsLeft: number[] };
  weight: number;
  carryCapacity: number;
  encumbrance: 'none' | 'encumbered' | 'heavily';
  attacks: { id: string; name: string; bonus: number; damage: string; damageType: string; range: string; finesse: boolean }[];
}

// ---------- Dice / session protocol ----------
export type Role = 'gm' | 'player';

export interface ChatEntry {
  id: number;
  ts: number;
  author: string;
  role: Role;
  kind: 'roll' | 'message' | 'system';
  label?: string;
  expression?: string;
  total?: number;
  detail?: string;
  natural?: number;
  crit?: boolean;
  fumble?: boolean;
  /** 'public' or 'gm' (whisper / blind roll: only GMs receive it). */
  visibility: 'public' | 'gm';
  text?: string;
}

export type TokenKind = 'pc' | 'npc' | 'monster';
export type Faction = 'ally' | 'enemy' | 'neutral';
export type TokenLayer = 'token' | 'secret';
export type FogShape =
  | { type: 'circle'; x: number; y: number; r: number }
  | { type: 'poly'; points: number[] }
  | { type: 'stroke'; points: number[]; r: number }; // brush stroke, radius r
export interface FogOp { kind: 'reveal' | 'hide'; shape: FogShape }

export interface Token {
  id: string;
  kind: TokenKind;
  name: string;
  x: number;           // map pixels, top-left of the token
  y: number;
  size: 1 | 2 | 3;     // cells per side
  faction: Faction;
  hp: number | null;
  maxHp: number | null;
  conditions: string[];
  portrait: string | null;
  refId: string | null; // characterId (pc) or monster id (monster/npc)
  hidden: boolean;     // GM-only
  layer: TokenLayer;   // 'secret' is GM-only
}

export interface Drawing {
  id: string;
  kind: 'freehand' | 'ping' | 'ruler' | 'cone' | 'circle' | 'cube' | 'line';
  points: number[];
  color: string;
  gmOnly: boolean;
  author: string;
  // AoE templates: anchor (points[0],points[1]) plus a size in px and an angle in rad
  size?: number;
  width?: number;
  angle?: number;
}

export interface Scene {
  id: number;
  campaignId: number;
  name: string;
  mapUrl: string | null;
  mapWidth: number;
  mapHeight: number;
  gridPx: number;
  offsetX: number;
  offsetY: number;
  ftPerCell: number;
  gridType: 'square' | 'hex';
  layers: { map: boolean; grid: boolean; secret: boolean; tokens: boolean; fog: boolean };
  gridColor: string;
  gridOpacity: number;
  fog: FogOp[];
  tokens: Token[];
  drawings: Drawing[];
}

export interface CombatEntry { tokenId: string; name: string; initiative: number }
export interface Combat { active: boolean; round: number; turn: number; entries: CombatEntry[] }

export interface SoundCue { id: string; name: string; url: string; loop: boolean }
export interface SoundAsset { id: number; campaignId: number; name: string; url: string }

/** One row of a campaign's scene list (no tokens or fog: just enough to pick and preview a scene). */
export interface SceneSummary { id: number; name: string; mapUrl: string | null }

export interface CampaignSummary { id: number; name: string; createdAt: number; activeSceneId: number | null }

export interface Snapshot {
  role: Role;
  campaign: CampaignSummary;
  scenes: SceneSummary[];
  scene: Scene | null;            // GM: any scene; player: the active one only
  characters: CharacterRecord[];
  combat: Combat;
  chat: ChatEntry[];
  sounds: SoundAsset[];
  presence: { name: string; role: Role }[];
  me: { name: string; characterId: number | null };
}

export interface ClientToServer {
  'session:join': (p: { campaignId: number; role: Role; name: string; characterId?: number | null }, ack?: (r: { ok: boolean; error?: string; snapshot?: Snapshot }) => void) => void;
  'roll:post': (p: { expression: string; label?: string; mode?: 'normal' | 'advantage' | 'disadvantage'; whisper?: boolean }) => void;
  'chat:send': (p: { text: string; whisper?: boolean }) => void;
  'scene:activate': (p: { sceneId: number }) => void;
  'scene:view': (p: { sceneId: number }) => void;
  'scene:update': (p: { sceneId: number; patch: Partial<Omit<Scene, 'id' | 'campaignId' | 'fog' | 'tokens' | 'drawings'>> }) => void;
  'token:upsert': (p: { sceneId: number; token: Token }) => void;
  'token:move': (p: { sceneId: number; id: string; x: number; y: number }) => void;
  'token:remove': (p: { sceneId: number; id: string }) => void;
  'token:patch': (p: { sceneId: number; id: string; patch: Partial<Token> }) => void;
  'fog:op': (p: { sceneId: number; op: FogOp }) => void;
  'fog:reset': (p: { sceneId: number; revealAll: boolean }) => void;
  'drawing:add': (p: { sceneId: number; drawing: Drawing }) => void;
  'drawing:clear': (p: { sceneId: number; onlyMine?: boolean }) => void;
  'drawing:remove': (p: { sceneId: number; id: string }) => void;
  /** Moves a drawing so its anchor (points[0], points[1]) lands on x,y; every other point shifts with it. */
  'drawing:move': (p: { sceneId: number; id: string; x: number; y: number }) => void;
  'combat:set': (p: { entries: CombatEntry[] }) => void;
  'combat:add': (p: { entries: { tokenId: string; name: string; bonus: number }[] }) => void;
  'combat:next': () => void;
  'combat:end': () => void;
  'character:save': (p: { characterId: number; data: CharacterData }) => void;
  'sound:cue': (p: { action: 'play' | 'stop' | 'stopAll'; soundId?: number; volume?: number }) => void;
}

export interface ServerToClient {
  'chat:entry': (e: ChatEntry) => void;
  'scene:state': (s: Scene | null) => void;
  'scene:list': (p: { activeSceneId: number | null; scenes: SceneSummary[] }) => void;
  'token:moved': (p: { sceneId: number; id: string; x: number; y: number }) => void;
  'drawing:moved': (p: { sceneId: number; id: string; x: number; y: number }) => void;
  'combat:state': (c: Combat) => void;
  'character:state': (c: CharacterRecord) => void;
  'characters:list': (c: CharacterRecord[]) => void;
  'sound:cue': (p: { action: 'play' | 'stop' | 'stopAll'; sound?: SoundAsset; volume?: number }) => void;
  'presence': (p: { name: string; role: Role }[]) => void;
  'ping:show': (p: { sceneId: number; drawing: Drawing }) => void;
  'error:msg': (p: { message: string }) => void;
}
