// Deterministic level-up driver for checks (tools/content-check.ts): builds a level-1 character of a class the way
// the builder does and takes levels with the first valid choice for every pick (subclass, options, skills,
// expertise, spells, weapon masteries, feat-granting features, ASI to the primary ability). Each level's
// missingChoices are recorded, so a class's data can be checked to level up with nothing left open.
import { characterSpellFilter, classSpells, deriveCharacter, emptyCharacter, finalScores, findClass } from '../shared/character';
import { commitFirstLevel, commitLevel, emptyDraft, missingChoices, planLevel, type LevelDraft } from '../shared/levelup';
import { ABILITIES, type Ability } from '../shared/rules';
import type { CharacterData, RefData } from '../shared/types';

/** First valid choices for the level being taken (`level` = c.level + 1, or 1 for the builder). */
export function autoDraft(c: CharacterData, refs: RefData, level: number, subclass?: string): LevelDraft {
  const cls = findClass(refs, c.className);
  let draft: LevelDraft = { ...emptyDraft(), hp: Math.floor(cls.hitDie / 2) + 1 };
  // Picks can unlock more picks (a subclass, a pact boon), so plan a few times.
  for (let pass = 0; pass < 3; pass++) {
    const p = planLevel(c, refs, level, draft);
    if (p.needsSubclass && !draft.subclass) draft.subclass = subclass ?? p.cls.subclasses?.[0]?.id;
    for (const o of p.optionPicks) draft.options[o.feature.id] = o.available.slice(0, o.required).map(x => x.id);
    if (p.skills) draft.skills = p.skills.pool.slice(0, p.skills.required);
    if (p.masteryPick) draft.masteries = p.masteryPick.pool.slice(0, p.masteryPick.required).map(w => w.id);
    draft.featPicks = Object.fromEntries(p.featPicks.filter(f => f.required).map(f => [f.feature.id, f.feats[0].id]));
    // A picked feat's ability increase (Epic Boon): the primary ability, else the first with room under its cap.
    const scores = finalScores(c, refs);
    draft.featAsi = Object.fromEntries(p.featPicks.filter(f => f.required).flatMap(f => {
      const asi = f.feats[0].asi;
      if (!asi || asi.abilities.length < 2) return [];
      const a = [cls.primary[0], ...asi.abilities].find(x => asi.abilities.includes(x) && scores[x] < (asi.max ?? 20)) ?? asi.abilities[0];
      return [[f.feats[0].id, a]];
    }));
    const p2 = planLevel(c, refs, level, draft);
    if (p2.expertise) draft.expertise = p2.expertise.pool.slice(0, p2.expertise.required);
    for (const s of p2.spellPicks) draft.spells[s.key] = s.pool.slice(0, s.required).map(x => x.id);
    if (p2.asi) {
      const scores = finalScores(c, refs);
      const primary = cls.primary[0];
      const asi: Partial<Record<Ability, number>> = {};
      let left = 2;
      for (const a of [primary, ...ABILITIES.filter(x => x !== primary)]) {
        const room = Math.min(left, 20 - scores[a]);
        if (room > 0) { asi[a] = room; left -= room; }
        if (!left) break;
      }
      draft = { ...draft, asiMode: 'asi', asi };
    }
  }
  return draft;
}

export interface AutoLevelResult {
  /** The character after each level, index 0 = level 1. */
  history: CharacterData[];
  /** Choices still missing per level (empty arrays when every level was complete). */
  missing: { level: number; items: string[] }[];
}

/** Builds `classId` at level 1 and levels it to `toLevel` (stops early when a level cannot be committed). */
export function autoLevel(refs: RefData, classId: string, toLevel = 20, opts: { subclass?: string; race?: string; background?: string } = {}): AutoLevelResult {
  const cls = findClass(refs, classId);
  let c: CharacterData = { ...emptyCharacter(), name: `Auto ${cls.name}`, className: cls.id, race: opts.race ?? 'human', background: opts.background ?? 'acolyte' };
  const order = [...new Set<Ability>([cls.primary[0], 'con', ...ABILITIES])]; // a CON-primary class (evolutionist) lists CON once
  [15, 14, 13, 12, 10, 8].forEach((n, i) => { c.baseScores[order[i]] = n; });
  c.skillProfs = [...new Set([...cls.skills.slice(0, cls.skillChoices), 'insight', 'religion'])];
  // Level-1 spells come from the builder's spell step: the class's first cantrips and 1st-level spells.
  const sc = cls.spellcasting;
  if (sc) {
    const list = classSpells(refs.spells, cls, characterSpellFilter(c, refs, cls));
    const nSpells = sc.style === 'known' ? sc.known?.[0] ?? 0 : sc.style === 'spellbook' ? 6 : 0;
    c.spellsKnown = [...list.filter(s => s.level === 0).slice(0, sc.cantrips?.[0] ?? 0), ...list.filter(s => s.level === 1).slice(0, nSpells)].map(s => s.id);
    c.spellsPrepared = [...c.spellsKnown];
  }
  const missing: AutoLevelResult['missing'] = [];
  const d1 = autoDraft(c, refs, 1, opts.subclass);
  missing.push({ level: 1, items: missingChoices(c, refs, planLevel(c, refs, 1, d1), d1, { needHp: false }) });
  if (missing[0].items.length) return { history: [c], missing };
  c = commitFirstLevel(c, refs, d1);
  c = { ...c, hpCurrent: deriveCharacter(c, refs).maxHp };
  const history = [c];
  for (let level = 2; level <= toLevel; level++) {
    const draft = autoDraft(c, refs, level, opts.subclass);
    const items = missingChoices(c, refs, planLevel(c, refs, level, draft), draft);
    missing.push({ level, items });
    if (items.length) break;
    c = commitLevel(c, refs, draft);
    history.push(c);
  }
  return { history, missing };
}
