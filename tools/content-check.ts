// Check for the content registry (shared/content.ts). Every SRD seed entry must pass the validator for its type
// and come back exactly as it went in (so the schemas describe the shapes the app reads); bad input must be
// refused with an error on the right field; and homebrew built through the validator (a class, a subclass of an
// SRD class, a spell, a feat, a race, a background, class option groups, a condition) must flow through the
// builder's first level, Level Up and sheet derivation like SRD content. Reads data/seed (top-level SRD files and the
// expanded/ tree, through server/seedFiles.ts) directly (no database). Usage: npm run content-check
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CONTENT_TYPES, blankContent, mergeHomebrew, srdContent, validateContent } from '../shared/content';
import { chosenOptions, deriveCharacter, emptyCharacter, normalizeInventory, onClassList } from '../shared/character';
import { asiFeats, commitFirstLevel, commitLevel, emptyDraft, featAllowed, missingChoices, planLevel, preparedCount, type LevelDraft } from '../shared/levelup';
import { casterLevel, multiclassSlots, slotsRecoverOnShortRest, spellSlots } from '../shared/rules';
import { SOURCES, findSource } from '../shared/sources';
import type { CharacterData, ClassDef, ContentDataMap, ContentEntry, ContentType, FeatDef, RefData } from '../shared/types';
import { loadSeed, seedHash } from '../server/seedFiles';
import { readFileSync, existsSync, readdirSync, copyFileSync } from 'node:fs';
import { backgroundIncrease, defaultBackgroundIncrease, finalScores } from '../shared/character';
import { removeTopLevel, togglePrepared } from '../shared/levelup';
import type { Ability } from '../shared/rules';
import { autoDraft, autoLevel } from './autolevel';
import { characterSpellFilter, classListFilter, classSpells } from '../shared/character';
import { bookFilterOptions, dropTwins, matchesBook } from '../shared/sources';

const SEED = join(process.cwd(), 'data', 'seed');
const { refs, monsters } = loadSeed(SEED);

let failures = 0;
let checks = 0;
function assert(ok: boolean, msg: string) {
  checks++;
  if (!ok) { failures++; console.error(`FAIL ${msg}`); }
}

/** Deep equality ignoring key order. A null in the seed may come back absent (an optional field left empty). */
function same(a: unknown, b: unknown): boolean {
  if (a === null && b === undefined) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a as object), kb = Object.keys(b as object);
    const ra = a as Record<string, unknown>, rb = b as Record<string, unknown>;
    return kb.every(k => k in ra) && ka.every(k => same(ra[k], rb[k]));
  }
  return a === b;
}

// ---- 1. Every SRD entry validates and round-trips unchanged.
for (const type of CONTENT_TYPES) {
  const entries = type === 'monster' ? monsters : srdContent(type, refs);
  assert(entries.length > 0, `${type}: has SRD entries`);
  for (const e of entries as { id: string }[]) {
    const r = validateContent(type, e, { refs });
    if (!r.ok) { assert(false, `${type} ${e.id} validates: ${JSON.stringify(r.errors)}`); continue; }
    assert(same(e, r.value), `${type} ${e.id} round-trips unchanged: ${JSON.stringify(e).slice(0, 200)} -> ${JSON.stringify(r.value).slice(0, 200)}`);
  }
}
// Nullable fields stay null (the derivation reads them with === null).
const leather = validateContent('armor', refs.equipment.armor.find(a => a.dexCap === null)!, { refs });
assert(leather.ok && leather.value.dexCap === null, 'armor dexCap null kept as null');
const barbarian = validateContent('class', refs.classes.find(c => c.id === 'barbarian')!, { refs });
assert(barbarian.ok && barbarian.value.spellAbility === null && barbarian.value.spellcasting === null, 'non-caster spellAbility and spellcasting kept as null');

// ---- 2. Bad input is refused on the right field.
function refuses(type: ContentType, data: unknown, path: string, why: string) {
  const r = validateContent(type, data, { refs, id: 'hb-test' });
  assert(!r.ok && path in r.errors, `${why}: expected an error at ${path}, got ${JSON.stringify(r.ok ? r.value : r.errors)}`);
}
const spell = (over: Record<string, unknown>) => ({ ...blankContent('spell'), name: 'Test', classes: ['wizard'], description: 'x', ...over });
refuses('spell', spell({ name: '  ' }), 'name', 'blank name');
refuses('spell', spell({ level: 12 }), 'level', 'spell level out of range');
refuses('spell', spell({ classes: ['nope'] }), 'classes', 'unknown class');
{
  // Spells reachable only through a feature/option listSpells carry no class list; [] must be kept, not dropped.
  const r = validateContent('spell', spell({ classes: [] }), { refs, id: 'hb-test' });
  assert(r.ok && Array.isArray(r.value.classes) && r.value.classes.length === 0, `spell with no class list validates as []: ${JSON.stringify(r.ok ? r.value.classes : r.errors)}`);
}
refuses('spell', spell({ school: 'Pyromancy' }), 'school', 'unknown school');
refuses('spell', spell({ aoe: { shape: 'cone', size: 'big' } }), 'aoe.size', 'non-numeric area size');
refuses('spell', spell({ concentration: 'yes' }), 'concentration', 'boolean as text');
refuses('feat', { name: 'F', description: 'd', prereq: { ability: 'luck', min: 13 } }, 'prereq.ability', 'unknown ability');
refuses('subclass', { name: 'S', classId: 'nope', features: [] }, 'classId', 'subclass of an unknown class');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ level: 3, name: '' }] }, 'features.0.name', 'feature without a name');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ level: 21, name: 'X' }] }, 'features.0.level', 'feature level above 20');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ level: 3, name: 'X', uses: { max: 1 } }] }, 'features.0.uses.recharge', 'uses without a recharge');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ level: 3, name: 'X', uses: { max: 1, recharge: 'long', kind: 'dc' } }] }, 'features.0.uses.dc.base', 'DC uses without a DC');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ level: 3, name: 'X', uses: { max: [1, 2], recharge: 'long' } }] }, 'features.0.uses.max', 'uses table not 20 long');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ id: 'a', level: 3, name: 'X' }, { id: 'a', level: 5, name: 'Y' }] }, 'features.1.name', 'duplicate feature ids');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ level: 3, name: 'X', choice: { group: 'nope', count: 1 } }] }, 'features.0.choice.group', 'unknown option group');
refuses('class', { ...blankContent('class'), name: 'C', primary: ['int'], caster: 'full', spellAbility: null }, 'spellAbility', 'caster without an ability');
refuses('class', { ...blankContent('class'), name: 'C', primary: ['int'], caster: 'full', spellAbility: 'int', spellcasting: { style: 'known' } }, 'spellcasting.known', 'known caster without a table');
refuses('class', { ...blankContent('class'), name: 'C', primary: ['int'], spellcasting: { style: 'prepared', cantrips: [1, 2] } }, 'spellcasting.cantrips', 'cantrip table not 20 long');
refuses('monster', { ...blankContent('monster'), name: 'M', portrait: 'javascript:alert(1)' }, 'portrait', 'portrait not an uploaded file');
refuses('monster', { ...blankContent('monster'), name: 'M', hp: 0 }, 'hp', 'monster with 0 HP');
refuses('race', { ...blankContent('race'), name: 'R', asi: { str: 9 } }, 'asi.str', 'racial increase too large');
refuses('subclass', { name: 'S', classId: 'fighter', features: [{ level: 3, name: 'X', choice: { group: 'fighting-style', count: 1, options: ['defense', 'nope'] } }] }, 'features.0.choice.options', 'choice option not in its group');
refuses('class', { ...blankContent('class'), name: 'C', primary: ['str'], progression: [{ level: 1, name: 'X', choice: { group: 'metamagic', count: 1, options: ['archery'] } }] }, 'progression.0.choice.options', 'choice option from another group');
refuses('option', { name: 'G', options: [] }, 'options', 'option group without options');
refuses('option', { name: 'G', options: [{ name: '' }] }, 'options.0.name', 'option without a name');
refuses('option', { name: 'G', options: [{ name: 'X', skills: ['flying'] }] }, 'options.0.skills', 'option with an unknown skill');
refuses('option', { name: 'G', options: [{ name: 'X', prereq: { level: 30 } }] }, 'options.0.prereq.level', 'option prerequisite level above 20');
refuses('option', { name: 'G', group: 'nope', options: [{ name: 'X' }] }, 'group', 'options added to an unknown group');
refuses('option', { name: 'G', group: 'fighting-style', options: [{ id: 'defense', name: 'Defense' }] }, 'options.0.name', 'option id already in the group');
refuses('condition', { name: 'Dazed', short: 'DAZE', description: 'x' }, 'short', 'condition label too long');
refuses('condition', { name: 'Dazed', short: 'DAZ', description: '' }, 'description', 'condition without a description');
// The badge is the only sign of a condition on a token, so a short label already used is refused (any case).
refuses('condition', { name: 'Blighted', short: 'bli', description: 'x' }, 'short', 'condition short label used by Blinded');
// Unknown keys are dropped, numbers typed as text are read as numbers.
const loose = validateContent('gear', { name: ' Rope ', cost: '1 gp', weight: '10', evil: '<script>' }, { refs, id: 'hb-rope' });
assert(loose.ok && same(loose.value, { id: 'hb-rope', name: 'Rope', cost: '1 gp', weight: 10 }), `cleaned gear: ${JSON.stringify(loose.ok && loose.value)}`);

// ---- 3. Homebrew flows through the builder, Level Up and the sheet.
function entry<T extends ContentType>(type: T, id: string, data: unknown, base: RefData): ContentEntry<T> {
  const r = validateContent(type, data, { refs: base, id });
  if (!r.ok) { assert(false, `homebrew ${type} validates: ${JSON.stringify(r.errors)}`); throw new Error('stop'); }
  return { id, type, name: (r.value as { name: string }).name, source: 'homebrew', data: r.value as ContentDataMap[T], campaignId: 1, createdAt: 0, updatedAt: 0 };
}
const levels = <T>(f: (l: number) => T) => Array.from({ length: 20 }, (_, i) => f(i + 1));
const hbClass = entry('class', 'hb-runecaller', {
  name: 'Runecaller', hitDie: '10', primary: ['int'], saves: ['int', 'con'], caster: 'full', spellAbility: 'int',
  armor: ['light'], weapons: ['simple'], skillChoices: '2', skills: ['arcana', 'history', 'insight'],
  startingEquipment: ['Quarterstaff'], features: ['Runes'], subclassLevel: '2', subclassLabel: 'Rune Circle', asiLevels: ['4', '8'],
  spellcasting: { style: 'known', cantrips: levels(() => 2), known: levels(l => l + 1), swap: true },
  progression: [
    { level: 1, name: 'Rune Sight', description: 'See runes.', uses: { max: { ability: 'int', min: 1 }, recharge: 'long' } },
    { level: 2, name: 'Rune Circle', description: 'Choose a circle.', subclass: true },
    { level: 4, name: 'Ability Score Improvement', description: '', asi: true },
  ],
}, refs);
assert(hbClass.data.progression!.map(f => f.id).join() === 'hb-runecaller-rune-sight-1,hb-runecaller-rune-circle-2,hb-runecaller-ability-score-improvement-4', `feature ids filled: ${hbClass.data.progression!.map(f => f.id)}`);
const withClass = mergeHomebrew(refs, [hbClass]);
const hbSub = entry('subclass', 'hb-circle', { name: 'Circle of Glyphs', classId: 'hb-runecaller', description: 'Glyphs.', features: [
  { level: 2, name: 'Glyph Ward', description: 'Ward.', uses: { max: levels(l => (l < 10 ? 2 : null)), recharge: 'short', kind: 'pool', unit: 'wards' } },
  { level: 3, name: 'Glyph Lore', description: 'More spells.', grants: [{ label: 'Glyph cantrip', count: 1, cantrip: true, anyClass: true }] },
] }, withClass);
const hbFighterSub = entry('subclass', 'hb-brute', { name: 'Brute', classId: 'fighter', description: 'Hits hard.', features: [
  { level: 3, name: 'Brutal Strike', description: 'Hit harder.', uses: { max: 2, recharge: 'short' } },
] }, refs);
const hbSpell = entry('spell', 'hb-rune-bolt', { ...blankContent('spell'), name: 'Rune Bolt', level: '1', classes: ['hb-runecaller', 'wizard'], description: 'A bolt.', damage: '2d8', damageType: 'force', attack: true }, withClass);
const hbCantrip = entry('spell', 'hb-rune-spark', { ...blankContent('spell'), name: 'Rune Spark', level: 0, classes: ['hb-runecaller'], description: 'A spark.' }, withClass);
const hbFeat = entry('feat', 'hb-rune-adept', { name: 'Rune Adept', description: 'Runes.', prereq: { ability: 'int', min: '13' } }, refs);
const hbRace = entry('race', 'hb-runeborn', { ...blankContent('race'), name: 'Runeborn', asi: { int: '2', con: 1 }, darkvision: 60,
  traits: ['Runic Skin'], features: [{ level: 1, name: 'Runic Skin', description: 'Tough.', uses: { max: 1, recharge: 'long' } }] }, refs);
assert(hbRace.data.features![0].id === 'hb-runeborn-runic-skin', `race trait id: ${hbRace.data.features![0].id}`);
// The subclass level follows the feature where the subclass is chosen when it is left blank.
const lateSub = validateContent('class', { ...blankContent('class'), name: 'Late', primary: ['str'], progression: [{ level: 3, name: 'Path', subclass: true }] }, { refs, id: 'hb-late' });
assert(lateSub.ok && lateSub.value.subclassLevel === 3, `subclass level filled from the subclass feature: ${JSON.stringify(lateSub.ok && lateSub.value.subclassLevel)}`);
const hbBackground = entry('background', 'hb-scribe', { name: 'Scribe', skills: ['history'], tools: ["Calligrapher's supplies"], languages: 1, feature: 'Ink Trade' }, refs);
const all = mergeHomebrew(refs, [hbClass, hbSub, hbFighterSub, hbSpell, hbCantrip, hbFeat, hbRace, hbBackground]);

// Seed subclass copies on SRD classes (T21, data/seed/expanded/subclasses/{class}.json) may join champion, so compare by source.
assert(!refs.classes.find(c => c.id === 'fighter')!.subclasses!.some(s => s.source === 'homebrew') && refs.spells.every(s => s.source === undefined), 'merging leaves the SRD refs unchanged');
assert(all.classes.find(c => c.id === 'fighter')!.subclasses!.map(s => s.id).join() === [...refs.classes.find(c => c.id === 'fighter')!.subclasses!.map(s => s.id), 'hb-brute'].join(), 'homebrew subclass joins its SRD class');
assert(all.classes.find(c => c.id === 'hb-runecaller')?.source === 'homebrew' && all.spells.find(s => s.id === 'hb-rune-bolt')?.source === 'homebrew', 'homebrew marked as homebrew');
assert(mergeHomebrew(refs, [hbSub]).classes.every(c => !c.subclasses?.some(s => s.id === 'hb-circle')), 'a subclass whose class is missing is left out');

// Level 1 of the homebrew class with the homebrew race and background, the builder's way.
let c: CharacterData = { ...emptyCharacter(), name: 'Rune', className: 'hb-runecaller', race: 'hb-runeborn', background: 'hb-scribe',
  baseScores: { str: 8, dex: 14, con: 13, int: 15, wis: 12, cha: 10 }, skillProfs: ['arcana', 'insight', 'history'],
  spellsKnown: ['hb-rune-spark', 'hb-rune-bolt'] };
const plan1 = planLevel(c, all, 1, emptyDraft());
assert(plan1.features.map(f => f.def.name).includes('Rune Sight'), 'level 1 plan lists the homebrew class feature');
c = commitFirstLevel(c, all, { ...emptyDraft(), hp: 10 });
let d = deriveCharacter(c, all);
assert(d.maxHp === 10 + 2, `homebrew d10 + CON (+1 racial) at level 1: ${d.maxHp}`);
assert(d.scores.int === 17 && d.scores.con === 14, `homebrew racial increases: ${JSON.stringify(d.scores)}`);
assert(d.spellcasting?.ability === 'int' && d.spellcasting.slots[0] === 2, 'homebrew full caster: INT, two 1st-level slots');
assert(d.features.some(f => f.name === 'Rune Sight' && f.uses?.max === 3), `homebrew feature uses (INT mod): ${JSON.stringify(d.features.find(f => f.name === 'Rune Sight')?.uses)}`);
assert(d.features.some(f => f.kind === 'race' && f.name === 'Runic Skin' && f.uses?.max === 1), 'homebrew racial trait with uses');
assert(d.features.some(f => f.kind === 'background' && f.name === 'Ink Trade'), 'homebrew background feature');

// Level 2: the homebrew subclass is offered and its features appear; the homebrew spell is in the spell pool.
const plan2 = planLevel(c, all, 2, emptyDraft());
assert(plan2.needsSubclass && plan2.cls.subclasses!.some(s => s.id === 'hb-circle'), 'level 2 asks for the homebrew subclass');
const draft2: LevelDraft = { ...emptyDraft(), hp: 6, subclass: 'hb-circle' };
const full2 = planLevel(c, all, 2, draft2);
const known = full2.spellPicks.find(p => p.key === 'known');
assert(!!known, 'level 2 known-spell pick');
draft2.spells = Object.fromEntries(full2.spellPicks.map(p => [p.key, p.pool.slice(0, p.required).map(s => s.id)]));
assert(missingChoices(c, all, planLevel(c, all, 2, draft2), draft2).length === 0, `level 2 choices complete: ${missingChoices(c, all, planLevel(c, all, 2, draft2), draft2)}`);
c = commitLevel(c, all, draft2);
d = deriveCharacter(c, all);
assert(c.subclass === 'hb-circle', 'homebrew subclass chosen');
const ward = d.features.find(f => f.name === 'Glyph Ward');
assert(ward?.source === 'Circle of Glyphs' && ward.uses?.kind === 'pool' && ward.uses.max === 2 && ward.uses.unit === 'wards', `homebrew subclass feature with a pool: ${JSON.stringify(ward)}`);

// Level 3: the subclass's spell grant offers cantrips from any class, the homebrew one included.
const draft3: LevelDraft = { ...emptyDraft(), hp: 6 };
const plan3 = planLevel(c, all, 3, draft3);
const grant = plan3.spellPicks.find(p => p.label === 'Glyph cantrip');
assert(!!grant && grant.pool.every(s => s.level === 0) && grant.pool.some(s => s.id === 'acid-splash'), 'homebrew spell grant pool');
// Level 4: the homebrew feat is offered at the ASI.
c = commitLevel(c, all, { ...draft3, spells: Object.fromEntries(plan3.spellPicks.map(p => [p.key, p.pool.slice(0, p.required).map(s => s.id)])) });
const plan4 = planLevel(c, all, 4, emptyDraft());
assert(plan4.asi && plan4.feats.some(f => f.id === 'hb-rune-adept'), 'homebrew feat offered at the ASI');
c = commitLevel(c, all, { ...emptyDraft(), hp: 6, asiMode: 'feat', feat: 'hb-rune-adept',
  spells: Object.fromEntries(plan4.spellPicks.map(p => [p.key, p.pool.slice(0, p.required).map(s => s.id)])) });
d = deriveCharacter(c, all);
assert(d.features.some(f => f.kind === 'feat' && f.name === 'Rune Adept'), 'homebrew feat on the sheet');

// A fighter with the homebrew subclass of an SRD class.
let f: CharacterData = { ...emptyCharacter(), className: 'fighter', skillProfs: ['athletics', 'perception'] };
f = commitFirstLevel(f, all, { ...emptyDraft(), hp: 10, options: { 'fighter-fighting-style-1': ['defense'] } });
f = commitLevel(f, all, { ...emptyDraft(), hp: 6 });
const fPlan = planLevel(f, all, 3, { ...emptyDraft(), hp: 6, subclass: 'hb-brute' });
assert(fPlan.subclass?.id === 'hb-brute' && fPlan.features.some(x => x.def.name === 'Brutal Strike'), 'fighter 3 offers the homebrew archetype');
f = commitLevel(f, all, { ...emptyDraft(), hp: 6, subclass: 'hb-brute' });
assert(deriveCharacter(f, all).features.some(x => x.name === 'Brutal Strike' && x.uses?.max === 2 && x.uses.recharge === 'short'), 'homebrew archetype feature on the fighter sheet');

// ---- 4. Homebrew class options and conditions.
// A new option group, offered by a homebrew class's choice feature; and options added to an SRD group.
const hbGroup = entry('option', 'hb-stances', { name: 'Stance', options: [
  { name: 'Iron Stance', description: '+1 AC.' },
  { name: 'Storm Stance', description: 'Lightning.', damageType: 'lightning', skills: ['athletics'] },
  { name: 'Sage Stance', description: 'Spells.', prereq: { level: 2 }, grants: [{ label: 'Sage cantrip', count: 1, cantrip: true, anyClass: true }] },
] }, refs);
assert(hbGroup.data.options.map(o => o.id).join() === 'hb-stances-iron-stance,hb-stances-storm-stance,hb-stances-sage-stance', `option ids filled: ${hbGroup.data.options.map(o => o.id)}`);
const hbStyles = entry('option', 'hb-styles', { name: 'More styles', group: 'fighting-style', options: [{ name: 'Brawler', description: 'Fists.' }] }, refs);
const hbDazed = entry('condition', 'hb-dazed', { name: 'Dazed', short: 'daz', description: 'No reactions.' }, refs);
const withOptions = mergeHomebrew(refs, [hbGroup, hbStyles, hbDazed]);
assert(withOptions.options.find(g => g.id === 'hb-stances')?.source === 'homebrew', 'homebrew option group merged as its own group');
const styles = withOptions.options.find(g => g.id === 'fighting-style')!;
assert(styles.options.some(o => o.id === 'hb-styles-brawler' && o.source === 'homebrew') && !withOptions.options.some(g => g.id === 'hb-styles'), 'homebrew options join their SRD group');
assert(!(srdContent('option', withOptions) as { id: string; options: { id: string }[] }[]).find(g => g.id === 'fighting-style')!.options.some(o => o.id === 'hb-styles-brawler'), 'SRD view of a group leaves homebrew options out');
assert(srdContent('option', withOptions).length === refs.options.length, 'SRD view leaves homebrew groups out');
assert(withOptions.conditions.some(x => x.id === 'hb-dazed' && x.short === 'daz' && x.source === 'homebrew') && srdContent('condition', withOptions).length === refs.conditions.length, 'homebrew condition merged');
assert(refs.options.find(g => g.id === 'fighting-style')!.options.every(o => o.source === undefined), 'merging leaves the SRD option groups unchanged');
assert(validateContent('condition', hbDazed.data, { refs: withOptions, id: 'hb-dazed' }).ok, 'a condition re-validates with its own short label');
const dazzled = validateContent('condition', { name: 'Dazzled', short: 'DAZ', description: 'x' }, { refs: withOptions, id: 'hb-dazzled' });
assert(!dazzled.ok && /Dazed/.test(dazzled.errors.short ?? ''), `short label used by a homebrew condition refused: ${JSON.stringify(!dazzled.ok && dazzled.errors)}`);
// Re-saving the entry that added options to a group does not trip over its own ids.
assert(validateContent('option', hbStyles.data, { refs: withOptions, id: 'hb-styles' }).ok, 'options added to a group re-validate');
assert(!validateContent('option', { name: 'G', group: 'hb-stances', options: [{ name: 'X' }] }, { refs: withOptions, id: 'hb-stances' }).ok, 'a group cannot add to itself');

const hbBlade = entry('class', 'hb-stanceblade', {
  ...blankContent('class'), name: 'Stanceblade', hitDie: 10, primary: ['str'], saves: ['str', 'con'], skillChoices: 0,
  progression: [
    { level: 1, name: 'Stance', description: 'Take a stance.', choice: { group: 'hb-stances', count: 1 } },
    { level: 2, name: 'Second Stance', description: 'Another.', choice: { group: 'hb-stances', count: 1, options: ['hb-stances-storm-stance', 'hb-stances-sage-stance'] } },
    { level: 2, name: 'Fighting Style', description: 'A style.', choice: { group: 'fighting-style', count: 1, options: ['hb-styles-brawler', 'defense'] } },
  ],
}, withOptions);
const allOptions = mergeHomebrew(refs, [hbGroup, hbStyles, hbDazed, hbBlade]);
let sb: CharacterData = { ...emptyCharacter(), className: 'hb-stanceblade', baseScores: { str: 15, dex: 12, con: 14, int: 8, wis: 10, cha: 10 } };
const sbPlan1 = planLevel(sb, allOptions, 1, emptyDraft());
const stancePick = sbPlan1.optionPicks.find(p => p.group.id === 'hb-stances');
assert(!!stancePick && stancePick.required === 1 && stancePick.available.map(o => o.id).join() === 'hb-stances-iron-stance,hb-stances-storm-stance', `level 1 offers the homebrew group (prereq level 2 held back): ${stancePick?.available.map(o => o.id)}`);
const sbDraft1: LevelDraft = { ...emptyDraft(), hp: 10, options: { [stancePick!.feature.id]: ['hb-stances-storm-stance'] } };
assert(missingChoices(sb, allOptions, planLevel(sb, allOptions, 1, sbDraft1), sbDraft1).length === 0, 'homebrew option chosen at level 1');
sb = commitFirstLevel(sb, allOptions, sbDraft1);
assert(sb.skillProfs.includes('athletics'), `homebrew option grants its skill: ${sb.skillProfs}`);
const sbPlan2 = planLevel(sb, allOptions, 2, emptyDraft());
const second = sbPlan2.optionPicks.find(p => p.group.id === 'hb-stances');
assert(second?.available.map(o => o.id).join() === 'hb-stances-sage-stance', `level 2 offers only the listed, untaken options: ${second?.available.map(o => o.id)}`);
const style = sbPlan2.optionPicks.find(p => p.group.id === 'fighting-style');
assert(style?.available.map(o => o.id).join() === 'defense,hb-styles-brawler', `homebrew fighting style offered: ${style?.available.map(o => o.id)}`);
const sbDraft2: LevelDraft = { ...emptyDraft(), hp: 6, options: { [second!.feature.id]: ['hb-stances-sage-stance'], [style!.feature.id]: ['hb-styles-brawler'] } };
const sbFull2 = planLevel(sb, allOptions, 2, sbDraft2);
const sage = sbFull2.spellPicks.find(p => p.label === 'Sage cantrip');
assert(!!sage && sage.pool.every(x => x.level === 0), 'homebrew option grants its spell pick');
sbDraft2.spells = Object.fromEntries(sbFull2.spellPicks.map(p => [p.key, p.pool.slice(0, p.required).map(x => x.id)]));
assert(missingChoices(sb, allOptions, planLevel(sb, allOptions, 2, sbDraft2), sbDraft2).length === 0, `level 2 option choices complete: ${missingChoices(sb, allOptions, planLevel(sb, allOptions, 2, sbDraft2), sbDraft2)}`);
sb = commitLevel(sb, allOptions, sbDraft2);
const sbSheet = deriveCharacter(sb, allOptions);
const sheetText = JSON.stringify(sbSheet.features);
assert(sheetText.includes('Storm Stance') && sheetText.includes('Sage Stance') && sheetText.includes('Brawler'), 'chosen homebrew options on the sheet');


// ---- 5. Sourcebooks: the catalog has every book of the index, and a `book` must name one.
// 36 books of the index plus the Evolutionist v3.2 homebrew (evo32), filed as an expansion.
assert(SOURCES.length === 40 && new Set(SOURCES.map(b => b.id)).size === 40, `40 sourcebooks with unique ids: ${SOURCES.length}`);
assert(['core', 'expansion', 'setting', 'adventure'].map(k => SOURCES.filter(b => b.kind === k).length).join() === '8,11,13,8', 'sourcebooks: 8 core, 11 expansions, 13 settings, 8 adventures');
assert(findSource('evo32')?.edition === '2014' && findSource('evo32')?.srd === false, 'evo32 is a 2014, non-SRD book');
assert(findSource("PHB '24")?.id === 'phb24' && findSource('tcoe')?.abbr === 'TCoE' && findSource('MM 25')?.id === 'mm25', 'sourcebook lookup by id or citation');
assert(validateContent('spell', spell({ book: 'xgte' }), { refs, id: 'hb-x' }).ok, 'spell with a known book validates');
refuses('spell', spell({ book: 'nope' }), 'book', 'unknown sourcebook');
refuses('monster', { ...blankContent('monster'), name: 'M', book: 'nope' }, 'book', 'monster with an unknown sourcebook');
const bookedMonster = validateContent('monster', { ...blankContent('monster'), name: 'M', book: 'mm25' }, { refs, id: 'custom-x' });
assert(bookedMonster.ok && bookedMonster.value.book === 'mm25', 'monster keeps its book');

// ---- 6. Artificer caster: half caster rounding up (two 1st-level slots at level 1); half casters unchanged.
assert(spellSlots('artificer', 1)[0] === 2 && spellSlots('half', 1)[0] === 0, `artificer 2 slots at 1, half caster 0: ${spellSlots('artificer', 1)} / ${spellSlots('half', 1)}`);
assert(spellSlots('artificer', 5).slice(0, 2).join() === '4,2' && spellSlots('artificer', 9).slice(0, 3).join() === '4,3,2' && spellSlots('artificer', 20).slice(0, 5).join() === '4,3,3,3,2', 'artificer slot table');
assert(spellSlots('half', 5).slice(0, 2).join() === '4,2' && spellSlots('half', 20).slice(0, 5).join() === '4,3,3,3,2', 'half caster table unchanged');
assert(multiclassSlots([{ caster: 'artificer', level: 1 }, { caster: 'half', level: 1 }])[0] === 2 && multiclassSlots([{ caster: 'half', level: 3 }, { caster: 'artificer', level: 3 }]).slice(0, 2).join() === '4,2',
  'multiclass caster level: artificer rounds up, half rounds down');
const hbTinker = entry('class', 'hb-tinker', {
  ...blankContent('class'), name: 'Tinker', hitDie: 8, primary: ['int'], saves: ['con', 'int'], caster: 'artificer', spellAbility: 'int', skillChoices: 0,
  spellcasting: { style: 'prepared', cantrips: levels(l => (l < 10 ? 2 : 3)) },
}, refs);
let tk: CharacterData = { ...emptyCharacter(), className: 'hb-tinker', baseScores: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 } };
const withTinker = mergeHomebrew(refs, [hbTinker]);
tk = commitFirstLevel(tk, withTinker, { ...emptyDraft(), hp: 8 });
const tkSheet = deriveCharacter(tk, withTinker);
assert(tkSheet.spellcasting?.slots[0] === 2 && tkSheet.spellcasting.slots[1] === 0, `artificer-caster class at level 1 has exactly 2 1st-level slots: ${tkSheet.spellcasting?.slots}`);
assert(planLevel(tk, withTinker, 1, emptyDraft()).maxSpellLevel === 1, 'artificer caster can learn 1st-level spells at level 1');
assert(preparedCount(tk, withTinker, 1) === 3, `artificer prepares INT mod + half level rounded down (min 1): ${preparedCount(tk, withTinker, 1)}`);
let pal: CharacterData = { ...emptyCharacter(), className: 'paladin', skillProfs: ['athletics', 'religion'] };
pal = commitFirstLevel(pal, refs, { ...emptyDraft(), hp: 10 });
assert((deriveCharacter(pal, refs).spellcasting?.slots[0] ?? 0) === 0, 'SRD half caster (paladin) still has no slots at level 1');

// ---- 6b. Surge caster (Evolutionist Visceral Surge) and listSpells (spells a feature or chosen option adds to the class list).
const surgeTable = (l: number) => { const out = Array(9).fill(0); if (l > 1) out[Math.ceil(l / 4) - 1] = l < 5 ? 1 : l < 13 ? 2 : 3; return out.join(); };
for (let l = 1; l <= 20; l++) {
  assert(spellSlots('surge', l).join() === surgeTable(l), `surge slots at level ${l}: ${spellSlots('surge', l)}`);
  assert(casterLevel('surge', l) === 0, `surge adds no multiclass caster level at ${l}`);
}
assert(spellSlots('surge', 1).every(n => n === 0) && spellSlots('surge', 4)[0] === 1 && spellSlots('surge', 5)[1] === 2 && spellSlots('surge', 13)[3] === 3 && spellSlots('surge', 20)[4] === 3, 'surge table spot checks');
assert(multiclassSlots([{ caster: 'surge', level: 20 }]).every(n => n === 0) && multiclassSlots([{ caster: 'surge', level: 8 }, { caster: 'full', level: 3 }]).join() === multiclassSlots([{ caster: 'full', level: 3 }]).join(),
  'multiclassSlots ignores surge levels');
assert(slotsRecoverOnShortRest('surge') && slotsRecoverOnShortRest('pact') && !slotsRecoverOnShortRest('full') && !slotsRecoverOnShortRest('artificer'), 'pact and surge slots return on a short rest, others do not');
assert(validateContent('class', { ...blankContent('class'), name: 'S', caster: 'nope' }, { refs, id: 'hb-s' }).ok === false, 'unknown caster kind refused');
const hbMutations = entry('option', 'hb-mutations', { name: 'Mutation', options: [
  { name: 'Acid Gland', description: 'Acid.', listSpells: ['acid-splash', 'magic-missile'] },
  { name: 'Thick Hide', description: 'Hide.' },
] }, refs);
assert(hbMutations.data.options[0].listSpells?.join() === 'acid-splash,magic-missile', `option listSpells kept: ${JSON.stringify(hbMutations.data.options[0])}`);
refuses('option', { name: 'G', options: [{ name: 'X', listSpells: ['no-such-spell'] }] }, 'options.0.listSpells', 'option listSpells naming an unknown spell');
const withMutations = mergeHomebrew(refs, [hbMutations]);
const hbSurger = entry('class', 'hb-surger', {
  ...blankContent('class'), name: 'Surger', hitDie: 10, primary: ['con'], saves: ['con', 'str'], caster: 'surge', spellAbility: 'con', skillChoices: 0,
  spellcasting: { style: 'known', cantrips: levels(l => (l < 2 ? 0 : 1)), known: levels(l => (l < 2 ? 0 : l)) },
  progression: [
    { level: 1, name: 'Mutation', description: 'Pick one.', choice: { group: 'hb-mutations', count: 1 }, grants: [{ label: 'Mutation cantrip', count: 1, cantrip: true }] },
    { level: 2, name: 'Surge Lore', description: 'More spells.', listSpells: ['fire-bolt', 'shield'] },
  ],
}, withMutations);
assert(hbSurger.data.caster === 'surge' && hbSurger.data.progression?.[1].listSpells?.join() === 'fire-bolt,shield', `surge class and feature listSpells validate: ${hbSurger.data.caster}`);
const withSurger = mergeHomebrew(refs, [hbMutations, hbSurger]);
const surger = (): CharacterData => ({ ...emptyCharacter(), className: 'hb-surger', baseScores: { str: 14, dex: 12, con: 16, int: 8, wis: 10, cha: 10 } });
const poolIds = (plan: ReturnType<typeof planLevel>) => new Set(plan.spellPicks.flatMap(p => p.pool.map(s => s.id)));
assert(planLevel(surger(), withSurger, 1, emptyDraft()).maxSpellLevel === 0, 'surge caster learns no leveled spells at level 1');
for (const l of [2, 5, 9, 13, 17]) assert(planLevel(surger(), withSurger, l, emptyDraft()).maxSpellLevel === Math.ceil(l / 4), `surge maxSpellLevel at ${l} is ${Math.ceil(l / 4)}: ${planLevel(surger(), withSurger, l, emptyDraft()).maxSpellLevel}`);
const svPlan1 = planLevel(surger(), withSurger, 1, emptyDraft());
const mutationPick = svPlan1.optionPicks.find(p => p.group.id === 'hb-mutations')!;
const [gland, hide] = ['hb-mutations-acid-gland', 'hb-mutations-thick-hide'];
assert(!poolIds(svPlan1).has('acid-splash') && !poolIds(svPlan1).has('fire-bolt'), `no option chosen: option and level-2 listSpells stay out of the level-1 pool: ${[...poolIds(svPlan1)]}`);
const hideDraft: LevelDraft = { ...emptyDraft(), hp: 10, options: { [mutationPick.feature.id]: [hide] } };
const glandDraft: LevelDraft = { ...emptyDraft(), hp: 10, options: { [mutationPick.feature.id]: [gland] } };
const svHide1 = poolIds(planLevel(surger(), withSurger, 1, hideDraft));
const svGland1 = planLevel(surger(), withSurger, 1, glandDraft);
assert(!svHide1.has('acid-splash') && !svHide1.has('fire-bolt'), `another option keeps acid-splash out of the pool: ${[...svHide1]}`);
assert(poolIds(svGland1).has('acid-splash') && !poolIds(svGland1).has('fire-bolt') && !poolIds(svGland1).has('ray-of-frost'), `the chosen option's listSpells enter the level-1 pool, a level-2 feature's do not: ${[...poolIds(svGland1)]}`);
glandDraft.spells = Object.fromEntries(svGland1.spellPicks.map(p => [p.key, p.pool.slice(0, p.required).map(s => s.id)]));
const svG = commitFirstLevel(surger(), withSurger, glandDraft);
const svH = commitFirstLevel(surger(), withSurger, hideDraft);
const svGland2 = poolIds(planLevel(svG, withSurger, 2, emptyDraft()));
const svHide2 = poolIds(planLevel(svH, withSurger, 2, emptyDraft()));
assert(svGland2.has('fire-bolt') && svGland2.has('shield') && svGland2.has('magic-missile'), `level 2: feature listSpells and the earlier option's listSpells are in the pool: ${[...svGland2]}`);
assert(svHide2.has('fire-bolt') && svHide2.has('shield') && !svHide2.has('magic-missile') && !svHide2.has('acid-splash'), `level 2 without the option: its listSpells stay out: ${[...svHide2]}`);
assert(![...svGland2, ...svHide2].some(id => ['ray-of-frost', 'burning-hands'].includes(id)), 'a spell outside every listSpells never enters the pool');
const svFilter = characterSpellFilter({ ...svG, level: 2 }, withSurger, withSurger.classes.find(c => c.id === 'hb-surger')!);
assert(svFilter({ id: 'shield', classes: ['wizard'] }) && svFilter({ id: 'magic-missile', classes: ['wizard'] }) && !svFilter({ id: 'burning-hands', classes: ['wizard'] }), 'sheet and builder spell filter honours listSpells');

// ---- 7. Feats: category and level prerequisites decide what an ASI offers.
const featOf = (id: string, data: Record<string, unknown>) => entry('feat', id, { name: id, description: 'x', ...data }, refs);
const boon = featOf('hb-boon', { category: 'epic-boon', prereq: { level: 19 } });
const origin = featOf('hb-origin', { category: 'origin' });
const styleFeat = featOf('hb-style', { category: 'fighting-style', prereqText: 'Fighting Style feature' });
const levelOnly = featOf('hb-level', { category: 'general', prereq: { level: 4 } });
assert(levelOnly.data.prereq?.level === 4 && levelOnly.data.prereq.ability === undefined, 'feat with only a level prerequisite validates without ability');
refuses('feat', { name: 'F', description: 'd', prereq: { ability: 'str' } }, 'prereq.min', 'ability prerequisite without a minimum');
refuses('feat', { name: 'F', description: 'd', prereq: { min: 13 } }, 'prereq.ability', 'minimum score without an ability');
refuses('feat', { name: 'F', description: 'd', category: 'mythic' }, 'category', 'unknown feat category');
const featRefs = mergeHomebrew(refs, [boon, origin, styleFeat, levelOnly]);
const fighter = featRefs.classes.find(x => x.id === 'fighter')!, wizard = featRefs.classes.find(x => x.id === 'wizard')!;
const offered = (cls: ClassDef, level: number) => asiFeats(featRefs, cls, undefined, level).map(x => x.id);
assert(!offered(fighter, 4).includes('hb-boon') && offered(fighter, 19).includes('hb-boon'), 'epic boon absent from the ASI picker at 4, present at 19');
assert(!offered(fighter, 4).includes('hb-origin') && !offered(fighter, 19).includes('hb-origin') && !offered(wizard, 19).includes('hb-origin'), 'origin feat never offered at an ASI');
assert(offered(fighter, 4).includes('hb-style') && !offered(wizard, 4).includes('hb-style'), 'fighting-style feat offered only to a class with Fighting Style');
assert(offered(wizard, 4).includes('hb-level') && offered(wizard, 4).includes('grappler'), 'general and uncategorized feats offered');
// Through planLevel and the commit check: an epic boon cannot be taken at level 4 even if sent.
let fw: CharacterData = { ...emptyCharacter(), className: 'wizard', level: 3, skillProfs: ['arcana', 'history'] };
const fwPlan = planLevel(fw, featRefs, 4, emptyDraft());
assert(fwPlan.asi && !fwPlan.feats.some(x => x.id === 'hb-boon' || x.id === 'hb-origin' || x.id === 'hb-style'), `wizard level 4 plan feats: ${fwPlan.feats.map(x => x.id)}`);
assert(missingChoices(fw, featRefs, fwPlan, { ...emptyDraft(), hp: 4, asiMode: 'feat', feat: 'hb-boon' }).includes('Feat'), 'epic boon refused at level 4 by missingChoices');
fw = { ...fw, level: 18 };
const fw19 = planLevel(fw, featRefs, 19, emptyDraft());
assert(fw19.feats.some(x => x.id === 'hb-boon') && featAllowed(boon.data, fw, featRefs, 19), 'epic boon offered and allowed at 19');
assert(!featAllowed(levelOnly.data, { ...fw, level: 2 }, featRefs, 3) && featAllowed(levelOnly.data, { ...fw, level: 3 }, featRefs, 4), 'level prerequisite checked against the level taken');

// ---- 8. Backgrounds with 2024 ability options and origin feats.
const alert: FeatDef = { id: 'alert', name: 'Alert', description: 'x', category: 'origin', book: 'phb24' };
const tough: FeatDef = { id: 'tough', name: 'Tough', description: 'x', category: 'origin', book: 'phb24' };
const originRefs: RefData = { ...refs, feats: [...refs.feats, alert, tough] };
const bg = (over: Record<string, unknown>) => ({ name: 'Sage 24', skills: ['arcana', 'history'], tools: ["Calligrapher's supplies"], languages: 0, feature: 'Origin', book: 'phb24', ...over });
for (const originFeat of [['alert'], ['alert', 'tough']]) {
  const data = bg({ abilityOptions: ['con', 'int', 'wis'], originFeat });
  const r = validateContent('background', data, { refs: originRefs, id: 'sage-2024' });
  assert(r.ok && same({ id: 'sage-2024', ...data }, r.value), `background with abilityOptions + originFeat ${originFeat} round-trips: ${JSON.stringify(r.ok ? r.value : r.errors)}`);
}
const refusesBg = (data: unknown, path: string, why: string) => {
  const r = validateContent('background', data, { refs: originRefs, id: 'hb-bg' });
  assert(!r.ok && path in r.errors, `${why}: expected an error at ${path}, got ${JSON.stringify(r.ok ? r.value : r.errors)}`);
};
refusesBg(bg({ abilityOptions: ['con', 'int'] }), 'abilityOptions', 'background with two ability options');
refusesBg(bg({ originFeat: ['nope'] }), 'originFeat', 'origin feat that does not exist');

// ---- 9. Magic items are weapons, armor and gear with a rarity (no content type of their own). Catches: a magic field the
// form drops, an attunement requirement without attunement, a rarity-less magic field, a generic weapon that demands stats.
const ring = entry('gear', 'hb-ring', { name: 'Ring of Sparks', cost: '', weight: 0, rarity: 'rare', itemType: 'Ring', attunement: true, attunementReq: 'by a sorcerer', description: 'Sparks.', book: 'dmg24' }, refs);
assert(ring.data.rarity === 'rare' && ring.data.attunement === true && ring.data.attunementReq === 'by a sorcerer' && ring.data.book === 'dmg24', `magic gear validates: ${JSON.stringify(ring.data)}`);
const withRing = mergeHomebrew(refs, [ring]);
assert(withRing.equipment.gear.some(x => x.id === 'hb-ring' && x.source === 'homebrew') && srdContent('gear', withRing).length === refs.equipment.gear.length, 'homebrew magic gear merged, SRD view leaves it out');
refuses('gear', { name: 'X', cost: '', weight: 0, rarity: 'mythic' }, 'rarity', 'unknown rarity');
refuses('gear', { name: 'X', cost: '', weight: 0, rarity: 'rare', attunementReq: 'by a bard' }, 'attunement', 'attunement requirement without attunement');
refuses('gear', { name: 'X', cost: '', weight: 0, description: 'Does things.' }, 'rarity', 'magic text without a rarity');
const relic = validateContent('gear', { name: 'Relic', cost: '', weight: 0, rarity: 'artifact', itemType: 'Wondrous item', attunement: true, description: 'x' }, { refs, id: 'hb-relic' });
assert(relic.ok && relic.value.rarity === 'artifact' && relic.value.attunementReq === undefined, 'artifact rarity, optional attunement requirement left out');
const plusSword = validateContent('weapon', { ...blankContent('weapon'), name: 'Longsword +1', damage: '1d8', damageType: 'slashing', category: 'martial melee', rarity: 'uncommon', bonus: 1 }, { refs, id: 'hb-sword' });
assert(plusSword.ok && plusSword.value.bonus === 1 && plusSword.value.generic === undefined, `magic weapon keeps its bonus: ${JSON.stringify(plusSword)}`);
refuses('weapon', { ...blankContent('weapon'), name: 'X', damage: '1d8', damageType: 'slashing', category: 'martial melee', rarity: 'rare', bonus: 7 }, 'bonus', 'magic bonus above +3');
const anySword = validateContent('weapon', { name: 'Any Sword', generic: true, weight: 0, rarity: 'rare', itemType: 'Weapon (any sword)', description: 'x' }, { refs, id: 'hb-any' });
assert(anySword.ok && anySword.value.generic === true && anySword.value.damage === '' && anySword.value.category === '', `a generic weapon needs no stats: ${JSON.stringify(anySword)}`);
refuses('weapon', { name: 'Plain', damage: '', damageType: '', category: '', weight: 1 }, 'damage', 'a plain weapon still needs its damage');
// The data: every magic item of the book index and scans sits in one of the three lists, once.
{
  const all = [...refs.equipment.weapons, ...refs.equipment.armor, ...refs.equipment.gear];
  const magic = all.filter(x => x.rarity);
  assert(!('magicItems' in refs) && new Set(all.map(x => x.id)).size === all.length, 'magic items are not a list of their own; ids unique across weapons, armor and gear');
  assert(all.length === 616 && magic.length === 431, `185 plain and 431 magic entries (606 before: 5 +N families became 14 entries, Scimitar of Speed added by hand): ${all.length}/${magic.length}`);
  const byId = (id: string) => all.find(x => x.id === id) as (typeof all)[number] & { bonus?: number; generic?: boolean; ac?: number; damage?: string; type?: string } | undefined;
  // Classification: weapons, armor (shields included) and gear (ammunition too, as it has no attack of its own).
  assert(refs.equipment.weapons.some(x => x.id === 'sun-blade') && refs.equipment.armor.some(x => x.id === 'dwarven-plate') && refs.equipment.armor.some(x => x.id === 'animated-shield') && refs.equipment.gear.some(x => x.id === 'bag-of-holding'), 'weapons, armor and wondrous items sit in their own lists');
  assert(['unbreakable-arrow', 'arrow-of-slaying', 'ammunition-2', 'wand-of-the-war-mage-3', 'potion-of-healing'].every(id => refs.equipment.gear.some(x => x.id === id)), 'ammunition, wands and potions are gear');
  // Specific named items carry the base item's stats; generic ones have none and flag it.
  const sun = byId('sun-blade')!, longsword = refs.equipment.weapons.find(x => x.id === 'longsword')!;
  assert(sun.damage === longsword.damage && sun.bonus === 2 && (sun as { damageType: string }).damageType === 'radiant' && (sun as { category: string }).category === longsword.category && !('mastery' in sun), `Sun Blade: longsword stats, +2, radiant: ${JSON.stringify(sun).slice(0, 200)}`);
  const scim = byId('scimitar-of-speed') as (typeof sun) & { properties: string[]; attunement?: boolean } | undefined;
  assert(scim?.bonus === 2 && scim.rarity === 'very rare' && scim.attunement === true && scim.damage === '1d6' && scim.properties.includes('finesse') && scim.properties.includes('light') && !scim.generic, `Scimitar of Speed: +2 scimitar, finesse, light: ${JSON.stringify(scim)}`);
  assert((sun as unknown as { properties: string[] }).properties.includes('finesse'), 'Sun Blade is finesse');
  const plate = byId('dwarven-plate')!, basePlate = refs.equipment.armor.find(x => x.id === 'plate')!;
  assert(plate.ac === basePlate.ac && plate.bonus === 2 && (plate as { strReq: number }).strReq === basePlate.strReq && (plate as { stealthDisadv: boolean }).stealthDisadv === basePlate.stealthDisadv, 'Dwarven Plate: plate stats, +2 AC');
  assert(byId('shield-2')!.type === 'shield' && byId('shield-2')!.bonus === 2 && byId('shield-2')!.rarity === 'rare' && !byId('shield-1-2-or-3'), 'Shield, +2 is a shield with a +2 bonus; the "+1, +2, or +3" entry is split');
  assert(['weapon-1', 'weapon-2', 'weapon-3', 'armor-1', 'armor-2', 'armor-3'].every((id, i) => byId(id)?.bonus === (i % 3) + 1 && byId(id)?.generic === true), 'Weapon and Armor +1/+2/+3 are generic entries with their bonus');
  assert(byId('armor-3')!.rarity === 'legendary' && byId('weapon-3')!.rarity === 'very rare', 'bonus entries carry the rarity of their bonus');
  for (const w of refs.equipment.weapons) assert(w.generic ? !w.damage && !w.category && w.properties.length === 0 : !!w.damage && !!w.damageType && !!w.category, `weapon ${w.id}: stats exactly when not generic`);
  for (const a of refs.equipment.armor) assert(a.generic ? a.ac === 0 : a.ac > 0, `armor ${a.id}: AC exactly when not generic`);
  for (const x of [...refs.equipment.weapons, ...refs.equipment.armor]) assert(!x.bonus || (x.rarity && x.bonus >= 1 && x.bonus <= 3), `${x.id}: a bonus only on magic items, +1 to +3`);
  // Catches: OCR page furniture (running heads like "CHAPTER 7 | TREASURE", all-caps item titles, "|" page rules) left in a description by the scan import.
  const furniture = /\bC?HAPTER[ .]?\d|\b[A-Z]{4,}(?: [A-Z]{2,}){2,}\b|\w \| \w|\|\s*(?:TREASURES?|MAGICAL|MAGIC ITEMS)/;
  const dirty = all.filter(x => x.description && furniture.test(x.description)).map(x => x.id);
  assert(dirty.length === 0, `no scan page furniture in item descriptions: ${dirty.join(', ')}`);
  // Catches: a scan's "(+3) (requires attunement ...)" line left at the head of a description instead of in attunement/attunementReq,
  // glued words ("ona", "bya") and "- " broken hyphenation in attunement requirements.
  const prefixed = all.filter(x => /^\s*\((?:requires attunement|\+\d\))/.test(x.description ?? '')).map(x => x.id);
  assert(prefixed.length === 0, `no attunement/bonus prefix left in item descriptions: ${prefixed.join(', ')}`);
  const glued = all.filter(x => /\b(?:on|as|in|to|if|and|with|by|of)a /i.test(`${x.description ?? ''} ${x.attunementReq ?? ''}`) || /\w- [a-z]/.test(x.attunementReq ?? '')).map(x => x.id);
  assert(glued.length === 0, `no glued articles or broken hyphens in item text: ${glued.join(', ')}`);
  for (const id of ['moon-sickle', 'rhythm-makers-drum', 'rod-of-the-pact-keeper', 'all-purpose-tool', 'arcane-grimoire', 'bloodwell-vial', 'crystal-ball'])
    assert(all.find(x => x.id === id)?.attunement === true, `${id}: attunement set`);
  for (const id of ['flame-tongue', 'holy-avenger', 'moon-touched-sword']) assert(byId(id)?.generic === true, `${id}: "any sword" is generic`);
  assert(byId('rod-of-resurrection')!.itemType === 'Rod' && byId('sentinel-shield')!.type === 'shield' && byId('wand-of-the-war-mage-2')!.attunementReq === 'by a spellcaster', 'item types and the wand attunement cleaned up');
  assert(!all.some(x => x.attunement === false) && all.every(x => !x.rarity || ['common', 'uncommon', 'rare', 'very rare', 'legendary', 'artifact'].includes(x.rarity)), 'attunement is stored only when true; rarities are valid');
  // Mechanics: the bonus is applied by the derivation, other effects stay text.
  const base = { ...emptyCharacter(), className: 'fighter', race: 'human', baseScores: { str: 16, dex: 14, con: 12, int: 10, wis: 10, cha: 10 } };
  const worn = (...items: [string, 'weapon' | 'armor' | 'gear' | 'custom' | 'magic', string?][]) => ({
    ...base, inventory: items.map(([ref, kind, b]) => ({ uid: ref + (b ?? ''), name: ref, kind: kind as 'weapon', ref, base: b, qty: 1, weight: 1, equipped: true })),
  });
  const plain = deriveCharacter(worn(['longsword', 'weapon']), refs).attacks[0];
  const sunAtk = deriveCharacter(worn(['sun-blade', 'weapon']), refs).attacks[0];
  assert(sunAtk.bonus === plain.bonus + 2 && sunAtk.damage === `${plain.damage}+2`.replace('+3+2', '+5') && sunAtk.damageType === 'radiant' && sunAtk.name === 'Sun Blade', `+2 weapon: attack and damage +2: ${JSON.stringify(plain)} / ${JSON.stringify(sunAtk)}`);
  assert(deriveCharacter(worn(['flame-tongue', 'weapon']), refs).attacks.length === 0, 'a generic weapon with no base chosen makes no attack');
  const ft = deriveCharacter(worn(['holy-avenger', 'weapon', 'rapier']), refs).attacks[0];
  const rapier = deriveCharacter(worn(['rapier', 'weapon']), refs).attacks[0];
  assert(ft.bonus === rapier.bonus + 3 && ft.damage.startsWith('1d8') && ft.name === 'Holy Avenger (Rapier)' && ft.finesse, `generic +3 sword plays by the chosen base (rapier): ${JSON.stringify(ft)}`);
  const unarmored = deriveCharacter(base, refs).ac;
  const acOf = (...items: Parameters<typeof worn>) => deriveCharacter(worn(...items), refs).ac;
  assert(byId('demon-armor')!.bonus === 1 && acOf(['demon-armor', 'armor']) === 19, `Demon Armor is plate +1: ${acOf(['demon-armor', 'armor'])}`);
  assert(['sentinel-shield', 'vicious-weapon', 'mace-of-smiting', 'luck-blade', 'defender'].every(id => !/CHAPTER \d|TREASURE|TRIDENT|VORPAL|\+\]|enti! /.test((byId(id) as { description?: string }).description ?? '')), 'cleaned descriptions carry no page headers or neighbouring entries');
  assert(acOf(['plate', 'armor']) === 18 && acOf(['dwarven-plate', 'armor']) === 20, `Dwarven Plate is plate +2: ${acOf(['dwarven-plate', 'armor'])}`);
  assert(acOf(['chain-shirt', 'armor'], ['shield-3', 'armor']) === acOf(['chain-shirt', 'armor'], ['shield', 'armor']) + 3 && acOf(['shield', 'armor']) === unarmored + 2, 'Shield, +3 adds 5 to AC, a plain shield 2');
  assert(acOf(['armor-1', 'armor', 'plate']) === 19 && acOf(['armor-1', 'armor']) === unarmored, 'generic +1 armor: AC of the chosen base plus 1; with no base it gives nothing');
  assert(acOf(['plate', 'armor'], ['armor-1', 'armor', 'chain-mail']) === 18, 'the best body armor counts, bonus included');
  // Legacy: inventory saved with kind "magic" is read as the entry of the same id.
  const old = deriveCharacter(worn(['sun-blade', 'magic']), refs);
  assert(old.attacks.length === 1 && old.attacks[0].name === 'Sun Blade', 'legacy kind "magic" resolves to a weapon');
  const gone = normalizeInventory([{ uid: 'x', name: 'Shield, +1, +2, or +3', kind: 'magic' as 'gear', ref: 'shield-1-2-or-3', qty: 1, weight: 0, equipped: false }, { uid: 'y', name: 'Bag', kind: 'magic' as 'gear', ref: 'bag-of-holding', qty: 1, weight: 0, equipped: false }], refs);
  assert(gone[0].kind === 'custom' && gone[0].ref === undefined && gone[1].kind === 'gear' && gone[1].ref === 'bag-of-holding', `legacy magic item with a removed id becomes custom, others gear: ${JSON.stringify(gone)}`);
  const plainInv = worn(['sun-blade', 'weapon']).inventory;
  assert(normalizeInventory(plainInv, refs) === plainInv, 'a sheet with no legacy items is returned as is');
  // Weapon mastery never offers a magic weapon (it is chosen by weapon kind).
  assert(refs.equipment.weapons.filter(w => w.rarity).every(w => !w.mastery), 'magic weapons carry no mastery');
}

// ---- 10. A class with `spellList` uses the target class's spells (2024 classes on their SRD lists).
const hbWiz24 = entry('class', 'hb-wizard-24', {
  ...blankContent('class'), name: 'Wizard 24', hitDie: 6, primary: ['int'], saves: ['int', 'wis'], caster: 'full', spellAbility: 'int', skillChoices: 0,
  spellList: 'wizard', spellcasting: { style: 'known', cantrips: levels(() => 3), known: levels(l => l + 3) },
}, refs);
assert(hbWiz24.data.spellList === 'wizard', 'spellList kept');
refuses('class', { ...blankContent('class'), name: 'C', primary: ['int'], spellList: 'nope' }, 'spellList', 'spell list of an unknown class');
const withWiz24 = mergeHomebrew(refs, [hbWiz24]);
const wizList = refs.spells.filter(x => x.classes.includes('wizard')).map(x => x.id).sort().join();
assert(withWiz24.spells.filter(x => onClassList(x, hbWiz24.data)).map(x => x.id).sort().join() === wizList, 'class with spellList resolves to the wizard spells');
let w24: CharacterData = { ...emptyCharacter(), className: 'hb-wizard-24' };
w24 = commitFirstLevel(w24, withWiz24, { ...emptyDraft(), hp: 6 });
const w24Known = planLevel(w24, withWiz24, 2, emptyDraft()).spellPicks.find(p => p.key === 'known');
assert(!!w24Known && w24Known.pool.length > 0 && w24Known.pool.every(x => x.classes.includes('wizard')) && w24Known.pool.some(x => x.id === 'magic-missile'), 'level-up spell pool comes from the spellList class');

// ---- Artificer (TCoE, expanded seed): loads with its subclasses, gets spells only from the overlay, levels 1-20.
{
  const art = refs.classes.find(x => x.id === 'artificer');
  assert(!!art && art.book === 'tcoe' && art.caster === 'artificer', 'artificer class loads from the expanded seed (tcoe, artificer caster)');
  assert((art?.subclasses ?? []).map(s => s.id).sort().join() === 'alchemist,armorer,artillerist,battle-smith', `artificer subclasses attached: ${(art?.subclasses ?? []).map(s => s.id)}`);
  const artList = refs.spells.filter(s => s.classes.includes('artificer'));
  assert(artList.length > 0 && artList.some(s => s.id === 'cure-wounds') && artList.some(s => s.level === 0), `artificer spell list comes from spell-lists.json: ${artList.length}`);
  // Fills every choice a level asks for with the first legal picks (re-planned until a subclass pick unlocks no more).
  const autoDraft = (c: CharacterData, level: number, subclass?: string): LevelDraft => {
    const d: LevelDraft = { ...emptyDraft(), hp: 5, subclass };
    for (let i = 0; i < 3; i++) {
      const p = planLevel(c, refs, level, d);
      if (p.asi) d.asi = { str: 2 };
      for (const o of p.optionPicks) d.options[o.feature.id] = o.available.slice(0, o.required).map(x => x.id);
      for (const s of p.spellPicks) d.spells[s.key] = s.pool.slice(0, s.required).map(x => x.id);
    }
    return d;
  };
  let ac: CharacterData = { ...emptyCharacter(), className: 'artificer', skillProfs: ['arcana', 'investigation'], baseScores: { str: 8, dex: 14, con: 13, int: 16, wis: 12, cha: 10 } };
  ac = commitFirstLevel(ac, refs, autoDraft(ac, 1));
  assert(deriveCharacter(ac, refs).spellcasting?.slots.slice(0, 2).join() === '2,0', `artificer level 1 has exactly 2 1st-level slots: ${deriveCharacter(ac, refs).spellcasting?.slots}`);
  const inf2 = planLevel(ac, refs, 2, emptyDraft()).optionPicks.find(p => p.group.id === 'artificer-infusions');
  assert(!!inf2 && inf2.required === 4 && !inf2.available.some(o => (o.prereq?.level ?? 0) > 2) && inf2.available.some(o => o.id === 'enhanced-defense'),
    `level 2 asks for 4 infusions, none above their level prerequisite: ${inf2?.available.map(o => o.id)}`);
  ac = commitLevel(ac, refs, autoDraft(ac, 2));
  const p3 = planLevel(ac, refs, 3, emptyDraft());
  assert(p3.needsSubclass && missingChoices(ac, refs, p3, { ...emptyDraft(), hp: 5 }).includes('Artificer Specialist'), 'level 3 requires an Artificer Specialist');
  const d3 = autoDraft(ac, 3, 'armorer');
  assert((d3.options['armorer-armor-model-3'] ?? []).length === 1, 'Armorer asks for an armor model');
  ac = commitLevel(ac, refs, d3);
  const sheet3 = deriveCharacter(ac, refs);
  assert(ac.subclass === 'armorer' && sheet3.armorProfs.includes('heavy') && sheet3.features.some(f => f.name === 'Arcane Armor'), 'level 3 Armorer: sheet derives with heavy armor and subclass features');
  for (let l = 4; l <= 20; l++) {
    const d = autoDraft(ac, l);
    const plan = planLevel(ac, refs, l, d);
    if (l === 10) {
      // The level-1 cantrips are a builder step; level 10 is the first cantrip Level Up asks for.
      const c10 = plan.spellPicks.find(p => p.key === 'cantrips');
      assert(!!c10 && c10.required === 1 && c10.pool.length > 0 && c10.pool.every(s => s.level === 0 && s.classes.includes('artificer')), `artificer level 10 cantrip comes from its overlay list: ${c10?.pool.map(s => s.id)}`);
    }
    const miss = missingChoices(ac, refs, plan, d);
    assert(miss.length === 0, `artificer level ${l} has no unfillable choices: ${miss}`);
    if (miss.length) break;
    ac = commitLevel(ac, refs, d);
  }
  const sheet20 = deriveCharacter(ac, refs);
  assert(ac.level === 20 && sheet20.spellcasting?.slots.slice(0, 6).join() === '4,3,3,3,2,0', `artificer level 20 slots: ${sheet20.spellcasting?.slots}`);
  assert(chosenOptions(ac, art!, 'artificer-infusions').length === 12, `artificer knows 12 infusions at 20: ${chosenOptions(ac, art!, 'artificer-infusions').length}`);
}

// ---- 11. A fixture seed tree: copies of the flat seed files with one extra entry each, plus every expanded/ file kind, loads, validates and round-trips.
const tmp = mkdtempSync(join(tmpdir(), 'dnd-vtt-expanded-'));
try {
  for (const f of readdirSync(SEED).filter(n => n.endsWith('.json'))) copyFileSync(join(SEED, f), join(tmp, f));
  const put = (f: string, v: unknown) => { mkdirSync(join(tmp, 'expanded', f, '..'), { recursive: true }); writeFileSync(join(tmp, 'expanded', f), JSON.stringify(v)); };
  const append = (f: string, ...rows: unknown[]) => writeFileSync(join(tmp, f), JSON.stringify([...JSON.parse(readFileSync(join(tmp, f), 'utf8')), ...rows]));
  const fxClass = { ...hbWiz24.data, id: 'fx-class', name: 'Fixture Class', spellList: undefined, book: 'tcoe', progression: [] as unknown[], subclasses: [] as unknown[] };
  delete fxClass.spellList;
  put('classes/fx-class.json', fxClass);
  put('subclasses/fx-class.json', [{ id: 'fx-sub', classId: 'fx-class', name: 'Fixture Sub', description: 'x', features: [{ id: 'fx-sub-f-3', level: 3, name: 'F', description: 'x' }], book: 'tcoe' },
    { id: 'fx-champ', classId: 'fighter', name: 'Fixture Champ', description: 'x', features: [], book: 'xgte' }]);
  put('options/fx-group.json', { id: 'fx-group', name: 'Fixture Group', options: [{ id: 'fx-opt', name: 'Opt', description: 'x', book: 'phb24' }], book: 'phb24' });
  put('options/fighting-style.json', { id: 'fighting-style', name: 'Fighting Style', options: [{ id: 'fx-style', name: 'Fixture Style', description: 'x', book: 'tcoe' }] });
  append('spells.json', { ...hbSpell.data, id: 'fx-spell', name: 'Fixture Spell', classes: ['fx-class'], book: 'xgte' });
  append('feats.json', { id: 'fx-feat', name: 'Fixture Feat', description: 'x', category: 'origin', book: 'phb24' });
  append('races.json', { ...hbRace.data, id: 'fx-race', name: 'Fixture Race', asi: {}, features: [{ id: 'fx-race-t', level: 1, name: 'T', description: 'x' }], book: 'mpmm' });
  append('backgrounds.json', { ...bg({}), id: 'fx-bg', abilityOptions: ['str', 'dex', 'con'], originFeat: ['fx-feat'] });
  const items = JSON.parse(readFileSync(join(tmp, 'items.json'), 'utf8'));
  items.gear.push({ id: 'fx-item', name: 'Fixture Item', cost: '', weight: 0, rarity: 'legendary', itemType: 'Wondrous item', description: 'x', book: 'dmg24' });
  writeFileSync(join(tmp, 'items.json'), JSON.stringify(items));
  append('monsters.json', { ...monsters[0], id: 'fx-monster', name: 'Fixture Monster', book: 'mm25', portrait: null });
  const fx = loadSeed(tmp);
  const r = fx.refs;
  assert(r.classes.some(x => x.id === 'fx-class' && x.book === 'tcoe'), 'expanded class loads');
  assert(r.classes.find(x => x.id === 'fx-class')!.subclasses!.some(x => x.id === 'fx-sub' && !('classId' in x)), 'expanded subclass appended to its expanded class (classId dropped)');
  assert(r.classes.find(x => x.id === 'fighter')!.subclasses!.map(x => x.id).join() === 'champion,fx-champ', 'expanded subclass appended to an SRD class');
  assert(r.options.some(g => g.id === 'fx-group') && r.options.find(g => g.id === 'fighting-style')!.options.some(o => o.id === 'fx-style'), 'expanded option group loads; options join an existing group');
  assert(r.spells.some(x => x.id === 'fx-spell') && r.feats.some(x => x.id === 'fx-feat') && r.races.some(x => x.id === 'fx-race')
    && r.backgrounds.some(x => x.id === 'fx-bg') && r.equipment.gear.some(x => x.id === 'fx-item'), 'expanded spells, feats, races, backgrounds, magic items load');
  assert(fx.monsters.some(m => m.id === 'fx-monster'), 'fixture monster loads');
  assert(r.spells.length === refs.spells.length + 1 && r.classes.find(x => x.id === 'wizard')!.subclasses!.length === refs.classes.find(x => x.id === 'wizard')!.subclasses!.filter(x => !x.book).length, 'fixture adds exactly its entries; SRD wizard subclasses unchanged');
  // Every loaded entry (base + fixtures) validates and round-trips.
  for (const type of CONTENT_TYPES) {
    for (const e of (type === 'monster' ? fx.monsters : srdContent(type, r)) as { id: string }[]) {
      if (!e.id.startsWith('fx-') && !(type === 'option' && e.id === 'fighting-style') && !(type === 'class' && e.id === 'fighter') && !(type === 'spell' && e.id === 'magic-missile')) continue;
      const v = validateContent(type, e, { refs: r });
      assert(v.ok && same(e, v.value), `expanded ${type} ${e.id} round-trips: ${JSON.stringify(v.ok ? '' : v.errors)}`);
    }
  }
  // The seed hash covers nested expanded files.
  const before = seedHash(tmp);
  put('subclasses/fx-class.json', []);
  assert(seedHash(tmp) !== before, 'seed hash changes when a nested expanded file changes');
  // A subclass of an unknown class is an error, not a silent drop.
  put('subclasses/fx-class.json', [{ id: 'fx-orphan', classId: 'nope', name: 'O', description: '', features: [] }]);
  let threw = false;
  try { loadSeed(tmp); } catch { threw = true; }
  assert(threw, 'subclass of an unknown class refused at load');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// ---- 12. 2024 rules engine (T02): weapon mastery, feat-granting features, option proficiencies, prepared tables,
// background ability increases. SRD classes are untouched by all of it.
{
  // Weapon mastery data: items.json carries the mastery on SRD weapons; the option group lists the 8 properties.
  assert(refs.equipment.weapons.find(w => w.id === 'longsword')?.mastery === 'sap' && refs.equipment.weapons.find(w => w.id === 'greataxe')?.mastery === 'cleave', 'SRD weapons carry their 2024 mastery');
  const masteryGroup = refs.options.find(g => g.id === 'weapon-mastery');
  assert(masteryGroup?.book === 'phb24' && masteryGroup.options.map(o => o.id).join() === 'cleave,graze,nick,push,sap,slow,topple,vex', `weapon-mastery group: ${masteryGroup?.options.map(o => o.id)}`);
  refuses('weapon', { ...blankContent('weapon'), name: 'W', mastery: 'smash' }, 'mastery', 'unknown mastery property');
  refuses('class', { ...blankContent('class'), name: 'C', primary: ['str'], progression: [{ level: 1, name: 'F', featChoice: 'mythic' }] }, 'progression.0.featChoice', 'unknown featChoice category');

  // A fixture 2024-style class: masteries 2 rising to 3 at level 4, a Fighting Style and an Epic Boon feat feature,
  // a Divine Order-like choice whose option adds heavy armor and martial weapons, and a prepared-spells table.
  const order = entry('option', 'hb-order', { name: 'Order', options: [
    { name: 'Protector', description: 'Heavy armor, martial weapons.', armor: ['heavy'], weapons: ['martial'] },
    { name: 'Thaumaturge', description: 'More magic.' },
  ] }, refs);
  assert(same(order.data.options[0].armor, ['heavy']) && same(order.data.options[0].weapons, ['martial']), `option armor/weapons kept: ${JSON.stringify(order.data.options[0])}`);
  const feats24: FeatDef[] = [
    { id: 'archery-2024', name: 'Archery', description: '+2 ranged.', category: 'fighting-style', book: 'phb24' },
    { id: 'hb-duel', name: 'Duel', description: 'x', category: 'fighting-style' },
    { id: 'hb-boon-a', name: 'Boon A', description: 'x', category: 'epic-boon', prereq: { level: 19 } },
    { id: 'hb-general', name: 'General', description: 'x', category: 'general' },
  ];
  const refsT = mergeHomebrew({ ...refs, feats: [...refs.feats, ...feats24] }, [order]);
  const tmpl = entry('class', 'hb-warden', {
    ...blankContent('class'), name: 'Warden', hitDie: 10, primary: ['wis'], saves: ['wis', 'cha'], caster: 'full', spellAbility: 'wis',
    armor: ['light', 'medium', 'shields'], weapons: ['simple'], skillChoices: 2, skills: ['insight', 'medicine', 'religion'],
    spellcasting: { style: 'prepared', cantrips: levels(() => 2), prepared: levels(l => l + 3) },
    masteries: levels(l => (l < 4 ? 2 : 3)),
    progression: [
      { level: 1, name: 'Fighting Style', description: 'Gain a Fighting Style feat.', featChoice: 'fighting-style' },
      { level: 1, name: 'Order', description: 'Choose an order.', choice: { group: 'hb-order', count: 1 } },
      { level: 1, name: 'Weapon Mastery', description: 'Masteries.' },
      ...[4, 8, 12, 16].map(level => ({ level, name: 'Ability Score Improvement', description: '', asi: true })),
      { level: 19, name: 'Epic Boon', description: 'Gain an Epic Boon feat.', featChoice: 'epic-boon' },
    ],
  }, refsT);
  assert(same(tmpl.data.masteries, levels(l => (l < 4 ? 2 : 3))) && tmpl.data.spellcasting?.prepared?.[0] === 4 && tmpl.data.progression![0].featChoice === 'fighting-style',
    'class masteries, prepared table and featChoice survive validation');
  const all24 = mergeHomebrew({ ...refs, feats: [...refs.feats, ...feats24] }, [order, tmpl]);

  let w: CharacterData = { ...emptyCharacter(), className: 'hb-warden', skillProfs: ['insight', 'medicine'],
    baseScores: { str: 14, dex: 15, con: 13, int: 8, wis: 15, cha: 10 } };
  const orderFid = tmpl.data.progression!.find(f => f.name === 'Order')!.id;
  const styleFid = tmpl.data.progression!.find(f => f.name === 'Fighting Style')!.id;
  const p1 = planLevel(w, all24, 1, emptyDraft());
  assert(p1.masteryPick?.count === 2 && p1.masteryPick.required === 2, `level 1 asks for 2 weapon masteries: ${JSON.stringify(p1.masteryPick && { c: p1.masteryPick.count, r: p1.masteryPick.required })}`);
  assert(p1.masteryPick!.pool.every(x => x.category.startsWith('simple')), 'mastery pool: only proficient weapons (simple) before the order adds martial');
  assert(p1.featPicks.length === 1 && p1.featPicks[0].feats.length > 0 && p1.featPicks[0].feats.every(x => x.category === 'fighting-style'), `fighting-style featChoice offers only fighting-style feats: ${p1.featPicks[0]?.feats.map(x => x.id)}`);
  const noPicks = { ...emptyDraft(), hp: 10, options: { [orderFid]: ['hb-order-protector'] } };
  const m1 = missingChoices(w, all24, planLevel(w, all24, 1, noPicks), noPicks, { needHp: false });
  assert(m1.includes('Weapon Mastery') && m1.includes('Fighting Style'), `masteries and the fighting-style feat are required: ${m1}`);
  const d1: LevelDraft = { ...noPicks, masteries: ['longsword', 'shortbow'], featPicks: { [styleFid]: 'archery-2024' } };
  const p1b = planLevel(w, all24, 1, d1);
  assert(p1b.masteryPick!.pool.some(x => x.id === 'longsword'), 'Protector (option weapons: martial) opens martial weapons to mastery in the same level');
  assert(missingChoices(w, all24, p1b, d1, { needHp: false }).length === 0, `level 1 complete: ${missingChoices(w, all24, p1b, d1, { needHp: false })}`);
  assert(missingChoices(w, all24, p1b, { ...d1, masteries: ['longsword', 'longsword'] }, { needHp: false }).includes('Weapon Mastery'), 'the same weapon twice is refused');
  w = commitFirstLevel(w, all24, d1);
  // Re-committing level 1 (the builder does on every change) does not pile up masteries.
  w = commitFirstLevel(w, all24, d1);
  assert(same(w.masteries, ['longsword', 'shortbow']) && same(w.levels[0].masteries, ['longsword', 'shortbow']), `masteries recorded: ${w.masteries}`);
  const inv = (ref: string) => ({ uid: ref, name: ref, kind: 'weapon' as const, ref, qty: 1, weight: 1, equipped: true });
  w = { ...w, inventory: [inv('longsword'), inv('club'), inv('shortbow')] };
  let dw = deriveCharacter(w, all24);
  const atk = (ref: string) => dw.attacks.find(a => a.id === ref)!;
  assert(atk('longsword').mastery === 'sap' && atk('club').mastery === undefined, `sheet attack shows the mastery property of mastered weapons only: ${JSON.stringify(dw.attacks.map(a => [a.id, a.mastery]))}`);
  assert(atk('longsword').bonus === dw.mods.str + dw.prof, `Protector makes the warden proficient with a martial weapon: ${atk('longsword').bonus}`);
  assert(atk('shortbow').bonus === dw.mods.dex + dw.prof + 2, `archery-2024 fighting-style feat adds +2 to ranged attacks: ${atk('shortbow').bonus}`);
  assert(dw.armorProfs.includes('heavy') && dw.weaponProfs.includes('martial'), `chosen option adds heavy armor and martial weapons: ${dw.armorProfs} / ${dw.weaponProfs}`);
  assert(dw.features.some(f => f.kind === 'feat' && f.name === 'Archery') && dw.features.some(f => f.name === 'Fighting Style' && f.choices.some(x => x.name === 'Feat: Archery')), 'fighting-style feat on the sheet');
  const thaum = commitFirstLevel({ ...w, levels: [] , masteries: [] }, all24, { ...d1, options: { [orderFid]: ['hb-order-thaumaturge'] }, masteries: ['club', 'dagger'] });
  assert(!deriveCharacter(thaum, all24).armorProfs.includes('heavy'), 'another order option adds no heavy armor');
  // An ASI cannot take the fighting-style feat already picked (a feat is taken once).
  assert(!featAllowed(feats24[0], w, all24, 4), 'feat picked through featChoice counts as taken');

  // Auto-level to 20: one more mastery at 4, the Epic Boon at 19 offers only epic boons, nothing left open.
  const run = autoLevel(all24, 'hb-warden', 20);
  assert(run.missing.every(m => !m.items.length) && run.history.length === 20, `warden auto-levels to 20 with no missing choices: ${JSON.stringify(run.missing.filter(m => m.items.length))}`);
  assert(run.history[2].masteries!.length === 2 && run.history[3].masteries!.length === 3 && run.history[19].masteries!.length === 3, `masteries 2 at 3, 3 at 4 and 20: ${run.history.map(h => h.masteries!.length)}`);
  assert(!!run.history[3].levels.find(r => r.level === 4)?.masteries?.length, 'level 4 records its new mastery');
  const p19 = planLevel(run.history[17], all24, 19, emptyDraft());
  const boonPick = p19.featPicks.find(p => p.category === 'epic-boon');
  assert(!!boonPick && boonPick.feats.length > 0 && boonPick.feats.every(x => x.category === 'epic-boon') && boonPick.feats.some(x => x.id === 'hb-boon-a'), `epic-boon featChoice at 19 offers only epic boons: ${boonPick?.feats.map(x => x.id)}`);
  assert(run.history[18].levels.some(r => r.level === 19 && Object.values(r.featPicks ?? {}).some(id => all24.feats.find(x => x.id === id)?.category === 'epic-boon')), 'epic boon recorded at 19');
  // Undo: removing level 4 removes its mastery.
  const back = removeTopLevel(run.history[3], all24);
  assert(same(back.masteries, run.history[2].masteries), `removing level 4 drops its mastery: ${back.masteries}`);

  // Prepared table: preparedCount follows it and togglePrepared refuses a spell past the limit (cantrips free).
  assert(preparedCount(w, all24, 1) === 4 && preparedCount(w, all24, 5) === 8, `prepared table drives preparedCount: ${preparedCount(w, all24, 1)}, ${preparedCount(w, all24, 5)}`);
  const lvl1 = all24.spells.filter(s => s.level === 1).slice(0, 5).map(s => s.id);
  const cantrip = all24.spells.find(s => s.level === 0)!.id;
  const prepW = { ...w, spellsKnown: [...lvl1, cantrip], spellsPrepared: lvl1.slice(0, 4) };
  assert(togglePrepared(prepW, all24, lvl1[4]).length === 4, 'a fifth leveled spell is refused at the limit of 4');
  assert(togglePrepared(prepW, all24, cantrip).includes(cantrip), 'cantrips do not count against the prepared limit');
  assert(!togglePrepared(prepW, all24, lvl1[0]).includes(lvl1[0]), 'unpreparing always works');
  const srdCleric = { ...emptyCharacter(), className: 'cleric', spellsPrepared: lvl1.slice(0, 4) };
  assert(togglePrepared(srdCleric, refs, lvl1[4]).length === 5, 'SRD prepared casters keep unlimited toggling (no table)');

  // SRD classes: no mastery or feat picks, attacks without mastery even though weapons now have one.
  const fp = planLevel({ ...emptyCharacter(), className: 'fighter' }, refs, 1, emptyDraft());
  assert(fp.masteryPick === null && fp.featPicks.length === 0, 'SRD fighter: no mastery or feat picks');
  const srdF = { ...emptyCharacter(), className: 'fighter', inventory: [inv('longsword')] };
  assert(deriveCharacter(srdF, refs).attacks[0].mastery === undefined, 'SRD character without masteries shows no mastery');

  // Background ability increases (builder): +2/+1 or +1/+1/+1 only among abilityOptions, written to racialChoices.
  const bg24 = { ...bg({}), id: 'bg-24', abilityOptions: ['str', 'dex', 'con'] as Ability[] };
  assert(same(backgroundIncrease(bg24, { mode: '2-1', plus2: 'str', plus1: 'con' }), { str: 2, con: 1 }), '+2/+1 among the options');
  assert(same(backgroundIncrease(bg24, { mode: '1-1-1' }), { str: 1, dex: 1, con: 1 }), '+1/+1/+1 to the three options');
  assert(same(backgroundIncrease(bg24, { mode: '2-1', plus2: 'int', plus1: 'str' }), {}) && same(backgroundIncrease(bg24, { mode: '2-1', plus2: 'str', plus1: 'str' }), {}), 'abilities outside the options, or the same twice, add nothing');
  assert(same(backgroundIncrease(refs.backgrounds.find(b => b.id === 'acolyte'), { mode: '1-1-1' }), {}), 'SRD background (no abilityOptions) adds nothing');
  assert(same(defaultBackgroundIncrease(bg24), { mode: '2-1', plus2: 'str', plus1: 'dex' }) && defaultBackgroundIncrease(refs.backgrounds[0]) === null, 'default pick');
  const refsBg: RefData = { ...refs, backgrounds: [...refs.backgrounds, bg24 as RefData['backgrounds'][number]] };
  const hero = { ...emptyCharacter(), background: 'bg-24', race: 'human', racialChoices: backgroundIncrease(bg24, { mode: '2-1', plus2: 'dex', plus1: 'con' }) };
  const heroScores = finalScores(hero, refsBg);
  const humanAsi = refs.races.find(r => r.id === 'human')!.asi;
  assert(heroScores.dex === 10 + (humanAsi.dex ?? 0) + 2 && heroScores.con === 10 + (humanAsi.con ?? 0) + 1 && heroScores.int === 10 + (humanAsi.int ?? 0), `background increase applied on top of the race's own asi: ${JSON.stringify(heroScores)}`);
}

// ---- T04. 2024 Barbarian, Fighter, Monk: auto-level 1-20 with nothing open; masteries, resources and sheet effects
// (FeatureDef.effect / scoreBonus, ClassDef.masteryMelee) follow the PHB24 tables; the SRD classes keep theirs.
{
  refuses('class', { ...blankContent('class'), name: 'C', primary: ['str'], progression: [{ level: 1, name: 'F', effect: 'flight' }] }, 'progression.0.effect', 'unknown feature effect');
  const CHECK_LEVELS = [1, 5, 11, 17, 20];
  const runs = Object.fromEntries(['barbarian-2024', 'fighter-2024', 'monk-2024'].map(id => {
    const cls = refs.classes.find(x => x.id === id);
    assert(cls?.book === 'phb24', `${id} loads from the expanded seed (phb24)`);
    const run = autoLevel(refs, id, 20);
    assert(run.history.length === 20 && run.missing.every(m => !m.items.length), `${id} auto-levels to 20 with no missing choices: ${JSON.stringify(run.missing.filter(m => m.items.length))}`);
    return [id, run.history];
  }));
  const at = (id: string, l: number) => runs[id][l - 1];
  const sheet = (id: string, l: number) => deriveCharacter(at(id, l), refs);
  const usesAt = (id: string, name: string) => CHECK_LEVELS.map(l => sheet(id, l).features.find(f => f.name === name)?.uses?.max ?? 0).join();
  const masteriesAt = (id: string) => CHECK_LEVELS.map(l => at(id, l).masteries?.length ?? 0).join();

  // Weapon Mastery: Barbarian 2/3/4 (melee only), Fighter 3 rising to 6, Monk none.
  assert(masteriesAt('barbarian-2024') === '2,3,4,4,4', `barbarian-2024 masteries at 1/5/11/17/20: ${masteriesAt('barbarian-2024')}`);
  assert(masteriesAt('fighter-2024') === '3,4,5,6,6', `fighter-2024 masteries at 1/5/11/17/20: ${masteriesAt('fighter-2024')}`);
  assert(masteriesAt('monk-2024') === '0,0,0,0,0', 'monk-2024 has no weapon mastery');
  const barbPool = planLevel({ ...emptyCharacter(), className: 'barbarian-2024' }, refs, 1, emptyDraft()).masteryPick?.pool ?? [];
  const fightPool = planLevel({ ...emptyCharacter(), className: 'fighter-2024' }, refs, 1, emptyDraft()).masteryPick?.pool ?? [];
  assert(barbPool.length > 0 && barbPool.every(w => w.category.endsWith('melee')), `masteryMelee: barbarian mastery pool is melee only: ${barbPool.filter(w => !w.category.endsWith('melee')).map(w => w.id)}`);
  assert(fightPool.some(w => w.id === 'longbow'), 'fighter mastery pool keeps ranged weapons');

  // Resources.
  assert(usesAt('barbarian-2024', 'Rage') === '2,3,4,6,6', `Rage uses: ${usesAt('barbarian-2024', 'Rage')}`);
  assert(usesAt('fighter-2024', 'Second Wind') === '2,3,4,4,4', `Second Wind uses: ${usesAt('fighter-2024', 'Second Wind')}`);
  assert(usesAt('fighter-2024', 'Action Surge') === '0,1,1,2,2' && usesAt('fighter-2024', 'Indomitable') === '0,0,1,3,3', `Action Surge / Indomitable: ${usesAt('fighter-2024', 'Action Surge')} / ${usesAt('fighter-2024', 'Indomitable')}`);
  assert(usesAt('monk-2024', "Monk's Focus") === '0,5,11,17,20', `Focus Points: ${usesAt('monk-2024', "Monk's Focus")}`);

  // Feat-granting features: Fighting Style at 1, Epic Boon at 19.
  const fStyle = planLevel({ ...emptyCharacter(), className: 'fighter-2024' }, refs, 1, emptyDraft()).featPicks;
  assert(fStyle.length === 1 && fStyle[0].feats.length > 0 && fStyle[0].feats.every(f => f.category === 'fighting-style'), `fighter-2024 Fighting Style offers fighting-style feats: ${fStyle[0]?.feats.map(f => f.id)}`);
  for (const id of Object.keys(runs)) {
    const boon = planLevel(at(id, 18), refs, 19, emptyDraft()).featPicks.find(p => p.category === 'epic-boon');
    assert(!!boon && boon.feats.length > 0 && boon.feats.every(f => f.category === 'epic-boon'), `${id} Epic Boon at 19 offers only epic boons`);
  }

  // Sheet effects carried by 2024 feature data (no class-id checks).
  const b1 = sheet('barbarian-2024', 1);
  assert(b1.ac === 10 + b1.mods.dex + b1.mods.con && b1.speed === 30, `barbarian-2024 Unarmored Defense (CON) at 1: ac ${b1.ac}, speed ${b1.speed}`);
  assert(sheet('barbarian-2024', 5).speed === 40, 'barbarian-2024 Fast Movement +10 at 5');
  const preChampion = finalScores(at('barbarian-2024', 19), refs);
  const b20 = finalScores(at('barbarian-2024', 20), refs);
  assert(b20.str === Math.min(25, preChampion.str + 4) && b20.con === Math.min(25, preChampion.con + 4) && b20.dex === preChampion.dex, `Primal Champion +4 STR/CON at 20: ${JSON.stringify(preChampion)} -> ${JSON.stringify(b20)}`);
  const m1 = sheet('monk-2024', 1);
  assert(m1.ac === 10 + m1.mods.dex + m1.mods.wis, `monk-2024 Unarmored Defense (WIS): ${m1.ac}`);
  assert(CHECK_LEVELS.map(l => sheet('monk-2024', l).speed).join() === '30,40,50,55,60', `monk-2024 Unarmored Movement: ${CHECK_LEVELS.map(l => sheet('monk-2024', l).speed)}`);
  assert(Object.values(sheet('monk-2024', 13).saves).filter(s => s.proficient).length === 2 && Object.values(sheet('monk-2024', 14).saves).every(s => s.proficient), 'monk-2024 Disciplined Survivor: all saves from 14');
  const preBody = finalScores(at('monk-2024', 19), refs);
  const m20 = finalScores(at('monk-2024', 20), refs);
  assert(m20.dex === Math.min(25, preBody.dex + 4) && m20.wis === Math.min(25, preBody.wis + 4) && m20.str === preBody.str, `Body and Mind +4 DEX/WIS at 20: ${JSON.stringify(m20)}`);
  const armored = { ...at('monk-2024', 5), inventory: [{ uid: 'a', name: 'Leather', kind: 'armor' as const, ref: 'leather', qty: 1, weight: 10, equipped: true }] };
  assert(deriveCharacter(armored, refs).speed === 30, 'monk-2024 Unarmored Movement needs no armor');

  // SRD classes: the same effects still come from their SRD feature ids.
  const srd = (className: string, level: number, baseScores: CharacterData['baseScores']) => ({ ...emptyCharacter(), className, level, baseScores });
  const sb20 = srd('barbarian', 20, { str: 20, dex: 14, con: 18, int: 8, wis: 10, cha: 8 });
  const sb19s = finalScores({ ...sb20, level: 19 }, refs), sb20s = finalScores(sb20, refs);
  assert(sb19s.str === 20 && sb20s.str === 24 && sb20s.con === sb19s.con + 4 && sb20s.dex === sb19s.dex, `SRD Primal Champion: +4 STR/CON at 20, max 24: ${JSON.stringify(sb20s)}`);
  const sb = deriveCharacter(sb20, refs);
  assert(sb.ac === 10 + sb.mods.dex + sb.mods.con && sb.speed === 40, `SRD barbarian Unarmored Defense and Fast Movement: ${sb.ac} / ${sb.speed}`);
  const sm = deriveCharacter(srd('monk', 14, { str: 10, dex: 16, con: 12, int: 8, wis: 14, cha: 8 }), refs);
  assert(sm.ac === 15 && sm.speed === 55 && Object.values(sm.saves).every(s => s.proficient), `SRD monk Unarmored Defense, Movement, Diamond Soul: ${sm.ac} / ${sm.speed}`);
  assert(deriveCharacter(srd('fighter', 20, { str: 20, dex: 10, con: 20, int: 8, wis: 10, cha: 8 }), refs).ac === 10, 'SRD fighter: no unarmored defense');
}

// ---- 2024 Paladin, Ranger, Rogue (T05): auto-level 1-20 with nothing left open; slots, prepared counts,
// masteries and resources match the PHB24 tables at 1, 5, 11, 17, 20; the SRD classes stay as they were.
{
  const CHECK_LEVELS = [1, 5, 11, 17, 20];
  // PHB24 half-caster table (half rounded up) and prepared-spells column shared by Paladin and Ranger.
  const HALF_SLOTS: Record<number, string> = { 1: '2,0', 5: '4,2,0', 11: '4,3,3,0', 17: '4,3,3,3,1,0', 20: '4,3,3,3,2,0' };
  const HALF_PREP: Record<number, number> = { 1: 2, 5: 6, 11: 10, 17: 14, 20: 15 };
  const usesAt = (c: CharacterData, id: string) => deriveCharacter(c, refs).features.find(f => f.id === id)?.uses?.max;
  const runs: Record<string, ReturnType<typeof autoLevel>> = {};
  for (const id of ['paladin-2024', 'ranger-2024', 'rogue-2024']) {
    const cls = refs.classes.find(x => x.id === id);
    assert(!!cls && cls.book === 'phb24' && (cls.masteries ?? []).length === 20 && cls.masteries!.every(n => n === 2), `${id} loads (phb24, 2 masteries at every level)`);
    if (!cls) continue;
    const run = autoLevel(refs, id, 20);
    runs[id] = run;
    assert(run.history.length === 20 && run.missing.every(m => !m.items.length), `${id} auto-levels to 20 with no missing choices: ${JSON.stringify(run.missing.filter(m => m.items.length))}`);
    for (const l of CHECK_LEVELS) {
      const c = run.history[l - 1];
      if (!c) continue;
      assert((c.masteries ?? []).length === 2, `${id} level ${l} knows 2 weapon masteries: ${c.masteries}`);
      const slots = deriveCharacter(c, refs).spellcasting?.slots;
      if (id === 'rogue-2024') assert(!slots || slots.every(n => !n), `${id} has no spell slots`);
      else {
        assert(slots?.slice(0, HALF_SLOTS[l].split(',').length).join() === HALF_SLOTS[l], `${id} level ${l} slots ${HALF_SLOTS[l]}: ${slots}`);
        assert(preparedCount(c, refs, l) === HALF_PREP[l], `${id} level ${l} prepares ${HALF_PREP[l]}: ${preparedCount(c, refs, l)}`);
      }
    }
    const at19 = run.history[18];
    assert(!!at19 && at19.levels.some(r => r.level === 19 && Object.values(r.featPicks ?? {}).some(f => refs.feats.find(x => x.id === f)?.category === 'epic-boon')), `${id} takes an Epic Boon at 19`);
  }

  const pal = runs['paladin-2024'];
  if (pal?.history.length === 20) {
    assert(CHECK_LEVELS.every(l => usesAt(pal.history[l - 1], 'paladin-2024-lay-on-hands-1') === 5 * l), `Lay on Hands pool is 5 x paladin level: ${CHECK_LEVELS.map(l => usesAt(pal.history[l - 1], 'paladin-2024-lay-on-hands-1'))}`);
    assert(usesAt(pal.history[4], 'paladin-2024-channel-divinity-3') === 2 && usesAt(pal.history[10], 'paladin-2024-channel-divinity-3') === 3 && usesAt(pal.history[19], 'paladin-2024-channel-divinity-3') === 3, 'Channel Divinity 2 uses, 3 from 11th');
    assert(pal.history[1].levels.some(r => r.level === 2 && Object.values(r.featPicks ?? {}).some(f => refs.feats.find(x => x.id === f)?.category === 'fighting-style')), 'paladin Fighting Style at 2 takes a fighting-style feat');
    assert(planLevel(pal.history[0], refs, 2, emptyDraft()).featPicks.find(p => p.feature.id === 'paladin-2024-fighting-style-2')?.feats.every(f => f.category === 'fighting-style') === true, 'paladin Fighting Style offers only fighting-style feats');
    assert(deriveCharacter(pal.history[0], refs).armorProfs.includes('heavy'), 'paladin-2024 has heavy armor training');
  }

  const rng = runs['ranger-2024'];
  if (rng?.history.length === 20) {
    const fe = (l: number) => usesAt(rng.history[l - 1], 'ranger-2024-favored-enemy-1');
    assert(fe(1) === 2 && fe(5) === 3 && fe(11) === 4 && fe(17) === 6 && fe(20) === 6, `Favored Enemy free Hunter's Mark casts 2/3/4/6/6: ${CHECK_LEVELS.map(fe)}`);
    // Known-style ranger: each level learns the PHB24 prepared column's increase (level 1 from the builder), capped
    // by what the ranger list has at the castable levels (the SRD list is short until the expanded spells land).
    const leveled = (c: CharacterData) => c.spellsKnown.filter(s => (refs.spells.find(x => x.id === s)?.level ?? 0) > 0).length;
    const prep = refs.classes.find(x => x.id === 'ranger-2024')!.spellcasting!.prepared!;
    const expected = [prep[0]];
    for (let l = 2; l <= 20; l++) {
      const maxLvl = spellSlots('artificer', l).filter(n => n > 0).length;
      const pool = refs.spells.filter(s => s.classes.includes('ranger') && s.level >= 1 && s.level <= maxLvl).length - expected[l - 2];
      expected.push(expected[l - 2] + Math.min(prep[l - 1] - prep[l - 2], Math.max(0, pool)));
    }
    assert(rng.history.every((c, i) => leveled(c) === expected[i]) && expected.every((n, i) => n <= prep[i]), `ranger spells known follow the prepared column: ${rng.history.map(leveled)} vs ${expected}`);
    assert(rng.history[0].spellsKnown.every(s => refs.spells.find(x => x.id === s)?.classes.includes('ranger')), 'ranger-2024 spells come from the SRD ranger list');
    assert(rng.history[1].skillExpertise.length === 1 && rng.history[8].skillExpertise.length === 3, `Deft Explorer 1 expertise, +2 at 9: ${rng.history[1].skillExpertise.length}, ${rng.history[8].skillExpertise.length}`);
    assert(deriveCharacter(rng.history[5], refs).speed === deriveCharacter(rng.history[4], refs).speed + 10, 'Roving adds 10 feet of speed at 6');
    const wisMod = deriveCharacter(rng.history[9], refs).mods.wis;
    assert(usesAt(rng.history[9], 'ranger-2024-tireless-10') === Math.max(1, wisMod), `Tireless uses = WIS modifier: ${usesAt(rng.history[9], 'ranger-2024-tireless-10')}`);
  }

  const rog = runs['rogue-2024'];
  if (rog?.history.length === 20) {
    const rogue24 = refs.classes.find(x => x.id === 'rogue-2024')!;
    const csAt = (l: number) => planLevel(rog.history[l - 2], refs, l, emptyDraft()).optionPicks.find(p => p.group.id === 'cunning-strike');
    assert(!csAt(4) && !csAt(3), 'no Cunning Strike pick before rogue level 5');
    assert(csAt(5)?.available.map(o => o.id).sort().join() === 'poison,trip,withdraw', `Cunning Strike at 5 offers Poison, Trip, Withdraw: ${csAt(5)?.available.map(o => o.id)}`);
    assert(csAt(14)?.available.map(o => o.id).sort().join() === 'daze,knock-out,obscure', `Devious Strikes at 14 adds Daze, Knock Out, Obscure: ${csAt(14)?.available.map(o => o.id)}`);
    assert(chosenOptions(rog.history[4], rogue24, 'cunning-strike').length === 3 && chosenOptions(rog.history[19], rogue24, 'cunning-strike').length === 6, 'cunning strike options known: 3 at 5, 6 at 20');
    // Option prereqs keep the level-14 effects off earlier picks even without the feature's option filter.
    const group = refs.options.find(g => g.id === 'cunning-strike');
    assert(!!group && group.book === 'phb24' && group.options.filter(o => (o.prereq?.level ?? 0) <= 5).length === 3, 'cunning-strike group: 3 options at level 5, the rest at 14');
    assert(rog.history[0].skillExpertise.length === 2 && rog.history[5].skillExpertise.length === 4, 'rogue expertise 2 at 1, 4 at 6');
    assert(usesAt(rog.history[19], 'rogue-2024-stroke-of-luck-20') === 1, 'Stroke of Luck once per rest');
    assert(rog.history[3].levels.some(r => r.level === 4 && r.asi) && rog.history[9].levels.some(r => r.level === 10 && r.asi), 'rogue ASI at 4 and 10');
  }

  // SRD classes unchanged by the 2024 rewrites.
  const srdPal = refs.classes.find(x => x.id === 'paladin')!, srdRgr = refs.classes.find(x => x.id === 'ranger')!, srdRog = refs.classes.find(x => x.id === 'rogue')!;
  assert(srdPal.caster === 'half' && srdRgr.caster === 'half' && srdRog.caster === 'none' && [srdPal, srdRgr, srdRog].every(x => !x.masteries && !x.book && !x.spellList), 'SRD paladin/ranger/rogue keep their shape (half casters, no masteries/book)');
  assert(spellSlots(srdPal.caster, 1)[0] === 0 && planLevel({ ...emptyCharacter(), className: 'rogue' }, refs, 1, emptyDraft()).masteryPick === null, 'SRD paladin has no level-1 slots; SRD rogue gets no mastery pick');
}

// ---- T06 engine: FeatureDef.saves adds save proficiencies; FeatureDef.alwaysPrepared keeps spells prepared outside
// the prepared limit (unknown spell ids refused). SRD Slippery Mind still gives WIS.
{
  const feat = (over: Record<string, unknown>) => ({ ...blankContent('class'), name: 'C', primary: ['wis'], progression: [{ level: 1, name: 'F', ...over }] });
  refuses('class', feat({ alwaysPrepared: ['no-such-spell'] }), 'progression.0.alwaysPrepared', 'alwaysPrepared names an unknown spell');
  refuses('class', feat({ saves: ['luck'] }), 'progression.0.saves', 'saves names an unknown ability');
  const ok = validateContent('class', feat({ saves: ['cha'], alwaysPrepared: ['hunters-mark'] }), { refs, id: 'hb-t06' });
  assert(ok.ok && same(ok.value.progression?.[0].saves, ['cha']) && same(ok.value.progression?.[0].alwaysPrepared, ['hunters-mark']), 'saves and alwaysPrepared validate and round-trip');

  const rog = autoLevel(refs, 'rogue-2024', 15).history;
  const savesAt = (c: CharacterData) => Object.entries(deriveCharacter(c, refs).saves).filter(([, v]) => v.proficient).map(([a]) => a).sort().join();
  assert(savesAt(rog[13]) === 'dex,int' && savesAt(rog[14]) === 'cha,dex,int,wis', `rogue-2024 Slippery Mind adds WIS and CHA saves at 15: ${savesAt(rog[13])} -> ${savesAt(rog[14])}`);
  const srdRogue = (level: number) => ({ ...emptyCharacter(), className: 'rogue', level });
  assert(savesAt(srdRogue(14)) === 'dex,int' && savesAt(srdRogue(15)) === 'dex,int,wis', `SRD rogue Slippery Mind adds only WIS at 15: ${savesAt(srdRogue(15))}`);

  const rng = autoLevel(refs, 'ranger-2024', 1).history[0];
  const always = deriveCharacter(rng, refs).spellcasting?.alwaysPrepared ?? [];
  assert(always.join() === 'hunters-mark', `ranger-2024 Favored Enemy keeps Hunter's Mark always prepared: ${always}`);
  assert(same(togglePrepared(rng, refs, 'hunters-mark'), rng.spellsPrepared), "an always-prepared spell cannot be unprepared");
  // A full prepared list (limit 2 at ranger 1) that includes Hunter's Mark still has room: it does not count.
  const rangerL1 = refs.spells.filter(sp => sp.classes.includes('ranger') && sp.level === 1 && sp.id !== 'hunters-mark').map(sp => sp.id);
  const full = { ...rng, spellsKnown: [...rangerL1], spellsPrepared: ['hunters-mark', rangerL1[0], rangerL1[1]] };
  assert(rangerL1.length >= 3 && togglePrepared(full, refs, rangerL1[2]).length === full.spellsPrepared.length,
    'two non-always spells fill the ranger-1 prepared limit');
  const room = { ...full, spellsPrepared: ['hunters-mark', rangerL1[0]] };
  assert(togglePrepared(room, refs, rangerL1[1]).includes(rangerL1[1]), 'Hunter\'s Mark does not count against the prepared limit');
  assert(!deriveCharacter({ ...emptyCharacter(), className: 'ranger', level: 5 }, refs).spellcasting?.alwaysPrepared.length, 'SRD ranger has no always-prepared spells');
}

// ---- 2024 Sorcerer, Warlock, Wizard (T07): auto-level 1-20 with nothing left open; slots (pact for the warlock),
// prepared counts, metamagic/invocation picks and resources match the PHB24 tables; the SRD classes stay as they were.
{
  const CHECK_LEVELS = [1, 5, 11, 17, 20];
  const FULL: Record<number, string> = { 1: '2,0', 5: '4,3,2,0', 11: '4,3,3,3,2,1,0', 17: '4,3,3,3,2,1,1,1,1', 20: '4,3,3,3,3,2,2,1,1' };
  // Pact Magic: slot count x slot level.
  const PACT: Record<number, string> = { 1: '1x1', 5: '2x3', 11: '3x5', 17: '4x5', 20: '4x5' };
  const PREP: Record<string, number[]> = { 'sorcerer-2024': [2, 9, 16, 19, 22], 'warlock-2024': [2, 6, 11, 14, 15], 'wizard-2024': [4, 9, 16, 22, 25] };
  const usesAt = (c: CharacterData | undefined, id: string) => c ? deriveCharacter(c, refs).features.find(f => f.id === id)?.uses?.max : undefined;
  const runs: Record<string, ReturnType<typeof autoLevel>> = {};
  for (const id of ['sorcerer-2024', 'warlock-2024', 'wizard-2024']) {
    const cls = refs.classes.find(x => x.id === id);
    assert(!!cls && cls.book === 'phb24' && cls.spellList === id.replace('-2024', '') && !cls.masteries && cls.subclassLevel === 3, `${id} loads (phb24, SRD spell list, no masteries, subclass at 3)`);
    if (!cls) continue;
    const run = autoLevel(refs, id, 20);
    runs[id] = run;
    assert(run.history.length === 20 && run.missing.every(m => !m.items.length), `${id} auto-levels to 20 with no missing choices: ${JSON.stringify(run.missing.filter(m => m.items.length))}`);
    CHECK_LEVELS.forEach((l, i) => {
      const c = run.history[l - 1];
      if (!c) return;
      const slots = deriveCharacter(c, refs).spellcasting?.slots ?? [];
      if (id === 'warlock-2024') {
        const lvl = slots.findIndex(n => n > 0) + 1;
        assert(`${slots[lvl - 1]}x${lvl}` === PACT[l] && slots.filter(n => n > 0).length === 1, `${id} level ${l} pact slots ${PACT[l]}: ${slots}`);
      } else assert(slots.slice(0, FULL[l].split(',').length).join() === FULL[l], `${id} level ${l} slots ${FULL[l]}: ${slots}`);
      assert(preparedCount(c, refs, l) === PREP[id][i], `${id} level ${l} prepares ${PREP[id][i]}: ${preparedCount(c, refs, l)}`);
    });
    const at19 = run.history[18];
    assert(!!at19 && at19.levels.some(r => r.level === 19 && Object.values(r.featPicks ?? {}).some(f => refs.feats.find(x => x.id === f)?.category === 'epic-boon')), `${id} takes an Epic Boon at 19`);
    assert(run.history[3]?.levels.some(r => r.level === 4 && r.asi) === true && !run.history[18]?.levels.some(r => r.level === 19 && r.asi), `${id} ASI at 4, none at 19`);
  }

  const sor = runs['sorcerer-2024'];
  if (sor?.history.length === 20) {
    const sorcerer24 = refs.classes.find(x => x.id === 'sorcerer-2024')!;
    assert(CHECK_LEVELS.every(l => usesAt(sor.history[l - 1], 'sorcerer-2024-innate-sorcery-1') === 2), 'Innate Sorcery twice per long rest');
    const sp = CHECK_LEVELS.map(l => usesAt(sor.history[l - 1], 'sorcerer-2024-font-of-magic-2') ?? 0).join();
    assert(sp === '0,5,11,17,20', `Sorcery points = sorcerer level from 2: ${sp}`);
    const mm = [1, 2, 9, 10, 16, 17, 20].map(l => chosenOptions(sor.history[l - 1], sorcerer24, 'metamagic-2024').length).join();
    assert(mm === '0,2,2,4,4,6,6', `Metamagic options 2 at 2, +2 at 10 and 17: ${mm}`);
    assert(usesAt(sor.history[4], 'sorcerer-2024-sorcerous-restoration-5') === 1 && usesAt(sor.history[3], 'sorcerer-2024-sorcerous-restoration-5') === undefined, 'Sorcerous Restoration once per long rest from 5');
    assert(refs.options.find(g => g.id === 'metamagic-2024')?.options.length === 10, 'metamagic-2024 has the 10 PHB24 options');
    const cantrips = (c: CharacterData) => c.spellsKnown.filter(s => refs.spells.find(x => x.id === s)?.level === 0).length;
    assert([1, 4, 10].map(l => cantrips(sor.history[l - 1])).join() === '4,5,6', `sorcerer cantrips 4/5/6: ${[1, 4, 10].map(l => cantrips(sor.history[l - 1]))}`);
  }

  const wl = runs['warlock-2024'];
  if (wl?.history.length === 20) {
    const warlock24 = refs.classes.find(x => x.id === 'warlock-2024')!;
    const inv = CHECK_LEVELS.map(l => chosenOptions(wl.history[l - 1], warlock24, 'eldritch-invocations-2024').length).join();
    assert(inv === '1,5,7,9,10', `Invocations known 1/5/7/9/10 at 1/5/11/17/20: ${inv}`);
    const avail1 = planLevel({ ...emptyCharacter(), className: 'warlock-2024' }, refs, 1, emptyDraft()).optionPicks[0]?.available.map(o => o.id) ?? [];
    assert(avail1.includes('pact-of-the-blade') && avail1.includes('pact-of-the-tome') && avail1.includes('armor-of-shadows') && !avail1.some(id => ['agonizing-blast', 'devil-s-sight', 'thirsting-blade'].includes(id)),
      `level 1 invocations: pacts and no-prereq ones only: ${avail1}`);
    const avail5 = planLevel(wl.history[3], refs, 5, emptyDraft()).optionPicks.find(p => p.group.id === 'eldritch-invocations-2024')?.available.map(o => o.id) ?? [];
    assert(avail5.includes('ascendant-step') && !avail5.includes('lifedrinker') && !avail5.includes('witch-sight'), `level 5 invocations respect level prereqs: ${avail5}`);
    assert(usesAt(wl.history[1], 'warlock-2024-magical-cunning-2') === 1 && usesAt(wl.history[8], 'warlock-2024-contact-patron-9') === 1, 'Magical Cunning and Contact Patron once per long rest');
    assert([11, 13, 15, 17].every(l => usesAt(wl.history[19], `warlock-2024-mystic-arcanum-${l}`) === 1), 'Mystic Arcanum 6th-9th once each per long rest');
  }

  const wz = runs['wizard-2024'];
  if (wz?.history.length === 20) {
    assert(wz.history[0].skillExpertise.length === 0 && wz.history[1].skillExpertise.length === 1, `Scholar: one expertise at 2: ${wz.history[1].skillExpertise}`);
    assert(usesAt(wz.history[0], 'wizard-2024-arcane-recovery-1') === 1 && usesAt(wz.history[19], 'wizard-2024-signature-spells-20') === 2, 'Arcane Recovery 1/long rest; Signature Spells 2');
    const leveled = (c: CharacterData) => c.spellsKnown.filter(s => (refs.spells.find(x => x.id === s)?.level ?? 0) > 0).length;
    assert(leveled(wz.history[0]) === 6 && leveled(wz.history[4]) === 14, `spellbook: 6 at 1, +2 per level: ${leveled(wz.history[0])}, ${leveled(wz.history[4])}`);
    assert(wz.history[4].spellsPrepared.length < wz.history[4].spellsKnown.length, 'spellbook additions are not auto-prepared');
  }

  const srd3 = ['sorcerer', 'warlock', 'wizard'].map(id => refs.classes.find(x => x.id === id)!);
  assert(srd3.map(x => `${x.subclassLevel}${x.caster}${x.book ?? ''}${x.spellList ?? ''}${x.spellcasting?.prepared ? 'P' : ''}`).join() === '1full,1pact,2full', `SRD sorcerer/warlock/wizard unchanged: ${srd3.map(x => x.subclassLevel + x.caster)}`);
  assert(!refs.options.find(g => g.id === 'metamagic')?.options.some(o => o.id === 'seeking-spell'), 'SRD metamagic group unchanged');
}

// ---- T06 option prerequisites: 2024 pacts are invocations (prereq.pact met by a chosen option id), prereq.option,
// repeatable options. SRD pact-boon behaviour is covered by tools/levelup-check.ts.
{
  const run = autoLevel(refs, 'warlock-2024', 11).history;
  const invAt = (c: CharacterData, level: number) => planLevel(c, refs, level, emptyDraft()).optionPicks.find(p => p.group.id === 'eldritch-invocations-2024')?.available.map(o => o.id) ?? [];
  const withOptions = (c: CharacterData, fid: string, ids: string[]) => ({ ...c, levels: c.levels.map(r => (r.options?.[fid] ? { ...r, options: { ...r.options, [fid]: ids } } : r)) });
  const c4 = run[3];
  const noBlade = withOptions(c4, 'warlock-2024-eldritch-invocations-1', ['armor-of-shadows']);
  const blade = withOptions(c4, 'warlock-2024-eldritch-invocations-1', ['pact-of-the-blade']);
  assert(!!c4 && !invAt(noBlade, 5).includes('thirsting-blade') && invAt(blade, 5).includes('thirsting-blade'), `warlock-2024 Thirsting Blade available at 5 only after Pact of the Blade: ${invAt(blade, 5)}`);
  const draftBlade = { ...emptyDraft(), options: { 'warlock-2024-eldritch-invocations-1': ['pact-of-the-blade'] } };
  assert(planLevel({ ...emptyCharacter(), className: 'warlock-2024' }, refs, 1, draftBlade).optionPicks.length > 0, 'warlock-2024 level 1 offers invocations');
  // Devouring Blade (12) needs Thirsting Blade as well as the pact.
  const c11 = run[10];
  const blade11 = c11 && withOptions(c11, 'warlock-2024-eldritch-invocations-1', ['pact-of-the-blade']);
  const thirst11 = blade11 && withOptions(blade11, 'warlock-2024-eldritch-invocations-5', ['thirsting-blade', ...(c11.levels.find(r => r.options?.['warlock-2024-eldritch-invocations-5'])?.options?.['warlock-2024-eldritch-invocations-5'] ?? []).filter(id => id !== 'thirsting-blade').slice(0, 1)]);
  assert(!!blade11 && !invAt(blade11, 12).includes('devouring-blade') && invAt(thirst11!, 12).includes('devouring-blade'), `Devouring Blade needs Thirsting Blade: ${invAt(thirst11!, 12)}`);
  // Repeatable invocations stay on offer after being taken; others do not.
  const ago = withOptions(blade, 'warlock-2024-eldritch-invocations-2', ['agonizing-blast', 'armor-of-shadows']);
  assert(invAt(ago, 5).includes('agonizing-blast') && !invAt(ago, 5).includes('armor-of-shadows'), `Agonizing Blast repeatable, Armor of Shadows not: ${invAt(ago, 5)}`);
}

// ---- 2024 Bard, Cleric, Druid (T06): auto-level 1-20 with nothing open; slots, prepared counts, cantrips and
// resources follow the PHB24 tables at 1, 5, 11, 17, 20; Divine Order / Primal Order grant proficiencies; SRD unchanged.
{
  const CHECK_LEVELS = [1, 5, 11, 17, 20];
  const FULL_SLOTS: Record<number, string> = { 1: '2,0', 5: '4,3,2,0', 11: '4,3,3,3,2,1,0', 17: '4,3,3,3,2,1,1,1,1', 20: '4,3,3,3,3,2,2,1,1' };
  const PREP: Record<number, number> = { 1: 4, 5: 9, 11: 16, 17: 19, 20: 22 };
  const CANTRIPS: Record<string, string> = { 'bard-2024': '2,3,4,4,4', 'cleric-2024': '3,4,5,5,5', 'druid-2024': '2,3,4,4,4' };
  const usesAt = (c: CharacterData, id: string) => deriveCharacter(c, refs).features.find(f => f.id === id)?.uses?.max;
  const cantripsOf = (c: CharacterData) => c.spellsKnown.filter(id => refs.spells.find(x => x.id === id)?.level === 0).length;
  const runs: Record<string, CharacterData[]> = {};
  for (const id of ['bard-2024', 'cleric-2024', 'druid-2024']) {
    const cls = refs.classes.find(x => x.id === id);
    assert(!!cls && cls.book === 'phb24' && cls.caster === 'full' && cls.spellList === id.replace('-2024', '') && !cls.masteries, `${id} loads (phb24, full caster on its SRD list, no masteries)`);
    if (!cls) continue;
    const run = autoLevel(refs, id, 20);
    runs[id] = run.history;
    assert(run.history.length === 20 && run.missing.every(m => !m.items.length), `${id} auto-levels to 20 with no missing choices: ${JSON.stringify(run.missing.filter(m => m.items.length))}`);
    if (run.history.length < 20) continue;
    for (const l of CHECK_LEVELS) {
      const c = run.history[l - 1];
      const slots = deriveCharacter(c, refs).spellcasting?.slots ?? [];
      assert(slots.slice(0, FULL_SLOTS[l].split(',').length).join() === FULL_SLOTS[l], `${id} level ${l} slots ${FULL_SLOTS[l]}: ${slots}`);
      assert(preparedCount(c, refs, l) === PREP[l], `${id} level ${l} prepares ${PREP[l]}: ${preparedCount(c, refs, l)}`);
    }
    // Thaumaturge / Magician add one cantrip beyond the table; the auto-leveler takes the first option.
    const extra = id === 'druid-2024' ? 1 : 0;
    assert(CHECK_LEVELS.map(l => cantripsOf(run.history[l - 1]) - extra).join() === CANTRIPS[id], `${id} cantrips at 1/5/11/17/20 ${CANTRIPS[id]}: ${CHECK_LEVELS.map(l => cantripsOf(run.history[l - 1]))}`);
    assert(run.history[18].levels.some(r => r.level === 19 && Object.values(r.featPicks ?? {}).some(f => refs.feats.find(x => x.id === f)?.category === 'epic-boon')), `${id} takes an Epic Boon at 19`);
    assert(run.history[3].levels.some(r => r.level === 4 && r.asi) && run.history[15].levels.some(r => r.level === 16 && r.asi), `${id} ASI at 4 and 16`);
  }

  const bard = runs['bard-2024'];
  if (bard?.length === 20) {
    const chaMod = deriveCharacter(bard[0], refs).mods.cha;
    assert(usesAt(bard[0], 'bard-2024-bardic-inspiration-1') === Math.max(1, chaMod), `Bardic Inspiration uses = CHA modifier: ${usesAt(bard[0], 'bard-2024-bardic-inspiration-1')}`);
    assert(bard[1].skillExpertise.length === 2 && bard[8].skillExpertise.length === 4, `bard expertise 2 at 2, 4 at 9: ${bard[1].skillExpertise.length}, ${bard[8].skillExpertise.length}`);
    const d2 = deriveCharacter(bard[1], refs), d1 = deriveCharacter(bard[0], refs);
    const untrained = SKILLS_UNTRAINED(bard[1]);
    assert(d2.skills[untrained].value === d2.mods[d2.skills[untrained].ability] + 1 && d1.skills[untrained].value === d1.mods[d1.skills[untrained].ability], `bard-2024 Jack of All Trades from 2 (effect): ${untrained} ${d1.skills[untrained].value} -> ${d2.skills[untrained].value}`);
    // Magical Secrets: wizard-only spells join the bard's picks from 10.
    const wizOnly = (sp: { classes: string[] }) => sp.classes.includes('wizard') && !sp.classes.includes('bard');
    const poolAt = (l: number) => planLevel(bard[l - 2], refs, l, emptyDraft()).spellPicks.flatMap(p => p.pool);
    assert(!poolAt(9).some(wizOnly) && poolAt(10).some(wizOnly), 'Magical Secrets: wizard spells offered from bard level 10');
    assert(!(deriveCharacter(bard[18], refs).spellcasting?.alwaysPrepared ?? []).length && deriveCharacter(bard[19], refs).spellcasting?.alwaysPrepared.includes('power-word-kill') === true, 'Words of Creation: Power Word Kill always prepared at 20');
    const leveled = (c: CharacterData) => c.spellsKnown.filter(sp => (refs.spells.find(x => x.id === sp)?.level ?? 0) > 0).length;
    assert(leveled(bard[0]) === 4 && bard.every((c, i) => leveled(c) <= refs.classes.find(x => x.id === 'bard-2024')!.spellcasting!.prepared![i]), `bard spells known follow the prepared column: ${bard.map(leveled)}`);
  }

  const cleric = runs['cleric-2024'];
  if (cleric?.length === 20) {
    const cd = (l: number) => usesAt(cleric[l - 1], 'cleric-2024-channel-divinity-2');
    assert(cd(2) === 2 && cd(6) === 3 && cd(17) === 3 && cd(18) === 4, `Channel Divinity 2/3/4 at 2/6/18: ${[cd(2), cd(6), cd(18)]}`);
    assert(usesAt(cleric[9], 'cleric-2024-divine-intervention-10') === 1, 'Divine Intervention once per long rest');
    const prot = deriveCharacter(cleric[0], refs);
    assert(chosenOptions(cleric[0], refs.classes.find(x => x.id === 'cleric-2024')!, 'divine-order').join() === 'protector' && prot.armorProfs.includes('heavy') && prot.weaponProfs.includes('martial'), `Divine Order Protector grants heavy armor and martial weapons: ${prot.armorProfs} / ${prot.weaponProfs}`);
    const thaumDraft = { ...emptyDraft(), options: { 'cleric-2024-divine-order-1': ['thaumaturge'] } };
    const tp = planLevel({ ...emptyCharacter(), className: 'cleric-2024' }, refs, 1, thaumDraft).spellPicks;
    assert(tp.length === 1 && tp[0].pool.every(sp => sp.level === 0 && sp.classes.includes('cleric')), `Thaumaturge offers one cleric cantrip: ${tp.map(p => p.label)}`);
    const thaum = deriveCharacter({ ...cleric[0], levels: cleric[0].levels.map(r => (r.level === 1 ? { ...r, options: { ...r.options, 'cleric-2024-divine-order-1': ['thaumaturge'] } } : r)) }, refs);
    assert(!thaum.armorProfs.includes('heavy') && !thaum.weaponProfs.includes('martial'), 'Thaumaturge grants no heavy armor or martial weapons');
    assert(planLevel(cleric[5], refs, 7, emptyDraft()).optionPicks.find(p => p.group.id === 'blessed-strikes')?.available.length === 2, 'Blessed Strikes offers Divine Strike or Potent Spellcasting at 7');
  }

  const druid = runs['druid-2024'];
  if (druid?.length === 20) {
    const ws = (l: number) => usesAt(druid[l - 1], 'druid-2024-wild-shape-2');
    assert(ws(2) === 2 && ws(5) === 2 && ws(6) === 3 && ws(16) === 3 && ws(17) === 4 && ws(20) === 4, `Wild Shape 2/3/4 at 2/6/17: ${[ws(2), ws(6), ws(17)]}`);
    const warden = deriveCharacter({ ...druid[0], levels: druid[0].levels.map(r => (r.level === 1 ? { ...r, options: { ...r.options, 'druid-2024-primal-order-1': ['warden'] } } : r)) }, refs);
    assert(warden.armorProfs.includes('medium') && warden.weaponProfs.includes('martial') && !warden.armorProfs.includes('heavy'), `Primal Order Warden grants medium armor and martial weapons: ${warden.armorProfs} / ${warden.weaponProfs}`);
    const magician = deriveCharacter(druid[0], refs);
    assert(!magician.armorProfs.includes('medium') && !magician.weaponProfs.includes('martial'), 'Magician grants no medium armor or martial weapons');
    assert(planLevel(druid[5], refs, 7, emptyDraft()).optionPicks.find(p => p.group.id === 'elemental-fury')?.available.length === 2, 'Elemental Fury offers Potent Spellcasting or Primal Strike at 7');
  }

  // SRD classes unchanged; SRD Jack of All Trades now comes from the effect table.
  for (const id of ['bard', 'cleric', 'druid']) {
    const x = refs.classes.find(k => k.id === id)!;
    assert(!x.book && !x.spellList && !x.masteries && !x.spellcasting?.prepared, `SRD ${id} keeps its shape`);
  }
  const srdBard = deriveCharacter({ ...emptyCharacter(), className: 'bard', level: 2, baseScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 } }, refs);
  assert(srdBard.checks.str === 1 && srdBard.skills.athletics.value === 1, `SRD bard Jack of All Trades still applies: ${srdBard.checks.str}`);
}
// ---- T09. Index feats: categories, prerequisites, ASI picker with real data, and feat ability increases.
{
  const feat = (id: string) => refs.feats.find(f => f.id === id);
  const exFeats = refs.feats.filter(f => f.book);
  assert(exFeats.every(f => !!f.category), `every expanded feat has a category: ${exFeats.filter(f => !f.category).map(f => f.id)}`);
  const boons = exFeats.filter(f => f.category === 'epic-boon'), general = exFeats.filter(f => f.category === 'general');
  assert(boons.length === 12 && boons.every(f => f.prereq?.level === 19 && f.asi?.max === 30 && f.asi.abilities.length === 6), `epic boons: level 19, +1 any ability to 30: ${boons.filter(f => f.prereq?.level !== 19 || f.asi?.max !== 30).map(f => f.id)}`);
  assert(general.length === 38 && general.every(f => f.prereq?.level === 4 && !!f.asi && (f.asi.max ?? 20) === 20), `general feats: level 4 with a +1 capped at 20: ${general.filter(f => f.prereq?.level !== 4 || !f.asi).map(f => f.id)}`);
  assert(exFeats.filter(f => f.category === 'fighting-style').length === 10, 'ten fighting-style feats');
  const originIds = ['alert', 'crafter', 'healer', 'lucky', 'magic-initiate-cleric', 'magic-initiate-druid', 'magic-initiate-wizard', 'musician', 'savage-attacker', 'skilled', 'tavern-brawler', 'tough',
    'strixhaven-initiate', 'strike-of-the-giants', 'rune-carver-apprentice', 'squire-of-solamnia', 'initiate-of-high-sorcery', 'scion-of-the-outer-planes'];
  assert(originIds.every(id => feat(id)?.category === 'origin' && !feat(id)?.asi), `origin feats resolve, no ability increase: ${originIds.filter(id => feat(id)?.category !== 'origin')}`);
  assert(feat('grappler-2024')?.category === 'general' && !feat('grappler')?.asi && !feat('grappler')?.category, 'SRD Grappler unchanged beside grappler-2024');
  assert(feat('keen-mind')?.prereq?.ability === 'int' && feat('keen-mind')?.prereq?.min === 13, 'Keen Mind needs INT 13');

  // ASI picker with real data.
  const f24 = refs.classes.find(x => x.id === 'fighter-2024')!, w24 = refs.classes.find(x => x.id === 'wizard-2024') ?? refs.classes.find(x => x.id === 'wizard')!;
  const offer = (cls: ClassDef, level: number) => new Set(asiFeats(refs, cls, undefined, level).map(x => x.id));
  const o4 = offer(f24, 4), o19 = offer(f24, 19), w4 = offer(w24, 4);
  assert(o4.has('actor') && o4.has('grappler-2024') && !o4.has('alert') && !o4.has('boon-of-fate'), 'real data: level 4 ASI offers general feats, no origin feats or boons');
  assert(o19.has('boon-of-fate') && !o19.has('magic-initiate-wizard'), 'real data: boons from 19, origin never');
  assert(o4.has('archery-2024') && !w4.has('archery-2024') && w4.has('actor'), 'real data: fighting-style feats only with Fighting Style');

  // Feat ability increases.
  const base = (cls: string, level: number, scores: Partial<Record<Ability, number>>, levels: CharacterData['levels'] = []): CharacterData =>
    ({ ...emptyCharacter(), className: cls, level, race: 'none', baseScores: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10, ...scores }, levels });
  const wiz3 = base('wizard', 3, { int: 16 });
  const take = (c: CharacterData, extra: Partial<LevelDraft>) => {
    // autoDraft fills this level's other picks (wizard spells) so only the feat choice is under test.
    const draft: LevelDraft = { ...autoDraft(c, refs, 4), asiMode: 'feat', ...extra };
    const missing = missingChoices(c, refs, planLevel(c, refs, 4, draft), draft);
    return { missing, next: missing.length ? c : commitLevel(c, refs, draft) };
  };
  const km = take(wiz3, { feat: 'keen-mind' });
  assert(!km.missing.includes('Feat') && !km.missing.includes('Feat ability'), `fixed half-feat needs no ability choice: ${km.missing}`);
  assert(finalScores(km.next, refs).int === 17, `Keen Mind +1 INT: ${finalScores(km.next, refs).int}`);
  assert(take(wiz3, { feat: 'athlete' }).missing.includes('Feat ability'), 'Athlete (STR or DEX) asks for the ability');
  assert(take(wiz3, { feat: 'athlete', featAsi: { athlete: 'int' } }).missing.includes('Feat ability'), 'Athlete refuses an ability outside STR/DEX');
  const ath = take(wiz3, { feat: 'athlete', featAsi: { athlete: 'dex' } });
  assert(!ath.missing.includes('Feat ability') && finalScores(ath.next, refs).dex === 11 && ath.next.levels.at(-1)?.featAsi?.athlete === 'dex', `Athlete +1 DEX recorded: ${JSON.stringify(ath.next.levels.at(-1))}`);
  const res = take(wiz3, { feat: 'resilient', featAsi: { resilient: 'con' } });
  assert(deriveCharacter(res.next, refs).saves.con.proficient && finalScores(res.next, refs).con === 11, 'Resilient: +1 CON and CON save proficiency');
  assert(finalScores(base('wizard', 4, { int: 20 }, [{ level: 4, feat: 'keen-mind' }]), refs).int === 20, 'half-feat increase capped at 20');
  const boonFid = 'barbarian-2024-epic-boon-19';
  const boonRec = (ab: Ability) => ({ level: 19, featPicks: { [boonFid]: 'boon-of-fate' }, featAsi: { 'boon-of-fate': ab } });
  assert(finalScores(base('barbarian-2024', 19, { wis: 20 }, [boonRec('wis')]), refs).wis === 21, 'epic boon raises a score past 20');
  // Primal Champion (scoreBonus) applies after feat increases: a capped half-feat does not undo it.
  const champ = finalScores(base('barbarian-2024', 20, { str: 20 }, [{ level: 4, feat: 'athlete', featAsi: { athlete: 'str' } }]), refs);
  assert(champ.str === 24, `half-feat at 20 then Primal Champion +4: ${champ.str}`);
  const champBoon = finalScores(base('barbarian-2024', 20, { con: 18 }, [boonRec('con')]), refs);
  assert(champBoon.con === 23, `boon +1 then Primal Champion +4 (CON 18 -> 23): ${champBoon.con}`);
  // Epic boon picked through a feature also needs its ability.
  const b18 = base('barbarian-2024', 18, { str: 16 });
  const bDraft: LevelDraft = { ...emptyDraft(), hp: 7, asiMode: 'asi', featPicks: { [boonFid]: 'boon-of-fate' } };
  const bMissing = missingChoices(b18, refs, planLevel(b18, refs, 19, bDraft), bDraft);
  assert(bMissing.some(m => m.endsWith('ability') && m !== 'Feat ability'), `epic boon pick asks for its ability: ${bMissing}`);
  refuses('feat', { name: 'F', description: 'd', asi: { abilities: ['luck'] } }, 'asi.abilities', 'feat asi with unknown ability');
  // SRD feat taken: no increase.
  assert(finalScores(base('fighter', 4, { str: 14 }, [{ level: 4, feat: 'grappler' }]), refs).str === 14, 'SRD Grappler grants no increase');
}

// ---- T08 spells: expanded spells keep SRD entries untouched, `-2024` ids shadow an SRD name, class lists are
// SRD + expanded (the -2024 classes through spellList, the Artificer through tags + overlay), and the 2024
// always-prepared features name real spells.
{
  type SpellRow = ContentDataMap['spell'];
  // spells.json holds, in import order: 104 SRD spells (no book), 209 index spells, then the sourcebook scans (tools/books/spells.py).
  const spellRows = JSON.parse(readFileSync(join(SEED, 'spells.json'), 'utf8')) as SpellRow[];
  // SRD = no book. The index spells follow them; nothing marks where the index ends and the scans begin, so that boundary stays a count.
  const srdSpells = spellRows.filter(s => !s.book);
  const INDEX_SPELLS = 209;
  const expSpells = spellRows.slice(srdSpells.length, srdSpells.length + INDEX_SPELLS);
  const bookSpells = spellRows.slice(srdSpells.length + INDEX_SPELLS);
  assert(srdSpells.every(s => !s.book) && [...expSpells, ...bookSpells].every(s => !!s.book), 'spells.json: SRD spells carry no book, every later spell does');
  const srdIds = new Set(srdSpells.map(s => s.id));
  const srdByName = new Map(srdSpells.map(s => [s.name.toLowerCase(), s.id]));
  const ids = (xs: { id: string }[]) => xs.map(x => x.id).sort().join();

  // Catches the collision rule broken either way: a -2024 id must shadow an SRD spell of the same name; a plain id must not.
  for (const s of [...expSpells, ...bookSpells]) {
    assert(!!s.book && !srdIds.has(s.id), `expanded spell ${s.id} has a book and a non-SRD id`);
    const srdTwin = srdByName.get(s.name.toLowerCase());
    // A -2024 twin of a non-SRD 2014 spell (Command, Slow...) shadows its phb14 entry instead.
    const phb14Twin = expSpells.find(x => x.book === 'phb14' && x.name === s.name)?.id;
    if (s.id.endsWith('-2024')) assert((srdTwin ?? phb14Twin) === s.id.slice(0, -5), `${s.id} shadows the SRD or phb14 spell named ${s.name}`);
    else assert(srdTwin === undefined, `${s.id} collides with SRD ${srdTwin} and needs a -2024 id`);
  }
  assert(expSpells.length === 209 && expSpells.filter(s => s.id.endsWith('-2024')).length === 65, `118 index spells (Booming Blade is SRD) + 5 follow-ups + 83 evolutionist list spells (phb14 50, xgte 18, evo32 15) + 4 phb14 twins of phb24-only spells (T05 R2): ${expSpells.length}`);
  // Catches a phb24-only spell keyed on the base id (no 2014 entry to offer) or a twin pair whose editions are swapped.
  for (const id of ['armor-of-agathys', 'bigbys-hand', 'command', 'slow']) {
    assert(expSpells.find(s => s.id === id)?.book === 'phb14' && expSpells.find(s => s.id === id + '-2024')?.book === 'phb24', `T05 R2: ${id} is phb14, ${id}-2024 is phb24`);
  }

  // Catches a lost artificer tag: Artificer list = tagged expanded spells + SRD spells tagged artificer in spells.json +
  // -2024 twins of artificer SRD spells (a twin inherits its original's classes).
  const art = refs.classes.find(c => c.id === 'artificer')!;
  const srdHas = (s: SpellRow, cls: string) => { const o = srdSpells.find(x => x.id === s.id.slice(0, -5)); return !!o && s.id.endsWith('-2024') && (o.classes.includes(cls)); };
  const artWant = [...[...expSpells, ...bookSpells].filter(s => s.classes.includes('artificer') || srdHas(s, 'artificer')), ...srdSpells.filter(s => s.classes.includes('artificer'))];
  assert(ids(refs.spells.filter(s => onClassList(s, art))) === ids(artWant) && artWant.some(s => s.id === 'green-flame-blade'), `Artificer list = expanded artificer spells + tagged SRD spells: ${artWant.length}`);
  // Catches a -2024 class whose spellList misses the expanded spells (or picks up another class's).
  for (const c of refs.classes.filter(k => k.id.endsWith('-2024') && k.spellList)) {
    const want = [...srdSpells, ...expSpells, ...bookSpells].filter(s => s.classes.includes(c.spellList!) || srdHas(s, c.spellList!));
    assert(ids(refs.spells.filter(s => onClassList(s, c))) === ids(want) && want.some(s => expSpells.includes(s)), `${c.id} list = SRD ${c.spellList} list + expanded ${c.spellList} spells (${want.length})`);
  }

  // Catches the follow-up features pointing at missing spells or not reaching the sheet at their level.
  const feat = (cls: string, fid: string) => refs.classes.find(c => c.id === cls)!.progression!.find(f => f.id === fid)?.alwaysPrepared ?? [];
  assert(feat('paladin-2024', 'paladin-2024-paladins-smite-2').join() === 'divine-smite', 'Paladin\'s Smite: Divine Smite always prepared');
  assert(feat('paladin-2024', 'paladin-2024-faithful-steed-5').join() === 'find-steed', 'Faithful Steed: Find Steed always prepared');
  assert(feat('warlock-2024', 'warlock-2024-contact-patron-9').join() === 'contact-other-plane', 'Contact Patron: Contact Other Plane always prepared');
  assert(feat('bard-2024', 'bard-2024-words-of-creation-20').includes('power-word-heal'), 'Words of Creation: Power Word Heal always prepared');
  assert(feat('druid-2024', 'druid-2024-druidic-1').join() === 'speak-with-animals', 'Druidic: Speak with Animals always prepared');
  for (const id of ['divine-smite', 'find-steed', 'power-word-heal', 'speak-with-animals', 'find-familiar', 'contact-other-plane']) {
    assert(refs.spells.some(s => s.id === id), `follow-up spell ${id} loaded`);
  }
  const alwaysAt = (cls: string, level: number) => deriveCharacter(autoLevel(refs, cls, level).history[level - 1], refs).spellcasting?.alwaysPrepared ?? [];
  const pal = alwaysAt('paladin-2024', 5);
  assert(pal.includes('divine-smite') && pal.includes('find-steed'), `paladin-2024 level 5 always prepares Divine Smite and Find Steed: ${pal}`);
  assert(!alwaysAt('paladin-2024', 4).includes('find-steed'), 'Find Steed not prepared before level 5');
  assert(alwaysAt('warlock-2024', 9).includes('contact-other-plane'), 'warlock-2024 level 9 always prepares Contact Other Plane');
  assert(alwaysAt('druid-2024', 1).includes('speak-with-animals'), 'druid-2024 level 1 always prepares Speak with Animals');
  const bard20 = alwaysAt('bard-2024', 20);
  assert(bard20.includes('power-word-heal') && bard20.includes('power-word-kill'), `bard-2024 level 20 always prepares both power words: ${bard20}`);
}

// ---- T10. Index subclasses of Barbarian, Bard, Cleric, Druid, Fighter attach to the -2024 classes, level 1-20 with
// nothing open, and their automation (always-prepared spells, uses tables, armor, restricted choices) reaches the sheet.
{
  const T10: Record<string, number> = { 'barbarian-2024': 10, 'bard-2024': 9, 'cleric-2024': 14, 'druid-2024': 9, 'fighter-2024': 9 };
  const srdSubIds = new Set(refs.classes.filter(c => !c.book).flatMap(c => (c.subclasses ?? []).map(s => s.id)));
  const allFeatureIds = refs.classes.flatMap(c => (c.subclasses ?? []).flatMap(s => s.features.map(f => f.id)));
  assert(new Set(allFeatureIds).size === allFeatureIds.length, 'subclass feature ids are unique across every class');
  for (const [cid, n] of Object.entries(T10)) {
    const subs = refs.classes.find(c => c.id === cid)?.subclasses ?? [];
    // Catches a wrong classId (rows silently dropped) or a missing/invalid book.
    assert(subs.length === n && subs.every(s => !!findSource(s.book ?? '')), `${cid} has ${n} expanded subclasses with a cited book: ${subs.length}`);
    assert(subs.every(s => !srdSubIds.has(s.id)), `${cid} subclass ids do not collide with SRD subclass ids`);
    for (const s of subs) {
      const run = autoLevel(refs, cid, 20, { subclass: s.id });
      assert(run.history.length === 20 && run.missing.every(m => !m.items.length) && run.history[19].subclass === s.id, `${cid}/${s.id} auto-levels to 20 with nothing open: ${JSON.stringify(run.missing.filter(m => m.items.length))}`);
      // Catches always-prepared ids that do not exist or that appear before the feature's level.
      for (const f of s.features.filter(x => x.alwaysPrepared?.length)) {
        assert(f.alwaysPrepared!.every(id => refs.spells.some(sp => sp.id === id)), `${f.id} always-prepared spells exist: ${f.alwaysPrepared}`);
        if (run.history.length < 20 || !refs.classes.find(c => c.id === cid)!.spellcasting) continue;
        const ap = (l: number) => deriveCharacter(run.history[l - 1], refs).spellcasting?.alwaysPrepared ?? [];
        assert(f.alwaysPrepared!.every(id => ap(f.level).includes(id)) && (f.level === 3 || !f.alwaysPrepared!.every(id => ap(f.level - 1).includes(id))), `${f.id} spells always prepared from level ${f.level}`);
      }
    }
  }
  const run = (cid: string, sub: string, l = 20) => autoLevel(refs, cid, l, { subclass: sub }).history;
  const usesOf = (c: CharacterData, fid: string) => deriveCharacter(c, refs).features.find(f => f.id === fid)?.uses?.max;
  // Uses tables index by class level: Battle Master dice 4/5/6, Psi Warrior dice 4..12, Zealot d12 pool 4..7.
  const bm = run('fighter-2024', 'battle-master');
  assert([3, 6, 7, 14, 15].map(l => usesOf(bm[l - 1], 'battle-master-combat-superiority-3')).join() === '4,4,5,5,6', `Battle Master superiority dice 4/5/6 at 3/7/15: ${[3, 7, 15].map(l => usesOf(bm[l - 1], 'battle-master-combat-superiority-3'))}`);
  const psi = run('fighter-2024', 'psi-warrior');
  assert([3, 5, 9, 13, 17].map(l => usesOf(psi[l - 1], 'psi-warrior-psionic-power-3')).join() === '4,6,8,10,12', 'Psi Warrior energy dice 4/6/8/10/12');
  const zea = run('barbarian-2024', 'path-of-the-zealot');
  assert([3, 6, 12, 17].map(l => usesOf(zea[l - 1], 'path-of-the-zealot-warrior-of-the-gods-3')).join() === '4,5,6,7', 'Warrior of the Gods pool 4/5/6/7');
  // Champion's Additional Fighting Style grants a fighting-style feat at 7 (featChoice on a subclass feature).
  const ch = run('fighter-2024', 'champion-2024', 7);
  const pick7 = ch[6].levels.find(r => r.level === 7)?.featPicks?.['champion-2024-additional-fighting-style-7'];
  assert(refs.feats.find(f => f.id === pick7)?.category === 'fighting-style', `Champion takes a Fighting Style feat at 7: ${pick7}`);
  // Restricted option choice: College of Swords offers only Dueling or Two-Weapon Fighting.
  const sw = run('bard-2024', 'college-of-swords', 2);
  const swPick = planLevel(sw[1], refs, 3, { ...emptyDraft(), subclass: 'college-of-swords' }).optionPicks.find(p => p.feature.id === 'college-of-swords-fighting-style-3');
  assert(swPick?.available.map(o => o.id).sort().join() === 'dueling,two-weapon-fighting', `College of Swords fighting style limited to Dueling/TWF: ${swPick?.available.map(o => o.id)}`);
  // Armor grants from subclass features reach the sheet only at the subclass level.
  const val = run('bard-2024', 'college-of-valor', 3);
  const v2 = deriveCharacter(val[1], refs), v3 = deriveCharacter(val[2], refs);
  assert(!v2.armorProfs.includes('medium') && v3.armorProfs.includes('medium') && v3.armorProfs.includes('shields'), `Valor Martial Training: medium armor and shields at 3: ${v3.armorProfs}`);
  const forge = deriveCharacter(run('cleric-2024', 'forge-domain', 3)[2], refs);
  assert(forge.armorProfs.includes('heavy'), 'Forge Domain grants heavy armor at 3');
  // Lore: three skills at 3 and two extra spells at 6 (grants outside the prepared column).
  const lore = run('bard-2024', 'college-of-lore', 6);
  assert(lore[2].skillProfs.length === lore[1].skillProfs.length + 3, `Lore Bonus Proficiencies: three skills at 3: ${lore[1].skillProfs.length} -> ${lore[2].skillProfs.length}`);
  assert(planLevel(lore[4], refs, 6, { ...emptyDraft() }).spellPicks.some(p => p.label.startsWith('Magical Discoveries') && p.required === 2), 'Lore Magical Discoveries offers two spells at 6');
  // Domain spells follow the 2024 schedule (3/5/7/9) and prefer the -2024 spell variant.
  const life = run('cleric-2024', 'life-domain', 5);
  const lap = (l: number) => deriveCharacter(life[l - 1], refs).spellcasting?.alwaysPrepared ?? [];
  assert(!lap(2).length && lap(3).includes('cure-wounds-2024') && !lap(3).includes('revivify-2024') && lap(5).includes('revivify-2024'), `Life Domain spells at 3 and 5: ${lap(3)} / ${lap(5)}`);
}

// ---- T11. Index subclasses of Monk, Paladin, Ranger, Rogue, Sorcerer, Warlock, Wizard attach to the -2024 classes,
// level 1-20 with nothing open; engine effects (draconic-resilience, aura-of-protection, unarmored-defense-cha,
// FeatureDef.weapons, spellLists) and uses tables reach the sheet; the SRD equivalents keep their behaviour.
{
  const T11: Record<string, number> = { 'monk-2024': 11, 'paladin-2024': 9, 'ranger-2024': 8, 'rogue-2024': 9, 'sorcerer-2024': 8, 'warlock-2024': 9, 'wizard-2024': 13 };
  const srdSubIds = new Set(refs.classes.filter(c => !c.book).flatMap(c => (c.subclasses ?? []).map(s => s.id)));
  for (const [cid, n] of Object.entries(T11)) {
    const cls = refs.classes.find(c => c.id === cid)!;
    const subs = cls.subclasses ?? [];
    assert(subs.length === n && subs.every(s => !!findSource(s.book ?? '')), `${cid} has ${n} expanded subclasses with a cited book: ${subs.length}`);
    assert(subs.every(s => !srdSubIds.has(s.id)), `${cid} subclass ids do not collide with SRD subclass ids`);
    // Catches features placed below the 2024 subclass level (a legacy level-1/2 feature left unmoved).
    assert(subs.every(s => s.features.every(f => f.level >= 3)), `${cid} subclass features start at level 3`);
    for (const s of subs) {
      const run = autoLevel(refs, cid, 20, { subclass: s.id });
      assert(run.history.length === 20 && run.missing.every(m => !m.items.length) && run.history[19].subclass === s.id, `${cid}/${s.id} auto-levels to 20 with nothing open: ${JSON.stringify(run.missing.filter(m => m.items.length))}`);
      for (const f of s.features.filter(x => x.alwaysPrepared?.length)) {
        assert(f.alwaysPrepared!.every(id => refs.spells.some(sp => sp.id === id)), `${f.id} always-prepared spells exist: ${f.alwaysPrepared}`);
        if (run.history.length < 20 || !cls.spellcasting) continue;
        const ap = (l: number) => deriveCharacter(run.history[l - 1], refs).spellcasting?.alwaysPrepared ?? [];
        assert(f.alwaysPrepared!.every(id => ap(f.level).includes(id)) && (f.level === 3 || !f.alwaysPrepared!.every(id => ap(f.level - 1).includes(id))), `${f.id} spells always prepared from level ${f.level}`);
      }
    }
  }
  const run = (cid: string, sub: string, l = 20) => autoLevel(refs, cid, l, { subclass: sub }).history;
  const der = (c: CharacterData) => deriveCharacter(c, refs);
  const usesOf = (c: CharacterData, fid: string) => der(c).features.find(f => f.id === fid)?.uses?.max;
  // draconic-resilience: unarmored AC 10 + DEX + CHA and +1 HP per level from 3 (not before).
  const dra = run('sorcerer-2024', 'draconic-sorcery-2024', 5);
  const d2 = der(dra[1]), d3 = der(dra[2]), base3 = der({ ...dra[2], subclass: '' });
  assert(d3.ac === 10 + d3.mods.dex + d3.mods.cha && d3.acSource === 'Draconic Resilience' && d2.acSource !== 'Draconic Resilience', `Draconic Resilience AC 10+DEX+CHA at 3: ${d3.ac} (${d3.acSource})`);
  assert(d3.maxHp === base3.maxHp + 3, `Draconic Resilience +3 HP at level 3: ${base3.maxHp} -> ${d3.maxHp}`);
  // SRD Draconic Bloodline keeps 13 + DEX.
  const srdDra = autoLevel(refs, 'sorcerer', 1, { subclass: 'draconic' }).history[0];
  assert(der(srdDra).ac === 13 + der(srdDra).mods.dex, 'SRD Draconic Resilience still 13 + DEX');
  // aura-of-protection: 2024 paladin gains +CHA on saves at 6; SRD paladin keeps it through SRD_EFFECTS.
  for (const pid of ['paladin-2024', 'paladin']) {
    const p = autoLevel(refs, pid, 6).history;
    const s5 = der(p[4]).saves.wis.value, s6 = der(p[5]);
    assert(s6.saves.wis.value - s5 === Math.max(1, s6.mods.cha), `${pid} Aura of Protection adds CHA to saves at 6: ${s5} -> ${s6.saves.wis.value}`);
  }
  // FeatureDef.weapons / armor: Hex Warrior grants martial weapons, medium armor and shields at 3 only.
  const hex = run('warlock-2024', 'hexblade-patron', 3);
  assert(!der(hex[1]).weaponProfs.includes('martial') && der(hex[2]).weaponProfs.includes('martial') && der(hex[2]).armorProfs.includes('medium'), `Hex Warrior martial weapons + medium armor at 3: ${der(hex[2]).weaponProfs}`);
  // unarmored-defense-cha (College of Dance, data from T10).
  const dance = der(run('bard-2024', 'college-of-dance', 3)[2]);
  assert(dance.ac === 10 + dance.mods.dex + dance.mods.cha, `Dazzling Footwork AC 10+DEX+CHA: ${dance.ac}`);
  // spellLists: Divine Soul may learn Cleric spells from 3 (Cure Wounds is not on the SRD sorcerer list).
  const ds = run('sorcerer-2024', 'divine-soul', 3);
  const pool = (c: CharacterData, l: number) => planLevel(c, refs, l, { ...emptyDraft(), subclass: 'divine-soul' }).spellPicks.flatMap(p => p.pool.map(x => x.id));
  assert(pool(ds[2], 4).some(id => id.startsWith('cure-wounds')), `Divine Soul spell pool includes Cleric spells: ${pool(ds[2], 4).slice(0, 8)}`);
  assert(!pool(ds[0], 2).some(id => id.startsWith('cure-wounds')), 'no Cleric spells before Divine Soul');
  // Uses tables by class level.
  const sk = run('rogue-2024', 'soulknife');
  assert([3, 5, 9, 13, 17].map(l => usesOf(sk[l - 1], 'soulknife-psionic-power-3')).join() === '4,6,8,10,12', 'Soulknife energy dice 4/6/8/10/12');
  const dv = run('wizard-2024', 'school-of-divination');
  assert([3, 13, 14].map(l => usesOf(dv[l - 1], 'school-of-divination-portent-3')).join() === '2,2,3', 'Portent 2 dice, 3 from 14');
  const cel = run('warlock-2024', 'celestial-patron', 5);
  assert(usesOf(cel[4], 'celestial-patron-healing-light-3') === 6, `Healing Light pool 1 + warlock level: ${usesOf(cel[4], 'celestial-patron-healing-light-3')}`);
  // Oath spells follow the 3/5/9 schedule: Hunter's Mark (vengeance, level 3), Misty Step from 5.
  const ven = run('paladin-2024', 'oath-of-vengeance', 5);
  const vap = (l: number) => der(ven[l - 1]).spellcasting?.alwaysPrepared ?? [];
  assert(vap(3).includes('hunters-mark-2024') && !vap(4).includes('misty-step-2024') && vap(5).includes('misty-step-2024'), `Vengeance oath spells at 3 and 5: ${vap(3)} / ${vap(5)}`);
  // Gloom Stalker Iron Mind: WIS save proficiency at 7.
  const gs = run('ranger-2024', 'gloom-stalker', 7);
  assert(!der(gs[5]).saves.wis.proficient && der(gs[6]).saves.wis.proficient, 'Iron Mind: WIS save proficiency at 7');
}

// ---- T12. Expanded species and backgrounds (2024 core species, lineages, PHB24 + setting backgrounds).
{
  const races = refs.races.filter(r => r.book), bgs = refs.backgrounds.filter(b => b.book);
  // Counts pinned by the coverage gate; a dropped or duplicated entry shows here too.
  assert(races.length === 53 && races.filter(r => r.book === 'phb24').length === 10, `53 expanded species (10 PHB24): ${races.length}`);
  assert(bgs.length === 41 && bgs.filter(b => b.book === 'phb24').length === 16, `41 expanded backgrounds (16 PHB24): ${bgs.length}`);
  // 2024 species leave the increase to the background; an SRD-style asi would double-dip with abilityOptions.
  assert(races.every(r => !Object.keys(r.asi).length), `expanded species have asi {}: ${races.filter(r => Object.keys(r.asi).length).map(r => r.id)}`);
  // SRD ids must stay untouched: colliding 2024 entries take -2024.
  assert(['dwarf', 'elf', 'halfling', 'human', 'dragonborn', 'gnome', 'tiefling'].every(id => races.some(r => r.id === `${id}-2024`) && !races.some(r => r.id === id)), 'colliding 2024 species use -2024 ids');
  assert(['acolyte', 'criminal', 'noble', 'sage', 'soldier', 'charlatan', 'hermit', 'entertainer'].every(id => bgs.some(b => b.id === `${id}-2024`) && !bgs.some(b => b.id === id)), 'colliding PHB24 backgrounds use -2024 ids');
  for (const b of bgs.filter(x => x.book === 'phb24'))
    assert(b.abilityOptions?.length === 3 && new Set(b.abilityOptions).size === 3 && b.originFeat?.length === 1 && b.skills.length === 2 && b.tools.length === 1, `${b.id}: 3 ability options, 1 origin feat, 2 skills, 1 tool`);
  // A dangling originFeat would show an empty feat; it must resolve to an origin feat.
  for (const b of bgs.filter(x => x.originFeat))
    assert(b.originFeat!.every(id => refs.feats.find(f => f.id === id)?.category === 'origin'), `${b.id} origin feats resolve: ${b.originFeat}`);
  // Leveled traits with uses: proficiency-bonus tables and the trait level gate.
  for (const r of races) for (const f of r.features ?? []) if (Array.isArray(f.uses?.max)) assert(f.uses!.max.length === 20, `${f.id} uses table has 20 levels`);

  // Level 1 with a 2024 species + PHB24 background, the builder's way: background increase written to racialChoices.
  const lv = autoLevel(refs, 'fighter-2024', 5, { race: 'dwarf-2024', background: 'farmer' });
  assert(lv.missing.every(m => !m.items.length) && lv.history.length === 5, `fighter-2024 dwarf-2024 farmer levels with nothing open: ${JSON.stringify(lv.missing.filter(m => m.items.length))}`);
  const farmer = refs.backgrounds.find(b => b.id === 'farmer');
  const c1 = lv.history[0];
  const inc = backgroundIncrease(farmer, defaultBackgroundIncrease(farmer));
  const withInc = { ...c1, racialChoices: { ...c1.racialChoices, ...inc } };
  const s0 = finalScores(c1, refs), s1 = finalScores(withInc, refs);
  assert(same(inc, { str: 2, con: 1 }) && s1.str === s0.str + 2 && s1.con === s0.con + 1 && s1.wis === s0.wis, `farmer +2 STR / +1 CON applied: ${JSON.stringify(s0)} -> ${JSON.stringify(s1)}`);
  const even = finalScores({ ...c1, racialChoices: backgroundIncrease(farmer, { mode: '1-1-1' }) }, refs);
  assert(even.str === s0.str + 1 && even.con === s0.con + 1 && even.wis === s0.wis + 1, 'farmer +1/+1/+1 applied');
  const d1 = deriveCharacter(withInc, refs);
  assert(d1.speed === 30 && d1.features.some(f => f.kind === 'background' && f.name === 'Origin Feat: Tough'), `dwarf-2024 speed 30, farmer shows its origin feat: ${d1.speed}`);
  // The origin feat is shown, not granted (user decision).
  assert(!d1.features.some(f => f.kind === 'feat' && f.name.includes('Tough')), 'origin feat not granted automatically');
  const stone = (c: CharacterData) => deriveCharacter(c, refs).features.find(f => f.id === 'dwarf-2024-stonecunning')?.uses?.max;
  assert(stone(c1) === 2 && stone(lv.history[4]) === 3, `Stonecunning uses = proficiency bonus (2 at 1, 3 at 5): ${stone(c1)}/${stone(lv.history[4])}`);
  const db = autoLevel(refs, 'fighter-2024', 5, { race: 'dragonborn-2024', background: 'soldier-2024' }).history;
  const flight = (c: CharacterData) => deriveCharacter(c, refs).features.some(f => f.id === 'dragonborn-2024-draconic-flight');
  assert(!flight(db[3]) && flight(db[4]), 'Draconic Flight gained at level 5, not before');
}

function SKILLS_UNTRAINED(c: CharacterData): string {
  return ['athletics', 'acrobatics', 'arcana', 'nature', 'survival', 'medicine'].find(s => !c.skillProfs.includes(s))!;
}

// ---- T13. Index monsters: expanded entries carry a book and no portrait, never shadow an SRD id, and every one is
// listed as approximate; the stat numbers the index prints (Beholder, Adult Red Dragon, Balor, Lich, Tarrasque) match.
{
  const approximate = JSON.parse(readFileSync(join(SEED, 'monsters-approximate.json'), 'utf8')) as string[];
  const srdMonsters = monsters.filter(m => !m.book);
  const exFile = { monsters: monsters.filter(m => approximate.includes(m.id)), approximate }; // the index monsters are exactly the approximate list
  assert(srdMonsters.length === 395, 'T13: 395 SRD monsters (no book)');
  const srdIds = new Set(srdMonsters.map(m => m.id));
  assert(exFile.monsters.length === 20 && exFile.monsters.every(m => approximate.includes(m.id)), 'T13: 20 index monsters');
  assert(new Set(exFile.monsters.map(m => m.id)).size === exFile.monsters.length, 'T13: expanded monster ids unique');
  for (const m of exFile.monsters) {
    assert(!srdIds.has(m.id), `T13: ${m.id} does not shadow an SRD monster`);
    assert(!!m.book && !!findSource(m.book), `T13: ${m.id} has a known book`);
    assert(m.portrait === null, `T13: ${m.id} portrait null`);
  }
  assert(approximate.every(id => exFile.monsters.some(m => m.id === id)), 'T13: approximate ids name index monsters');
  const byId = new Map(monsters.map(m => [m.id, m]));
  const indexStats: [string, number, number, string, string][] = [
    ['beholder', 16, 180, '19d10+76', '13'], ['adult-red-dragon', 19, 256, '19d12+133', '17'],
    ['balor', 19, 262, '21d12+126', '19'], ['lich', 17, 135, '18d8+54', '21'], ['tarrasque', 25, 676, '33d20+330', '30'],
  ];
  for (const [id, ac, hp, f, cr] of indexStats) {
    const m = byId.get(id);
    assert(!!m && m.ac === ac && m.hp === hp && m.hpFormula === f && m.cr === cr, `T13: ${id} AC/HP/formula/CR match the index`);
  }
  const beholder = byId.get('beholder');
  const bite = beholder?.actions.find(a => a.name === 'Bite');
  assert(!!beholder && beholder.speed === '0 ft., fly 20 ft. (hover)' && bite?.attackBonus === 5 && bite.damage === '4d6', 'T13: Beholder speed and bite match the index');
  assert(!!beholder && /DC 16/.test(beholder.actions.find(a => a.name === 'Eye Rays')?.desc ?? ''), 'T13: Beholder eye ray DC 16');
}

// ---- T14. Index magic items and the Bastion reference group. Catches: a dropped or duplicated item, an item without a
// known book, an artifact-section item filed under a lower rarity, an attunement requirement without attunement, an id
// that shadows SRD gear (Potion of Healing stays SRD), and a missing facility/order.
{
  // The 61 items of the compendium index (the rest of the magic items come from the scanned books, tools/books/items_magic.py).
  const t14Ids = new Set(['armor-of-gleaming', 'cast-off-armor', 'cloak-of-billowing', 'clockwork-amulet', 'enspelled-armor-level-0', 'enspelled-weapon-level-0', 'moon-touched-sword', 'pot-of-awakening', 'wand-of-pyrotechnics', 'bag-of-holding', 'boots-of-elvenkind', 'broom-of-flying', 'cloak-of-protection', 'enspelled-staff-level-1', 'gauntlets-of-ogre-power', 'headband-of-intellect', 'javelin-of-lightning', 'pearl-of-power', 'winged-boots', 'amulet-of-health', 'armor-of-resistance', 'belashyrras-beholder-eye', 'cloak-of-the-bat', 'cube-of-force', 'flame-tongue', 'hags-claw', 'mantis-bow', 'ring-of-spell-storing', 'sun-blade', 'weapon-2', 'amulet-of-the-planes', 'animated-shield', 'belt-of-fire-giant-strength', 'cloak-of-arachnida', 'enspelled-weapon-level-6', 'frost-brand', 'manual-of-bodily-health', 'ring-of-regeneration', 'staff-of-power', 'tome-of-clear-thought', 'apparatus-of-kwalish', 'armor-of-invulnerability', 'belt-of-storm-giant-strength', 'cloak-of-invisibility', 'holy-avenger', 'lute-of-thunderous-thundering', 'ring-of-three-wishes', 'rod-of-lordly-might', 'scarab-of-protection', 'vorpal-sword', 'axe-of-the-dwarvish-lords', 'book-of-exalted-deeds', 'book-of-vile-darkness', 'deck-of-many-things', 'eye-of-vecna', 'hand-of-vecna', 'mighty-servant-of-leuk-o', 'orrery-of-the-wanderer', 'sword-of-kas', 'teeth-of-dahlver-nar', 'wand-of-orcus']);
  const magicAll = [...refs.equipment.weapons, ...refs.equipment.armor, ...refs.equipment.gear].filter(x => x.rarity);
  const itemKind = (id: string) => (refs.equipment.weapons.some(x => x.id === id) ? 'weapon' : refs.equipment.armor.some(x => x.id === id) ? 'armor' : 'gear') as 'weapon' | 'armor' | 'gear';
  const items = magicAll.filter(i => t14Ids.has(i.id));
  // Items imported from the scanned books must validate and have a known book.
  for (const i of magicAll.filter(x => !t14Ids.has(x.id))) assert(!!i.book && !!findSource(i.book) && validateContent(itemKind(i.id), i, { refs, id: i.id }).ok, `T14: book item ${i.id} validates`);
  assert(items.length === 61, `T14: 61 expanded magic items (59 index entries, two split) (got ${items.length})`);
  assert(new Set(items.map(i => i.id)).size === items.length, 'T14: magic item ids unique');
  const gearIds = new Set([...refs.equipment.weapons, ...refs.equipment.armor, ...refs.equipment.gear].filter(g => !g.rarity).map(g => g.id));
  for (const i of items) {
    assert(!!i.book && !!findSource(i.book), `T14: ${i.id} has a known book`);
    assert(!gearIds.has(i.id), `T14: ${i.id} does not shadow SRD equipment`);
    assert(!i.attunementReq || i.attunement, `T14: ${i.id} attunementReq implies attunement`);
    assert(validateContent(itemKind(i.id), i, { refs, id: i.id }).ok, `T14: ${i.id} validates`);
  }
  const artifacts = ['axe-of-the-dwarvish-lords', 'book-of-exalted-deeds', 'book-of-vile-darkness', 'deck-of-many-things', 'eye-of-vecna',
    'hand-of-vecna', 'mighty-servant-of-leuk-o', 'orrery-of-the-wanderer', 'sword-of-kas', 'teeth-of-dahlver-nar', 'wand-of-orcus'];
  assert(artifacts.every(id => items.find(i => i.id === id)?.rarity === 'artifact'), `T14: artifacts have rarity artifact: ${artifacts.filter(id => items.find(i => i.id === id)?.rarity !== 'artifact')}`);
  assert(items.filter(i => i.rarity === 'artifact').length === artifacts.length, 'T14: only the index artifacts are artifacts');
  const holy = items.find(i => i.id === 'holy-avenger');
  assert(holy?.rarity === 'legendary' && holy.attunementReq === 'by a paladin', 'T14: Holy Avenger legendary, attunement by a paladin');
  const bastion = refs.options.find(g => g.id === 'bastion');
  const want = ['craft', 'harvest', 'recruit', 'research', 'trade', 'alchemy-lab', 'arcane-study', 'armory', 'barracks', 'demiplane-gate', 'garden',
    'library', 'menagerie', 'reliquary', 'sacristy', 'scriptoria', 'teleportation-circle', 'workshop'];
  assert(!!bastion && bastion.book === 'dmg24' && want.every(id => bastion.options.some(o => o.id === id)), `T14: bastion group has 13 facilities + 5 orders: missing ${want.filter(id => !bastion?.options.some(o => o.id === id))}`);
  assert(!!bastion?.options.some(o => o.id === 'bastion-rules'), 'T14: bastion rules summary present');
}

// ---- T15. SRD / -2024 twins in pickers and the source filter. Catches: a class spell list (builder, level-up, sheet,
// Spells tab) showing a spell and its -2024 twin together, a 2024 class getting the SRD twin (or an SRD class the 2024
// one), the ASI feat picker offering both Grappler twins, and a source filter leaking entries of another book.
{
  const cls = (id: string) => refs.classes.find(c => c.id === id)!;
  const fireballs = (id: string) => classSpells(refs.spells, cls(id)).filter(s => s.name === 'Fireball').map(s => s.id);
  assert(fireballs('wizard').join() === 'fireball', `T15: wizard lists Fireball once, SRD (${fireballs('wizard')})`);
  assert(fireballs('wizard-2024').join() === 'fireball-2024', `T15: wizard-2024 lists Fireball once, 2024 (${fireballs('wizard-2024')})`);
  for (const c of refs.classes.filter(k => k.spellcasting)) {
    const names = classSpells(refs.spells, c).map(s => s.name.toLowerCase());
    assert(names.length === new Set(names).size, `T15: ${c.id} spell list has no duplicate names`);
  }
  // The level-up planner's pools use the same rule (wizard spellbook at level 5 reaches Fireball).
  const pool = (id: string) => {
    const c = autoLevel(refs, id, 4).history[3];
    return planLevel(c, refs, 5, emptyDraft()).spellPicks.flatMap(p => p.pool).filter(s => s.name === 'Fireball').map(s => s.id);
  };
  assert(pool('wizard').join() === 'fireball' && pool('wizard-2024').join() === 'fireball-2024', `T15: level-5 spell picks offer one Fireball per class (${pool('wizard')} / ${pool('wizard-2024')})`);
  const grapplers = (id: string) => asiFeats(refs, cls(id), undefined, 4).filter(f => f.name === 'Grappler').map(f => f.id);
  assert(grapplers('fighter').join() === 'grappler' && grapplers('fighter-2024').join() === 'grappler-2024', `T15: ASI picker offers one Grappler per class (${grapplers('fighter')} / ${grapplers('fighter-2024')})`);
  // The Spells tab without a class filter keeps both twins (told apart by book badge); a lone -2024 entry is never dropped.
  assert(refs.spells.some(s => s.id === 'fireball') && refs.spells.some(s => s.id === 'fireball-2024'), 'T15: unfiltered spell list keeps both Fireballs');
  assert(dropTwins([{ id: 'x-2024' }], false).length === 1 && dropTwins([{ id: 'x' }], true).length === 1, 'T15: an entry without its twin stays');
  // Source filter: SRD 5.1 = no book and not homebrew; a book id matches only that book; homebrew by source.
  const srd = refs.spells.filter(s => matchesBook(s, 'srd')), phb = refs.spells.filter(s => matchesBook(s, 'phb24'));
  assert(srd.length > 0 && srd.every(s => !s.book), `T15: SRD filter shows only book-less spells (${srd.length})`);
  assert(phb.length > 0 && phb.every(s => s.book === 'phb24') && phb.some(s => s.id === 'fireball-2024'), `T15: PHB '24 filter shows only PHB '24 spells (${phb.length})`);
  assert(!matchesBook({ book: 'phb24', source: 'homebrew' }, 'srd') && matchesBook({ source: 'homebrew' }, 'homebrew') && !matchesBook({}, 'homebrew'), 'T15: homebrew matched by source');
  const opts = bookFilterOptions(refs.spells).map(o => o.value);
  assert(opts[0] === '' && opts.includes('srd') && opts.includes('phb24') && !opts.includes('homebrew'), `T15: spell source options = any, SRD, books present (${opts})`);
}

// ---- T19. Campaign ruleset: the offer view (rulesetRefs), the engine's rule switches and R4. Catches: a 2014 table
// offered 2024-book content (or a 2024 table both twins), homebrew or a character's own picks filtered away, the
// ruleset view leaking into derivation, background ASI or weapon mastery under 2014 rules, the R4 switch missing or
// applying outside 2024, twin preference ignoring the stamped ruleset, and a 2014-era race left without any ASI.
{
  const { rulesetRefs, withRuleset, characterRefIds, levelUpRefs, entryEdition, monstersForRuleset, backgroundAsiOffered, flexibleRaceAsi, raceAsiIgnored } = await import('../shared/ruleset');
  const { flexibleIncrease } = await import('../shared/character');
  const ABILITY_KEYS = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
  type Booked = { id: string; book?: string; source?: string };
  const allEntries = (r: RefData): Booked[] => [
    ...r.classes, ...r.classes.flatMap(c => c.subclasses ?? []), ...r.races, ...r.backgrounds, ...r.conditions, ...r.spells,
    ...r.equipment.weapons, ...r.equipment.armor, ...r.equipment.gear, ...r.options, ...r.feats,
  ];
  const hbFeat24 = entry('feat', 'hb-ruleset-feat', { name: 'Ruleset Feat', description: 'x', book: 'phb24' }, refs);
  const hbSub = entry('subclass', 'hb-ruleset-sub', { name: 'Ruleset Sub', classId: 'fighter', description: 'x', features: [] }, refs);
  const withHb = mergeHomebrew(refs, [hbFeat24, hbSub]);
  const v14 = rulesetRefs(withHb, '2014'), v24 = rulesetRefs(withHb, '2024');
  const ids = (xs: { id: string }[]) => new Set(xs.map(x => x.id));
  const bad14 = allEntries(v14).filter(e => e.source !== 'homebrew' && (entryEdition(e) === '2024' || e.id.endsWith('-2024')));
  assert(bad14.length === 0, `T19: 2014 view has no 2024-edition entries (${bad14.slice(0, 5).map(e => e.id)})`);
  assert(!v14.classes.some(c => c.id.endsWith('-2024')) && v14.classes.some(c => c.id === 'fighter') && v14.classes.some(c => c.id === 'artificer'),
    'T19: 2014 view has SRD classes and artificer, no -2024 class (so none of their subclasses)');
  assert(!allEntries(v14).some(e => ['phb24', 'dmg24', 'mm25'].includes(e.book ?? '') && e.source !== 'homebrew'), 'T19: 2014 view has no phb24/dmg24/mm25 entries');
  const c24 = ids(v24.classes), s24 = ids(v24.spells);
  assert(c24.has('fighter-2024') && !c24.has('fighter') && c24.has('artificer'), 'T19: 2024 view has fighter-2024, not fighter, and artificer');
  assert(s24.has('fireball-2024') && !s24.has('fireball'), 'T19: 2024 view has fireball-2024, not fireball');
  for (const [kind, full, view] of [['weapon', refs.equipment.weapons, v24.equipment.weapons], ['armor', refs.equipment.armor, v24.equipment.armor], ['condition', refs.conditions, v24.conditions]] as const) {
    const all = ids(full as { id: string }[]), shown = ids(view as { id: string }[]);
    const missing = (full as { id: string; book?: string }[]).filter(x => !x.book && !all.has(x.id + '-2024') && !shown.has(x.id));
    assert(missing.length === 0, `T19: 2024 view keeps every non-twin SRD ${kind} (${missing.map(x => x.id)})`);
  }
  for (const [name, v] of [['2014', v14], ['2024', v24]] as const) {
    assert(v.feats.some(f => f.id === 'hb-ruleset-feat'), `T19: homebrew feat (even with a 2024 book) kept in the ${name} view`);
    assert(v.ruleset === name, `T19: ${name} view is stamped ${name}`);
  }
  assert(v14.classes.find(c => c.id === 'fighter')!.subclasses!.some(s => s.id === 'hb-ruleset-sub'), 'T19: homebrew subclass of an SRD class kept in the 2014 view');
  // F1/R-a. Catches a homebrew subclass of an SRD class lost in 2024 (the view drops the SRD class for its twin), or
  // offered there but unresolvable by derivation (full refs), or the stored classId rewritten.
  const hbSubIn = (r: RefData, cls: string) => !!r.classes.find(c => c.id === cls)?.subclasses?.some(s => s.id === 'hb-ruleset-sub');
  assert(hbSubIn(v24, 'fighter-2024'), 'F1/R-a: homebrew subclass of fighter offered on fighter-2024 in the 2024 view');
  assert(hbSubIn(withHb, 'fighter') && hbSubIn(withHb, 'fighter-2024') && (hbSub.data as { classId: string }).classId === 'fighter', 'F1/R-a: full refs resolve it on both classes; stored classId unchanged');
  const hbSubF = entry('subclass', 'hb-ruleset-sub-f', { name: 'Ruleset Sub F', classId: 'fighter', description: 'x', features: [{ id: 'hb-rs-f3', level: 3, name: 'HB Ruleset Feature', description: 'x' }] }, refs);
  const withHbF = mergeHomebrew(refs, [hbSubF]);
  const hbSubChar: CharacterData = { ...autoLevel(withHbF, 'fighter-2024', 3).history[2], subclass: 'hb-ruleset-sub-f' };
  assert(deriveCharacter(hbSubChar, withRuleset(withHbF, '2024')).features.some(f => f.name === 'HB Ruleset Feature'), 'F1/R-a: a fighter-2024 with the homebrew subclass derives its features from full refs');
  // F1/R-b. Catches the 2024 view listing an SRD option group beside its -2024 twin.
  const g24 = ids(v24.options);
  const twinGroups = refs.options.filter(g => g24.has(g.id) && g24.has(g.id + '-2024')).map(g => g.id);
  assert(['metamagic', 'eldritch-invocations'].every(g => !g24.has(g) && g24.has(g + '-2024')) && twinGroups.length === 0, `F1/R-b: 2024 view resolves option-group twins (${twinGroups})`);
  assert(ids(v14.options).has('metamagic') && ids(rulesetRefs(refs, '2024', new Set(['sorcerer'])).options).has('metamagic'), 'F1/R-b: 2014 keeps metamagic; a kept SRD sorcerer keeps the group it names in 2024');
  // F1/D1. Catches a -2024 spell twin missing a class of its SRD original (the 2024 view hides the original).
  const spellById = new Map(refs.spells.map(s => [s.id, s]));
  const lostClass = refs.spells.filter(s => s.id.endsWith('-2024') && spellById.get(s.id.slice(0, -5))?.classes.some(c => !s.classes.includes(c))).map(s => s.id);
  assert(lostClass.length === 0, `F1/D1: every -2024 spell twin has its SRD original's classes (${lostClass})`);
  const art24 = v24.spells.filter(s => s.classes.includes('artificer')).map(s => s.id), art14 = v14.spells.filter(s => s.classes.includes('artificer'));
  const d1 = ['guidance', 'poison-spray', 'prestidigitation', 'ray-of-frost', 'cure-wounds', 'detect-magic', 'aid', 'invisibility', 'lesser-restoration', 'dispel-magic', 'greater-restoration'];
  assert(d1.every(x => art24.includes(x + '-2024')) && art24.length >= art14.length, `F1/D1: 2024 Artificer list has the twins (${art24.length} vs 2014 ${art14.length}; missing ${d1.filter(x => !art24.includes(x + '-2024'))})`);
  assert(rulesetRefs(refs, undefined) === refs && withRuleset(refs, undefined) === refs, 'T19: undefined ruleset returns refs unchanged');
  const keep14 = rulesetRefs(refs, '2014', new Set(['fireball-2024', 'fighter-2024', 'alert']));
  assert(ids(keep14.spells).has('fireball-2024') && ids(keep14.classes).has('fighter-2024') && ids(keep14.feats).has('alert'), 'T19: keep ids survive the 2014 view');
  const keep24 = rulesetRefs(refs, '2024', new Set(['fireball', 'fighter', 'acolyte']));
  assert(ids(keep24.spells).has('fireball') && ids(keep24.spells).has('fireball-2024') && ids(keep24.classes).has('fighter') && ids(keep24.backgrounds).has('acolyte'), 'T19: keep ids survive the 2024 twin resolution');
  const stamped = withRuleset(refs, '2024');
  assert(stamped.ruleset === '2024' && stamped.spells === refs.spells && refs.ruleset === undefined, 'T19: withRuleset stamps full refs without mutating them');

  // Setting origin feats (2014 books) stay in the 2014 view; the ASI picker never offers origin or epic-boon feats there.
  const origin14 = v14.feats.filter(f => f.category === 'origin' && f.source !== 'homebrew').map(f => f.book);
  assert(origin14.length > 0 && origin14.every(b => ['scc', 'sotdq', 'bgg', 'sato'].includes(b ?? '')), `T19/R7: 2014 view origin feats are setting ones (${origin14})`);
  const f14 = v14.classes.find(c => c.id === 'fighter')!;
  for (const level of [4, 19]) {
    const offered = asiFeats(v14, f14, undefined, level);
    assert(!offered.some(f => f.source !== 'homebrew' && (f.book === 'phb24' || f.category === 'origin' || f.category === 'epic-boon')), `T19/R7: 2014 ASI picker at ${level} offers no PHB24, origin or epic-boon feats`);
  }

  // Auto-level to 20 in each view with nothing left open; no weapon mastery or feat-choice picks under 2014.
  const run14 = autoLevel(v14, 'fighter', 20);
  assert(run14.history.length === 20 && run14.missing.every(m => m.items.length === 0), `T19: fighter (2014 view) reaches 20 with no missing choices: ${JSON.stringify(run14.missing.filter(m => m.items.length))}`);
  const picks14 = run14.history.slice(0, 19).map((c, i) => planLevel(c, v14, i + 2, emptyDraft()));
  assert(picks14.every(p => !p.masteryPick && p.featPicks.length === 0), 'T19/R7: 2014 fighter level-ups offer no weapon-mastery or feat-choice picks');
  assert((run14.history[19].masteries ?? []).length === 0, 'T19/R7: 2014 fighter at 20 has no masteries');
  const run24 = autoLevel(v24, 'fighter-2024', 20);
  assert(run24.history.length === 20 && run24.missing.every(m => m.items.length === 0), `T19: fighter-2024 (2024 view) reaches 20 with no missing choices: ${JSON.stringify(run24.missing.filter(m => m.items.length))}`);

  // Background ASI: only offered in a 2024 view; no 2014-view background has ability options.
  const acolyte24 = refs.backgrounds.find(b => b.id === 'acolyte-2024')!, acolyte = refs.backgrounds.find(b => b.id === 'acolyte')!;
  assert(!v14.backgrounds.some(b => b.abilityOptions?.length), 'T19: no 2014-view background has ability options');
  assert(backgroundAsiOffered(acolyte24, '2024') && !backgroundAsiOffered(acolyte24, '2014') && backgroundAsiOffered(acolyte24, undefined) && !backgroundAsiOffered(acolyte, '2024'),
    'T19: background ASI offered under 2024 (and tools) only, for backgrounds with ability options');

  // R4: SRD half-orc (+2 STR +1 CON) + PHB24 acolyte (+2 WIS +1 INT stored in racialChoices).
  const r4: CharacterData = { ...emptyCharacter(), race: 'half-orc', className: 'cleric', background: 'acolyte-2024', racialChoices: { wis: 2, int: 1 } };
  const base = r4.baseScores;
  const s24r4 = finalScores(r4, withRuleset(refs, '2024')), s14r4 = finalScores(r4, withRuleset(refs, '2014')), sNo = finalScores(r4, refs);
  assert(s24r4.str === base.str && s24r4.con === base.con && s24r4.wis === base.wis + 2 && s24r4.int === base.int + 1, `T19/R4: 2024 = base + background ASI only (${JSON.stringify(s24r4)})`);
  assert(JSON.stringify(s14r4) === JSON.stringify(sNo) && sNo.str === base.str + 2 && sNo.con === base.con + 1 && sNo.wis === base.wis + 2, `T19/R4: 2014 and undefined keep the race ASI (${JSON.stringify(sNo)})`);
  assert(raceAsiIgnored(acolyte24, '2024') && !raceAsiIgnored(acolyte24, '2014') && !raceAsiIgnored(acolyte, '2024') && !raceAsiIgnored(acolyte24, undefined), 'T19/R4: predicate only for 2024 + ability options');
  assert(deriveCharacter(r4, withRuleset(refs, '2024')).scores.str === base.str, 'T19/R4: derived sheet drops the race ASI under 2024');

  // R2: derivation of characters without the R4 combination is byte-identical under 2014, 2024 and no ruleset.
  const fixtures: [string, CharacterData][] = [
    ['srd fighter', run14.history[4]],
    ['fighter-2024', autoLevel(refs, 'fighter-2024', 5).history[4]],
    ['srd race + 2024 background', { ...emptyCharacter(), race: 'human', className: 'wizard', background: 'sage-2024', racialChoices: { int: 2, con: 1 } }],
  ];
  for (const [name, ch] of fixtures) {
    const out = [undefined, '2014', '2024'].map(r => JSON.stringify(deriveCharacter(ch, withRuleset(refs, r as '2014' | '2024' | undefined))));
    // The R4 combination (race with fixed asi + background with ability options) is the one approved difference.
    const r4Combo = Object.values(refs.races.find(r => r.id === ch.race)?.asi ?? {}).some(n => n) && !!refs.backgrounds.find(b => b.id === ch.background)?.abilityOptions?.length;
    if (!r4Combo) { assert(out[0] === out[1] && out[1] === out[2], `T19/R2: ${name} derives identically under every ruleset`); continue; }
    assert(out[0] === out[1], `T19/R2: ${name} derives identically under 2014 and no ruleset`);
    const sc = deriveCharacter(ch, withRuleset(refs, '2024')).scores;
    assert(ABILITY_KEYS.every(a => sc[a] === ch.baseScores[a] + (ch.racialChoices[a] ?? 0)), `T19/R2+R4: ${name} under 2024 = base + background ASI only (${JSON.stringify(sc)})`);
  }

  // Twin preference follows the stamped ruleset, else the class edition.
  const wiz = refs.classes.find(c => c.id === 'wizard')!, wiz24 = refs.classes.find(c => c.id === 'wizard-2024')!;
  const fb = (cls: ClassDef, r?: '2014' | '2024') => classSpells(refs.spells, cls, undefined, r).filter(s => s.name === 'Fireball').map(s => s.id).join();
  assert(fb(wiz) === 'fireball' && fb(wiz, '2024') === 'fireball-2024' && fb(wiz24) === 'fireball-2024' && fb(wiz24, '2014') === 'fireball', 'T19: classSpells twin follows ruleset, else class edition');
  const grap = (r: RefData, id: string) => asiFeats(r, r.classes.find(c => c.id === id)!, undefined, 4).filter(f => f.name === 'Grappler').map(f => f.id).join();
  assert(grap(withRuleset(refs, '2024'), 'fighter') === 'grappler-2024' && grap(withRuleset(refs, '2014'), 'fighter-2024') === 'grappler', 'T19: asiFeats twin follows the stamped ruleset');

  // a3: flexible racial increase for 2014-era races with empty asi when no background increase applies.
  const bugbear = refs.races.find(r => r.id === 'bugbear')!, dwarf24 = refs.races.find(r => r.id === 'dwarf-2024')!, halfOrc = refs.races.find(r => r.id === 'half-orc')!;
  assert(flexibleRaceAsi(bugbear, acolyte, '2014') && flexibleRaceAsi(bugbear, acolyte24, '2014') && flexibleRaceAsi(bugbear, acolyte, '2024'), 'T19/a3: MPMM race gets the flexible increase without a background increase');
  assert(!flexibleRaceAsi(bugbear, acolyte24, '2024') && !flexibleRaceAsi(bugbear, acolyte, undefined) && !flexibleRaceAsi(dwarf24, acolyte, '2014') && !flexibleRaceAsi(halfOrc, acolyte, '2014'),
    'T19/a3: no flexible increase with a 2024 background ASI, without a ruleset, for 2024 species or races with fixed asi');
  const flexCount = refs.races.filter(r => flexibleRaceAsi(r, acolyte, '2014')).length;
  assert(flexCount === 43, `T19/a3: 43 2014-era expanded races get the flexible increase under 2014 (${flexCount})`);
  assert(JSON.stringify(flexibleIncrease({ mode: '2-1', plus2: 'str', plus1: 'con' })) === '{"str":2,"con":1}'
    && JSON.stringify(flexibleIncrease({ mode: '1-1-1', abilities: ['str', 'dex', 'wis'] })) === '{"str":1,"dex":1,"wis":1}', 'T19/a3: flexible increase values');
  assert(Object.keys(flexibleIncrease({ mode: '2-1', plus2: 'str', plus1: 'str' })).length === 0 && Object.keys(flexibleIncrease({ mode: '1-1-1', abilities: ['str', 'str', 'dex'] })).length === 0
    && Object.keys(flexibleIncrease({ mode: '1-1-1', abilities: ['str', 'dex'] })).length === 0, 'T19/a3: invalid flexible picks give nothing');

  // characterRefIds covers every stored reference (T18 c).
  const refChar: CharacterData = {
    ...emptyCharacter(), race: 'r', className: 'c', subclass: 'Old Name', background: 'b', spellsKnown: ['sk'], spellsPrepared: ['sp'], conditions: ['cond'], masteries: ['mw'],
    inventory: [{ uid: 'u', name: 'x', kind: 'weapon', ref: 'inv', qty: 1, weight: 1, equipped: false }],
    levels: [{ level: 1, subclass: 'ls', prevSubclass: 'ps', feat: 'f', featPicks: { fid: 'fp' }, featAsi: { fa: 'str' }, options: { feat: ['opt'] }, spells: { k: ['ls1'] }, learned: ['le'], swap: { from: 'sf', to: 'st' }, masteries: ['lm'] }],
  };
  const want = ['r', 'c', 'old name', 'Old Name', 'b', 'sk', 'sp', 'cond', 'mw', 'inv', 'ls', 'ps', 'f', 'fp', 'fa', 'opt', 'ls1', 'le', 'sf', 'st', 'lm'];
  const got = characterRefIds(refChar);
  assert(want.every(x => got.has(x)), `T19: characterRefIds covers every field (missing ${want.filter(x => !got.has(x))})`);

  // levelUpRefs (R3): a class outside the campaign view is offered its own edition; the stamp is the campaign ruleset.
  const ch24 = { ...emptyCharacter(), className: 'fighter-2024' };
  const lu = levelUpRefs(refs, '2014', ch24, 'fighter-2024');
  assert(lu.ruleset === '2014' && lu.classes.some(c => c.id === 'fighter-2024') && lu.feats.some(f => f.category === 'epic-boon'), 'T19/R3: fighter-2024 in a 2014 campaign gets the 2024 offers, stamped 2014');
  const luSrd = levelUpRefs(refs, '2024', { ...emptyCharacter(), className: 'fighter' }, 'fighter');
  assert(luSrd.ruleset === '2024' && luSrd.classes.some(c => c.id === 'fighter') && !luSrd.feats.some(f => f.book === 'phb24'), 'T19/R3: SRD fighter in a 2024 campaign gets the 2014 offers, stamped 2024');
  const luArt = levelUpRefs(refs, '2024', { ...emptyCharacter(), className: 'artificer' }, 'artificer');
  assert(luArt.feats.some(f => f.book === 'phb24'), 'T19/R3: a class inside the campaign view uses the campaign view');

  // T05 R1/R2: listSpells name base ids; in a ruleset view the Evolutionist pool keeps the edition's twin of each.
  // Catches a 2024 view dropping listSpells whose base the view replaced by `-2024` (shield, misty-step...), and a
  // 2014 view losing a spell that only had a phb24 entry (bigbys-hand).
  {
    const pool = (rs: '2014' | '2024' | undefined, subclass: string, level: number) => {
      const v = levelUpRefs(refs, rs, { ...emptyCharacter(), className: 'evolutionist', subclass, level }, 'evolutionist');
      const vc = v.classes.find(c => c.id === 'evolutionist')!;
      return new Set(classSpells(v.spells, vc, classListFilter(vc, vc.subclasses!.find(s => s.id === subclass), level), v.ruleset).map(s => s.id));
    };
    const base = ['shield', 'misty-step', 'counterspell', 'dispel-magic', 'dimension-door', 'bigbys-hand'];
    const p14 = pool('2014', 'infusion', 9), p24 = pool('2024', 'infusion', 9), pNone = pool(undefined, 'infusion', 9);
    assert(base.every(id => p14.has(id) && !p14.has(id + '-2024')), `T05 R1: 2014 Infusion pool at 9 has the base spells (${[...p14]})`);
    assert(base.every(id => p24.has(id + '-2024') && !p24.has(id)), `T05 R1: 2024 Infusion pool at 9 keeps the -2024 twins (${[...p24]})`);
    assert(p14.size === p24.size && p14.size === pNone.size, `T05 R1: the Infusion pool has the same size in every view (${p14.size}/${p24.size}/${pNone.size})`);
    for (const rs of ['2014', '2024'] as const) {
      const v = rulesetRefs(refs, rs);
      const vc = v.classes.find(c => c.id === 'evolutionist')!;
      const sp = new Set(v.spells.map(s => s.id));
      // Every listSpells id of the class, its subclasses and its upgrade options resolves to a spell this view offers.
      const named = [...(vc.progression ?? []), ...(vc.subclasses ?? []).flatMap(s => s.features)].flatMap(f => f.listSpells ?? [])
        .concat(v.options.filter(g => g.id.startsWith('evolutionist')).flatMap(g => g.options.flatMap(o => o.listSpells ?? [])));
      const lost = named.filter(id => !sp.has(id) && !sp.has(id + '-2024'));
      assert(named.length > 0 && lost.length === 0, `T05 R1: every Evolutionist listSpells id is offered in the ${rs} view (lost: ${lost})`);
      for (const id of ['armor-of-agathys', 'bigbys-hand', 'command', 'slow']) {
        const want = rs === '2014' ? id : id + '-2024', other = rs === '2014' ? id + '-2024' : id;
        assert(sp.has(want) && !sp.has(other), `T05 R2: a ${rs} campaign offers ${want}, not ${other}`);
      }
    }
  }

  // Monster lists: 2014 drops 2024-book monsters; 2024 resolves twins; custom monsters always listed.
  const ms = [{ id: 'x', book: undefined, campaignId: null }, { id: 'x-2024', book: 'mm25', campaignId: null }, { id: 'y', book: 'mm25', campaignId: null }, { id: 'c', book: 'mm25', campaignId: 3 }];
  assert(monstersForRuleset(ms, '2014').map(m => m.id).join() === 'x,c', 'T19: 2014 monster list drops MM25, keeps custom');
  assert(monstersForRuleset(ms, '2024').map(m => m.id).join() === 'x-2024,y,c', 'T19: 2024 monster list resolves twins to -2024');
  assert(monstersForRuleset(monsters, '2014').every(m => m.book !== 'mm25') && monstersForRuleset(monsters, undefined).length === monsters.length, 'T19: seed monsters filtered by ruleset only when set');
}

// ---- R5. 2014 subclass copies (T21) run here when their check file exists; absent = skipped.
{
  const { existsSync } = await import('node:fs');
  // The env override only lets the registration itself be tested with a stub file.
  const file = process.env.SUBCLASSES_2014_CHECK ?? join(process.cwd(), 'tools', 'content-check-subclasses-2014.ts');
  if (existsSync(file)) {
    const mod: { checkSubclasses2014?: (refs: RefData, assert: (ok: boolean, msg: string) => void) => void | Promise<void> } = await import(file);
    assert(typeof mod.checkSubclasses2014 === 'function', 'R5: content-check-subclasses-2014.ts exports checkSubclasses2014');
    await mod.checkSubclasses2014?.(refs, assert);
  }
}

console.log(`${checks} checks, ${failures} failures`);
if (failures) process.exit(1);
