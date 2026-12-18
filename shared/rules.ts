// D&D 5e SRD rules math shared by server and client. Everything here is derived,
// never stored, so a character sheet is always consistent with its inputs.

export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];

export const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Strength', dex: 'Dexterity', con: 'Constitution',
  int: 'Intelligence', wis: 'Wisdom', cha: 'Charisma',
};

export const SKILLS: { id: string; name: string; ability: Ability }[] = [
  { id: 'acrobatics', name: 'Acrobatics', ability: 'dex' },
  { id: 'animal-handling', name: 'Animal Handling', ability: 'wis' },
  { id: 'arcana', name: 'Arcana', ability: 'int' },
  { id: 'athletics', name: 'Athletics', ability: 'str' },
  { id: 'deception', name: 'Deception', ability: 'cha' },
  { id: 'history', name: 'History', ability: 'int' },
  { id: 'insight', name: 'Insight', ability: 'wis' },
  { id: 'intimidation', name: 'Intimidation', ability: 'cha' },
  { id: 'investigation', name: 'Investigation', ability: 'int' },
  { id: 'medicine', name: 'Medicine', ability: 'wis' },
  { id: 'nature', name: 'Nature', ability: 'int' },
  { id: 'perception', name: 'Perception', ability: 'wis' },
  { id: 'performance', name: 'Performance', ability: 'cha' },
  { id: 'persuasion', name: 'Persuasion', ability: 'cha' },
  { id: 'religion', name: 'Religion', ability: 'int' },
  { id: 'sleight-of-hand', name: 'Sleight of Hand', ability: 'dex' },
  { id: 'stealth', name: 'Stealth', ability: 'dex' },
  { id: 'survival', name: 'Survival', ability: 'wis' },
];

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];

/** Point-buy cost per score (SRD: 27 points, scores 8-15). */
export const POINT_BUY_COST: Record<number, number> = {
  8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9,
};
export const POINT_BUY_BUDGET = 27;

export const XP_THRESHOLDS = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000,
  85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
];

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function profBonus(level: number): number {
  return 2 + Math.floor((Math.max(1, level) - 1) / 4);
}

export function levelForXp(xp: number): number {
  let lvl = 1;
  for (let i = 0; i < XP_THRESHOLDS.length; i++) if (xp >= XP_THRESHOLDS[i]) lvl = i + 1;
  return Math.min(20, lvl);
}

export function fmtMod(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

/** Full-caster spell slots by spell level (index 0 = 1st level), levels 1-20. */
const FULL_SLOTS: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1],
  [4, 3, 3, 3, 2], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1],
  [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];
const HALF_SLOTS: number[][] = [
  [], [2], [3], [3], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2],
  [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 2],
  [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2],
];

export type CasterType = 'full' | 'half' | 'artificer' | 'pact' | 'surge' | 'none';

/** Slots that come back on a short rest as well as a long one: warlock pact magic and the Evolutionist's Visceral Surge. */
export function slotsRecoverOnShortRest(caster: CasterType): boolean {
  return caster === 'pact' || caster === 'surge';
}

/** Levels a class contributes to a multiclass caster level (pact magic, surge and non-casters contribute none):
 *  full casters their level, half casters half rounded down, artificers half rounded up. */
export function casterLevel(caster: CasterType, level: number): number {
  const lvl = Math.min(20, Math.max(0, level));
  if (caster === 'full') return lvl;
  if (caster === 'half') return Math.floor(lvl / 2);
  if (caster === 'artificer') return Math.ceil(lvl / 2);
  return 0;
}

/** Slots of a multiclass spellcaster: the full-caster table at the summed caster level. */
export function multiclassSlots(classes: { caster: CasterType; level: number }[]): number[] {
  const total = Math.min(20, classes.reduce((n, c) => n + casterLevel(c.caster, c.level), 0));
  return total ? pad(FULL_SLOTS[total - 1]) : Array(9).fill(0);
}

/** Returns max slots for each spell level 1-9 (index 0 = level 1). */
export function spellSlots(caster: CasterType, level: number): number[] {
  const lvl = Math.min(20, Math.max(1, level));
  if (caster === 'full') return pad(FULL_SLOTS[lvl - 1]);
  if (caster === 'half') return pad(HALF_SLOTS[lvl - 1]);
  // The artificer table is the full-caster table at half its level, rounded up (two 1st-level slots at level 1).
  if (caster === 'artificer') return pad(FULL_SLOTS[casterLevel('artificer', lvl) - 1]);
  if (caster === 'pact') {
    // Warlock pact magic: a few slots, all at one level (returned as its spell level).
    const count = lvl === 1 ? 1 : lvl < 11 ? 2 : lvl < 17 ? 3 : 4;
    const slotLevel = lvl < 3 ? 1 : lvl < 5 ? 2 : lvl < 7 ? 3 : lvl < 9 ? 4 : 5;
    const out = Array(9).fill(0);
    out[slotLevel - 1] = count;
    return out;
  }
  if (caster === 'surge') {
    // Evolutionist Visceral Surge: none at level 1, then 1/2/3 uses, all at the augmentation stage ceil(level/4).
    const out = Array(9).fill(0);
    if (lvl > 1) out[Math.ceil(lvl / 4) - 1] = lvl < 5 ? 1 : lvl < 13 ? 2 : 3;
    return out;
  }
  return Array(9).fill(0);
}

function pad(arr: number[] | undefined): number[] {
  const out = Array(9).fill(0);
  (arr ?? []).forEach((v, i) => (out[i] = v));
  return out;
}

/** Hit points at a level: max die at level 1, then average (rounded up) per level. */
export function maxHp(hitDie: number, level: number, conMod: number): number {
  const avg = Math.floor(hitDie / 2) + 1;
  return hitDie + conMod + (Math.max(1, level) - 1) * (avg + conMod);
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
