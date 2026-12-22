// Check for the pure level-up rules (shared/levelup.ts). Builds a level-1 character of every class the
// way the builder does, levels it to 20 with deterministic choices, and asserts the derived values at
// each level: HP, proficiency, ASIs, spell slots, cantrips and spells known, subclass features, class
// options and their mechanical effects. Then removes levels back to 1 and checks that each undo
// restores the earlier state, and that a character saved before level choices still loads and levels up.
// Multiclassing: prerequisites, proficiencies, HP and hit dice per class, class-level features, combined slots, undo.
// Reads the reference data straight from data/seed (no database). Usage: npx tsx tools/levelup-check.ts
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { clampFeatureUses, deriveCharacter, emptyCharacter, finalScores, normalizeCharacter, restFeatureUses } from '../shared/character';
import { commitFirstLevel, commitLevel, emptyDraft, missingChoices, multiclassBlock, planLevel, removeTopLevel, togglePrepared, type LevelDraft, type LevelPlan } from '../shared/levelup';
import { ABILITIES, type Ability, multiclassSlots, profBonus, spellSlots } from '../shared/rules';
import type { CharacterData, ClassDef, RefData } from '../shared/types';

const SEED = join(process.cwd(), 'data', 'seed');
const read = <T>(f: string): T => JSON.parse(readFileSync(join(SEED, f), 'utf8')) as T;
const progression = read<Record<string, Partial<ClassDef>>>('class-progression.json');
const equipment = read<RefData['equipment']>('items.json');
const srdRefs: RefData = {
  classes: read<ClassDef[]>('classes.json').map(c => ({ ...c, ...(progression[c.id] ?? {}) })),
  races: read('races.json'), backgrounds: read('backgrounds.json'), conditions: read('conditions.json'),
  spells: read('spells.json'), equipment, options: read('class-options.json'), feats: read('feats.json')
};
// The Evolutionist (homebrew, data/seed/expanded) levels against the full seed so its listSpells and option groups
// resolve; the SRD classes keep the top-level refs so their pools stay unchanged. `refs` is the set in use.
const { loadSeed } = await import('../server/seedFiles');
const fullRefs = loadSeed(SEED).refs;
let refs = srdRefs;

let failures = 0;
let checks = 0;
const shortfalls: string[] = [];
function assert(ok: boolean, msg: string) {
  checks++;
  if (!ok) { failures++; console.error(`FAIL ${msg}`); }
}
const eq = (a: unknown, b: unknown, msg: string) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: got ${JSON.stringify(a)}, want ${JSON.stringify(b)}`);

// Option ids picked first when available, so specific mechanics get exercised.
const PREFER = ['defense', 'pact-of-the-tome', 'agonizing-blast', 'beguiling-influence', 'red-dragon'];
const prefer = <T extends { id: string }>(xs: T[], n: number) => [...xs.filter(x => PREFER.includes(x.id)), ...xs.filter(x => !PREFER.includes(x.id))].slice(0, n);

/** Deterministic choices for a plan. ASI: +2 to the primary ability, otherwise spread over the lowest-capped scores. */
function choose(c: CharacterData, plan: LevelPlan, primary: Ability): LevelDraft {
  let draft: LevelDraft = { ...emptyDraft(), hp: plan.avgHp, ...(plan.cls.id !== c.className ? { classId: plan.cls.id } : {}) };
  if (plan.needsSubclass) draft.subclass = plan.cls.subclasses![0].id;
  // Re-plan with the subclass so its features and picks appear; picks can unlock more picks (Pact of the Tome).
  for (let pass = 0; pass < 3; pass++) {
    const p = planLevel(c, refs, plan.level, draft);
    for (const o of p.optionPicks) draft.options[o.feature.id] = prefer(o.available, o.required).map(x => x.id);
    if (p.skills) draft.skills = p.skills.pool.slice(0, p.skills.required);
    const p2 = planLevel(c, refs, plan.level, draft);
    if (p2.expertise) draft.expertise = p2.expertise.pool.slice(0, p2.expertise.required);
    for (const s of p2.spellPicks) {
      // Prefer spells with a known id so Agonizing Blast's prerequisite (eldritch blast) shows up early.
      draft.spells[s.key] = s.pool.slice(0, s.required).map(x => x.id);
    }
    if (p2.asi) {
      const scores = finalScores(c, refs);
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

function levelOne(cls: ClassDef): CharacterData {
  const c = emptyCharacter();
  c.name = `Test ${cls.name}`;
  c.race = 'human';
  c.className = cls.id;
  c.background = 'acolyte';
  const order = [...new Set<Ability>([cls.primary[0], 'con', ...ABILITIES])]; // a CON-primary class (evolutionist) lists CON once
  const array = [15, 14, 13, 12, 10, 8];
  order.forEach((a, i) => { c.baseScores[a] = array[i]; });
  c.skillProfs = [...new Set([...cls.skills.slice(0, cls.skillChoices), 'insight', 'religion'])];
  const list = refs.spells.filter(s => s.classes.includes(cls.id));
  const sc = cls.spellcasting;
  if (sc && cls.caster !== 'half') {
    // Eldritch blast first, as a warlock would.
    const cantrips = list.filter(s => s.level === 0).sort((a, b) => Number(b.id === 'eldritch-blast') - Number(a.id === 'eldritch-blast'));
    const first = list.filter(s => s.level === 1);
    const nCantrips = sc.cantrips?.[0] ?? 0;
    const nSpells = sc.style === 'known' ? sc.known![0] : sc.style === 'spellbook' ? 6 : 0;
    c.spellsKnown = [...cantrips.slice(0, nCantrips), ...first.slice(0, nSpells)].map(s => s.id);
    c.spellsPrepared = [...c.spellsKnown];
  }
  c.inventory = [];
  const plan = planLevel(c, refs, 1, emptyDraft());
  const draft = choose(c, plan, cls.primary[0]);
  eq(missingChoices(c, refs, planLevel(c, refs, 1, draft), draft, { needHp: false }), [], `${cls.id} L1 choices complete`);
  const done = commitFirstLevel(c, refs, draft);
  return { ...done, hpCurrent: deriveCharacter(done, refs).maxHp }; // the server fills current HP on create
}

function countSpells(c: CharacterData) {
  const spells = c.spellsKnown.map(id => refs.spells.find(s => s.id === id)!);
  return { cantrips: spells.filter(s => s.level === 0).length, leveled: spells.filter(s => s.level > 0).length };
}

/** A DEX skill the character is not proficient in (for half-proficiency checks). */
const unskilledDex = (c: CharacterData) => ['acrobatics', 'sleight-of-hand', 'stealth'].find(s => !c.skillProfs.includes(s))!;

const runs = [...srdRefs.classes.map(cls => ({ cls, r: srdRefs })), { cls: fullRefs.classes.find(c => c.id === 'evolutionist')!, r: fullRefs }];
for (const { cls, r } of runs) {
  refs = r;
  const primary = cls.primary[0];
  let c = levelOne(cls);
  const history: CharacterData[] = [c];
  const base = finalScores(c, refs);
  const expectScores = { ...base };
  const subLevel = cls.subclassLevel!;
  const sub = cls.subclasses![0];
  let extra = 0; // spells learned beyond the class tables (Bonus Cantrip, Additional Magical Secrets, Mystic Arcanum, Book of Shadows)

  for (let level = 2; level <= 20; level++) {
    const plan = planLevel(c, refs, level, emptyDraft());
    const draft = choose(c, plan, primary);
    const full = planLevel(c, refs, level, draft);
    for (const p of full.spellPicks) if (p.required < p.count) shortfalls.push(`${cls.id} L${level} ${p.label}: ${p.required}/${p.count}`);
    for (const p of full.optionPicks) if (p.required < p.count) shortfalls.push(`${cls.id} L${level} ${p.feature.name}: ${p.required}/${p.count}`);
    eq(missingChoices(c, refs, full, draft), [], `${cls.id} L${level} choices complete`);
    const grants = [...full.features.flatMap(f => f.def.grants ?? []), ...refs.options.flatMap(g => g.options).flatMap(o => o.grants ?? [])];
    for (const p of full.spellPicks) {
      if (!p.learn || p.key === 'known' || p.key === 'cantrips' || p.key === 'spellbook') continue;
      if (!grants.find(g => g.label === p.label)?.countsAsKnown) extra += p.required;
    }
    if (full.asi) for (const [a, n] of Object.entries(draft.asi)) expectScores[a as Ability] += n!;
    c = commitLevel(c, refs, draft);
    history.push(c);
    const d = deriveCharacter(c, refs);
    const tag = `${cls.id} L${level}`;

    eq(c.level, level, `${tag} level`);
    eq(d.prof, profBonus(level), `${tag} proficiency`);
    const con = d.mods.con;
    const avg = Math.floor(cls.hitDie / 2) + 1;
    const draconic = cls.id === 'sorcerer' ? level : 0;
    eq(d.maxHp, cls.hitDie + con + (level - 1) * (avg + con) + draconic, `${tag} max HP`);
    eq(c.hpCurrent, d.maxHp, `${tag} current HP follows the new maximum`);
    const asiCount = (cls.asiLevels ?? []).filter(l => l <= level).length;
    eq(c.levels.filter(r => r.asi || r.feat).length, asiCount, `${tag} ASIs taken`);
    const want = { ...expectScores };
    if (cls.id === 'barbarian' && level >= 20) { want.str = Math.min(24, want.str + 4); want.con = Math.min(24, want.con + 4); }
    eq(d.scores, want, `${tag} ability scores`);
    eq(d.spellcasting?.slots ?? null, cls.caster === 'none' ? null : spellSlots(cls.caster, level), `${tag} spell slots`);

    // Spells and cantrips known: the class tables plus extra grants (any-class picks may be cantrips, so count both).
    const sc = cls.spellcasting;
    const n = countSpells(c);
    const table = (sc?.cantrips?.[level - 1] ?? 0) + (sc?.style === 'known' ? sc.known![level - 1] : sc?.style === 'spellbook' ? 6 + 2 * (level - 1) : 0);
    if (sc && sc.style !== 'prepared') eq(n.cantrips + n.leveled, table + extra, `${tag} spells and cantrips known`);
    if (sc?.style === 'prepared' && sc.cantrips) eq(n.cantrips, sc.cantrips[level - 1] + extra, `${tag} cantrips known`);

    // Subclass chosen at its level, and its features listed exactly up to this level.
    eq(c.subclass, level >= subLevel ? sub.id : '', `${tag} subclass`);
    const listed = d.features.filter(f => f.source === sub.name).map(f => f.id);
    eq(listed, sub.features.filter(f => f.level <= level).map(f => f.id), `${tag} subclass features`);
    const classListed = d.features.filter(f => f.source === cls.name).map(f => f.id);
    eq(classListed, (cls.progression ?? []).filter(f => f.level <= level).sort((a, b) => a.level - b.level).map(f => f.id), `${tag} class features`);
    eq(d.features.filter(f => f.pending).map(f => f.name), [], `${tag} no pending choices`);
  }

  // Mechanics at 20 (and some on the way).
  const d20 = deriveCharacter(c, refs);
  const at = (lvl: number) => deriveCharacter(history[lvl - 1], refs);
  if (cls.id === 'fighter') {
    const withMail = { ...c, inventory: [{ uid: 'a', name: 'Chain mail', kind: 'armor' as const, ref: 'chain-mail', qty: 1, weight: 55, equipped: true }] };
    eq(deriveCharacter(withMail, refs).ac, 17, 'fighter Defense: chain mail 16 + 1');
    const bow = { ...c, inventory: [{ uid: 'b', name: 'Longbow', kind: 'weapon' as const, ref: 'longbow', qty: 1, weight: 2, equipped: true }] };
    const fighterArchery = c.levels.flatMap(r => Object.values(r.options ?? {}).flat()).includes('archery');
    eq(fighterArchery, true, 'champion took Archery as the additional style');
    eq(deriveCharacter(bow, refs).attacks[0]?.bonus, d20.mods.dex + d20.prof + 2, 'Archery +2 to ranged attacks');
    const sk = unskilledDex(history[6]);
    eq(at(7).skills[sk].value, at(7).mods.dex + Math.ceil(at(7).prof / 2), 'Remarkable Athlete on a non-proficient DEX skill');
    eq(at(6).skills[sk].value, at(6).mods.dex, 'no Remarkable Athlete before 7');
    eq([at(7).checks.str, at(7).checks.int], [at(7).mods.str + Math.ceil(at(7).prof / 2), at(7).mods.int], 'Remarkable Athlete on plain STR checks only');
  }
  if (cls.id === 'sorcerer') eq(d20.ac, 10 + 3 + d20.mods.dex, 'Draconic Resilience AC 13 + DEX');
  if (cls.id === 'monk') {
    eq(ABILITIES.every(a => at(14).saves[a].proficient), true, 'Diamond Soul: all saves proficient at 14');
    eq(at(13).saves.int.proficient, false, 'no Diamond Soul at 13');
    eq(d20.speed, 30 + 30, 'Unarmored Movement +30 at 18+');
  }
  if (cls.id === 'rogue') {
    eq(at(15).saves.wis.proficient, true, 'Slippery Mind at 15');
    eq(c.skillExpertise.length, 4, 'rogue expertise in four skills');
  }
  if (cls.id === 'paladin') {
    eq(at(6).saves.str.value - at(6).mods.str, Math.max(1, at(6).mods.cha), 'Aura of Protection');
    eq(at(5).saves.str.value, at(5).mods.str, 'no aura before 6');
  }
  if (cls.id === 'bard') {
    const sk = unskilledDex(history[1]);
    eq(at(2).skills[sk].value, at(2).mods.dex + 1, 'Jack of All Trades on a non-proficient skill');
    eq(at(2).initiative, at(2).mods.dex + 1, 'Jack of All Trades on initiative');
    eq(ABILITIES.map(a => at(2).checks[a]), ABILITIES.map(a => at(2).mods[a] + 1), 'Jack of All Trades on plain ability checks');
    eq(ABILITIES.map(a => at(1).checks[a]), ABILITIES.map(a => at(1).mods[a]), 'no Jack of All Trades at bard 1');
    eq(c.skillExpertise.length, 4, 'bard expertise in four skills');
  }
  if (cls.id === 'barbarian') eq(d20.speed, 30 + 10, 'Fast Movement');
  if (cls.id === 'evolutionist') {
    // PDF p5: Visceral Surge 1/2/3 uses at slot level = augmentation stage ceil(level/4); Spells Developed 2@2 .. 11@19.
    for (let l = 1; l <= 20; l++) {
      const slots = Array(9).fill(0);
      if (l > 1) slots[Math.ceil(l / 4) - 1] = l < 5 ? 1 : l < 13 ? 2 : 3;
      eq(at(l).spellcasting?.slots, slots, `evolutionist L${l} Visceral Surge slots`);
      const developed = l < 2 ? 0 : l < 3 ? 2 : l < 5 ? 3 : 2 + Math.floor((l - 1) / 2);
      eq(countSpells(history[l - 1]).leveled, developed, `evolutionist L${l} spells developed`);
    }
    const opts = c.levels.flatMap(r => Object.values(r.options ?? {}).flat());
    const upgrades = refs.options.find(g => g.id === 'evolutionist-upgrades')!.options.map(o => o.id);
    eq(opts.filter(o => upgrades.includes(o)).length, 8, 'evolutionist: eight upgrades by 20');
    eq(opts.filter(o => o.endsWith('-augmentation')).length, 3, 'evolutionist: three augmentations by 10');
  }
  if (cls.id === 'cleric') eq(d20.armorProfs.includes('heavy'), true, 'Life Domain heavy armor');
  if (cls.id === 'warlock') {
    const opts = c.levels.flatMap(r => Object.values(r.options ?? {}).flat());
    eq(opts.includes('pact-of-the-tome'), true, 'warlock took Pact of the Tome');
    eq(opts.includes('agonizing-blast'), true, 'Agonizing Blast offered once eldritch blast is known');
    eq(opts.filter(o => refs.options.find(g => g.id === 'eldritch-invocations')!.options.some(x => x.id === o)).length, 8, 'eight invocations by 20');
    eq(['deception', 'persuasion'].every(s => c.skillProfs.includes(s)), true, 'Beguiling Influence skills');
    // Mystic Arcanum spells are not part of spells known, so Level Up may not swap them away.
    const arcanum = c.levels.flatMap(r => Object.entries(r.spells ?? {}).filter(([k]) => k.startsWith('warlock-mystic-arcanum')).flatMap(([, ids]) => ids));
    const from13 = planLevel(history[11], refs, 13, emptyDraft()).swap?.from.map(s => s.id) ?? [];
    assert(arcanum.length > 0 && history[11].spellsKnown.includes(arcanum[0]), 'warlock learned a 6th-level arcanum spell at 11');
    eq(from13.filter(id => arcanum.includes(id)), [], 'warlock L13 swap list excludes arcanum spells');
  }
  if (cls.id === 'bard') {
    const secrets = history[5].levels.find(r => r.level === 6)?.spells?.['lore-additional-magical-secrets-6:0'] ?? [];
    const from7 = planLevel(history[5], refs, 7, emptyDraft()).swap?.from.map(s => s.id) ?? [];
    eq([secrets.length, from7.filter(id => secrets.includes(id))], [2, []], 'bard L7 swap list excludes Additional Magical Secrets');
    // Magical Secrets spells count as bard spells known, so Level Up may swap them, even from another class's list.
    const d10 = choose(history[8], planLevel(history[8], refs, 10, emptyDraft()), primary);
    const pick = planLevel(history[8], refs, 10, d10).spellPicks.find(p => p.key === 'bard-magical-secrets-10:0')!;
    const foreign = pick.pool.find(s => s.level >= 1 && !s.classes.includes('bard') && !Object.values(d10.spells).flat().includes(s.id))!;
    d10.spells[pick.key] = [foreign.id, ...d10.spells[pick.key].filter(id => id !== foreign.id)].slice(0, pick.required);
    const b10 = commitLevel(history[8], refs, d10);
    const swap11 = planLevel(b10, refs, 11, emptyDraft()).swap;
    eq(swap11?.from.some(s => s.id === foreign.id), true, 'bard L11 swap list offers a Magical Secrets spell');
    eq(swap11?.to.some(s => !s.classes.includes('bard')), false, 'bard swap replacements come from the bard list');
    const d11 = { ...choose(b10, planLevel(b10, refs, 11, emptyDraft()), primary) };
    const to = planLevel(b10, refs, 11, d11).swap!.to.find(s => !Object.values(d11.spells).flat().includes(s.id))!.id;
    d11.swap = { from: foreign.id, to };
    const b11 = commitLevel(b10, refs, d11);
    eq([b11.spellsKnown.includes(foreign.id), b11.spellsKnown.includes(to)], [false, true], 'Magical Secrets spell swapped away');
    eq(removeTopLevel(b11, refs).spellsKnown.includes(foreign.id), true, 'undo restores the swapped Magical Secrets spell');
  }

  // Feature uses: maximum at key levels (computed in shared/character.ts from the seed's `uses`).
  const uses = (lvl: number, id: string) => at(lvl).features.find(f => f.id === id)?.uses;
  const maxAt = (id: string, levels: number[]) => levels.map(l => { const u = uses(l, id); return u ? (u.unlimited ? 'unlimited' : u.max) : null; });
  if (cls.id === 'barbarian') {
    eq(maxAt('barbarian-rage-1', [1, 2, 3, 5, 6, 11, 12, 16, 17, 19, 20]), [2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 'unlimited'], 'Rage uses by level');
    eq(uses(1, 'barbarian-rage-1')?.recharge, 'long', 'Rage recharges on a long rest');
    const rr = uses(11, 'barbarian-relentless-rage-11');
    eq([rr?.kind, rr?.recharge, rr?.dc], ['dc', 'short', { base: 10, step: 5 }], 'Relentless Rage is a DC counter reset on a short rest');
  }
  if (cls.id === 'monk') {
    eq(maxAt('monk-ki-2', [1]), [null], 'no ki at monk 1');
    for (let l = 2; l <= 20; l++) eq(uses(l, 'monk-ki-2')?.max, l, `ki points = monk level ${l}`);
    eq([uses(2, 'monk-ki-2')?.kind, uses(2, 'monk-ki-2')?.recharge], ['pool', 'short'], 'ki is a short-rest pool');
  }
  if (cls.id === 'cleric') eq(maxAt('cleric-channel-divinity-2', [1, 2, 5, 6, 17, 18, 20]), [null, 1, 1, 2, 2, 3, 3], 'cleric Channel Divinity 1/2/3');
  if (cls.id === 'paladin') {
    for (let l = 1; l <= 20; l++) eq(uses(l, 'paladin-lay-on-hands-1')?.max, 5 * l, `Lay on Hands = 5 x paladin level ${l}`);
    eq(uses(3, 'devotion-channel-divinity-3')?.max, 1, 'paladin Channel Divinity once per short rest');
    eq(uses(1, 'paladin-divine-sense-1')?.max, Math.max(1, 1 + at(1).mods.cha), 'Divine Sense = 1 + CHA (min 1)');
  }
  if (cls.id === 'bard') {
    for (const l of [1, 4, 5, 12, 20]) eq(uses(l, 'bard-bardic-inspiration-1')?.max, Math.max(1, at(l).mods.cha), `Bardic Inspiration = CHA mod at ${l}`);
    eq([uses(4, 'bard-bardic-inspiration-1')?.recharge, uses(5, 'bard-bardic-inspiration-1')?.recharge], ['long', 'short'], 'Font of Inspiration: short rest from 5');
    const lowCha = { ...history[0], baseScores: { ...history[0].baseScores, cha: 8 } };
    eq(deriveCharacter(lowCha, refs).features.find(f => f.id === 'bard-bardic-inspiration-1')?.uses?.max, 1, 'Bardic Inspiration at least 1');
  }
  if (cls.id === 'fighter') {
    eq(maxAt('fighter-second-wind-1', [1, 20]), [1, 1], 'Second Wind once');
    eq(maxAt('fighter-action-surge-2', [1, 2, 16, 17]), [null, 1, 1, 2], 'Action Surge 1, 2 from 17');
    eq(maxAt('fighter-indomitable-9', [8, 9, 12, 13, 16, 17]), [null, 1, 1, 2, 2, 3], 'Indomitable 1/2/3');
  }
  if (cls.id === 'sorcerer') eq(maxAt('sorcerer-font-of-magic-2', [1, 2, 10, 20]), [null, 2, 10, 20], 'sorcery points = sorcerer level');
  if (cls.id === 'druid') eq(maxAt('druid-wild-shape-2', [2, 19, 20]), [2, 2, 'unlimited'], 'Wild Shape twice, unlimited at 20');
  if (cls.id === 'wizard') eq(maxAt('wizard-arcane-recovery-1', [1, 20]), [1, 1], 'Arcane Recovery once');
  if (cls.id === 'warlock') eq([uses(20, 'warlock-eldritch-master-20')?.max, uses(20, 'warlock-eldritch-master-20')?.recharge], [1, 'long'], 'Eldritch Master once per long rest');
  if (cls.id === 'wizard') eq([uses(20, 'wizard-signature-spells-20')?.max, uses(20, 'wizard-signature-spells-20')?.recharge], [2, 'short'], 'Signature Spells: two casts per short rest');
  if (cls.id === 'sorcerer') {
    const spent = (lvl: number, n: number) => ({ ...history[lvl - 1], featureUses: { 'sorcerer-font-of-magic-2': n } });
    eq(restFeatureUses(spent(20, 10), refs, 'short'), { 'sorcerer-font-of-magic-2': 6 }, 'Sorcerous Restoration: short rest gives back 4 sorcery points');
    eq(restFeatureUses(spent(20, 3), refs, 'short'), {}, 'Sorcerous Restoration: no more than were spent');
    eq(restFeatureUses(spent(19, 10), refs, 'short'), { 'sorcerer-font-of-magic-2': 10 }, 'no Sorcerous Restoration before 20');
    eq(restFeatureUses(spent(20, 10), refs, 'long'), {}, 'long rest restores every sorcery point');
  }

  // Spent uses: clamped when the maximum drops (removing a level), dropped when the feature is lost.
  if (cls.id === 'barbarian') {
    const spent = { ...history[5], featureUses: { 'barbarian-rage-1': 4 } }; // level 6: 4 rages
    eq(uses(6, 'barbarian-rage-1')?.max, 4, 'rage max at 6');
    const down = removeTopLevel(spent, refs);
    eq(down.featureUses, { 'barbarian-rage-1': 3 }, 'removing level 6 clamps spent rages to the new max 3');
    eq(deriveCharacter({ ...history[4], featureUses: { 'barbarian-rage-1': 9 } }, refs).features.find(f => f.id === 'barbarian-rage-1')?.uses?.used, 3, 'derived used is clamped to max');
    eq(clampFeatureUses({ ...history[19], featureUses: { 'barbarian-rage-1': 5 } }, refs), {}, 'unlimited rage at 20 keeps no spent count');
    const rested = { ...history[10], featureUses: { 'barbarian-rage-1': 2, 'barbarian-relentless-rage-11': 1 } };
    eq(restFeatureUses(rested, refs, 'short'), { 'barbarian-rage-1': 2 }, 'short rest resets Relentless Rage only');
    eq(restFeatureUses(rested, refs, 'long'), {}, 'long rest resets every feature');
  }
  if (cls.id === 'monk') {
    const down = removeTopLevel({ ...history[1], featureUses: { 'monk-ki-2': 2, 'not-a-feature': 1 } }, refs);
    eq(down.featureUses, {}, 'removing monk 2 drops spent ki (feature lost) and unknown keys');
  }

  // Undo every level and compare with the state saved before it was taken.
  let back = c;
  for (let level = 20; level > 1; level--) {
    back = removeTopLevel(back, refs);
    const want = history[level - 2];
    const pick = (x: CharacterData) => ({ level: x.level, subclass: x.subclass, levels: x.levels, hpGains: x.hpGains, known: [...x.spellsKnown].sort(), prepared: [...x.spellsPrepared].sort(), skills: [...x.skillProfs].sort(), expertise: [...x.skillExpertise].sort() });
    eq(pick(back), pick(want), `${cls.id} undo to L${level - 1}`);
  }
}
refs = srdRefs;

// A swap replaces one known spell, and undo puts it back.
{
  const cls = refs.classes.find(c => c.id === 'sorcerer')!;
  let c = levelOne(cls);
  const plan = planLevel(c, refs, 2, emptyDraft());
  const draft = choose(c, plan, 'cha');
  const from = plan.swap!.from[0].id;
  const to = planLevel(c, refs, 2, draft).swap!.to.find(s => !Object.values(draft.spells).flat().includes(s.id))!.id;
  draft.swap = { from, to };
  c = commitLevel(c, refs, draft);
  eq([c.spellsKnown.includes(from), c.spellsKnown.includes(to)], [false, true], 'swap replaces the spell');
  const undone = removeTopLevel(c, refs);
  eq([undone.spellsKnown.includes(from), undone.spellsKnown.includes(to)], [true, false], 'undo restores the swapped spell');
}

// Feat instead of an ASI: Grappler needs STR 13.
{
  const cls = refs.classes.find(c => c.id === 'fighter')!;
  let c = levelOne(cls);
  for (let level = 2; level <= 3; level++) c = commitLevel(c, refs, choose(c, planLevel(c, refs, level, emptyDraft()), 'str'));
  const draft = { ...choose(c, planLevel(c, refs, 4, emptyDraft()), 'str'), asiMode: 'feat' as const, feat: 'grappler', asi: {} };
  c = commitLevel(c, refs, draft);
  const d = deriveCharacter(c, refs);
  eq(d.features.some(f => f.source === 'Feat' && f.name === 'Grappler'), true, 'Grappler listed as a feat');
  const p = planLevel(c, refs, 5, emptyDraft());
  eq(p.asi, false, 'no ASI at fighter 5');
  const wizard = levelOne(refs.classes.find(x => x.id === 'wizard')!);
  let w = { ...wizard, baseScores: { ...wizard.baseScores, str: 8 } };
  for (let level = 2; level <= 3; level++) w = commitLevel(w, refs, choose(w, planLevel(w, refs, level, emptyDraft()), 'int'));
  const wd = { ...choose(w, planLevel(w, refs, 4, emptyDraft()), 'int'), asiMode: 'feat' as const, feat: 'grappler', asi: {} };
  eq(missingChoices(w, refs, planLevel(w, refs, 4, wd), wd).includes('Feat'), true, 'Grappler refused below STR 13');
  const over = { ...choose(w, planLevel(w, refs, 4, emptyDraft()), 'int'), asi: { int: 2, wis: 1 } };
  eq(missingChoices(w, refs, planLevel(w, refs, 4, over), over).includes('Ability Score Improvement'), true, 'ASI over +2 refused');
}

// A character saved before level choices existed: no `levels`, level 5, no subclass.
{
  const legacy = JSON.parse(JSON.stringify(levelOne(refs.classes.find(c => c.id === 'fighter')!))) as Partial<CharacterData>;
  delete legacy.levels;
  legacy.level = 5;
  const c = normalizeCharacter(legacy);
  eq(c.levels, [], 'legacy character gets an empty level list');
  eq(c.featureUses, {}, 'legacy character gets empty feature uses');
  eq(normalizeCharacter({ ...legacy, featureUses: { a: 2, b: -1, c: 1.7, d: 'x' as unknown as number } }).featureUses, { a: 2, c: 1 }, 'feature uses keep whole positive counts');
  eq(normalizeCharacter({ ...legacy, featureUses: [3] as unknown as Record<string, number> }).featureUses, {}, 'malformed feature uses reset');
  const d = deriveCharacter(c, refs);
  assert(d.features.some(f => f.pending), 'legacy features with unmade choices are marked pending');
  const plan = planLevel(c, refs, 6, emptyDraft());
  eq(plan.needsSubclass, true, 'legacy character past its subclass level is offered the subclass');
  const next = commitLevel(c, refs, choose(c, plan, 'str'));
  eq([next.level, next.subclass], [6, 'champion'], 'legacy character levels up');
  // Free-text subclass that matches no SRD subclass: picking one at Level Up, then undoing, restores the text.
  const custom = { ...c, subclass: 'Battle Master' };
  const customNext = commitLevel(custom, refs, choose(custom, planLevel(custom, refs, 6, emptyDraft()), 'str'));
  eq(customNext.subclass, 'champion', 'legacy free-text subclass replaced by the pick');
  eq(removeTopLevel(customNext, refs).subclass, 'Battle Master', 'undo restores the legacy subclass text');

  // Picking the subclass late brings its earlier features and their picks (Circle of the Land at druid 3).
  const druid = normalizeCharacter({ ...levelOne(refs.classes.find(x => x.id === 'druid')!), levels: undefined, level: 2 } as Partial<CharacterData>);
  const dp = planLevel(druid, refs, 3, { ...emptyDraft(), subclass: 'land' });
  eq(dp.features.filter(f => f.source === 'Circle of the Land').map(f => f.def.level), [2, 2, 2], 'late subclass lists its 2nd-level features');
  eq([dp.optionPicks.some(p => p.group.id === 'land-terrain'), dp.spellPicks.some(p => p.label === 'Bonus cantrip')], [true, true], 'late subclass asks for its earlier picks');
  const dn = commitLevel(druid, refs, choose(druid, dp, 'wis'));
  eq(deriveCharacter(dn, refs).features.filter(f => f.pending).map(f => f.name), [], 'late subclass picks are shown as made');
}

// Racial traits and the background feature are listed with descriptions; racial uses follow character level.
{
  const base = levelOne(refs.classes.find(c => c.id === 'fighter')!);
  const dragon = deriveCharacter({ ...base, race: 'dragonborn' }, refs);
  const breath = dragon.features.find(f => f.id === 'dragonborn-breath-weapon');
  eq([breath?.kind, breath?.uses?.max, breath?.uses?.recharge], ['race', 1, 'short'], 'Dragonborn Breath Weapon once per short rest');
  eq(deriveCharacter({ ...base, race: 'half-orc' }, refs).features.find(f => f.id === 'half-orc-relentless-endurance')?.uses?.recharge, 'long', 'Relentless Endurance once per long rest');
  eq(deriveCharacter({ ...base, race: 'halfling' }, refs).features.find(f => f.id === 'halfling-lucky')?.uses, undefined, 'Halfling Lucky has no uses');
  const tief = (level: number) => deriveCharacter({ ...base, race: 'tiefling', level }, refs).features.find(f => f.id === 'tiefling-infernal-legacy')?.uses?.max;
  eq([tief(1), tief(3), tief(5)], [undefined, 1, 2], 'Infernal Legacy uses by character level');
  const bg = dragon.features.find(f => f.kind === 'background');
  eq([bg?.name, bg?.description ? 'described' : 'missing'], ['Shelter of the Faithful', 'described'], 'background feature listed with a description');
  eq(refs.races.every(r => (r.features ?? []).length > 0 && r.features!.every(f => f.description)), true, 'every race has described traits');
  eq(refs.backgrounds.every(b => !!b.featureDescription), true, 'every background feature is described');
}

// R3 (T19): a class outside the campaign ruleset levels through levelUpRefs with every choice satisfiable, and the
// view's internal derivations agree with the sheet (stamped with the campaign ruleset, so R4 matches). Catches: a
// fighter-2024 in a 2014 campaign stuck on 2024-only picks (masteries, fighting-style feats), an SRD fighter in a 2024
// campaign losing its 2014 picks, and level-up scores diverging from the sheet's.
{
  const { loadSeed } = await import('../server/seedFiles');
  const { autoDraft, autoLevel } = await import('./autolevel');
  const { levelUpRefs, withRuleset } = await import('../shared/ruleset');
  const full = loadSeed(SEED).refs;
  for (const [classId, campaign, opts] of [
    ['fighter-2024', '2014', { race: 'half-orc', background: 'acolyte-2024' }],
    ['fighter', '2024', { race: 'dwarf', background: 'acolyte' }],
  ] as const) {
    let c = autoLevel(full, classId, 3, opts).history[2];
    eq(c.level, 3, `R3: ${classId} built to 3`);
    for (const level of [4, 5]) {
      const view = levelUpRefs(full, campaign, c, classId);
      const draft = autoDraft(c, view, level);
      eq(missingChoices(c, view, planLevel(c, view, level, draft), draft), [], `R3: ${classId} in a ${campaign} campaign, level ${level} has no unsatisfiable choices`);
      c = commitLevel(c, view, draft);
      eq(deriveCharacter(c, view).scores, deriveCharacter(c, withRuleset(full, campaign)).scores, `R3: ${classId} level ${level} scores in level-up match the sheet`);
    }
    eq(c.level, 5, `R3: ${classId} in a ${campaign} campaign reached 5`);
  }
}

// Multiclassing: a level in another class (LevelDraft.classId). Catches: prerequisites not enforced (new class or the
// classes the character has), full starting proficiencies or saves granted, HP using the first class's die or a max
// die for the new class, proficiency from the class level, features at the character level instead of the class level,
// slots not combined (or pact magic merged into them), and undo leaving the multiclass behind.
{
  refs = srdRefs;
  const cls = (id: string) => refs.classes.find(x => x.id === id)!;
  /** Takes the next level in `classId` with deterministic choices (the first class's ASI goes to `primary`). */
  const take = (c: CharacterData, classId: string, primary: Ability = 'str') => {
    const draft = choose(c, planLevel(c, refs, c.level + 1, { ...emptyDraft(), classId }), primary);
    const plan = planLevel(c, refs, c.level + 1, draft);
    eq(missingChoices(c, refs, plan, draft), [], `multiclass ${classId} at character level ${c.level + 1} choices complete`);
    return commitLevel(c, refs, draft);
  };
  const withScores = (c: CharacterData, s: Partial<Record<Ability, number>>) => ({ ...c, baseScores: { ...c.baseScores, ...s } });

  // Prerequisites (final scores; the SRD human adds +1 to each): 13 in the new class's abilities, and in the first class's.
  const f1 = levelOne(cls('fighter'));
  const lowInt = withScores(f1, { int: 11 });
  assert(multiclassBlock(lowInt, refs, 'wizard') !== null, 'fighter with INT 12 may not take wizard');
  const toWizard = { ...emptyDraft(), classId: 'wizard', hp: 4 };
  eq(missingChoices(lowInt, refs, planLevel(lowInt, refs, 2, toWizard), toWizard).includes('Multiclass prerequisites'), true, 'Level Up refuses a class whose prerequisite is unmet');
  assert(multiclassBlock(withScores(f1, { int: 12, str: 11, dex: 11 }), refs, 'wizard') !== null, 'fighter below STR/DEX 13 may not multiclass');
  eq(multiclassBlock(withScores(f1, { int: 12, str: 11, dex: 12 }), refs, 'wizard'), null, 'fighter needs STR or DEX 13, not both');
  eq(multiclassBlock(withScores(f1, { int: 12 }), refs, 'wizard'), null, 'fighter with INT 13 may take wizard');
  eq(multiclassBlock(lowInt, refs, 'fighter'), null, 'the first class is always open');
  eq([multiclassBlock(withScores(f1, { wis: 12, dex: 11 }), refs, 'monk') !== null, multiclassBlock(withScores(f1, { wis: 12, dex: 12 }), refs, 'monk')], [true, null], 'monk needs both DEX 13 and WIS 13');
  assert(multiclassBlock(withScores(f1, { int: 12 }), { ...refs, classes: [...refs.classes, { ...cls('fighter'), id: 'fighter-2024', name: 'Fighter 2024' }] }, 'fighter-2024') !== null, 'no multiclass into the other edition of a class');

  // Fighter 3 / Wizard 2, then fighter 4 (ASI at fighter level 4, character level 6).
  const history: CharacterData[] = [];
  let c = withScores(f1, { int: 12 });
  history.push(c);
  for (const id of ['fighter', 'fighter', 'wizard', 'wizard', 'fighter']) { c = take(c, id); history.push(c); }
  const d = deriveCharacter(c, refs);
  eq(c.level, 6, 'multiclass reached character level 6');
  eq(c.levels.map(r => r.classId ?? c.className), ['fighter', 'fighter', 'fighter', 'wizard', 'wizard', 'fighter'], 'each level records its class');
  eq([c.className, c.subclass], ['fighter', 'champion'], 'first class and its subclass unchanged by multiclassing');
  eq(c.levels.find(r => r.level === 5)?.subclass, 'evocation', 'wizard subclass chosen at wizard level 2 (character level 5)');
  eq(d.prof, profBonus(6), 'proficiency from the character level');
  const con = d.mods.con;
  eq(d.maxHp, 10 + con + 3 * (6 + con) + 2 * (4 + con), 'max HP: fighter d10 in full at 1, average d10 for fighter levels, average d6 for wizard levels');
  eq(d.hitDice.dice, [10, 10, 10, 10, 6, 6], 'hit dice per class');
  eq(d.spellcasting?.slots, spellSlots('full', 2), 'one spellcasting class uses its own table (wizard 2)');
  eq(['int', 'wis'].map(a => d.saves[a as Ability].proficient), [false, false], 'no saving throws from the new class');
  eq(d.armorProfs.includes('all armor'), true, 'first class armor kept');
  eq(c.levels.find(r => r.level === 6)?.asi !== undefined, true, 'ASI at fighter level 4 (character level 6)');
  eq(c.levels.find(r => r.level === 4 || r.level === 5)?.asi, undefined, 'no ASI at character level 4/5 in wizard');
  const wizFeatures = d.features.filter(f => f.source === 'Wizard').map(f => [f.id, f.level]);
  eq(wizFeatures, (cls('wizard').progression ?? []).filter(f => f.level <= 2).map(f => [f.id, f.level]), 'wizard features listed by wizard level');
  eq(d.features.filter(f => f.source === 'School of Evocation').map(f => f.id), cls('wizard').subclasses!.find(s => s.id === 'evocation')!.features.filter(f => f.level <= 2).map(f => f.id), 'wizard subclass features by wizard level');
  eq(d.features.some(f => f.id === 'fighter-extra-attack-5'), false, 'no fighter level 5 features at fighter 4');
  eq(d.features.filter(f => f.pending).map(f => f.name), [], 'no pending choices when multiclassed');
  const wiz1 = history[3].levels.find(r => r.level === 4)!;
  eq([wiz1.spells?.cantrips?.length, wiz1.spells?.spellbook?.length], [cls('wizard').spellcasting!.cantrips![0], 6], 'new wizard learns its 1st-level cantrips and six spellbook spells');
  eq(deriveCharacter(history[3], refs).maxHp - deriveCharacter(history[2], refs).maxHp, 4 + con, 'the first wizard level adds an average d6, not a full die');

  // Undo walks back one level at a time to the exact earlier state.
  let back = c;
  for (let i = history.length - 1; i > 0; i--) {
    back = removeTopLevel(back, refs);
    const pick = (x: CharacterData) => ({ level: x.level, subclass: x.subclass, levels: x.levels, hpGains: x.hpGains, known: [...x.spellsKnown].sort(), skills: [...x.skillProfs].sort(), tools: [...x.toolProfs].sort() });
    eq(pick(back), pick(history[i - 1]), `multiclass undo to character level ${history[i - 1].level}`);
  }

  // Rogue as a new class: Thieves' tools and one rogue skill, both undone with the level.
  const r0 = withScores(f1, { dex: 14 });
  const r1 = take(r0, 'rogue');
  const rec = r1.levels.find(x => x.level === 2)!;
  eq([rec.tools, rec.skills?.length, rec.skills?.every(s => cls('rogue').skills.includes(s))], [["Thieves' tools"], 1, true], 'rogue multiclass: thieves tools and one rogue skill');
  eq(deriveCharacter(r1, refs).saves.dex.proficient, false, 'rogue multiclass gives no DEX save');
  const r1back = removeTopLevel(r1, refs);
  eq([r1back.toolProfs, r1back.skillProfs], [r0.toolProfs, r0.skillProfs], 'undo removes the multiclass tool and skill');

  // Multiclass spell slots: caster levels add up (half casters round down), pact magic stays apart.
  const build = (first: string, scores: Partial<Record<Ability, number>>, ids: string[], primary: Ability) => {
    let x = withScores(levelOne(cls(first)), scores);
    for (const id of ids) x = take(x, id, primary);
    return x;
  };
  const wc = build('wizard', { wis: 12 }, ['wizard', 'wizard', 'cleric', 'cleric'], 'int');
  eq(deriveCharacter(wc, refs).spellcasting?.slots, multiclassSlots([{ caster: 'full', level: 5 }]), 'wizard 3 / cleric 2: caster level 5 slots');
  eq(deriveCharacter(wc, refs).spellcasting?.classes.map(k => k.ability), ['int', 'wis'], 'each class keeps its own spellcasting ability');
  const ps = build('paladin', { cha: 14, str: 12 }, ['paladin', 'sorcerer', 'sorcerer', 'sorcerer'], 'str');
  eq(deriveCharacter(ps, refs).spellcasting?.slots, spellSlots('full', 4), 'paladin 2 / sorcerer 3: caster level 1 + 3 = 4');
  const ws = build('warlock', {}, ['warlock', 'sorcerer', 'sorcerer', 'sorcerer'], 'cha');
  const wsd = deriveCharacter(ws, refs).spellcasting!;
  eq([wsd.slots, wsd.pact?.slots, wsd.shortRest], [spellSlots('full', 3), spellSlots('pact', 2), false], 'warlock 2 / sorcerer 3: sorcerer slots plus separate pact slots');
  const wf = build('warlock', { str: 12 }, ['fighter'], 'cha');
  const wfd = deriveCharacter(wf, refs).spellcasting!;
  eq([wfd.slots, wfd.pact, wfd.shortRest], [spellSlots('pact', 1), undefined, true], 'warlock 1 / fighter 1: pact slots alone recover on a short rest');

  // 2024 half casters (paladin-2024, ranger-2024) round their caster level up: paladin-2024 1 + cleric-2024 1 = 2.
  const { characterSlots } = await import('../shared/character');
  const c24 = (id: string) => fullRefs.classes.find(x => x.id === id)!;
  eq(characterSlots([{ cls: c24('paladin-2024'), level: 1 }, { cls: c24('cleric-2024'), level: 1 }]).slots, spellSlots('full', 2), '2024 paladin 1 / cleric 1: caster level 2 (half rounded up)');
  eq(characterSlots([{ cls: cls('paladin'), level: 1 }, { cls: cls('cleric'), level: 1 }]).slots, spellSlots('full', 1), '2014 paladin 1 / cleric 1: caster level 1 (half rounded down)');

  // Class features scale with their class level: Unarmored Movement at monk 2 in a character of level 6.
  const mf = build('monk', { str: 12, wis: 12 }, ['monk', 'fighter', 'fighter', 'fighter', 'fighter'], 'dex');
  eq(deriveCharacter(mf, refs).speed, 30 + 10, 'monk 2 / fighter 4: Unarmored Movement +10 by monk level');
  eq(deriveCharacter(mf, refs).features.find(f => f.id === 'monk-ki-2')?.uses?.max, 2, 'ki points follow monk level');

  // Preparing: a single-class character keeps its limit rules (none for 2014 classes).
  eq(togglePrepared(wc, refs, 'cure-wounds').includes('cure-wounds'), true, '2014 multiclass prepares without a table limit');
}

console.log(`${checks} checks, ${failures} failed`);
if (shortfalls.length) console.log(`Catalogue shortfalls (fewer spells/options than the rules allow; the pick asks for what exists):\n  ${shortfalls.join('\n  ')}`);
process.exit(failures ? 1 : 0);
