// Level-up rules: what a character gains at a class level, which choices that level asks for, and how
// to apply (or undo) them. Pure functions over CharacterData + RefData, shared by the client's Level Up
// flow, the builder's level-1 choices, and tools/levelup-check.ts. A level goes to the first class or, multiclassing,
// to another class (LevelDraft.classId, recorded as LevelRecord.classId); class features follow the class level.
import { ABILITIES, ABILITY_NAMES, SKILLS, type Ability, spellSlots } from './rules';
import {
  alwaysPreparedSpells, characterSlots, chosenOptionDefs, chosenOptions, classLevels, classListFilter, clampFeatureUses, deriveCharacter, featAsiAbility, featuresUpTo, findClass, findSubclass, finalScores, classSpells, levelClasses,
  multiclassRule, takenFeats, weaponProficient, type MulticlassRule,
} from './character';
import { TWIN_SUFFIX, dropTwins } from './sources';
import { prefer2024 } from './ruleset';
import type {
  CharacterData, ClassDef, FeatDef, FeatureDef, LevelRecord, OptionDef, OptionGroupDef, RefData, SpellDef, SpellGrant, SubclassDef, WeaponDef,
} from './types';

/** Choices in progress for one level. `hp` is the hit die result (rolled, or the average). */
export interface LevelDraft {
  /** The class this level goes to (multiclassing); absent: the first class (CharacterData.className). */
  classId?: string;
  hp?: number;
  subclass?: string;
  asiMode: 'asi' | 'feat';
  asi: Partial<Record<Ability, number>>;
  feat?: string;
  options: Record<string, string[]>;
  expertise: string[];
  skills: string[];
  spells: Record<string, string[]>;
  swap?: { from: string; to: string };
  /** Weapon ids whose mastery is learned at this level. */
  masteries?: string[];
  /** Feature id -> feat id, for features with `featChoice`. */
  featPicks?: Record<string, string>;
  /** Feat id -> ability for a feat whose increase offers a choice (FeatDef.asi). */
  featAsi?: Partial<Record<string, Ability>>;
}

export function emptyDraft(): LevelDraft {
  return { asiMode: 'asi', asi: {}, options: {}, expertise: [], skills: [], spells: {}, masteries: [], featPicks: {} };
}

export interface OptionPick {
  feature: FeatureDef; group: OptionGroupDef; count: number; required: number; available: OptionDef[];
}
export interface SpellPick {
  key: string; label: string; count: number; required: number; pool: SpellDef[];
  /** False for picks among spells already known (Spell Mastery, Signature Spells). */
  learn: boolean;
}
export interface SkillPick { count: number; required: number; pool: string[] }
/** Weapons whose mastery can be learned: proficient, with a mastery property, not mastered yet. */
export interface MasteryPick { count: number; required: number; pool: WeaponDef[] }
/** A feature granting a feat of one category (featChoice). `feats` are those whose prerequisites are met. */
export interface FeatPick { feature: FeatureDef; category: NonNullable<FeatureDef['featChoice']>; required: number; feats: FeatDef[] }

export interface LevelPlan {
  /** The character level being taken. */
  level: number;
  /** The level in `cls` being taken (equal to `level` for a single-class character). */
  classLevel: number;
  cls: ClassDef;
  /** The first level in a class other than the first class: its multiclass proficiencies (armor and weapons are
   *  derived, tools are added to toolProfs, skills are picked). Null otherwise. */
  multiclass: MulticlassRule | null;
  /** Why the class cannot be taken (multiclass prerequisites), or null. */
  blocked: string | null;
  /** The subclass in effect for this level: already chosen, or picked in this draft. */
  subclass?: SubclassDef;
  needsSubclass: boolean;
  /** Features gained at exactly this level (class, then subclass). */
  features: { def: FeatureDef; source: string }[];
  hitDie: number;
  avgHp: number;
  asi: boolean;
  feats: FeatDef[];
  optionPicks: OptionPick[];
  expertise: SkillPick | null;
  skills: SkillPick | null;
  spellPicks: SpellPick[];
  masteryPick: MasteryPick | null;
  featPicks: FeatPick[];
  /** Known casters may replace one known spell: candidates to drop and to learn. */
  swap: { from: SpellDef[]; to: SpellDef[] } | null;
  /** The character's spell slots before and after the level (pact magic kept apart by a multiclass character is added in). */
  slotsBefore: number[];
  slotsAfter: number[];
  /** Highest spell level `cls` can learn at this class level, as if single-classed (0 for none). */
  maxSpellLevel: number;
}

const baseId = (id: string) => (id.endsWith(TWIN_SUFFIX) ? id.slice(0, -TWIN_SUFFIX.length) : id);

/** "Strength 13 and Charisma 13" (or "Strength 13 or Dexterity 13"): a class's multiclass prerequisite. */
export const multiclassReqText = (cls: ClassDef): string =>
  multiclassRule(cls).req.map(g => g.map(a => `${ABILITY_NAMES[a]} 13`).join(' and ')).join(' or ');

/**
 * Why the character may not take its next level in `classId`, or null when it may. A class it already has is always
 * open. A new class needs the multiclass ability minimums of the new class and of every class it has, and may not be
 * the other edition of a class it has (fighter beside fighter-2024).
 */
export function multiclassBlock(c: CharacterData, refs: RefData, classId: string): string | null {
  const parts = classLevels(c, refs);
  if (classId === c.className || parts.some(p => p.cls.id === classId)) return null;
  const cls = refs.classes.find(x => x.id === classId);
  if (!cls) return 'That class is not available.';
  const twin = parts.find(p => baseId(p.cls.id) === baseId(classId));
  if (twin) return `${twin.cls.name} is already one of your classes.`;
  const scores = finalScores(c, refs);
  const unmet = [...parts.map(p => p.cls), cls].filter(k => !multiclassRule(k).req.some(g => g.every(a => scores[a] >= 13)));
  return unmet.length ? `Multiclassing needs ${unmet.map(k => `${multiclassReqText(k)} (${k.name})`).join('; ')}.` : null;
}

/** Hit dice of each character level of `c` (index 0 = level 1). */
function levelDice(c: CharacterData, refs: RefData): number[] {
  const parts = classLevels(c, refs);
  return levelClasses(c).map(id => (parts.find(p => p.cls.id === id) ?? parts[0])?.cls.hitDie ?? findClass(refs, c.className).hitDie);
}

/** Slots and pact slots added together, for the Level Up summary. */
function slotsShown(parts: readonly { cls: ClassDef; level: number }[]): number[] {
  const t = characterSlots(parts);
  return t.slots.map((n, i) => n + (t.pact?.[i] ?? 0));
}

function maxSlotLevel(cls: ClassDef, level: number): number {
  if (cls.caster === 'none') return 0;
  const slots = spellSlots(cls.caster, level);
  let max = 0;
  slots.forEach((n, i) => { if (n > 0) max = i + 1; });
  return max;
}

const tableDelta = (table: number[] | undefined, level: number) =>
  table && level >= 2 ? Math.max(0, (table[level - 1] ?? 0) - (table[level - 2] ?? 0)) : 0;

/** Pact boon chosen earlier or in this draft. */
function pactOf(c: CharacterData, cls: ClassDef, draft: LevelDraft, features: FeatureDef[]): string | undefined {
  const earlier = chosenOptions(c, cls, 'pact-boon')[0];
  if (earlier) return earlier;
  const f = features.find(x => x.choice?.group === 'pact-boon');
  return f ? draft.options[f.id]?.[0] : undefined;
}

/** `chosen`: option ids chosen at earlier levels or in this draft, for any feature (2024 pacts are invocations). */
function meetsPrereq(o: OptionDef, level: number, pact: string | undefined, known: Set<string>, chosen: Set<string>): boolean {
  const p = o.prereq;
  if (!p) return true;
  if (p.level && level < p.level) return false;
  if (p.pact && pact !== p.pact && !chosen.has(p.pact)) return false;
  if (p.option && !chosen.has(p.option)) return false;
  if (p.spell && !known.has(p.spell)) return false;
  return true;
}

/** Whether the character meets the feat's prerequisites (not taken yet, ability minimum, character level) at
 *  `level`, the level being taken (default the next one). */
export function featAllowed(f: FeatDef, c: CharacterData, refs: RefData, level = c.level + 1): boolean {
  if (takenFeats(c, refs).some(t => t.feat.id === f.id)) return false;
  const p = f.prereq;
  if (!p) return true;
  if (p.level && level < p.level) return false;
  if (p.ability && p.min !== undefined && finalScores(c, refs)[p.ability] < p.min) return false;
  return true;
}

/** Feats an Ability Score Improvement may offer at `level`: never origin feats, epic boons from level 19,
 *  fighting-style feats only to a class (or subclass) with a Fighting Style feature. Prerequisites are
 *  checked separately (featAllowed), so unmet feats still show with their requirement. */
export function asiFeats(refs: RefData, cls: ClassDef, subclass: SubclassDef | undefined, level: number, charLevel = level): FeatDef[] {
  // `level`: the class level (Fighting Style gained); `charLevel`: the character level (Epic Boons).
  const fightingStyle = [...(cls.progression ?? []), ...(subclass?.features ?? [])]
    .some(f => f.level <= level && (f.choice?.group === 'fighting-style' || f.featChoice === 'fighting-style'));
  return dropTwins(refs.feats, prefer2024(refs.ruleset, cls)).filter(f => {
    if (f.category === 'origin') return false;
    if (f.category === 'epic-boon' && charLevel < Math.max(19, f.prereq?.level ?? 0)) return false;
    if (f.category === 'fighting-style' && !fightingStyle) return false;
    return true;
  });
}

/**
 * Spells learned through grants, by how they count. `outside`: outside the class's spells known (Mystic Arcanum,
 * Additional Magical Secrets), which the level-up swap may not replace. `asKnown`: part of spells known (Magical
 * Secrets), which count as class spells, so the swap may replace them even when they come from another class's
 * list. Grant pick keys match those built in planLevel.
 */
function grantedSpells(c: CharacterData, cls: ClassDef, refs: RefData): { outside: Set<string>; asKnown: Set<string> } {
  const grants = new Map<string, SpellGrant>();
  for (const f of [...(cls.progression ?? []), ...(cls.subclasses ?? []).flatMap(s => s.features)]) {
    (f.grants ?? []).forEach((g, i) => grants.set(`${f.id}:${i}`, g));
    const group = f.choice && refs.options.find(g => g.id === f.choice!.group);
    for (const o of group ? group.options : []) (o.grants ?? []).forEach((g, i) => grants.set(`${f.id}:${o.id}:${i}`, g));
  }
  const outside = new Set<string>();
  const asKnown = new Set<string>();
  for (const rec of c.levels ?? []) {
    for (const [key, ids] of Object.entries(rec.spells ?? {})) {
      const g = grants.get(key);
      if (!g || g.fromKnown) continue;
      ids.forEach(id => (g.countsAsKnown ? asKnown : outside).add(id));
    }
  }
  return { outside, asKnown };
}

/** Whether the feat's ability increase is settled: fixed, none, or a valid choice in the draft. */
const featAsiChosen = (feat: FeatDef, draft: LevelDraft): boolean =>
  (feat.asi?.abilities.length ?? 0) <= 1 || !!featAsiAbility(feat, draft.featAsi?.[feat.id]);

/** Score points an ASI can still add: up to +2 per ability, never above 20. */
function asiHeadroom(c: CharacterData, refs: RefData): number {
  const s = finalScores(c, refs);
  return Math.min(2, ABILITIES.reduce((n, a) => n + Math.max(0, Math.min(2, 20 - s[a])), 0));
}

/**
 * Everything gained at `level` and the choices it asks for, given the choices made so far in `draft`
 * (a subclass or pact boon picked in the draft unlocks its own features and picks).
 * `level` is the character level being taken: c.level + 1 for Level Up, or 1 for the builder. The level goes to
 * `draft.classId` (default the first class); features, subclass, options and spells follow that class's level.
 */
export function planLevel(c: CharacterData, refs: RefData, level: number, draft: LevelDraft): LevelPlan {
  const primary = !draft.classId || draft.classId === c.className;
  const cls = primary ? findClass(refs, c.className) : refs.classes.find(x => x.id === draft.classId) ?? findClass(refs, c.className);
  const prior = classLevels(c, refs, level - 1);
  const part = prior.find(p => p.cls.id === cls.id);
  // The first class takes every character level the other classes did not (also for a plan past c.level + 1).
  const classLevel = primary ? level - prior.filter(p => p.cls.id !== c.className).reduce((n, p) => n + p.level, 0) : (part?.level ?? 0) + 1;
  const newClass = !primary && classLevel === 1;
  const multiclass = newClass ? multiclassRule(cls) : null;
  const existing = findSubclass(cls, primary ? c.subclass : part?.subclass);
  const needsSubclass = !existing && !!cls.subclassLevel && !!cls.subclasses?.length && classLevel >= cls.subclassLevel;
  const subclass = existing ?? (needsSubclass ? findSubclass(cls, draft.subclass) : undefined);
  // A subclass picked in this draft also brings any of its features below this level (a character from
  // before level choices that passed its subclass level); they are chosen and recorded at this level.
  const features = featuresUpTo(cls, subclass, classLevel)
    .filter(f => f.def.level === classLevel || (needsSubclass && f.source === subclass?.name));
  const defs = features.map(f => f.def);
  const avgHp = Math.floor(cls.hitDie / 2) + 1;

  // Spells chosen in other picks of this draft: a spell can be picked once.
  const draftSpells = (exceptKey: string) => new Set(Object.entries(draft.spells).filter(([k]) => k !== exceptKey).flatMap(([, ids]) => ids));
  const knownNow = new Set([...c.spellsKnown, ...Object.values(draft.spells).flat()]);

  // ---- class options (fighting style, invocations, metamagic, ...)
  const pact = pactOf(c, cls, draft, defs);
  const chosen = new Set([...(c.levels ?? []).flatMap(r => Object.values(r.options ?? {}).flat()), ...Object.values(draft.options).flat()]);
  const optionPicks: OptionPick[] = [];
  for (const f of defs) {
    if (!f.choice) continue;
    const group = refs.options.find(g => g.id === f.choice!.group);
    if (!group) continue;
    const taken = new Set([
      ...chosenOptions(c, cls, group.id),
      ...defs.filter(o => o.id !== f.id && o.choice?.group === group.id).flatMap(o => draft.options[o.id] ?? []),
    ]);
    const available = group.options.filter(o =>
      (!f.choice!.options || f.choice!.options.includes(o.id)) && (o.repeatable || !taken.has(o.id)) && meetsPrereq(o, classLevel, pact, knownNow, chosen));
    optionPicks.push({ feature: f, group, count: f.choice.count, required: Math.min(f.choice.count, available.length), available });
  }

  // ---- skills
  const expertiseCount = defs.reduce((n, f) => n + (f.expertise ?? 0), 0);
  // Bonus proficiencies of features (any skill), plus a new class's multiclass skill (from its list unless anySkill).
  const featureSkills = defs.reduce((n, f) => n + (f.skills ?? 0), 0);
  const skillCount = featureSkills + (multiclass?.skills ?? 0);
  const anySkill = featureSkills > 0 || !!multiclass?.anySkill;
  const skills = skillCount ? (() => {
    const pool = SKILLS.map(s => s.id).filter(id => !c.skillProfs.includes(id) && (anySkill || cls.skills.includes(id)));
    return { count: skillCount, required: Math.min(skillCount, pool.length), pool };
  })() : null;
  const expertise = expertiseCount ? (() => {
    const profs = new Set([...c.skillProfs, ...(skillCount ? draft.skills : [])]);
    const pool = SKILLS.map(s => s.id).filter(id => profs.has(id) && !c.skillExpertise.includes(id));
    return { count: expertiseCount, required: Math.min(expertiseCount, pool.length), pool };
  })() : null;

  // ---- spells
  const maxSpellLevel = maxSlotLevel(cls, classLevel);
  const spellPicks: SpellPick[] = [];
  // Magical Secrets lists and listSpells of gained features and of options chosen earlier or in this draft.
  const draftOptions = optionPicks.flatMap(p => (draft.options[p.feature.id] ?? []).flatMap(id => p.group.options.find(o => o.id === id) ?? []));
  const onList = classListFilter(cls, subclass, classLevel, [...chosenOptionDefs(c, refs, cls), ...draftOptions]);
  const classList = classSpells(refs.spells, cls, onList, refs.ruleset);
  const byName = (a: SpellDef, b: SpellDef) => a.level - b.level || a.name.localeCompare(b.name);
  const addPick = (key: string, label: string, count: number, candidates: SpellDef[], learn = true) => {
    if (count <= 0) return;
    const other = draftSpells(key);
    const pool = candidates.filter(s => !other.has(s.id) && (!learn || !c.spellsKnown.includes(s.id))).sort(byName);
    spellPicks.push({ key, label, count, required: Math.min(count, pool.length), pool, learn });
  };
  const sc = cls.spellcasting;
  const grantsHere = [
    ...defs.flatMap(f => (f.grants ?? []).map((g, i) => ({ key: `${f.id}:${i}`, g }))),
    ...optionPicks.flatMap(p => (draft.options[p.feature.id] ?? []).flatMap(oid =>
      (p.group.options.find(o => o.id === oid)?.grants ?? []).map((g, i) => ({ key: `${p.feature.id}:${oid}:${i}`, g })))),
  ];
  const asKnown = grantsHere.reduce((n, { g }) => n + (g.countsAsKnown ? g.count : 0), 0);
  if (sc && classLevel >= 2) {
    addPick('cantrips', 'New cantrips', tableDelta(sc.cantrips, classLevel), classList.filter(s => s.level === 0));
    if (sc.style === 'known') {
      addPick('known', 'New spells', tableDelta(sc.known, classLevel) - asKnown, classList.filter(s => s.level >= 1 && s.level <= maxSpellLevel));
    }
    if (sc.style === 'spellbook') {
      addPick('spellbook', 'Spellbook: two new spells', 2, classList.filter(s => s.level >= 1 && s.level <= maxSpellLevel));
    }
  }
  // The first level of a new class: its 1st-level cantrips and spells (the builder picks these for the first class).
  if (sc && newClass) {
    addPick('cantrips', `${cls.name} cantrips`, sc.cantrips?.[0] ?? 0, classList.filter(s => s.level === 0));
    if (sc.style === 'known') addPick('known', `${cls.name} spells`, (sc.known?.[0] ?? 0) - asKnown, classList.filter(s => s.level >= 1 && s.level <= maxSpellLevel));
    if (sc.style === 'spellbook') addPick('spellbook', 'Spellbook: six 1st-level spells', 6, classList.filter(s => s.level === 1));
  }
  for (const { key, g } of grantsHere) {
    if (g.fromKnown) {
      addPick(key, g.label, g.count, refs.spells.filter(s => c.spellsKnown.includes(s.id) && (g.level === undefined || s.level === g.level)), false);
      continue;
    }
    const list = g.anyClass ? dropTwins(refs.spells, prefer2024(refs.ruleset, cls)) : classList;
    const fits = (s: SpellDef) => g.cantrip ? s.level === 0 : g.level !== undefined ? s.level === g.level : s.level <= maxSpellLevel;
    addPick(key, g.label, g.count, list.filter(fits));
  }

  // ---- weapon mastery (2024): the class table's increase at this level
  const mTable = cls.masteries;
  const mCount = mTable ? Math.max(0, (mTable[classLevel - 1] ?? 0) - (classLevel >= 2 ? mTable[classLevel - 2] ?? 0 : 0)) : 0;
  let masteryPick: MasteryPick | null = null;
  if (mCount) {
    // Weapon proficiencies so far plus any an option picked in this draft adds (Divine Order: Protector).
    const draftWeapons = optionPicks.flatMap(p => (draft.options[p.feature.id] ?? []).flatMap(id => p.available.find(o => o.id === id)?.weapons ?? []));
    const profs = [...deriveCharacter(c, refs).weaponProfs, ...draftWeapons, ...(multiclass?.weapons ?? [])];
    const mastered = new Set(c.masteries ?? []);
    const pool = refs.equipment.weapons.filter(w => w.mastery && !w.rarity && !mastered.has(w.id) && weaponProficient(profs, w) && (!cls.masteryMelee || w.category.endsWith('melee'))).sort((a, b) => a.name.localeCompare(b.name));
    masteryPick = { count: mCount, required: Math.min(mCount, pool.length), pool };
  }

  // ---- feats granted by features (2024 Fighting Style, Epic Boon); a feat is taken once, here or at the ASI
  const featPicks: FeatPick[] = [];
  for (const f of defs) {
    if (!f.featChoice) continue;
    const otherPicks = new Set([...Object.entries(draft.featPicks ?? {}).filter(([k]) => k !== f.id).map(([, v]) => v), ...(draft.asiMode === 'feat' && draft.feat ? [draft.feat] : [])]);
    const feats = dropTwins(refs.feats, prefer2024(refs.ruleset, cls)).filter(x => x.category === f.featChoice && !otherPicks.has(x.id) && featAllowed(x, c, refs, level));
    featPicks.push({ feature: f, category: f.featChoice, required: Math.min(1, feats.length), feats });
  }

  const granted = sc?.swap && classLevel >= 2 ? grantedSpells(c, cls, refs) : { outside: new Set<string>(), asKnown: new Set<string>() };
  const swap = sc?.swap && classLevel >= 2 ? {
    from: refs.spells.filter(s => s.level >= 1 && s.level <= maxSpellLevel && c.spellsKnown.includes(s.id) && !granted.outside.has(s.id)
      && (onList(s) || granted.asKnown.has(s.id))).sort(byName),
    to: classList.filter(s => s.level >= 1 && s.level <= maxSpellLevel && !knownNow.has(s.id)).sort(byName),
  } : null;

  const after = [...prior.filter(p => p !== part), { cls, level: classLevel }];
  return {
    level, classLevel, cls, multiclass,
    blocked: primary ? null : multiclassBlock({ ...c, level: level - 1, levels: (c.levels ?? []).filter(r => r.level < level) }, refs, cls.id),
    subclass, needsSubclass, features,
    hitDie: cls.hitDie, avgHp,
    asi: defs.some(f => f.asi),
    feats: asiFeats(refs, cls, subclass, classLevel, level),
    optionPicks, expertise, skills, spellPicks, masteryPick, featPicks,
    swap: swap && swap.from.length ? swap : null,
    slotsBefore: prior.length ? slotsShown(prior) : spellSlots(cls.caster, 1),
    slotsAfter: slotsShown(after),
    maxSpellLevel,
  };
}

/** What is still missing before the level can be confirmed (empty when complete). */
export function missingChoices(c: CharacterData, refs: RefData, plan: LevelPlan, draft: LevelDraft, opts: { needHp: boolean } = { needHp: true }): string[] {
  const out: string[] = [];
  if (plan.blocked) out.push('Multiclass prerequisites');
  if (opts.needHp && !(draft.hp !== undefined && Number.isInteger(draft.hp) && draft.hp >= 1 && draft.hp <= plan.hitDie)) out.push('Hit points');
  if (plan.needsSubclass && !plan.subclass) out.push(plan.cls.subclassLabel ?? 'Subclass');
  if (plan.asi) {
    if (draft.asiMode === 'feat') {
      const feat = plan.feats.find(f => f.id === draft.feat);
      if (!feat || !featAllowed(feat, c, refs, plan.level) || Object.values(draft.featPicks ?? {}).includes(feat.id)) out.push('Feat');
      else if (!featAsiChosen(feat, draft)) out.push('Feat ability');
    } else {
      const scores = finalScores(c, refs);
      const entries = Object.entries(draft.asi).filter(([, n]) => n) as [Ability, number][];
      const total = entries.reduce((n, [, v]) => n + v, 0);
      const valid = entries.every(([a, v]) => v >= 1 && v <= 2 && scores[a] + v <= 20);
      if (!valid || total !== asiHeadroom(c, refs)) out.push('Ability Score Improvement');
    }
  }
  for (const p of plan.optionPicks) {
    const ids = draft.options[p.feature.id] ?? [];
    if (ids.length !== p.required || !ids.every(id => p.available.some(o => o.id === id))) out.push(p.feature.name);
  }
  if (plan.masteryPick) {
    const ids = draft.masteries ?? [];
    if (ids.length !== plan.masteryPick.required || new Set(ids).size !== ids.length || !ids.every(id => plan.masteryPick!.pool.some(w => w.id === id))) out.push('Weapon Mastery');
  }
  for (const p of plan.featPicks) {
    const id = draft.featPicks?.[p.feature.id];
    const feat = p.feats.find(f => f.id === id);
    if (p.required && !feat) out.push(p.feature.name);
    else if (feat && !featAsiChosen(feat, draft)) out.push(`${p.feature.name} ability`);
  }
  if (plan.skills && (draft.skills.length !== plan.skills.required || !draft.skills.every(s => plan.skills!.pool.includes(s)))) out.push('Skill proficiencies');
  if (plan.expertise && (draft.expertise.length !== plan.expertise.required || !draft.expertise.every(s => plan.expertise!.pool.includes(s)))) out.push('Expertise');
  for (const p of plan.spellPicks) {
    const ids = draft.spells[p.key] ?? [];
    if (ids.length !== p.required || !ids.every(id => p.pool.some(s => s.id === id))) out.push(p.label);
  }
  if (draft.swap && plan.swap) {
    if (!plan.swap.from.some(s => s.id === draft.swap!.from) || !plan.swap.to.some(s => s.id === draft.swap!.to)) out.push('Spell swap');
  }
  return out;
}

/**
 * Records the choices for `plan.level` and applies them: subclass, skills, expertise, spells and (for
 * Level Up) the level and hit points. Throws if a required choice is missing.
 */
export function commitLevel(c: CharacterData, refs: RefData, draft: LevelDraft): CharacterData {
  const level = c.level + 1;
  const plan = planLevel(c, refs, level, draft);
  const missing = missingChoices(c, refs, plan, draft);
  if (missing.length) throw new Error(`Missing: ${missing.join(', ')}`);
  const before = deriveCharacter(c, refs).maxHp;
  const dice = levelDice(c, refs);
  const next = recordChoices(c, refs, plan, draft);
  next.level = level;
  // Unset gains of earlier levels (older characters) become explicit averages of each level's own hit die.
  const gains = Array.from({ length: level - 2 }, (_, i) => c.hpGains[i] ?? Math.floor((dice[i + 1] ?? plan.hitDie) / 2) + 1);
  gains.push(draft.hp!);
  next.hpGains = gains;
  const after = deriveCharacter(next, refs).maxHp;
  next.hpCurrent = Math.max(0, Math.min(after, c.hpCurrent + (after - before)));
  return next;
}

/** Builder: records level-1 choices without changing level or HP. */
export function commitFirstLevel(c: CharacterData, refs: RefData, draft: LevelDraft): CharacterData {
  // Re-recording level 1 first drops what an earlier level-1 record added, so its picks are open again.
  const old = new Set((c.levels ?? []).find(r => r.level === 1)?.masteries ?? []);
  const base = { ...c, levels: (c.levels ?? []).filter(r => r.level !== 1), masteries: (c.masteries ?? []).filter(id => !old.has(id)) };
  const plan = planLevel(base, refs, 1, draft);
  const missing = missingChoices(base, refs, plan, draft, { needHp: false });
  if (missing.length) throw new Error(`Missing: ${missing.join(', ')}`);
  return recordChoices(base, refs, plan, draft);
}

function recordChoices(c: CharacterData, refs: RefData, plan: LevelPlan, draft: LevelDraft): CharacterData {
  const rec: LevelRecord = { level: plan.level };
  const primary = plan.cls.id === c.className || plan.level === 1;
  if (!primary) rec.classId = plan.cls.id;
  if (plan.needsSubclass && plan.subclass) {
    rec.subclass = plan.subclass.id;
    // Free text from an older character that matched no SRD subclass; undo puts it back.
    if (primary && c.subclass) rec.prevSubclass = c.subclass;
  }
  const tools = (plan.multiclass?.tools ?? []).filter(t => !c.toolProfs.some(x => x.toLowerCase() === t.toLowerCase()));
  if (tools.length) rec.tools = tools;
  if (plan.asi) {
    if (draft.asiMode === 'feat') rec.feat = draft.feat;
    else rec.asi = Object.fromEntries(Object.entries(draft.asi).filter(([, n]) => n));
  }
  const options: Record<string, string[]> = {};
  for (const p of plan.optionPicks) if (p.required) options[p.feature.id] = draft.options[p.feature.id] ?? [];
  if (Object.keys(options).length) rec.options = options;

  // Skills: picked bonus proficiencies plus any fixed by a chosen option (Beguiling Influence).
  const optionSkills = plan.optionPicks.flatMap(p => (options[p.feature.id] ?? []).flatMap(id => p.available.find(o => o.id === id)?.skills ?? []));
  const addedSkills = [...new Set([...(plan.skills ? draft.skills : []), ...optionSkills])].filter(s => !c.skillProfs.includes(s));
  if (addedSkills.length) rec.skills = addedSkills;
  if (plan.expertise && draft.expertise.length) rec.expertise = [...draft.expertise];

  const spells: Record<string, string[]> = {};
  for (const p of plan.spellPicks) if (p.required) spells[p.key] = draft.spells[p.key] ?? [];
  if (Object.keys(spells).length) rec.spells = spells;
  const learned = [...new Set(plan.spellPicks.filter(p => p.learn).flatMap(p => spells[p.key] ?? []))].filter(id => !c.spellsKnown.includes(id));
  if (learned.length) rec.learned = learned;
  if (draft.swap && plan.swap) rec.swap = { ...draft.swap };
  const masteries = plan.masteryPick ? (draft.masteries ?? []).filter(id => !(c.masteries ?? []).includes(id)) : [];
  if (masteries.length) rec.masteries = masteries;
  const featPicks: Record<string, string> = {};
  for (const p of plan.featPicks) if (p.required && draft.featPicks?.[p.feature.id]) featPicks[p.feature.id] = draft.featPicks[p.feature.id];
  if (Object.keys(featPicks).length) rec.featPicks = featPicks;
  const featAsi: Record<string, Ability> = {};
  for (const id of [...(rec.feat ? [rec.feat] : []), ...Object.values(featPicks)]) {
    const feat = refs.feats.find(f => f.id === id);
    const a = draft.featAsi?.[id];
    if (feat && (feat.asi?.abilities.length ?? 0) > 1 && a && featAsiAbility(feat, a)) featAsi[id] = a;
  }
  if (Object.keys(featAsi).length) rec.featAsi = featAsi;

  // Wizard spellbook additions are learned but not prepared; everything else is ready to cast.
  const unprepared = new Set(spells.spellbook ?? []);
  let known = [...c.spellsKnown, ...learned];
  let prepared = [...c.spellsPrepared, ...learned.filter(id => !unprepared.has(id))];
  if (rec.swap) {
    known = [...known.filter(id => id !== rec.swap!.from), rec.swap.to];
    prepared = prepared.includes(rec.swap.from) ? [...prepared.filter(id => id !== rec.swap!.from), rec.swap.to] : prepared;
  }

  return {
    ...c,
    subclass: (primary && rec.subclass) || c.subclass,
    skillProfs: [...c.skillProfs, ...addedSkills],
    toolProfs: [...c.toolProfs, ...tools],
    skillExpertise: [...new Set([...c.skillExpertise, ...(rec.expertise ?? [])])],
    spellsKnown: [...new Set(known)],
    spellsPrepared: [...new Set(prepared)],
    masteries: [...(c.masteries ?? []), ...masteries],
    levels: [...(c.levels ?? []).filter(r => r.level !== plan.level), rec].sort((a, b) => a.level - b.level),
  };
}

/** Removes the top level and reverts what its record added. Characters at level 1 are unchanged. */
export function removeTopLevel(c: CharacterData, refs: RefData): CharacterData {
  if (c.level <= 1) return c;
  const rec = (c.levels ?? []).find(r => r.level === c.level);
  let known = c.spellsKnown;
  let prepared = c.spellsPrepared;
  let skillProfs = c.skillProfs;
  let skillExpertise = c.skillExpertise;
  let subclass = c.subclass;
  let toolProfs = c.toolProfs;
  let masteries = c.masteries ?? [];
  if (rec) {
    const dropMastery = new Set(rec.masteries ?? []);
    masteries = masteries.filter(id => !dropMastery.has(id));
    const drop = new Set(rec.learned ?? []);
    if (rec.swap) {
      drop.add(rec.swap.to);
      if (!known.includes(rec.swap.from)) known = [...known, rec.swap.from];
      if (prepared.includes(rec.swap.to) && !prepared.includes(rec.swap.from)) prepared = [...prepared, rec.swap.from];
    }
    known = known.filter(id => !drop.has(id));
    prepared = prepared.filter(id => !drop.has(id));
    const skills = new Set(rec.skills ?? []);
    skillProfs = skillProfs.filter(s => !skills.has(s));
    const expertise = new Set(rec.expertise ?? []);
    skillExpertise = skillExpertise.filter(s => !expertise.has(s) && !skills.has(s));
    // A later class's subclass lives on its record alone; only the first class's is in `subclass`.
    if (rec.subclass && !rec.classId) subclass = rec.prevSubclass ?? '';
    const tools = new Set(rec.tools ?? []);
    toolProfs = toolProfs.filter(t => !tools.has(t));
  }
  const next: CharacterData = {
    ...c,
    level: c.level - 1,
    subclass,
    hpGains: c.hpGains.slice(0, Math.max(0, c.level - 2)),
    hitDiceUsed: Math.min(c.hitDiceUsed, c.level - 1),
    spellsKnown: known,
    spellsPrepared: prepared,
    skillProfs,
    skillExpertise,
    toolProfs,
    masteries,
    levels: (c.levels ?? []).filter(r => r.level < c.level),
  };
  next.hpCurrent = Math.min(c.hpCurrent, deriveCharacter(next, refs).maxHp);
  next.featureUses = clampFeatureUses(next, refs);
  return next;
}

/** Spells a prepared caster can prepare each day at a level of `classId` (default the first class). */
export function preparedCount(c: CharacterData, refs: RefData, level: number, classId = c.className): number | null {
  const cls = classId === c.className ? findClass(refs, classId) : refs.classes.find(x => x.id === classId);
  if (!cls) return null;
  const table = cls.spellcasting?.prepared;
  if (table) return table[Math.max(0, Math.min(table.length, level) - 1)] ?? 0;
  if (cls.spellcasting?.style === 'known' || !cls.spellAbility) return null;
  // A single-class character at `level` (score bonuses of features gained by then); a multiclass one as it stands.
  const single = classId === c.className && classLevels(c, refs).length <= 1;
  const mod = deriveCharacter(single ? { ...c, level } : c, refs).mods[cls.spellAbility];
  // Half casters and artificers prepare half their level, rounded down.
  const lvl = cls.caster === 'half' || cls.caster === 'artificer' ? Math.floor(level / 2) : level;
  return Math.max(1, mod + lvl);
}

/**
 * The prepared list after toggling one spell. Classes with a 2024 prepared table (ClassSpellcasting.prepared) may
 * not prepare more leveled spells than the table allows (cantrips do not count); others are unlimited, as before.
 */
export function togglePrepared(c: CharacterData, refs: RefData, spellId: string): string[] {
  // Always-prepared spells (FeatureDef.alwaysPrepared) stay prepared and never count toward the limit.
  const always = new Set(alwaysPreparedSpells(c, refs));
  if (always.has(spellId)) return c.spellsPrepared;
  if (c.spellsPrepared.includes(spellId)) return c.spellsPrepared.filter(id => id !== spellId);
  // The limit is the sum over the spellcasting classes, and applies only when every one of them has a prepared table.
  const casters = classLevels(c, refs).filter(p => p.cls.spellcasting);
  if (casters.length && casters.every(p => p.cls.spellcasting!.prepared)) {
    const limit = casters.reduce((n, p) => n + (preparedCount(c, refs, p.level, p.cls.id) ?? 0), 0);
    const leveled = (id: string) => !always.has(id) && (refs.spells.find(s => s.id === id)?.level ?? 0) > 0;
    if (leveled(spellId) && c.spellsPrepared.filter(leveled).length >= limit) return c.spellsPrepared;
  }
  return [...c.spellsPrepared, spellId];
}
