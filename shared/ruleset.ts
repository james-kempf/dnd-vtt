// Campaign ruleset (2014 or 2024 rules): which content a table is offered, and the few rules that differ by edition.
// The ruleset is a VIEW over the full reference data, never a cut of it: derivation always runs on full refs stamped
// with withRuleset, so switching a campaign's ruleset never changes an existing sheet (except the R4 rule in
// finalScores). rulesetRefs is for offer lists (builder, level-up, browsers) only.
import { TWIN_SUFFIX, dropTwins, findSource, is2024 } from './sources';
import type { BackgroundDef, CharacterData, ClassDef, MonsterDef, OptionGroupDef, RaceDef, RefData, Ruleset } from './types';

export type { Ruleset } from './types';
export const RULESETS: readonly Ruleset[] = ['2014', '2024'];
export const isRuleset = (x: unknown): x is Ruleset => x === '2014' || x === '2024';

/** The edition an entry belongs to: its book's edition, '2014' without a book (SRD 5.1), 'any' for homebrew. */
export function entryEdition(x: { book?: string | null; source?: string }): Ruleset | 'any' {
  if (x.source === 'homebrew') return 'any';
  return findSource(x.book)?.edition ?? '2014';
}

/** True when the ruleset admits the entry's edition (2014 drops 2024 entries; 2024 admits everything). */
export const inRuleset = (x: { book?: string | null; source?: string }, ruleset: Ruleset): boolean =>
  ruleset === '2024' || entryEdition(x) !== '2024';

/** Full refs stamped with the campaign ruleset, for derivation and the engine's rule switches. */
export function withRuleset(refs: RefData, ruleset: Ruleset | undefined): RefData {
  if (!ruleset) return refs;
  return { ...refs, ruleset };
}

type Entry = { id: string; book?: string | null; source?: string };

/**
 * The reference data a table using `ruleset` is offered. 2014 drops entries of a 2024 book; 2024 keeps everything but
 * resolves SRD / `-2024` twins to the `-2024` one (option groups too, unless a class in the view names the group). Both
 * drop subclasses of classes not in the view and option groups of an excluded edition. Homebrew and ids in `keep` (characterRefIds: what a character already uses) always stay.
 * `ruleset` undefined returns `refs` unchanged. The view is stamped with `ruleset`.
 */
export function rulesetRefs(refs: RefData, ruleset: Ruleset | undefined, keep?: ReadonlySet<string>): RefData {
  if (!ruleset) return refs;
  const kept = (x: Entry) => x.source === 'homebrew' || !!keep?.has(x.id);
  const pick = <T extends Entry>(xs: readonly T[]): T[] => {
    const shown = xs.filter(x => kept(x) || inRuleset(x, ruleset));
    if (ruleset !== '2024') return shown;
    const resolved = new Set(dropTwins(shown, true).map(x => x.id));
    return shown.filter(x => resolved.has(x.id) || kept(x));
  };
  // A legacy free-text subclass is kept by its (lower-cased) name, as findSubclass matches it.
  const keepSub = (s: Entry & { name: string }) => kept(s) || !!keep?.has(s.name.toLowerCase()) || inRuleset(s, ruleset);
  const classes: ClassDef[] = pick(refs.classes).map(c => (c.subclasses ? { ...c, subclasses: c.subclasses.filter(keepSub) } : c));
  // An option group stays when any option already chosen from it is kept. 2024 resolves group twins (metamagic ->
  // metamagic-2024) like other entries, except groups a class or subclass in the view still names in a choice.
  const keepGroup = (g: Entry & OptionGroupDef) => kept(g) || g.options.some(o => keep?.has(o.id));
  const shownGroups = refs.options.filter(g => keepGroup(g) || inRuleset(g, ruleset));
  let options = shownGroups;
  if (ruleset === '2024') {
    const named = new Set(classes.flatMap(c => [...(c.progression ?? []), ...(c.subclasses ?? []).flatMap(s => s.features)])
      .map(f => f.choice?.group).filter((g): g is string => !!g));
    const resolved = new Set(dropTwins(shownGroups, true).map(g => g.id));
    options = shownGroups.filter(g => resolved.has(g.id) || keepGroup(g) || named.has(g.id));
  }
  return {
    classes,
    races: pick(refs.races),
    backgrounds: pick(refs.backgrounds),
    conditions: pick(refs.conditions),
    spells: pick(refs.spells),
    equipment: { weapons: pick(refs.equipment.weapons), armor: pick(refs.equipment.armor), gear: pick(refs.equipment.gear) },
    options,
    feats: pick(refs.feats),
    magicItems: pick(refs.magicItems ?? []),
    ruleset,
  };
}

/** Every reference id a character stores (race, class, subclass, background, spells, feats, options, weapons,
 *  conditions, items), so offer views keep what the character already has. A subclass is also kept by its
 *  lower-cased text (older free-text values). */
export function characterRefIds(c: CharacterData): Set<string> {
  const ids = new Set<string>();
  const add = (x: unknown) => { if (typeof x === 'string' && x) ids.add(x); };
  const sub = (x: unknown) => { if (typeof x === 'string' && x) { ids.add(x); ids.add(x.toLowerCase()); } };
  add(c.race); add(c.className); sub(c.subclass); add(c.background);
  for (const x of [...(c.spellsKnown ?? []), ...(c.spellsPrepared ?? []), ...(c.conditions ?? []), ...(c.masteries ?? [])]) add(x);
  for (const it of c.inventory ?? []) add(it.ref);
  for (const r of c.levels ?? []) {
    sub(r.subclass); sub(r.prevSubclass); add(r.feat);
    for (const v of Object.values(r.featPicks ?? {})) add(v);
    for (const k of Object.keys(r.featAsi ?? {})) add(k);
    for (const v of Object.values(r.options ?? {})) for (const o of v ?? []) add(o);
    for (const v of Object.values(r.spells ?? {})) for (const s of v ?? []) add(s);
    for (const s of r.learned ?? []) add(s);
    add(r.swap?.from); add(r.swap?.to);
    for (const w of r.masteries ?? []) add(w);
  }
  return ids;
}

/** Whether a monster is listed for the ruleset (custom monsters always). Twins are resolved by the caller (dropTwins). */
export const monsterInRuleset = (m: Pick<MonsterDef, 'book' | 'campaignId'>, ruleset: Ruleset | undefined): boolean =>
  !ruleset || m.campaignId != null || inRuleset(m, ruleset);

/** A monster list as a ruleset table sees it: 2014 drops 2024-book monsters; 2024 resolves twins to `-2024`. */
export function monstersForRuleset<M extends Pick<MonsterDef, 'id' | 'book' | 'campaignId'>>(list: readonly M[], ruleset: Ruleset | undefined): M[] {
  if (!ruleset) return [...list];
  const shown = list.filter(m => monsterInRuleset(m, ruleset));
  return ruleset === '2024' ? dropTwins(shown, true) : shown;
}

/**
 * The view a character levels `classId` with (R3). A class outside the campaign's own view (fighter-2024 in a 2014
 * campaign, SRD fighter beside fighter-2024 in a 2024 one) is offered its own edition's content, so its choices can
 * always be completed; homebrew classes use the campaign ruleset. The view is stamped with the CAMPAIGN ruleset,
 * because planLevel/commitLevel derive internally and must agree with the sheet (R4).
 */
export function levelUpRefs(refs: RefData, campaignRuleset: Ruleset | undefined, c: CharacterData, classId: string): RefData {
  if (!campaignRuleset) return refs;
  const cls = refs.classes.find(x => x.id === classId);
  const edition = cls ? entryEdition(cls) : 'any';
  // Outside: a 2024 class under 2014 rules, or a 2014 class whose `-2024` twin the 2024 view shows instead.
  const outside = edition !== 'any' && edition !== campaignRuleset
    && (campaignRuleset === '2014' || refs.classes.some(x => x.id === classId + TWIN_SUFFIX));
  const view = outside ? edition as Ruleset : campaignRuleset;
  return { ...rulesetRefs(refs, view, characterRefIds(c)), ruleset: campaignRuleset };
}

/** Twin preference of the engine's pickers: the stamped ruleset when set, else the class's own edition. */
export const prefer2024 = (ruleset: Ruleset | undefined, cls: { book?: string | null }): boolean =>
  ruleset ? ruleset === '2024' : is2024(cls);

/** R4: under 2024 rules a background with ability options replaces the race's fixed ability increases. */
export const raceAsiIgnored = (bg: BackgroundDef | undefined, ruleset: Ruleset | undefined): boolean =>
  ruleset === '2024' && !!bg?.abilityOptions?.length;

/** Whether the background's 2024 ability increase is offered: it has ability options and the table is not on 2014
 *  rules (undefined: tools, unchanged). */
export const backgroundAsiOffered = (bg: BackgroundDef | undefined, ruleset: Ruleset | undefined): boolean =>
  !!bg?.abilityOptions?.length && ruleset !== '2014';

/**
 * Whether the builder offers a free +2/+1 or +1/+1/+1 racial increase: a race of a 2014-era book whose `asi` is empty
 * (MPMM-style "customizing your origin") when no background increase applies (2014 rules, or 2024 with a background
 * without ability options). Undefined ruleset: never (unchanged).
 */
export function flexibleRaceAsi(race: RaceDef | undefined, bg: BackgroundDef | undefined, ruleset: Ruleset | undefined): boolean {
  if (!ruleset || !race?.book || entryEdition(race) !== '2014') return false;
  if (Object.values(race.asi ?? {}).some(n => n)) return false;
  return !backgroundAsiOffered(bg, ruleset);
}
