// Check for the content registry (shared/content.ts). Every SRD seed entry must pass the validator for its type
// and come back exactly as it went in (so the schemas describe the shapes the app reads); bad input must be
// refused with an error on the right field; and homebrew built through the validator (a class, a subclass of an
// SRD class, a spell, a feat, a race, a background, class option groups, a condition) must flow through the
// builder's first level, Level Up and sheet derivation like SRD content. Reads data/seed directly (no database). Usage: npx tsx tools/content-check.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CONTENT_TYPES, blankContent, mergeHomebrew, srdContent, validateContent } from '../shared/content';
import { deriveCharacter, emptyCharacter } from '../shared/character';
import { commitFirstLevel, commitLevel, emptyDraft, missingChoices, planLevel, type LevelDraft } from '../shared/levelup';
import type { CharacterData, ClassDef, ContentDataMap, ContentEntry, ContentType, MonsterDef, RefData } from '../shared/types';

const SEED = join(process.cwd(), 'data', 'seed');
const read = <T>(f: string): T => JSON.parse(readFileSync(join(SEED, f), 'utf8')) as T;
const progression = read<Record<string, Partial<ClassDef>>>('class-progression.json');
const refs: RefData = {
  classes: read<ClassDef[]>('classes.json').map(c => ({ ...c, ...(progression[c.id] ?? {}) })),
  races: read('races.json'), backgrounds: read('backgrounds.json'), conditions: read('conditions.json'),
  spells: read('spells.json'), equipment: read('equipment.json'), options: read('class-options.json'), feats: read('feats.json'),
};
const monsters = read<MonsterDef[]>('monsters.json');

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
refuses('spell', spell({ classes: [] }), 'classes', 'no class list');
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

assert(refs.classes.find(c => c.id === 'fighter')!.subclasses!.length === 1 && refs.spells.every(s => s.source === undefined), 'merging leaves the SRD refs unchanged');
assert(all.classes.find(c => c.id === 'fighter')!.subclasses!.map(s => s.id).join() === 'champion,hb-brute', 'homebrew subclass joins its SRD class');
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

console.log(`${checks} checks, ${failures} failures`);
if (failures) process.exit(1);
