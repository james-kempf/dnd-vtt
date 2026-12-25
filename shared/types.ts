import type { Ability } from './rules';

// ---------- Reference (seed) data ----------
/** Where a reference entry comes from. Seed entries leave `source` out (read as 'srd'); entries a table created
 *  (shared/content.ts) carry 'homebrew' once merged into RefData, so the UI can badge them. */
export type ContentSource = 'srd' | 'homebrew';
/** Sourcebook id from shared/sources.ts. Absent: SRD 5.1. Independent of `source` (seed vs homebrew). */
export type BookId = string;
/** Spells a feature or option lets you pick. Without `anyClass` the pool is the class list; without `level`
 *  it is every level you have slots for (or cantrips when `cantrip`). `fromKnown` picks among spells already
 *  known (Spell Mastery) instead of learning new ones; `countsAsKnown` takes the picks out of the class's
 *  spells-known increase for that level (Magical Secrets). */
export interface SpellGrant {
  count: number; label: string; anyClass?: boolean; cantrip?: boolean; level?: number;
  fromKnown?: boolean; countsAsKnown?: boolean;
}
/** Limited uses of a feature, shown as a marker on the sheet. `max` is a fixed count, a table indexed by
 *  level - 1 (class level for class features, character level for racial traits; `null` = unlimited), or a
 *  formula: `level` × level + `ability` modifier + `add`, at least `min`. `kind` picks the marker: `pips`
 *  (one checkbox per use, the default), `pool` (a counter, for points such as ki), or `dc` (a counter of uses
 *  whose save DC is `dc.base` + `dc.step` per use, as Relentless Rage). `shortFrom` makes a long-rest
 *  feature recharge on a short rest from that level (Font of Inspiration). */
export interface UsesDef {
  max: number | (number | null)[] | { level?: number; ability?: Ability; add?: number; min?: number };
  recharge: 'short' | 'long';
  kind?: 'pips' | 'pool' | 'dc';
  /** What a pool counts, e.g. "ki points". */
  unit?: string;
  dc?: { base: number; step: number };
  shortFrom?: number;
}
/** A class or subclass feature gained at a class level (or a racial trait). A feature may ask for a choice. */
export interface FeatureDef {
  id: string; level: number; name: string; description: string;
  /** Limited uses, tracked in CharacterData.featureUses. */
  uses?: UsesDef;
  /** Choose `count` options from the option group (optionally only the listed option ids). */
  choice?: { group: string; count: number; options?: string[] };
  /** Choose this many proficient skills to gain expertise in. */
  expertise?: number;
  /** Choose this many new skill proficiencies. */
  skills?: number;
  grants?: SpellGrant[];
  /** Ability Score Improvement (or a feat). */
  asi?: boolean;
  /** The feature where the subclass is chosen. */
  subclass?: boolean;
  /** Armor proficiencies the feature adds. */
  armor?: string[];
  /** Weapon proficiencies the feature adds (Hex Warrior: martial). Same words as ClassDef.weapons. */
  weapons?: string[];
  /** 2024 features that grant a feat of this category (Fighting Style, Epic Boon): Level Up offers the feats of
   *  that category whose prerequisites are met; the pick is recorded in LevelRecord.featPicks. */
  featChoice?: 'fighting-style' | 'epic-boon';
  /** A rule the sheet applies while the feature is gained (SRD features get theirs by id in shared/character.ts). */
  effect?: FeatureEffect;
  /** Adds `amount` to each listed ability, lifting its cap to `max` (Primal Champion, Body and Mind). */
  scoreBonus?: { abilities: Ability[]; amount: number; max: number };
  /** Saving throw proficiencies the feature adds (Slippery Mind: WIS and CHA). */
  saves?: Ability[];
  /** Spell ids always prepared while the feature is gained; they do not count against the prepared limit. */
  alwaysPrepared?: string[];
  /** Other classes' spell lists this class may also learn and prepare from once the feature is gained (2024 Magical Secrets). */
  spellLists?: string[];
  /** Spell ids this class may also learn and prepare once the feature is gained (Evolutionist method spell lists). */
  listSpells?: string[];
}
/** unarmored-defense-*: AC 10 + DEX + CON/WIS/CHA without body armor; fast-movement: +10 ft speed unless in heavy armor;
 *  unarmored-movement: +10 ft speed (rising to +30 at level 18) without armor or shield; all-saves: proficient in every save;
 *  jack-of-all-trades: half proficiency (rounded down) on ability checks without proficiency;
 *  draconic-resilience: AC 10 + DEX + CHA without body armor and +1 hit point per level (2024 Draconic Sorcery);
 *  aura-of-protection: + CHA modifier (minimum +1) to every saving throw. */
export type FeatureEffect = 'unarmored-defense-con' | 'unarmored-defense-wis' | 'unarmored-defense-cha' | 'fast-movement' | 'unarmored-movement' | 'all-saves' | 'jack-of-all-trades'
  | 'draconic-resilience' | 'aura-of-protection';
export interface SubclassDef { id: string; name: string; description: string; features: FeatureDef[]; source?: ContentSource; book?: BookId }
export interface ClassSpellcasting {
  /** known: a fixed list that can swap one spell per level; prepared: picks daily from the whole list;
   *  spellbook: the wizard adds two spells to the book each level. */
  style: 'known' | 'prepared' | 'spellbook';
  cantrips?: number[];   // cantrips known at levels 1-20
  known?: number[];      // spells known at levels 1-20 (known casters)
  swap?: boolean;        // may replace one known spell on level-up
  /** 2024 prepared-spells table, levels 1-20: the most leveled spells prepared at once (replaces ability mod + level). */
  prepared?: number[];
}
export interface ClassDef {
  id: string; name: string; hitDie: number; primary: Ability[]; saves: Ability[];
  /** artificer: half caster rounding up, so it has slots from level 1. surge: Evolutionist Visceral Surge, a few slots
   *  at one level (ceil(level/4)) that return on a short rest. */
  caster: 'full' | 'half' | 'artificer' | 'pact' | 'surge' | 'none'; spellAbility: Ability | null;
  armor: string[]; weapons: string[]; skillChoices: number; skills: string[];
  startingEquipment: string[]; features: string[];
  // Level progression (data/seed/class-progression.json). Optional so an older seed still loads.
  subclassLevel?: number; subclassLabel?: string; asiLevels?: number[];
  spellcasting?: ClassSpellcasting | null;
  progression?: FeatureDef[]; subclasses?: SubclassDef[];
  /** The class whose spell list this class uses (a 2024 class reuses its SRD class's list). Absent: its own id. */
  spellList?: string;
  /** 2024 Weapon Mastery: how many weapon kinds' mastery properties the class knows at levels 1-20. */
  masteries?: number[];
  /** Weapon Mastery picks only melee weapons (2024 Barbarian). */
  masteryMelee?: boolean;
  source?: ContentSource;
  book?: BookId;
}
export interface OptionDef {
  id: string; name: string; description: string;
  /** pact: a pact boon (SRD pact-boon group) or a 2024 pact invocation id already chosen; option: another option id already chosen. */
  prereq?: { level?: number; pact?: string; spell?: string; option?: string };
  /** May be chosen again at a later level (2024 Agonizing Blast, Lessons of the First Ones). */
  repeatable?: boolean;
  grants?: SpellGrant[];
  /** Skill proficiencies the option adds. */
  skills?: string[];
  /** Armor and weapon proficiencies the option adds (Divine Order: Protector). Same words as ClassDef.armor/weapons. */
  armor?: string[];
  weapons?: string[];
  damageType?: string;
  /** Spell ids the class may also learn and prepare once this option is chosen (Evolutionist upgrades). */
  listSpells?: string[];
  source?: ContentSource;
  book?: BookId;
}
export interface OptionGroupDef { id: string; name: string; options: OptionDef[]; source?: ContentSource; book?: BookId }
/** origin: taken from a background, never at an ASI; epic-boon: level 19+; fighting-style: only with a Fighting Style feature. */
export type FeatCategory = 'origin' | 'general' | 'fighting-style' | 'epic-boon';
export interface FeatDef {
  id: string; name: string; description: string;
  /** Ability minimum (both or neither of ability/min) and/or character level. */
  prereq?: { ability?: Ability; min?: number; level?: number };
  /** Prerequisites the engine does not check, shown as text ("Spellcasting feature"). */
  prereqText?: string;
  category?: FeatCategory;
  /** Ability increase the feat grants (2024 half-feats, Epic Boons): +amount (default 1) to one of `abilities`
   *  (one listed = fixed, more = chosen when the feat is taken, kept in LevelRecord.featAsi), never above `max`
   *  (default 20; Epic Boons 30). `save`: the raised ability also gains saving throw proficiency (Resilient). */
  asi?: { abilities: Ability[]; amount?: number; max?: number; save?: boolean };
  source?: ContentSource;
  book?: BookId;
}
export interface RaceDef {
  id: string; name: string; asi: Partial<Record<Ability, number>>; speed: number;
  size: string; darkvision: number; languages: string[]; traits: string[];
  /** The traits described for the sheet (level is the character level the trait needs). */
  features?: FeatureDef[];
  source?: ContentSource;
  book?: BookId;
}
export interface BackgroundDef {
  id: string; name: string; skills: string[]; tools: string[]; languages: number; feature: string;
  featureDescription?: string;
  /** 2024 backgrounds: the three abilities its +2/+1 or +1/+1/+1 increase may go to. */
  abilityOptions?: Ability[];
  /** Origin feat ids: one is fixed, more is a choice of one. */
  originFeat?: string[];
  source?: ContentSource;
  book?: BookId;
}
export interface ConditionDef { id: string; name: string; short: string; description: string; source?: ContentSource; book?: BookId }
export interface SpellDef {
  id: string; name: string; level: number; school: string; castingTime: string; range: string;
  components: string; duration: string; concentration: boolean; ritual: boolean; classes: string[];
  description: string; damage?: string; damageType?: string; healing?: string;
  save?: Ability; attack?: boolean; aoe?: { shape: 'cone' | 'circle' | 'cube' | 'line'; size: number; width?: number };
  source?: ContentSource;
  book?: BookId;
}
export const MAGIC_ITEM_RARITIES = ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'] as const;
export type MagicItemRarity = (typeof MAGIC_ITEM_RARITIES)[number];
/** What makes a weapon, armor or gear entry a magic item: it has a `rarity`. Plain items have none of these. */
export interface MagicProps {
  rarity?: MagicItemRarity;
  /** As the book prints it: "Wondrous item", "Ring", "Weapon (any sword)", "Armor (plate)". */
  itemType?: string;
  attunement?: boolean;
  /** "by a wizard" and the like. */
  attunementReq?: string;
  /** The rules text (shown in the Items page and as a tip on the sheet). Effects other than `bonus` are not applied. */
  description?: string;
}
export interface WeaponDef extends MagicProps {
  id: string; name: string; cost: string; damage: string; damageType: string; weight: number;
  properties: string[]; category: string;
  /** 2024 mastery property (set on the weapons in data/seed/items.json). */
  mastery?: WeaponMastery;
  /** Magic bonus to attack and damage rolls. */
  bonus?: number;
  /** A magic weapon of no single kind ("any sword"): its stats above are blank and the character picks the base weapon
   *  (InventoryItem.base). */
  generic?: boolean;
  source?: ContentSource;
  book?: BookId;
}
export interface ArmorDef extends MagicProps {
  id: string; name: string; type: 'light' | 'medium' | 'heavy' | 'shield'; cost: string;
  ac: number; dexCap: number | null; strReq: number; stealthDisadv: boolean; weight: number;
  /** Magic bonus to AC (a shield's adds to its own +2). */
  bonus?: number;
  /** Armor of no single kind ("light, medium, or heavy"): the character picks the base armor (InventoryItem.base). */
  generic?: boolean;
  source?: ContentSource;
  book?: BookId;
}
export interface GearDef extends MagicProps { id: string; name: string; cost: string; weight: number; source?: ContentSource; book?: BookId }
export const WEAPON_MASTERIES = ['cleave', 'graze', 'nick', 'push', 'sap', 'slow', 'topple', 'vex'] as const;
export type WeaponMastery = (typeof WEAPON_MASTERIES)[number];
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
  book?: BookId;
}

/** A campaign's rules edition (shared/ruleset.ts): '2014' (5e) or '2024' (5.5e). */
export type Ruleset = '2014' | '2024';

export interface RefData {
  classes: ClassDef[]; races: RaceDef[]; backgrounds: BackgroundDef[];
  conditions: ConditionDef[]; spells: SpellDef[]; equipment: EquipmentRef;
  options: OptionGroupDef[]; feats: FeatDef[];
  /** The campaign ruleset the engine's rule switches read. Stamped only by withRuleset / rulesetRefs
   *  (shared/ruleset.ts); never stored, and GET /api/ref never sends it. Absent (tools): today's rules. */
  ruleset?: Ruleset;
}

// ---------- Content (SRD and homebrew), see shared/content.ts ----------
export type ContentType = 'spell' | 'feat' | 'race' | 'background' | 'class' | 'subclass' | 'option' | 'condition' | 'weapon' | 'armor' | 'gear' | 'monster';
/** A homebrew subclass names the class it belongs to; merged into RefData it sits in that class's `subclasses`. */
export type HomebrewSubclass = SubclassDef & { classId: string };
/** A homebrew class option group. With `group` its options join that existing group (homebrew invocations);
 *  without it the entry is a new group that a class feature's choice can name. */
export type HomebrewOptionGroup = OptionGroupDef & { group?: string };
/** The reference shape each content type stores: exactly what the existing consumers read. */
export interface ContentDataMap {
  spell: SpellDef; feat: FeatDef; race: RaceDef; background: BackgroundDef; class: ClassDef; subclass: HomebrewSubclass;
  option: HomebrewOptionGroup; condition: ConditionDef;
  weapon: WeaponDef; armor: ArmorDef; gear: GearDef; monster: MonsterDef;
}
/** The common envelope of one piece of content. `data` holds the reference shape (its `id` and `name` match). */
export interface ContentEntry<T extends ContentType = ContentType> {
  id: string; type: T; name: string; source: ContentSource; data: ContentDataMap[T];
  campaignId: number | null; createdAt: number | null; updatedAt: number | null;
}

// ---------- Characters ----------
export interface InventoryItem {
  uid: string;            // stable local id
  name: string;
  kind: 'weapon' | 'armor' | 'gear' | 'custom';  // saved sheets may also say 'magic' (normalizeInventory)
  ref?: string;           // ref id for weapon/armor/gear (magic items included)
  base?: string;          // the base weapon/armor id chosen for a `generic` magic weapon/armor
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
  /** Choices made at each class level (level 1 from the builder, then one per Level Up). Older
   *  characters have none; their features are listed without choices. */
  levels: LevelRecord[];
  /** Uses spent of limited-use features, keyed by feature id (FeatureEntry.id). Missing = none spent. */
  featureUses: Record<string, number>;
  /** Weapon ids whose mastery property the character can use (2024 Weapon Mastery). Older characters: none. */
  masteries?: string[];
  /** Spent pact magic slots (9 entries) of a multiclass character whose pact slots are kept apart from its
   *  shared slots (Derived.spellcasting.pact). Absent: none spent. */
  pactSlotsUsed?: number[];
}

/** What the player chose when they took a level. Applied on confirm; removing the top level reverts it. */
export interface LevelRecord {
  /** Character level. */
  level: number;
  /** Multiclassing: the class this level went to, when not `CharacterData.className` (absent: that class).
   *  `className`, `subclass` stay the first class; other classes and their levels are read from these records. */
  classId?: string;
  subclass?: string;
  /** The character's subclass text before `subclass` was picked (an older free-text value), for undo. */
  prevSubclass?: string;
  asi?: Partial<Record<Ability, number>>;
  feat?: string;
  /** Feature id -> chosen option ids. */
  options?: Record<string, string[]>;
  /** Skills that gained expertise at this level. */
  expertise?: string[];
  /** Skill proficiencies this level added (bonus proficiencies, invocations). */
  skills?: string[];
  /** Spell pick key -> chosen spell ids, as chosen in the flow. */
  spells?: Record<string, string[]>;
  /** Spell ids this level added to `spellsKnown` (for undo). */
  learned?: string[];
  /** One known spell replaced by another. */
  swap?: { from: string; to: string };
  /** Weapon ids whose mastery this level added (for undo). */
  masteries?: string[];
  /** Feature id -> feat id, for features with `featChoice` (Fighting Style, Epic Boon). */
  featPicks?: Record<string, string>;
  /** Feat id -> ability chosen for the feat's increase (FeatDef.asi with more than one ability). */
  featAsi?: Record<string, Ability>;
  /** Tool proficiencies this level added to `toolProfs` (multiclass proficiencies), for undo. */
  tools?: string[];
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
  /** Plain ability check bonus (no skill): the modifier plus Jack of All Trades or Remarkable Athlete. */
  checks: Record<Ability, number>;
  skills: Record<string, { value: number; proficient: boolean; expertise: boolean; ability: Ability }>;
  ac: number;
  acSource: string;
  initiative: number;
  speed: number;
  passivePerception: number;
  maxHp: number;
  /** `die`: the first class's die. `dice`: one die per level, largest first; spent dice are taken from the front. */
  hitDice: { die: number; total: number; remaining: number; dice: number[] };
  /** The first spellcasting class's ability, attack and DC. `slots`: its own table for one class with slots, the
   *  multiclass table for more. `shortRest`: `slots` return on a short rest (pact magic or Visceral Surge alone).
   *  `pact`: pact magic of a multiclass character that also has shared slots, spent in CharacterData.pactSlotsUsed.
   *  `classes`: every spellcasting class (more than one when multiclassed). */
  spellcasting: null | {
    ability: Ability; attack: number; saveDc: number; slots: number[]; slotsLeft: number[]; alwaysPrepared: string[];
    shortRest: boolean;
    pact?: { slots: number[]; slotsLeft: number[] };
    classes: { id: string; name: string; ability: Ability; attack: number; saveDc: number }[];
  };
  weight: number;
  carryCapacity: number;
  encumbrance: 'none' | 'encumbered' | 'heavily';
  /** `mastery`: the weapon's mastery property, when the character has mastered that weapon. */
  attacks: { id: string; name: string; bonus: number; damage: string; damageType: string; range: string; finesse: boolean; mastery?: WeaponMastery }[];
  armorProfs: string[];
  /** Class weapon proficiencies plus those added by chosen options. */
  weaponProfs: string[];
  /** Class, subclass and feat features gained so far, with the choices made for them. */
  features: FeatureEntry[];
}

export interface FeatureEntry {
  id: string; level: number; name: string; description: string;
  /** Where it came from: the class, subclass or race name, 'Feat' or 'Background'. */
  source: string;
  kind: 'class' | 'race' | 'background' | 'feat';
  /** Limited uses at the current level, when the feature has them. */
  uses?: FeatureUses;
  /** Chosen options (name and description), if the feature asks for a choice. */
  choices: { name: string; description: string }[];
  /** True when the feature asks for a choice that was never made (characters from before level choices). */
  pending: boolean;
}

/** A feature's uses at the current level. `used` is clamped to `max`; `unlimited` features have no marker count. */
export interface FeatureUses {
  max: number; used: number; unlimited: boolean;
  recharge: 'short' | 'long';
  kind: 'pips' | 'pool' | 'dc';
  unit?: string;
  dc?: { base: number; step: number };
}

// ---------- Dice / session protocol ----------
export type Role = 'gm' | 'player';

/** Most chat entries kept per campaign: the server prunes older rows on insert, history loads and the client store hold at most this many. */
export const CHAT_CAP = 200;

/** Dice theme ids (the looks live in client/src/dice3d/themes.ts, which must define exactly these). */
export const DICE_THEME_IDS = ['bronze', 'basic', 'ivory', 'dragon', 'verdigris', 'arcane'] as const;
export type DiceThemeId = typeof DICE_THEME_IDS[number];
export const isDiceThemeId = (v: unknown): v is DiceThemeId => typeof v === 'string' && (DICE_THEME_IDS as readonly string[]).includes(v);

export interface ChatEntry {
  id: number;
  ts: number;
  author: string;
  role: Role;
  kind: 'roll' | 'message' | 'system' | 'listing';
  label?: string;
  expression?: string;
  total?: number;
  detail?: string;
  natural?: number;
  crit?: boolean;
  fumble?: boolean;
  /** Roll entries: every die rolled, per notation group (kept = the values that count after kh/kl, adv/dis). */
  dice?: { sides: number; rolls: number[]; kept: number[] }[];
  /** 'public' or 'gm' (whisper / blind roll: only GMs receive it). */
  visibility: 'public' | 'gm';
  text?: string;
  /** Roll entries: the roller's dice theme, so every viewer sees their dice. Absent on old rows and server-made rolls. */
  diceTheme?: DiceThemeId;
  /** Listing entries: the posted spell, item or feature as it was when posted. */
  listing?: ChatListing;
}

/** The kinds of sheet entry that can be posted to the log (shared/listing.ts). */
export type ListingType = 'spell' | 'item' | 'feature';
/** An item with its catalogue entry; `base` is what a `generic` one was given on the sheet. `custom`: not from the catalogue. */
export type ItemListing =
  | { kind: 'weapon'; def: WeaponDef; base?: WeaponDef }
  | { kind: 'armor'; def: ArmorDef; base?: ArmorDef }
  | { kind: 'gear' | 'custom'; def: GearDef };
export type FeatureListing = Pick<FeatureEntry, 'name' | 'level' | 'description' | 'source' | 'kind' | 'choices'>;
export type ChatListing =
  | { type: 'spell'; spell: SpellDef; classNames: string[] }
  | { type: 'item'; item: ItemListing }
  | { type: 'feature'; feature: FeatureListing };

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
  /** Light the token carries (torch 40, lantern 60), in feet. In a dark scene it lights that far past the walls for
   *  every player with line of sight there, not only its owner; a hidden or secret-layer token's light lights nothing.
   *  Absent: none. */
  light?: number;
}

/** A wall segment (map pixels) that blocks sight in a dynamic-fog scene; a door blocks only while closed. GM only. */
export interface Wall { id: string; x1: number; y1: number; x2: number; y2: number; door?: boolean; open?: boolean }
/** Scene lighting for dynamic fog: bright and dim leave sight unlimited, dark limits it to darkvision, carried light,
 *  or a 4-foot radius around tokens for characters with neither. */
export type Lighting = 'bright' | 'dim' | 'dark';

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

/** Areas explored under dynamic fog: a grid of w x h cells over the whole map, `runs` the start,length pairs of its
 *  explored cells, counted row by row. */
export interface Explored { w: number; h: number; runs: number[] }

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
  layers: { map: boolean; grid: boolean; tokens: boolean; fog: boolean };
  gridColor: string;
  gridOpacity: number;
  fog: FogOp[];
  tokens: Token[];
  drawings: Drawing[];
  /** Dynamic fog: players see only what their characters' tokens can see (line of sight past walls, lighting).
   *  Absent on scenes made before it existed: off. Manual fog still applies and marks areas as already explored. */
  vision?: boolean;
  /** Absent: 'bright'. */
  lighting?: Lighting;
  /** GM only: players never receive walls (the server strips them and sends `sight` instead). */
  walls?: Wall[];
  /** Views of a dynamic-fog scene only: polygons (flat points, whole pixels) whose union is what the viewer sees (the
   *  GM: what all player characters see together), computed by the server for each viewer and never stored in the
   *  scene. null: no dynamic fog. */
  sight?: number[][] | null;
  /** Views of a dynamic-fog scene only: what the player characters have explored, the same for every viewer. Stored
   *  apart from the scene (table `explored`). null: nothing yet, or no dynamic fog. */
  explored?: Explored | null;
}

/** One token in the fight. `kind`, `faction` and `portrait` are filled in from the token when the server sends it, never
 *  stored; absent when no scene has the token any more. */
export interface CombatMember { tokenId: string; name: string; kind?: TokenKind; faction?: Faction; portrait?: string | null }
/** One turn: a single creature, or every creature of one type acting together on one initiative. `key` is what the
 *  bundle takes in (shared/initiative.ts bundleKey); absent on player characters, one-offs and creatures split off. */
export interface CombatTurn { id: string; initiative: number; members: CombatMember[]; key?: string }
/** `turns` is in initiative order; `current` is the id of the turn that is up. `begun`: a turn has been advanced (until
 *  then the top of the order is up). Players get their own view of it (shared/initiative.ts playerCombat). */
export interface Combat { active: boolean; round: number; current: string | null; turns: CombatTurn[]; begun?: boolean }

export interface SoundCue { id: string; name: string; url: string; loop: boolean }
export interface SoundAsset { id: number; campaignId: number; name: string; url: string }

/** One row of a campaign's scene list (no tokens or fog: just enough to pick and preview a scene). */
export interface SceneSummary { id: number; name: string; mapUrl: string | null }

/** Which tokens show their HP bar to players, by token kind; `hideAll` overrides the three. The GM always sees every
 *  bar. Enforced on the server: a player's view of a token whose bar is off carries no hp or maxHp. */
export interface HpBars { pc: boolean; npc: boolean; monster: boolean; hideAll: boolean }
export const DEFAULT_HP_BARS: HpBars = { pc: true, npc: true, monster: true, hideAll: false };

export interface CampaignSummary { id: number; name: string; createdAt: number; activeSceneId: number | null; ruleset: Ruleset; hpBars: HpBars }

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
  /** viewSceneId: a GM rejoining after a reconnect gets that scene in the snapshot (if it is still in the campaign) instead of the live one. */
  'session:join': (p: { campaignId: number; role: Role; name: string; characterId?: number | null; viewSceneId?: number | null }, ack?: (r: { ok: boolean; error?: string; snapshot?: Snapshot }) => void) => void;
  /** Leaves the campaign room (back to the lobby): no more presence, broadcasts or sound cues. */
  'session:leave': () => void;
  'roll:post': (p: { expression: string; label?: string; mode?: 'normal' | 'advantage' | 'disadvantage'; whisper?: boolean; diceTheme?: string }) => void;
  'chat:send': (p: { text: string; whisper?: boolean }) => void;
  /** Posts an entry of a character's sheet to the log. `id`: a spell id, an inventory uid or a feature id; the server looks it up. */
  'chat:listing': (p: { characterId: number; type: ListingType; id: string }, ack: (r: { ok: boolean; error?: string }) => void) => void;
  'scene:activate': (p: { sceneId: number }) => void;
  'scene:view': (p: { sceneId: number }) => void;
  /** GM only. Creates an empty scene; the ack carries it. */
  'scene:create': (p: { name: string }, ack: (r: { ok: boolean; error?: string; scene?: Scene }) => void) => void;
  /** GM only. Removes the scene with its tokens, fog and drawings; if it was live, the first remaining scene goes live. */
  'scene:delete': (p: { sceneId: number }) => void;
  /** GM only. `walls` replaces the scene's walls; `sight` and `explored` are ignored. */
  'scene:update': (p: { sceneId: number; patch: Partial<Omit<Scene, 'id' | 'campaignId' | 'fog' | 'tokens' | 'drawings' | 'sight'>> }) => void;
  'token:upsert': (p: { sceneId: number; token: Token }) => void;
  'token:move': (p: { sceneId: number; id: string; x: number; y: number }) => void;
  /** Moves a token along a route of top-left positions (2 to 32), one step every ~150 ms, as token:move would at each:
   *  same permission, each viewer gets every step (and a player under dynamic fog the sight there). A token:move or a
   *  new path for the token stops a route still running. */
  'token:path': (p: { sceneId: number; id: string; path: { x: number; y: number }[] }) => void;
  'token:remove': (p: { sceneId: number; id: string }) => void;
  'token:patch': (p: { sceneId: number; id: string; patch: Partial<Token> }) => void;
  'fog:op': (p: { sceneId: number; op: FogOp }) => void;
  'fog:reset': (p: { sceneId: number; revealAll: boolean }) => void;
  'drawing:add': (p: { sceneId: number; drawing: Drawing }) => void;
  'drawing:clear': (p: { sceneId: number; onlyMine?: boolean }) => void;
  'drawing:remove': (p: { sceneId: number; id: string }) => void;
  /** Moves a drawing so its anchor (points[0], points[1]) lands on x,y; every other point shifts with it. */
  'drawing:move': (p: { sceneId: number; id: string; x: number; y: number }) => void;
  /** GM only, as every combat event. Rolls one d20 + bonus per turn; see shared/initiative.ts addToCombat. */
  'combat:add': (p: { entries: { tokenId: string; bonus: number }[] }) => void;
  'combat:remove': (p: { tokenIds: string[] }) => void;
  'combat:initiative': (p: { turnId: string; initiative: number }) => void;
  /** Swaps a turn with the one before (-1) or after (1) it. */
  'combat:move': (p: { turnId: string; dir: 1 | -1 }) => void;
  /** Splits a creature from its bundle, or (`split: false`) puts it back with its type. */
  'combat:split': (p: { tokenId: string; split: boolean }) => void;
  'combat:next': () => void;
  'combat:prev': () => void;
  'combat:end': () => void;
  /** Refused with error:msg on 'Invalid level.' or 'Not enough XP to level up.'. The sent xp is ignored: only xp:award changes it. */
  'character:save': (p: { characterId: number; data: CharacterData }) => void;
  /** GM only. Each character gets the full amount, floored at its level's threshold; `applied` holds the real delta per id. */
  'xp:award': (p: { characterIds: number[]; amount: number }, ack: (r: { ok: boolean; error?: string; applied?: { id: number; delta: number }[] }) => void) => void;
  /** The GM deletes any character, a player only their own. */
  'character:delete': (p: { characterId: number }, ack: (r: { ok: boolean; error?: string }) => void) => void;
  'sound:cue': (p: { action: 'play' | 'stop' | 'stopAll'; soundId?: number; volume?: number }) => void;
  /** GM only. url must be an /uploads/ path from POST /api/upload. */
  'sound:add': (p: { name: string; url: string }, ack: (r: { ok: boolean; error?: string; sound?: SoundAsset }) => void) => void;
  'sound:delete': (p: { soundId: number }, ack: (r: { ok: boolean; error?: string }) => void) => void;
  /** GM only. Changes the campaign's ruleset; everyone at the table gets campaign:updated. */
  'campaign:update': (p: { ruleset: Ruleset }, ack?: (r: { ok: boolean; error?: string }) => void) => void;
  /** GM only. Sets which tokens' HP bars players see; everyone at the table gets campaign:updated. */
  'campaign:hpBars': (p: HpBars, ack?: (r: { ok: boolean; error?: string }) => void) => void;
}

export interface ServerToClient {
  'chat:entry': (e: ChatEntry) => void;
  'scene:state': (s: Scene | null) => void;
  'scene:list': (p: { activeSceneId: number | null; scenes: SceneSummary[] }) => void;
  'scene:deleted': (p: { sceneId: number }) => void;
  /** `glide`: a step of a token:path route; the token slides there over that many ms instead of jumping. */
  'token:moved': (p: { sceneId: number; id: string; x: number; y: number; glide?: number }) => void;
  /** A token added, changed, or come into this viewer's view (sent instead of the whole scene). `before` is the id
   *  of the token it is drawn under (null: on top); an existing token keeps its place. */
  'token:updated': (p: { sceneId: number; token: Token; before: string | null }) => void;
  /** A token removed, or gone out of this viewer's view (hidden or moved to the secret layer). */
  'token:removed': (p: { sceneId: number; id: string }) => void;
  /** Scene fields changed by scene:update (map, grid, layers, name, vision, lighting; walls to the GM only); tokens,
   *  fog and drawings are not included. In a dynamic-fog scene it also carries `sight` whenever it changes, and the whole
   *  `explored` when dynamic fog is switched or explored areas were taken back. */
  'scene:updated': (p: { sceneId: number; patch: Partial<Omit<Scene, 'id' | 'campaignId' | 'fog' | 'tokens' | 'drawings'>> }) => void;
  /** Newly explored areas only, to be added to the scene's `explored`. */
  'explored:added': (p: { sceneId: number; explored: Explored }) => void;
  'drawing:moved': (p: { sceneId: number; id: string; x: number; y: number }) => void;
  /** One fog op appended to a scene (sent instead of the whole scene). */
  'fog:added': (p: { sceneId: number; op: FogOp }) => void;
  /** One drawing appended to a scene; the scene keeps the newest 400. */
  'drawing:added': (p: { sceneId: number; drawing: Drawing }) => void;
  'sounds:list': (s: SoundAsset[]) => void;
  /** The campaign was deleted from the lobby; the server has already taken this socket out of it. */
  'campaign:deleted': (p: { campaignId: number }) => void;
  /** The campaign's settings (ruleset, HP bars) changed. */
  'campaign:updated': (p: { campaign: CampaignSummary }) => void;
  'combat:state': (c: Combat) => void;
  'character:state': (c: CharacterRecord) => void;
  'characters:list': (c: CharacterRecord[]) => void;
  'sound:cue': (p: { action: 'play' | 'stop' | 'stopAll'; sound?: SoundAsset; volume?: number }) => void;
  /** Homebrew content of this campaign was created, changed or deleted: refetch /api/ref (and monster lists). */
  'content:changed': (p: { type: ContentType; id: string }) => void;
  'presence': (p: { name: string; role: Role }[]) => void;
  'ping:show': (p: { sceneId: number; drawing: Drawing }) => void;
  'error:msg': (p: { message: string }) => void;
}
