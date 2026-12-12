// Pure derivation of every computed character value. Used by the server (token HP/AC
// sync, roll modifiers) and the client (sheet, builder preview), so the numbers match.
import { ABILITIES, type Ability, SKILLS, abilityMod, profBonus, spellSlots, fmtMod } from './rules';
import type { CharacterData, ClassDef, Derived, RefData, InventoryItem } from './types';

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
    personality: { traits: '', ideals: '', bonds: '', flaws: '' }, notes: '',
  };
}

export function findClass(refs: RefData, id: string): ClassDef {
  return refs.classes.find(c => c.id === id) ?? refs.classes[0];
}

/** Final ability scores: base + racial bonuses + free choices (never above 20). */
export function finalScores(c: CharacterData, refs: RefData): Record<Ability, number> {
  const race = refs.races.find(r => r.id === c.race);
  const out = { ...c.baseScores } as Record<Ability, number>;
  for (const a of ABILITIES) {
    out[a] = (c.baseScores[a] ?? 10) + (race?.asi[a] ?? 0) + (c.racialChoices[a] ?? 0);
    out[a] = Math.min(20, out[a]);
  }
  return out;
}

export function hpForLevel(c: CharacterData, hitDie: number, conMod: number): number {
  const avg = Math.floor(hitDie / 2) + 1;
  let total = hitDie + conMod;
  for (let lvl = 2; lvl <= Math.max(1, c.level); lvl++) {
    const gain = c.hpGains[lvl - 2] ?? avg;
    total += Math.max(1, gain) + conMod;
  }
  return Math.max(1, total);
}

function armorValue(c: CharacterData, refs: RefData, mods: Record<Ability, number>, cls: ClassDef) {
  const worn = c.inventory.filter(i => i.equipped && i.kind === 'armor' && i.ref);
  const shield = c.inventory.some(i => i.equipped && i.ref === 'shield');
  const body = worn
    .map(i => refs.equipment.armor.find(a => a.id === i.ref))
    .filter((a): a is NonNullable<typeof a> => !!a && a.type !== 'shield')
    .sort((a, b) => b.ac - a.ac)[0];
  let ac: number;
  let source: string;
  if (body) {
    const dexPart = body.dexCap === null ? mods.dex : Math.min(mods.dex, body.dexCap);
    ac = body.ac + dexPart;
    source = body.name;
  } else if (cls.id === 'monk') {
    ac = 10 + mods.dex + mods.wis; source = 'Unarmored Defense';
  } else if (cls.id === 'barbarian') {
    ac = 10 + mods.dex + mods.con; source = 'Unarmored Defense';
  } else {
    ac = 10 + mods.dex; source = 'Unarmored';
  }
  if (shield) { ac += 2; source += ' + Shield'; }
  return { ac, source };
}

function itemWeight(i: InventoryItem): number {
  return i.weight * Math.max(0, i.qty);
}

export function deriveCharacter(c: CharacterData, refs: RefData): Derived {
  const cls = findClass(refs, c.className);
  const race = refs.races.find(r => r.id === c.race);
  const scores = finalScores(c, refs);
  const mods = Object.fromEntries(ABILITIES.map(a => [a, abilityMod(scores[a])])) as Record<Ability, number>;
  const prof = profBonus(c.level);

  const saves = Object.fromEntries(ABILITIES.map(a => {
    const proficient = cls.saves.includes(a);
    return [a, { value: mods[a] + (proficient ? prof : 0), proficient }];
  })) as Derived['saves'];

  const skills: Derived['skills'] = {};
  for (const s of SKILLS) {
    const proficient = c.skillProfs.includes(s.id);
    const expertise = c.skillExpertise.includes(s.id);
    skills[s.id] = {
      proficient, expertise, ability: s.ability,
      value: mods[s.ability] + (proficient ? prof : 0) + (expertise ? prof : 0),
    };
  }

  const { ac, source } = armorValue(c, refs, mods, cls);
  const passivePerception = 10 + skills['perception'].value;
  const maxHp = hpForLevel(c, cls.hitDie, mods.con);

  let spellcasting: Derived['spellcasting'] = null;
  if (cls.caster !== 'none' && cls.spellAbility) {
    const ab = cls.spellAbility;
    const slots = spellSlots(cls.caster, c.level);
    const slotsLeft = slots.map((n, i) => Math.max(0, n - (c.slotsUsed[i] ?? 0)));
    spellcasting = {
      ability: ab,
      attack: prof + mods[ab],
      saveDc: 8 + prof + mods[ab],
      slots,
      slotsLeft,
    };
  }

  const weight = c.inventory.reduce((sum, i) => sum + itemWeight(i), 0)
    + (Object.values(c.currency).reduce((a, b) => a + b, 0) / 50);
  const carryCapacity = scores.str * 15;
  const encumbrance: Derived['encumbrance'] = weight > carryCapacity * (2 / 3) ? 'heavily' : weight > scores.str * 5 ? 'encumbered' : 'none';

  // Attacks: equipped weapons, plus any weapon held even if not equipped? Equipped only.
  const attacks: Derived['attacks'] = [];
  for (const it of c.inventory) {
    if (!it.equipped || it.kind !== 'weapon' || !it.ref) continue;
    const w = refs.equipment.weapons.find(x => x.id === it.ref);
    if (!w) continue;
    const finesse = w.properties.includes('finesse');
    const ranged = w.category.includes('ranged');
    const useAbility: Ability = ranged ? 'dex' : finesse ? (mods.dex >= mods.str ? 'dex' : 'str') : 'str';
    const proficient = cls.weapons.some(p => w.category.startsWith(p.split(' ')[0]) || p === w.name.toLowerCase() || p.includes(w.id));
    const bonus = mods[useAbility] + (proficient ? prof : 0);
    const range = w.properties.find(p => p.startsWith('ammunition') || p.startsWith('thrown'))?.replace(/^(ammunition|thrown) /, '') ?? 'melee';
    attacks.push({ id: it.uid, name: w.name, bonus, damage: `${w.damage}${mods[useAbility] ? (mods[useAbility] > 0 ? '+' : '') + mods[useAbility] : ''}`, damageType: w.damageType, range: ranged ? `ammo ${range}` : range === 'melee' ? '5 ft.' : `${range} ft.`, finesse });
  }

  return {
    scores, mods, prof, saves, skills,
    ac, acSource: source,
    initiative: mods.dex,
    speed: race?.speed ?? 30,
    passivePerception,
    maxHp,
    hitDice: { die: cls.hitDie, total: c.level, remaining: Math.max(0, c.level - c.hitDiceUsed) },
    spellcasting,
    weight: Math.round(weight * 10) / 10,
    carryCapacity,
    encumbrance,
    attacks,
  };
}

export const fmt = fmtMod;
