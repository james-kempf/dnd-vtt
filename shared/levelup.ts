// Level-up rules: what a character gains at a class level, which choices that level asks for, and how
// to apply (or undo) them. Pure functions over CharacterData + RefData, shared by the client's Level Up
// flow, the builder's level-1 choices, and tools/levelup-check.ts. Single class only.
import { ABILITIES, SKILLS, type Ability, spellSlots } from './rules';
import { chosenOptions, clampFeatureUses, deriveCharacter, featuresUpTo, findClass, findSubclass, finalScores } from './character';
import type {
  CharacterData, ClassDef, FeatDef, FeatureDef, LevelRecord, OptionDef, OptionGroupDef, RefData, SpellDef, SpellGrant, SubclassDef,
} from './types';

/** Choices in progress for one level. `hp` is the hit die result (rolled, or the average). */
export interface LevelDraft {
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
}

export function emptyDraft(): LevelDraft {
  return { asiMode: 'asi', asi: {}, options: {}, expertise: [], skills: [], spells: {} };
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

export interface LevelPlan {
  level: number;
  cls: ClassDef;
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
  /** Known casters may replace one known spell: candidates to drop and to learn. */
  swap: { from: SpellDef[]; to: SpellDef[] } | null;
  slotsBefore: number[];
  slotsAfter: number[];
  /** Highest spell level with a slot at this level (0 for none). */
  maxSpellLevel: number;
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

function meetsPrereq(o: OptionDef, level: number, pact: string | undefined, known: Set<string>): boolean {
  const p = o.prereq;
  if (!p) return true;
  if (p.level && level < p.level) return false;
  if (p.pact && pact !== p.pact) return false;
  if (p.spell && !known.has(p.spell)) return false;
  return true;
}

export function featAllowed(f: FeatDef, c: CharacterData, refs: RefData): boolean {
  if ((c.levels ?? []).some(r => r.feat === f.id)) return false;
  return !f.prereq || finalScores(c, refs)[f.prereq.ability] >= f.prereq.min;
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

/** Score points an ASI can still add: up to +2 per ability, never above 20. */
function asiHeadroom(c: CharacterData, refs: RefData): number {
  const s = finalScores(c, refs);
  return Math.min(2, ABILITIES.reduce((n, a) => n + Math.max(0, Math.min(2, 20 - s[a])), 0));
}

/**
 * Everything gained at `level` and the choices it asks for, given the choices made so far in `draft`
 * (a subclass or pact boon picked in the draft unlocks its own features and picks).
 * `level` is the level being taken: c.level + 1 for Level Up, or 1 for the builder.
 */
export function planLevel(c: CharacterData, refs: RefData, level: number, draft: LevelDraft): LevelPlan {
  const cls = findClass(refs, c.className);
  const existing = findSubclass(cls, c.subclass);
  const needsSubclass = !existing && !!cls.subclassLevel && !!cls.subclasses?.length && level >= cls.subclassLevel;
  const subclass = existing ?? (needsSubclass ? findSubclass(cls, draft.subclass) : undefined);
  // A subclass picked in this draft also brings any of its features below this level (a character from
  // before level choices that passed its subclass level); they are chosen and recorded at this level.
  const features = featuresUpTo(cls, subclass, level)
    .filter(f => f.def.level === level || (needsSubclass && f.source === subclass?.name));
  const defs = features.map(f => f.def);
  const avgHp = Math.floor(cls.hitDie / 2) + 1;

  // Spells chosen in other picks of this draft: a spell can be picked once.
  const draftSpells = (exceptKey: string) => new Set(Object.entries(draft.spells).filter(([k]) => k !== exceptKey).flatMap(([, ids]) => ids));
  const knownNow = new Set([...c.spellsKnown, ...Object.values(draft.spells).flat()]);

  // ---- class options (fighting style, invocations, metamagic, ...)
  const pact = pactOf(c, cls, draft, defs);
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
      (!f.choice!.options || f.choice!.options.includes(o.id)) && !taken.has(o.id) && meetsPrereq(o, level, pact, knownNow));
    optionPicks.push({ feature: f, group, count: f.choice.count, required: Math.min(f.choice.count, available.length), available });
  }

  // ---- skills
  const expertiseCount = defs.reduce((n, f) => n + (f.expertise ?? 0), 0);
  const skillCount = defs.reduce((n, f) => n + (f.skills ?? 0), 0);
  const skills = skillCount ? (() => {
    const pool = SKILLS.map(s => s.id).filter(id => !c.skillProfs.includes(id));
    return { count: skillCount, required: Math.min(skillCount, pool.length), pool };
  })() : null;
  const expertise = expertiseCount ? (() => {
    const profs = new Set([...c.skillProfs, ...(skillCount ? draft.skills : [])]);
    const pool = SKILLS.map(s => s.id).filter(id => profs.has(id) && !c.skillExpertise.includes(id));
    return { count: expertiseCount, required: Math.min(expertiseCount, pool.length), pool };
  })() : null;

  // ---- spells
  const maxSpellLevel = maxSlotLevel(cls, level);
  const spellPicks: SpellPick[] = [];
  const classList = refs.spells.filter(s => s.classes.includes(cls.id));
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
  if (sc && level >= 2) {
    addPick('cantrips', 'New cantrips', tableDelta(sc.cantrips, level), classList.filter(s => s.level === 0));
    if (sc.style === 'known') {
      const asKnown = grantsHere.reduce((n, { g }) => n + (g.countsAsKnown ? g.count : 0), 0);
      addPick('known', 'New spells', tableDelta(sc.known, level) - asKnown, classList.filter(s => s.level >= 1 && s.level <= maxSpellLevel));
    }
    if (sc.style === 'spellbook') {
      addPick('spellbook', 'Spellbook: two new spells', 2, classList.filter(s => s.level >= 1 && s.level <= maxSpellLevel));
    }
  }
  for (const { key, g } of grantsHere) {
    if (g.fromKnown) {
      addPick(key, g.label, g.count, refs.spells.filter(s => c.spellsKnown.includes(s.id) && (g.level === undefined || s.level === g.level)), false);
      continue;
    }
    const list = g.anyClass ? refs.spells : classList;
    const fits = (s: SpellDef) => g.cantrip ? s.level === 0 : g.level !== undefined ? s.level === g.level : s.level <= maxSpellLevel;
    addPick(key, g.label, g.count, list.filter(fits));
  }

  const granted = sc?.swap && level >= 2 ? grantedSpells(c, cls, refs) : { outside: new Set<string>(), asKnown: new Set<string>() };
  const swap = sc?.swap && level >= 2 ? {
    from: refs.spells.filter(s => s.level >= 1 && s.level <= maxSpellLevel && c.spellsKnown.includes(s.id) && !granted.outside.has(s.id)
      && (s.classes.includes(cls.id) || granted.asKnown.has(s.id))).sort(byName),
    to: classList.filter(s => s.level >= 1 && s.level <= maxSpellLevel && !knownNow.has(s.id)).sort(byName),
  } : null;

  return {
    level, cls, subclass, needsSubclass, features,
    hitDie: cls.hitDie, avgHp,
    asi: defs.some(f => f.asi),
    feats: refs.feats,
    optionPicks, expertise, skills, spellPicks,
    swap: swap && swap.from.length ? swap : null,
    slotsBefore: spellSlots(cls.caster, Math.max(1, level - 1)),
    slotsAfter: spellSlots(cls.caster, level),
    maxSpellLevel,
  };
}

/** What is still missing before the level can be confirmed (empty when complete). */
export function missingChoices(c: CharacterData, refs: RefData, plan: LevelPlan, draft: LevelDraft, opts: { needHp: boolean } = { needHp: true }): string[] {
  const out: string[] = [];
  if (opts.needHp && !(draft.hp !== undefined && Number.isInteger(draft.hp) && draft.hp >= 1 && draft.hp <= plan.hitDie)) out.push('Hit points');
  if (plan.needsSubclass && !plan.subclass) out.push(plan.cls.subclassLabel ?? 'Subclass');
  if (plan.asi) {
    if (draft.asiMode === 'feat') {
      const feat = refs.feats.find(f => f.id === draft.feat);
      if (!feat || !featAllowed(feat, c, refs)) out.push('Feat');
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
  const next = recordChoices(c, refs, plan, draft);
  next.level = level;
  const gains = Array.from({ length: level - 2 }, (_, i) => c.hpGains[i] ?? plan.avgHp);
  gains.push(draft.hp!);
  next.hpGains = gains;
  const after = deriveCharacter(next, refs).maxHp;
  next.hpCurrent = Math.max(0, Math.min(after, c.hpCurrent + (after - before)));
  return next;
}

/** Builder: records level-1 choices without changing level or HP. */
export function commitFirstLevel(c: CharacterData, refs: RefData, draft: LevelDraft): CharacterData {
  const plan = planLevel(c, refs, 1, draft);
  const missing = missingChoices(c, refs, plan, draft, { needHp: false });
  if (missing.length) throw new Error(`Missing: ${missing.join(', ')}`);
  return recordChoices({ ...c, levels: (c.levels ?? []).filter(r => r.level !== 1) }, refs, plan, draft);
}

function recordChoices(c: CharacterData, refs: RefData, plan: LevelPlan, draft: LevelDraft): CharacterData {
  const rec: LevelRecord = { level: plan.level };
  if (plan.needsSubclass && plan.subclass) {
    rec.subclass = plan.subclass.id;
    // Free text from an older character that matched no SRD subclass; undo puts it back.
    if (c.subclass) rec.prevSubclass = c.subclass;
  }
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
    subclass: rec.subclass ?? c.subclass,
    skillProfs: [...c.skillProfs, ...addedSkills],
    skillExpertise: [...new Set([...c.skillExpertise, ...(rec.expertise ?? [])])],
    spellsKnown: [...new Set(known)],
    spellsPrepared: [...new Set(prepared)],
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
  if (rec) {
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
    if (rec.subclass) subclass = rec.prevSubclass ?? '';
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
    levels: (c.levels ?? []).filter(r => r.level < c.level),
  };
  next.hpCurrent = Math.min(c.hpCurrent, deriveCharacter(next, refs).maxHp);
  next.featureUses = clampFeatureUses(next, refs);
  return next;
}

/** Spells a prepared caster can prepare each day at a level (info only on the Level Up summary). */
export function preparedCount(c: CharacterData, refs: RefData, level: number): number | null {
  const cls = findClass(refs, c.className);
  if (cls.spellcasting?.style === 'known' || !cls.spellAbility) return null;
  const mod = deriveCharacter({ ...c, level }, refs).mods[cls.spellAbility];
  const lvl = cls.caster === 'half' ? Math.floor(level / 2) : level;
  return Math.max(1, mod + lvl);
}
