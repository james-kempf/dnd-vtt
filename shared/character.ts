// Pure derivation of every computed character value. Used by the server (token HP/AC
// sync, roll modifiers) and the client (sheet, builder preview), so the numbers match.
// Class features that change numbers (ASIs, Fighting Style, Draconic Resilience, Jack of All Trades,
// Aura of Protection and so on) are applied here by feature id; the rest are listed in `features`.
import { ABILITIES, type Ability, SKILLS, abilityMod, profBonus, spellSlots, fmtMod, xpFloor, multiclassSlots, slotsRecoverOnShortRest } from './rules';
import { TWIN_SUFFIX, dropTwins } from './sources';
import { prefer2024, raceAsiIgnored } from './ruleset';
import type {
  BackgroundDef, CharacterData, ClassDef, Derived, FeatDef, FeatureDef, FeatureEffect, FeatureEntry, FeatureUses, LevelRecord, OptionDef, OptionGroupDef, RefData, InventoryItem, SubclassDef, UsesDef, WeaponDef, ArmorDef,
} from './types';

export const DEFAULT_SCORES: Record<Ability, number> = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };

export function emptyCharacter(): CharacterData {
  return {
    name: '', race: 'human', className: 'fighter', subclass: '', level: 1, background: 'soldier', alignment: '',
    baseScores: { ...DEFAULT_SCORES }, racialChoices: {}, scoreMethod: 'standard',
    skillProfs: [], skillExpertise: [], toolProfs: [], languages: ['Common'],
    inventory: [], currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    spellsKnown: [], spellsPrepared: [], slotsUsed: Array(9).fill(0), hpGains: [],
    hpCurrent: 0, hpTemp: 0, hitDiceUsed: 0, conditions: [], exhaustion: 0,
    deathSaves: { successes: 0, failures: 0 }, inspiration: false, xp: 0, portrait: null,
    personality: { traits: '', ideals: '', bonds: '', flaws: '' }, notes: '', levels: [], featureUses: {}, masteries: [],
  };
}

/** Fills fields added after a character was saved (e.g. `levels`), so older records load safely. */
export function normalizeCharacter(data: Partial<CharacterData>): CharacterData {
  const c = { ...emptyCharacter(), ...data };
  if (!Array.isArray(c.levels)) c.levels = [];
  if (!Array.isArray(c.hpGains)) c.hpGains = [];
  if (!Array.isArray(c.masteries)) c.masteries = [];
  if (c.pactSlotsUsed !== undefined && !Array.isArray(c.pactSlotsUsed)) delete c.pactSlotsUsed;
  // Level: a whole number 1..20. XP: at least the threshold of that level. Every read and save comes through here,
  // so this floor is also the migration for characters saved before XP was GM-controlled.
  const level = Number(c.level);
  c.level = Number.isFinite(level) ? Math.max(1, Math.min(20, Math.floor(level))) : 1;
  const xp = Number(c.xp);
  c.xp = Math.max(Number.isFinite(xp) ? xp : 0, xpFloor(c.level));
  // Spent feature uses: keep whole, non-negative counts only.
  const uses = c.featureUses && typeof c.featureUses === 'object' && !Array.isArray(c.featureUses) ? c.featureUses : {};
  c.featureUses = Object.fromEntries(Object.entries(uses)
    .filter(([, n]) => typeof n === 'number' && Number.isFinite(n) && n > 0)
    .map(([k, n]) => [k, Math.floor(n)]));
  return c;
}

/** A character created over REST (unauthenticated): always level 1 with 0 XP, whatever the client sent. */
export function newCharacterData(raw: unknown): CharacterData {
  const data = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Partial<CharacterData> : {};
  return normalizeCharacter({ ...data, level: 1, xp: 0 });
}

export function findClass(refs: RefData, id: string): ClassDef {
  return refs.classes.find(c => c.id === id) ?? refs.classes[0];
}

// ---------- Multiclassing ----------
// CharacterData.className/subclass stay the first class; each later level's class is LevelRecord.classId (absent:
// the first class), so single-class characters and records saved before multiclassing read unchanged.

/** Multiclassing rules of a class: ability minimums (13 in every ability of one of the `req` groups) and the
 *  proficiencies gained when it is not the first class (skills: picks, from the class's list unless `anySkill`). */
export interface MulticlassRule { req: Ability[][]; armor?: string[]; weapons?: string[]; tools?: string[]; skills?: number; anySkill?: boolean }
const MULTICLASS: Record<string, MulticlassRule> = {
  barbarian: { req: [['str']], armor: ['shields'], weapons: ['simple', 'martial'] },
  bard: { req: [['cha']], armor: ['light'], skills: 1, anySkill: true, tools: ['One musical instrument'] },
  cleric: { req: [['wis']], armor: ['light', 'medium', 'shields'] },
  druid: { req: [['wis']], armor: ['light', 'medium (non-metal)', 'shields (non-metal)'] },
  fighter: { req: [['str'], ['dex']], armor: ['light', 'medium', 'shields'], weapons: ['simple', 'martial'] },
  monk: { req: [['dex', 'wis']], weapons: ['simple', 'shortswords'] },
  paladin: { req: [['str', 'cha']], armor: ['light', 'medium', 'shields'], weapons: ['simple', 'martial'] },
  ranger: { req: [['dex', 'wis']], armor: ['light', 'medium', 'shields'], weapons: ['simple', 'martial'], skills: 1 },
  rogue: { req: [['dex']], armor: ['light'], skills: 1, tools: ["Thieves' tools"] },
  sorcerer: { req: [['cha']] },
  warlock: { req: [['cha']], armor: ['light'], weapons: ['simple'] },
  wizard: { req: [['int']] },
  artificer: { req: [['int']], armor: ['light', 'medium', 'shields'], tools: ["Thieves' tools", "Tinker's tools"] },
  // 2024 Player's Handbook (the "As a Multiclass Character" proficiencies).
  'barbarian-2024': { req: [['str']], armor: ['shields'], weapons: ['martial'] },
  'bard-2024': { req: [['cha']], armor: ['light'], skills: 1, anySkill: true, tools: ['One musical instrument'] },
  'cleric-2024': { req: [['wis']], armor: ['light', 'medium', 'shields'] },
  'druid-2024': { req: [['wis']], armor: ['light', 'shields'] },
  'fighter-2024': { req: [['str'], ['dex']], armor: ['light', 'medium', 'shields'], weapons: ['martial'] },
  'monk-2024': { req: [['dex', 'wis']] },
  'paladin-2024': { req: [['str', 'cha']], armor: ['light', 'medium', 'shields'], weapons: ['martial'] },
  'ranger-2024': { req: [['dex', 'wis']], armor: ['light', 'medium', 'shields'], weapons: ['martial'], skills: 1 },
  'rogue-2024': { req: [['dex']], armor: ['light'], skills: 1, tools: ["Thieves' tools"] },
  'sorcerer-2024': { req: [['cha']] },
  'warlock-2024': { req: [['cha']], armor: ['light'] },
  'wizard-2024': { req: [['int']] },
};
/** The class's multiclass rule; a homebrew class needs 13 in one of its primary abilities and gains no proficiencies. */
export const multiclassRule = (cls: ClassDef): MulticlassRule => MULTICLASS[cls.id] ?? { req: cls.primary.map(a => [a]) };

/** The class id of each character level, 1..c.level (index 0 = level 1, always the first class). */
export function levelClasses(c: CharacterData): string[] {
  const byLevel = new Map((c.levels ?? []).map(r => [r.level, r.classId]));
  return Array.from({ length: Math.max(1, c.level) }, (_, i) => (i > 0 && byLevel.get(i + 1)) || c.className);
}

/** One class of a character: its class level, subclass, and `view`, the character as that class alone sees it
 *  (className, subclass, class level, and that class's level records renumbered to class levels). */
export interface ClassPart { cls: ClassDef; subclass: string; level: number; view: CharacterData }

/**
 * The character's classes, first class first, counting character levels 1..`upTo` (default: all). A single-class
 * character's only part has the character itself as its view. A later class missing from `refs` is skipped.
 */
export function classLevels(c: CharacterData, refs: RefData, upTo = c.level): ClassPart[] {
  const ids = levelClasses(c).slice(0, Math.max(0, upTo));
  const out: ClassPart[] = [];
  for (const id of new Set(ids)) {
    const cls = id === c.className ? findClass(refs, id) : refs.classes.find(x => x.id === id);
    if (!cls) continue;
    if (id === c.className && upTo === c.level && ids.every(x => x === id)) {
      out.push({ cls, subclass: c.subclass, level: c.level, view: c });
      continue;
    }
    const classLevel = new Map<number, number>();
    ids.forEach((x, i) => { if (x === id) classLevel.set(i + 1, classLevel.size + 1); });
    const levels = (c.levels ?? []).filter(r => classLevel.has(r.level)).map(r => ({ ...r, level: classLevel.get(r.level)! }));
    const subclass = id === c.className ? c.subclass : levels.find(r => r.subclass)?.subclass ?? '';
    out.push({ cls, subclass, level: classLevel.size, view: { ...c, className: id, subclass, level: classLevel.size, levels } });
  }
  return out;
}

/** "Fighter 3 (Champion) / Wizard 2": each class with its level and subclass. */
export function classSummary(c: CharacterData, refs: RefData): string {
  return classLevels(c, refs).map(p => {
    const sub = findSubclass(p.cls, p.subclass);
    return `${p.cls.name} ${p.level}${sub ? ` (${sub.name})` : ''}`;
  }).join(' / ');
}

/** Spell slots of a set of classes. One class with slots uses its own table; more than one, the multiclass table.
 *  Pact magic (and Visceral Surge) beside other slots is kept apart in `pact`; alone, it is `slots`, with `shortRest`. */
export function characterSlots(parts: readonly { cls: ClassDef; level: number }[]): { slots: number[]; pact: number[] | null; shortRest: boolean } {
  const casters = parts.filter(p => p.cls.caster !== 'none' && p.level > 0);
  if (!casters.length) return { slots: Array(9).fill(0), pact: null, shortRest: false };
  if (casters.length === 1) return { slots: spellSlots(casters[0].cls.caster, casters[0].level), pact: null, shortRest: slotsRecoverOnShortRest(casters[0].cls.caster) };
  const shared = casters.filter(p => !slotsRecoverOnShortRest(p.cls.caster));
  const short = casters.filter(p => slotsRecoverOnShortRest(p.cls.caster));
  const sum = (tables: number[][]) => Array.from({ length: 9 }, (_, i) => tables.reduce((n, t) => n + (t[i] ?? 0), 0));
  const shortSlots = sum(short.map(p => spellSlots(p.cls.caster, p.level)));
  if (!shared.length) return { slots: shortSlots, pact: null, shortRest: true };
  const slots = shared.length === 1 ? spellSlots(shared[0].cls.caster, shared[0].level) : multiclassSlots(shared.map(p => ({ caster: p.cls.caster, level: p.level })));
  return { slots, pact: short.length ? shortSlots : null, shortRest: false };
}

/** The id of the spell list a class uses (`spellList`, e.g. a 2024 class on its SRD class's list), else its own. */
export const spellListId = (cls: Pick<ClassDef, 'id' | 'spellList'>): string => cls.spellList ?? cls.id;

/** True when the spell is on the class's list: its own id, or the list it uses. */
export const onClassList = (s: { classes: string[] }, cls: Pick<ClassDef, 'id' | 'spellList'>): boolean =>
  s.classes.includes(cls.id) || s.classes.includes(spellListId(cls));

/**
 * The class's spells as a picker shows them: on its list (or `onList`, e.g. with Magical Secrets lists), with one of
 * each SRD / `-2024` twin pair. With a campaign `ruleset` its edition picks the twin; without one a 2024 class (book of
 * the 2024 rules) gets the `-2024` spell, any other class the SRD one.
 */
export function classSpells<S extends { id: string; classes: string[] }>(
  spells: readonly S[], cls: Pick<ClassDef, 'id' | 'spellList' | 'book'>, onList: (s: S) => boolean = s => onClassList(s, cls),
  ruleset?: RefData['ruleset'],
): S[] {
  return dropTwins(spells.filter(onList), prefer2024(ruleset, cls));
}

/**
 * Whether a spell is open to the class at `level`: on its list, on another class's list a gained feature adds
 * (FeatureDef.spellLists, Magical Secrets), or named by a gained class or subclass feature (FeatureDef.listSpells)
 * or by a chosen option (OptionDef.listSpells).
 */
export function classListFilter(cls: ClassDef, sub: SubclassDef | undefined, level: number, options: readonly OptionDef[] = []): (s: { id: string; classes: string[] }) => boolean {
  const gained = featuresUpTo(cls, sub, level).map(f => f.def);
  return listFilter(cls, gained.flatMap(f => f.spellLists ?? []), [...gained.flatMap(f => f.listSpells ?? []), ...options.flatMap(o => o.listSpells ?? [])]);
}

/**
 * The class's spells for a browser's class filter: its list plus every spell a class or subclass feature
 * (FeatureDef.listSpells) or an option its features offer (OptionDef.listSpells) names, at any level. Whole borrowed
 * lists (FeatureDef.spellLists, Magical Secrets) are left out, or the class would show every cleric and wizard spell.
 */
export function classBrowseFilter(cls: ClassDef, groups: readonly OptionGroupDef[]): (s: { id: string; classes: string[] }) => boolean {
  const features = [...(cls.progression ?? []), ...(cls.subclasses ?? []).flatMap(s => s.features)];
  const options = features.flatMap(f => {
    const choice = f.choice;
    if (!choice) return [];
    const offered = groups.find(g => g.id === choice.group)?.options ?? [];
    return choice.options ? offered.filter(o => choice.options!.includes(o.id)) : offered;
  });
  return listFilter(cls, [], [...features.flatMap(f => f.listSpells ?? []), ...options.flatMap(o => o.listSpells ?? [])]);
}

function listFilter(cls: ClassDef, spellLists: string[], listSpells: string[]): (s: { id: string; classes: string[] }) => boolean {
  const lists = new Set(spellLists);
  const ids = new Set(listSpells);
  // A listSpells id names the base spell; its `-2024` twin matches too, so a 2024 view (which drops the base) keeps it.
  return s => onClassList(s, cls) || ids.has(s.id) || (s.id.endsWith(TWIN_SUFFIX) && ids.has(s.id.slice(0, -TWIN_SUFFIX.length)))
    || s.classes.some(x => lists.has(x));
}

/** classListFilter for the character as it stands: its level, subclass and the options chosen so far. A multiclass
 *  character may learn from the list of any of its classes. */
export function characterSpellFilter(c: CharacterData, refs: RefData, cls: ClassDef): (s: { id: string; classes: string[] }) => boolean {
  const parts = classLevels(c, refs);
  if (parts.length <= 1) return classListFilter(cls, findSubclass(cls, c.subclass), c.level, chosenOptionDefs(c, refs, cls));
  const filters = parts.map(p => classListFilter(p.cls, findSubclass(p.cls, p.subclass), p.level, chosenOptionDefs(c, refs, p.cls)));
  return s => filters.some(f => f(s));
}

/** The spellcasting class a spell is cast with: the id of the first one (Derived.spellcasting.classes order) whose
 *  list, features or chosen options have it, else undefined. */
export function spellClassFilter(c: CharacterData, refs: RefData): (s: { id: string; classes: string[] }) => string | undefined {
  const filters = classLevels(c, refs).filter(p => p.cls.caster !== 'none' && p.cls.spellAbility)
    .map(p => ({ id: p.cls.id, has: classListFilter(p.cls, findSubclass(p.cls, p.subclass), p.level, chosenOptionDefs(c, refs, p.cls)) }));
  return s => filters.find(f => f.has(s))?.id;
}

/** The character's subclass, matched by id or (for older free-text values) by name. */
export function findSubclass(cls: ClassDef, id: string | undefined): SubclassDef | undefined {
  if (!id) return undefined;
  const key = id.toLowerCase();
  return cls.subclasses?.find(s => s.id === key || s.name.toLowerCase() === key);
}

/** Class and subclass features gained up to `level`, in level order (class first within a level). */
export function featuresUpTo(cls: ClassDef, sub: SubclassDef | undefined, level: number): { def: FeatureDef; source: string }[] {
  const out = [
    ...(cls.progression ?? []).filter(f => f.level <= level).map(def => ({ def, source: cls.name })),
    ...(sub?.features ?? []).filter(f => f.level <= level).map(def => ({ def, source: sub!.name })),
  ];
  return out.sort((a, b) => a.def.level - b.def.level);
}

/** Option ids chosen for any feature that uses the option group (e.g. every Fighting Style taken). */
export function chosenOptions(c: CharacterData, cls: ClassDef, group: string): string[] {
  const groupOf = new Map<string, string>();
  for (const f of [...(cls.progression ?? []), ...(cls.subclasses ?? []).flatMap(s => s.features)]) if (f.choice) groupOf.set(f.id, f.choice.group);
  const out: string[] = [];
  for (const rec of c.levels ?? []) {
    for (const [fid, ids] of Object.entries(rec.options ?? {})) if (groupOf.get(fid) === group) out.push(...ids);
  }
  return out;
}

/** Every option chosen so far, for any feature (with the option's armor, weapons and skills). */
export function chosenOptionDefs(c: CharacterData, refs: RefData, cls: ClassDef): OptionDef[] {
  const groupOf = new Map<string, string>();
  for (const f of [...(cls.progression ?? []), ...(cls.subclasses ?? []).flatMap(s => s.features)]) if (f.choice) groupOf.set(f.id, f.choice.group);
  const out: OptionDef[] = [];
  for (const rec of c.levels ?? []) {
    for (const [fid, ids] of Object.entries(rec.options ?? {})) {
      const group = refs.options.find(g => g.id === groupOf.get(fid));
      for (const id of ids) { const o = group?.options.find(x => x.id === id); if (o) out.push(o); }
    }
  }
  return out;
}

/** Feats taken so far: at Ability Score Improvements and through feat-granting features (featPicks). */
export function takenFeats(c: CharacterData, refs: RefData): { feat: FeatDef; level: number }[] {
  const out: { feat: FeatDef; level: number }[] = [];
  for (const rec of c.levels ?? []) {
    for (const id of [...(rec.feat ? [rec.feat] : []), ...Object.values(rec.featPicks ?? {})]) {
      const feat = refs.feats.find(f => f.id === id);
      if (feat) out.push({ feat, level: rec.level });
    }
  }
  return out;
}

/** The ability a taken feat raises: its only ability, or the one chosen when it was taken (none if unset). */
export function featAsiAbility(feat: FeatDef, chosen: Ability | undefined): Ability | undefined {
  const abilities = feat.asi?.abilities ?? [];
  if (abilities.length === 1) return abilities[0];
  return chosen && abilities.includes(chosen) ? chosen : undefined;
}

/** Ability increases from feats taken (FeatDef.asi), in level order. */
export function featIncreases(c: CharacterData, refs: RefData): { feat: FeatDef; ability: Ability; amount: number; max: number }[] {
  const out: { feat: FeatDef; ability: Ability; amount: number; max: number }[] = [];
  for (const rec of c.levels ?? []) {
    for (const id of [...(rec.feat ? [rec.feat] : []), ...Object.values(rec.featPicks ?? {})]) {
      const feat = refs.feats.find(f => f.id === id);
      const ability = feat?.asi && featAsiAbility(feat, rec.featAsi?.[id]);
      if (feat?.asi && ability) out.push({ feat, ability, amount: feat.asi.amount ?? 1, max: feat.asi.max ?? 20 });
    }
  }
  return out;
}

/** "Feat: Athlete (DEX +1)" for the sheet. */
function featLabel(feat: FeatDef, rec: LevelRecord | undefined): string {
  const a = feat.asi && featAsiAbility(feat, rec?.featAsi?.[feat.id]);
  return `Feat: ${feat.name}${a ? ` (${a.toUpperCase()} +${feat.asi!.amount ?? 1})` : ''}`;
}

/** Whether a weapon proficiency list ('simple', 'martial', weapon names) covers the weapon. A named magic weapon
 *  ("Weapon (longsword)") counts as the weapon it names. */
export const weaponProficient = (profs: string[], w: WeaponDef): boolean =>
  profs.some(p => w.category.startsWith(p.split(' ')[0]) || p === w.name.toLowerCase() || p.includes(w.id) || (!!w.itemType && w.itemType.toLowerCase() === `weapon (${p})`));

/** A 2024 background's ability increase: +2 to one and +1 to another of its three abilities, or +1 to all three. */
export type BackgroundIncrease = { mode: '2-1'; plus2: Ability; plus1: Ability } | { mode: '1-1-1' };

/** The increase as score bonuses; none for a background without `abilityOptions` or a pick outside them. */
export function backgroundIncrease(bg: BackgroundDef | undefined, pick: BackgroundIncrease | null | undefined): Partial<Record<Ability, number>> {
  const opts = bg?.abilityOptions;
  if (!opts?.length || !pick) return {};
  if (pick.mode === '1-1-1') return Object.fromEntries(opts.map(a => [a, 1]));
  if (pick.plus2 === pick.plus1 || !opts.includes(pick.plus2) || !opts.includes(pick.plus1)) return {};
  return { [pick.plus2]: 2, [pick.plus1]: 1 };
}

/** The starting pick for a background: +2 to its first ability, +1 to its second (null without ability options). */
export const defaultBackgroundIncrease = (bg: BackgroundDef | undefined): BackgroundIncrease | null =>
  bg?.abilityOptions?.length ? { mode: '2-1', plus2: bg.abilityOptions[0], plus1: bg.abilityOptions[1] } : null;

/** A free racial increase (shared/ruleset.ts flexibleRaceAsi): +2 and +1 to two different abilities, or +1 to three. */
export type FlexibleIncrease = { mode: '2-1'; plus2: Ability; plus1: Ability } | { mode: '1-1-1'; abilities: Ability[] };

/** The free racial increase as score bonuses; none for an invalid pick (same ability twice, not three distinct). */
export function flexibleIncrease(pick: FlexibleIncrease | null | undefined): Partial<Record<Ability, number>> {
  if (!pick) return {};
  const valid = (a: unknown): a is Ability => (ABILITIES as readonly unknown[]).includes(a);
  if (pick.mode === '2-1') return valid(pick.plus2) && valid(pick.plus1) && pick.plus2 !== pick.plus1 ? { [pick.plus2]: 2, [pick.plus1]: 1 } : {};
  const abs = pick.abilities ?? [];
  return abs.length === 3 && abs.every(valid) && new Set(abs).size === 3 ? Object.fromEntries(abs.map(a => [a, 1])) : {};
}

/** Ability score increases from Ability Score Improvements, summed over every level. */
export function asiTotals(c: CharacterData): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {};
  for (const rec of c.levels ?? []) for (const [a, n] of Object.entries(rec.asi ?? {})) out[a as Ability] = (out[a as Ability] ?? 0) + (n ?? 0);
  return out;
}

/** SRD features whose rules the sheet applies; the SRD seed predates FeatureDef.effect and scoreBonus. */
const SRD_EFFECTS: Record<string, Pick<FeatureDef, 'effect' | 'scoreBonus' | 'saves'>> = {
  'barbarian-unarmored-defense-1': { effect: 'unarmored-defense-con' },
  'monk-unarmored-defense-1': { effect: 'unarmored-defense-wis' },
  'barbarian-fast-movement-5': { effect: 'fast-movement' },
  'monk-unarmored-movement-2': { effect: 'unarmored-movement' },
  'monk-diamond-soul-14': { effect: 'all-saves' },
  'bard-jack-of-all-trades-2': { effect: 'jack-of-all-trades' },
  'rogue-slippery-mind-15': { saves: ['wis'] },
  'paladin-aura-of-protection-6': { effect: 'aura-of-protection' },
  'barbarian-primal-champion-20': { scoreBonus: { abilities: ['str', 'con'], amount: 4, max: 24 } },
};
/** Class and subclass features gained by the character, with SRD features' effects filled in. */
function gainedFeatures(c: CharacterData, cls: ClassDef): FeatureDef[] {
  return featuresUpTo(cls, findSubclass(cls, c.subclass), c.level).map(({ def }) => (SRD_EFFECTS[def.id] ? { ...def, ...SRD_EFFECTS[def.id] } : def));
}

/** Spell ids the character's gained features keep always prepared (FeatureDef.alwaysPrepared), outside the prepared limit. */
export function alwaysPreparedSpells(c: CharacterData, refs: RefData): string[] {
  return [...new Set(classLevels(c, refs).flatMap(p => gainedFeatures(p.view, p.cls)).flatMap(f => f.alwaysPrepared ?? []))];
}

/** Final ability scores: base + racial bonuses + free choices + ASIs (never above 20), then feat increases (up to
 *  the feat's maximum: 20, or 30 for Epic Boons), then feature score bonuses (Primal Champion: STR and CON +4 up
 *  to 24, or 25 in 2024). */
export function finalScores(c: CharacterData, refs: RefData): Record<Ability, number> {
  // R4: under 2024 rules a background with ability options replaces the race's fixed increases.
  const race = raceAsiIgnored(refs.backgrounds.find(b => b.id === c.background), refs.ruleset) ? undefined : refs.races.find(r => r.id === c.race);
  const asi = asiTotals(c);
  const parts = refs.classes.some(x => x.id === c.className) ? classLevels(c, refs) : [];
  const bonuses = parts.flatMap(p => gainedFeatures(p.view, p.cls)).flatMap(f => (f.scoreBonus ? [f.scoreBonus] : []));
  const feats = featIncreases(c, refs);
  const out = { ...c.baseScores } as Record<Ability, number>;
  for (const a of ABILITIES) {
    out[a] = (c.baseScores[a] ?? 10) + (race?.asi[a] ?? 0) + (c.racialChoices[a] ?? 0) + (asi[a] ?? 0);
    out[a] = Math.min(20, out[a]);
    // max() keeps a score already above a feat's cap (never lowered by a +1 that cannot apply).
    for (const f of feats) if (f.ability === a) out[a] = Math.max(out[a], Math.min(f.max, out[a] + f.amount));
    for (const b of bonuses) if (b.abilities.includes(a)) out[a] = Math.min(b.max, out[a] + b.amount);
  }
  return out;
}

/** Maximum HP before feature bonuses. `hitDie`: one die for every level, or the die of each level (index 0 =
 *  level 1, multiclassing): the first level's die in full, then each later level's gain (average when unset). */
export function hpForLevel(c: CharacterData, hitDie: number | number[], conMod: number): number {
  const dieAt = (lvl: number) => (Array.isArray(hitDie) ? hitDie[lvl - 1] ?? hitDie[0] : hitDie);
  let total = dieAt(1) + conMod;
  for (let lvl = 2; lvl <= Math.max(1, c.level); lvl++) {
    const avg = Math.floor(dieAt(lvl) / 2) + 1;
    const gain = c.hpGains[lvl - 2] ?? avg;
    total += Math.max(1, gain) + conMod;
  }
  return Math.max(1, total);
}

/** Reads inventory kind 'magic' (saved while magic items were a list of their own) as the weapon, armor or gear entry of
 *  the same id; one whose entry is gone becomes a custom item. Returns the same array when nothing needs changing. */
export function normalizeInventory(inv: InventoryItem[], refs: RefData): InventoryItem[] {
  if (!inv.some(i => (i.kind as string) === 'magic')) return inv;
  const { weapons, armor, gear } = refs.equipment;
  return inv.map((i): InventoryItem => {
    if ((i.kind as string) !== 'magic') return i;
    const kind = weapons.some(x => x.id === i.ref) ? 'weapon' : armor.some(x => x.id === i.ref) ? 'armor' : gear.some(x => x.id === i.ref) ? 'gear' : null;
    if (!kind) { const { ref: _ref, ...rest } = i; return { ...rest, kind: 'custom' }; } // eslint-disable-line @typescript-eslint/no-unused-vars
    const def = (kind === 'weapon' ? weapons : kind === 'armor' ? armor : gear).find(x => x.id === i.ref)!;
    return { ...i, kind, weight: i.weight || def.weight };
  });
}

/** A carried weapon or armor entry with the stats it plays by: its own, or for a `generic` magic item the base the
 *  character chose (none chosen yet: undefined). `bonus` is the item's magic bonus. */
function resolveCarried<T extends WeaponDef | ArmorDef>(it: InventoryItem, list: T[]): { def: T; stats: T; bonus: number; label: string } | undefined {
  const def = list.find(x => x.id === it.ref);
  if (!def) return undefined;
  const stats = def.generic ? list.find(x => x.id === it.base && !x.generic) : def;
  return stats ? { def, stats, bonus: def.bonus ?? 0, label: def.generic ? `${def.name} (${stats.name})` : def.name } : undefined;
}

function wornArmor(inventory: InventoryItem[], refs: RefData) {
  const worn = inventory.filter(i => i.equipped && i.kind === 'armor')
    .map(i => resolveCarried(i, refs.equipment.armor))
    .filter((a): a is NonNullable<typeof a> => !!a);
  // A shield adds a flat 2 whatever its listed AC says, plus its magic bonus.
  const shield = worn.filter(a => a.stats.type === 'shield').sort((a, b) => b.bonus - a.bonus)[0];
  const body = worn.filter(a => a.stats.type !== 'shield').sort((a, b) => b.stats.ac + b.bonus - (a.stats.ac + a.bonus))[0];
  return { body, shield };
}

function armorValue(inventory: InventoryItem[], refs: RefData, mods: Record<Ability, number>, effects: Set<FeatureEffect | undefined>, has: (id: string) => boolean, styles: string[]) {
  const { body, shield } = wornArmor(inventory, refs);
  let ac: number;
  let source: string;
  if (body) {
    const dexPart = body.stats.dexCap === null ? mods.dex : Math.min(mods.dex, body.stats.dexCap);
    ac = body.stats.ac + body.bonus + dexPart;
    source = body.label;
    if (styles.includes('defense')) { ac += 1; source += ' + Defense'; }
  } else if (effects.has('unarmored-defense-wis')) {
    ac = 10 + mods.dex + mods.wis; source = 'Unarmored Defense';
  } else if (effects.has('unarmored-defense-cha')) {
    ac = 10 + mods.dex + mods.cha; source = 'Unarmored Defense';
  } else if (effects.has('unarmored-defense-con')) {
    ac = 10 + mods.dex + mods.con; source = 'Unarmored Defense';
  } else if (has('draconic-draconic-resilience-1')) {
    ac = 13 + mods.dex; source = 'Draconic Resilience';
  } else if (effects.has('draconic-resilience')) {
    ac = 10 + mods.dex + mods.cha; source = 'Draconic Resilience';
  } else {
    ac = 10 + mods.dex; source = 'Unarmored';
  }
  if (shield) { ac += 2 + shield.bonus; source += ' + Shield'; }
  return { ac, source };
}

function itemWeight(i: InventoryItem): number {
  return i.weight * Math.max(0, i.qty);
}

/** Maximum uses of a feature at `level` (class level, or character level for racial traits); null = unlimited. */
export function usesMax(u: UsesDef, level: number, mods: Record<Ability, number>): number | null {
  if (typeof u.max === 'number') return u.max;
  if (Array.isArray(u.max)) {
    const v = u.max[Math.max(0, Math.min(u.max.length, level) - 1)];
    return v === null ? null : v ?? 0;
  }
  const f = u.max;
  return Math.max(f.min ?? 0, (f.level ?? 0) * level + (f.ability ? mods[f.ability] : 0) + (f.add ?? 0));
}

/** A feature's uses at `level`, with the spent count from `featureUses` clamped to the maximum. None when the
 *  feature has no uses yet (a table entry of 0, as Infernal Legacy before 3rd level). */
function featureUses(c: CharacterData, id: string, u: UsesDef | undefined, level: number, mods: Record<Ability, number>): FeatureUses | undefined {
  if (!u) return undefined;
  const max = usesMax(u, level, mods);
  if (max === 0) return undefined;
  const unlimited = max === null;
  return {
    max: max ?? 0, unlimited,
    used: unlimited ? 0 : Math.max(0, Math.min(max, c.featureUses?.[id] ?? 0)),
    recharge: u.shortFrom !== undefined && level >= u.shortFrom ? 'short' : u.recharge,
    kind: u.kind ?? 'pips', unit: u.unit, dc: u.dc,
  };
}

/** Spent uses with features the character no longer has (or no longer has uses of) dropped and the rest
 *  capped at their current maximum, e.g. after removing a level. */
export function clampFeatureUses(c: CharacterData, refs: RefData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of deriveCharacter(c, refs).features) if (f.uses && f.uses.used > 0) out[f.id] = f.uses.used;
  return out;
}

/** Spent uses after a rest: a short rest recovers short-rest features, a long rest recovers every feature.
 *  Sorcerous Restoration (sorcerer 20) also gives back 4 spent sorcery points on a short rest. */
export function restFeatureUses(c: CharacterData, refs: RefData, rest: 'short' | 'long'): Record<string, number> {
  const out: Record<string, number> = {};
  const features = deriveCharacter(c, refs).features;
  const restoration = rest === 'short' && features.some(f => f.id === 'sorcerer-sorcerous-restoration-20');
  for (const f of features) {
    if (!f.uses || f.uses.used <= 0) continue;
    if (rest === 'long' || f.uses.recharge === 'short') continue;
    const used = restoration && f.id === 'sorcerer-font-of-magic-2' ? Math.max(0, f.uses.used - 4) : f.uses.used;
    if (used > 0) out[f.id] = used;
  }
  return out;
}

/** Features gained so far, with the choices recorded for them. */
function featureEntries(c: CharacterData, refs: RefData, cls: ClassDef, sub: SubclassDef | undefined, mods: Record<Ability, number>): FeatureEntry[] {
  const byLevel = new Map((c.levels ?? []).map(r => [r.level, r]));
  const spellName = (id: string) => refs.spells.find(s => s.id === id)?.name ?? id;
  const skillName = (id: string) => SKILLS.find(s => s.id === id)?.name ?? id;
  // Subclass features below the level where the subclass was chosen were recorded with that level.
  const subRec = (c.levels ?? []).find(r => r.subclass);
  const out: FeatureEntry[] = [];
  for (const { def: f, source } of featuresUpTo(cls, sub, c.level)) {
    const rec = sub && source === sub.name && subRec && f.level < subRec.level ? subRec : byLevel.get(f.level);
    const choices: FeatureEntry['choices'] = [];
    let asks = false;
    if (f.subclass) {
      asks = true;
      if (sub) choices.push({ name: sub.name, description: sub.description });
    }
    if (f.choice) {
      asks = true;
      const group = refs.options.find(g => g.id === f.choice!.group);
      for (const id of rec?.options?.[f.id] ?? []) {
        const o = group?.options.find(x => x.id === id);
        choices.push({ name: o?.name ?? id, description: o?.description ?? '' });
        for (const [key, ids] of Object.entries(rec?.spells ?? {})) {
          if (key.startsWith(`${f.id}:${id}:`)) ids.forEach(s => choices.push({ name: spellName(s), description: 'Spell' }));
        }
      }
    }
    if (f.expertise) {
      asks = true;
      (rec?.expertise ?? []).forEach(s => choices.push({ name: skillName(s), description: 'Expertise' }));
    }
    if (f.skills) {
      asks = true;
      (rec?.skills ?? []).forEach(s => choices.push({ name: skillName(s), description: 'Proficiency' }));
    }
    if (f.grants?.length) {
      asks = true;
      for (const [key, ids] of Object.entries(rec?.spells ?? {})) {
        if (key.startsWith(`${f.id}:`) && !key.slice(f.id.length + 1).includes(':')) ids.forEach(s => choices.push({ name: spellName(s), description: 'Spell' }));
      }
    }
    if (f.featChoice) {
      asks = true;
      const feat = rec?.featPicks?.[f.id] ? refs.feats.find(x => x.id === rec.featPicks![f.id]) : undefined;
      if (feat) choices.push({ name: featLabel(feat, rec), description: feat.description });
    }
    if (f.asi) {
      asks = true;
      const feat = rec?.feat ? refs.feats.find(x => x.id === rec.feat) : undefined;
      if (feat) choices.push({ name: featLabel(feat, rec), description: feat.description });
      const parts = Object.entries(rec?.asi ?? {}).filter(([, n]) => n).map(([a, n]) => `${a.toUpperCase()} +${n}`);
      if (parts.length) choices.push({ name: parts.join(', '), description: 'Ability scores' });
    }
    out.push({
      id: f.id, level: f.level, name: f.name, description: f.description, source, kind: 'class',
      uses: featureUses(c, f.id, f.uses, c.level, mods), choices, pending: asks && !rec && !(f.subclass && sub),
    });
  }
  return out;
}

export function deriveCharacter(c: CharacterData, refs: RefData): Derived {
  const inventory = normalizeInventory(c.inventory, refs);
  const cls = findClass(refs, c.className);
  // Every class of the character (one for a single-class character); proficiency follows the character level.
  const parts = classLevels(c, refs);
  const later = parts.slice(1).map(p => multiclassRule(p.cls));
  const race = refs.races.find(r => r.id === c.race);
  const scores = finalScores(c, refs);
  const mods = Object.fromEntries(ABILITIES.map(a => [a, abilityMod(scores[a])])) as Record<Ability, number>;
  const prof = profBonus(c.level);
  const gainedBy = parts.map(p => ({ part: p, features: gainedFeatures(p.view, p.cls) }));
  const gained = gainedBy.flatMap(g => g.features);
  const featureIds = new Set(gained.map(f => f.id));
  const effects = new Set(gained.map(f => f.effect));
  const has = (id: string) => featureIds.has(id);
  /** The class level of the class with a matching feature (features that scale with their class's level). */
  const levelWith = (match: (f: FeatureDef) => boolean) => Math.max(0, ...gainedBy.filter(g => g.features.some(match)).map(g => g.part.level));
  // Fighting styles: SRD options, plus 2024 fighting-style feats (ids with or without the -2024 suffix).
  const styles = [
    ...parts.flatMap(p => chosenOptions(c, p.cls, 'fighting-style')),
    ...takenFeats(c, refs).filter(t => t.feat.category === 'fighting-style').map(t => t.feat.id.replace(/-2024$/, '')),
  ];
  const options = parts.flatMap(p => chosenOptionDefs(c, refs, p.cls));
  // A class taken after the first adds only its multiclass proficiencies.
  const weaponProfs = [...new Set([...cls.weapons, ...later.flatMap(r => r.weapons ?? []), ...gained.flatMap(f => f.weapons ?? []), ...options.flatMap(o => o.weapons ?? [])])];
  const masteries = new Set(c.masteries ?? []);
  const { body, shield } = wornArmor(inventory, refs);

  // Saves: Diamond Soul (all), feature save proficiencies (Slippery Mind), Aura of Protection (+CHA, min +1, to every save).
  const aura = effects.has('aura-of-protection') ? Math.max(1, mods.cha) : 0;
  const featSaves = new Set(featIncreases(c, refs).filter(f => f.feat.asi?.save).map(f => f.ability));
  const saves = Object.fromEntries(ABILITIES.map(a => {
    const proficient = cls.saves.includes(a) || effects.has('all-saves') || gained.some(f => f.saves?.includes(a)) || featSaves.has(a);
    return [a, { value: mods[a] + (proficient ? prof : 0) + aura, proficient }];
  })) as Derived['saves'];

  // Checks without proficiency: Jack of All Trades (half, rounded down, any ability) or
  // Remarkable Athlete (half, rounded up, STR/DEX/CON). Initiative is a DEX check, so it gets them too.
  const halfProf = (ab: Ability) => effects.has('jack-of-all-trades') ? Math.floor(prof / 2)
    : has('champion-remarkable-athlete-7') && (ab === 'str' || ab === 'dex' || ab === 'con') ? Math.ceil(prof / 2) : 0;
  const checks = Object.fromEntries(ABILITIES.map(a => [a, mods[a] + halfProf(a)])) as Record<Ability, number>;
  const skills: Derived['skills'] = {};
  for (const s of SKILLS) {
    const proficient = c.skillProfs.includes(s.id);
    const expertise = c.skillExpertise.includes(s.id);
    skills[s.id] = {
      proficient, expertise, ability: s.ability,
      value: mods[s.ability] + (proficient ? prof : halfProf(s.ability)) + (expertise ? prof : 0),
    };
  }

  const { ac, source } = armorValue(inventory, refs, mods, effects, has, styles);
  const passivePerception = 10 + skills['perception'].value;
  const dice = levelClasses(c).map(id => parts.find(p => p.cls.id === id)?.cls.hitDie ?? cls.hitDie);
  const maxHp = hpForLevel(c, dice, mods.con) + levelWith(f => f.id === 'draconic-draconic-resilience-1' || f.effect === 'draconic-resilience');

  let speed = race?.speed ?? 30;
  if (effects.has('fast-movement') && body?.stats.type !== 'heavy') speed += 10;
  const monk = levelWith(f => f.effect === 'unarmored-movement');
  if (monk && !body && !shield) speed += monk >= 18 ? 30 : monk >= 14 ? 25 : monk >= 10 ? 20 : monk >= 6 ? 15 : 10;

  let spellcasting: Derived['spellcasting'] = null;
  const casters = parts.filter(p => p.cls.caster !== 'none' && p.cls.spellAbility);
  if (casters.length) {
    const ab = casters[0].cls.spellAbility!;
    const table = characterSlots(casters);
    const left = (slots: number[], used: number[] | undefined) => slots.map((n, i) => Math.max(0, n - (used?.[i] ?? 0)));
    spellcasting = {
      ability: ab,
      attack: prof + mods[ab],
      saveDc: 8 + prof + mods[ab],
      slots: table.slots,
      slotsLeft: left(table.slots, c.slotsUsed),
      alwaysPrepared: [...new Set(gained.flatMap(f => f.alwaysPrepared ?? []))],
      shortRest: table.shortRest,
      ...(table.pact ? { pact: { slots: table.pact, slotsLeft: left(table.pact, c.pactSlotsUsed) } } : {}),
      classes: casters.map(p => {
        const a = p.cls.spellAbility!;
        return { id: p.cls.id, name: p.cls.name, ability: a, attack: prof + mods[a], saveDc: 8 + prof + mods[a] };
      }),
    };
  }

  const weight = inventory.reduce((sum, i) => sum + itemWeight(i), 0)
    + (Object.values(c.currency).reduce((a, b) => a + b, 0) / 50);
  const carryCapacity = scores.str * 15;
  const encumbrance: Derived['encumbrance'] = weight > carryCapacity * (2 / 3) ? 'heavily' : weight > scores.str * 5 ? 'encumbered' : 'none';

  // Attacks: equipped weapons, plus any weapon held even if not equipped? Equipped only.
  const attacks: Derived['attacks'] = [];
  for (const it of inventory) {
    if (!it.equipped || it.kind !== 'weapon') continue;
    const carried = resolveCarried(it, refs.equipment.weapons);
    if (!carried) continue;
    const { def, stats: w, bonus: magic } = carried;
    const finesse = w.properties.includes('finesse');
    const ranged = w.category.includes('ranged');
    const useAbility: Ability = ranged ? 'dex' : finesse ? (mods.dex >= mods.str ? 'dex' : 'str') : 'str';
    const proficient = weaponProficient(weaponProfs, w);
    const bonus = mods[useAbility] + (proficient ? prof : 0) + (ranged && styles.includes('archery') ? 2 : 0) + magic;
    const dmgMod = mods[useAbility] + magic;
    const range = w.properties.find(p => p.startsWith('ammunition') || p.startsWith('thrown'))?.replace(/^(ammunition|thrown) /, '') ?? 'melee';
    attacks.push({ id: it.uid, name: def.generic ? `${def.name} (${w.name})` : def.name, bonus, damage: `${w.damage}${dmgMod ? (dmgMod > 0 ? '+' : '') + dmgMod : ''}`, damageType: w.damageType, range: ranged ? `ammo ${range}` : range === 'melee' ? '5 ft.' : `${range} ft.`, finesse,
      ...(w.mastery && masteries.has(w.id) ? { mastery: w.mastery } : {}) });
  }

  const armorProfs = [...new Set([...cls.armor, ...later.flatMap(r => r.armor ?? []), ...gained.flatMap(f => f.armor ?? []), ...options.flatMap(o => o.armor ?? [])])];
  const features = parts.flatMap(p => featureEntries(p.view, refs, p.cls, findSubclass(p.cls, p.subclass), mods));
  for (const { feat, level } of takenFeats(c, refs)) {
    features.push({ id: `feat-${feat.id}-${level}`, level, name: feat.name, description: feat.description, source: 'Feat', kind: 'feat', choices: [], pending: false });
  }
  // Racial traits (by character level) and the background feature, after the class features.
  // An older seed without trait descriptions lists the trait names alone.
  const traits: FeatureDef[] = race?.features ?? (race?.traits ?? []).map(t => ({ id: `${race!.id}-${t}`, level: 1, name: t, description: '' }));
  for (const f of traits) {
    if (f.level > c.level) continue;
    features.push({ id: f.id, level: f.level, name: f.name, description: f.description, source: race!.name, kind: 'race', uses: featureUses(c, f.id, f.uses, c.level, mods), choices: [], pending: false });
  }
  const background = refs.backgrounds.find(b => b.id === c.background);
  if (background) {
    features.push({ id: `background-${background.id}`, level: 1, name: background.feature, description: background.featureDescription ?? '', source: background.name, kind: 'background', choices: [], pending: false });
  }

  return {
    scores, mods, prof, saves, checks, skills,
    ac, acSource: source,
    initiative: checks.dex,
    speed,
    passivePerception,
    maxHp,
    hitDice: { die: cls.hitDie, total: c.level, remaining: Math.max(0, c.level - c.hitDiceUsed), dice: [...dice].sort((a, b) => b - a) },
    spellcasting,
    weight: Math.round(weight * 10) / 10,
    carryCapacity,
    encumbrance,
    attacks,
    armorProfs,
    weaponProfs,
    features,
  };
}

export const fmt = fmtMod;
