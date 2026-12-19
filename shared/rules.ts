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

const isLevel = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 20;

/** The XP a character of `level` holds at least: the threshold of that level. */
export function xpFloor(level: number): number {
  return XP_THRESHOLDS[isLevel(level) ? level - 1 : 0];
}

/** Whether a character has the XP for its next level. */
export function canLevelUp(level: number, xp: number): boolean {
  return isLevel(level) && level < 20 && xp >= XP_THRESHOLDS[level];
}

/** The XP bar: current XP, the next level's threshold (null at level 20) and progress within the level, 0..100. */
export function xpProgress(xp: number, level: number): { current: number; next: number | null; pct: number } {
  if (!isLevel(level) || level >= 20) return { current: xp, next: null, pct: 100 };
  const floor = XP_THRESHOLDS[level - 1];
  const next = XP_THRESHOLDS[level];
  return { current: xp, next, pct: Math.max(0, Math.min(100, ((xp - floor) / (next - floor)) * 100)) };
}

export type GuardResult<T> = { ok: true; data: T & { level: number; xp: number } } | { ok: false; error: string };

/**
 * character:save guard, run on the raw payload before normalizeCharacter. Only xp:award changes XP, so the stored
 * XP always replaces the sent one (for the GM too, so a stale autosave can't undo an award). The level must be a
 * whole number 1..20; a player may not rise above the level their stored XP allows. The GM may set any level.
 */
export function guardCharacterSave<T extends { level?: unknown; xp?: unknown }>(
  prev: { level: number; xp: number }, next: T, isGm: boolean,
): GuardResult<T> {
  if (!isLevel(next.level)) return { ok: false, error: 'Invalid level.' };
  if (!isGm && next.level > prev.level && next.level > levelForXp(prev.xp)) return { ok: false, error: 'Not enough XP to level up.' };
  return { ok: true, data: { ...next, level: next.level, xp: prev.xp } };
}

export const XP_AWARD_MAX_IDS = 50;
export const XP_AWARD_MAX = XP_THRESHOLDS[19];

/** Validates an xp:award payload: 1..50 positive whole ids (deduped, in order) and a non-zero whole amount within ±355000. */
export function parseXpAward(p: unknown): { ok: true; ids: number[]; amount: number } | { ok: false; error: string } {
  const { characterIds: raw, amount } = (p && typeof p === 'object' ? p : {}) as { characterIds?: unknown; amount?: unknown };
  if (!Array.isArray(raw) || !raw.length) return { ok: false, error: 'Choose at least one character.' };
  // Checked on the raw list so an oversized payload is refused before any work.
  if (raw.length > XP_AWARD_MAX_IDS) return { ok: false, error: `Too many characters (max ${XP_AWARD_MAX_IDS}).` };
  if (!raw.every(id => typeof id === 'number' && Number.isInteger(id) && id > 0)) return { ok: false, error: 'Invalid character id.' };
  if (typeof amount !== 'number' || !Number.isInteger(amount) || amount === 0) return { ok: false, error: 'XP amount must be a non-zero whole number.' };
  if (Math.abs(amount) > XP_AWARD_MAX) return { ok: false, error: `XP amount must be between -${XP_AWARD_MAX} and ${XP_AWARD_MAX}.` };
  return { ok: true, ids: [...new Set(raw as number[])], amount };
}

/** A character's XP after an award: never below the floor of its level, so levels are never removed. */
export function applyXpAward(c: { level: number; xp: number }, amount: number): number {
  return Math.max(c.xp + amount, xpFloor(c.level));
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
