// Pure derivation of every computed character value. Used by the server (token HP/AC
// sync, roll modifiers) and the client (sheet, builder preview), so the numbers match.
// Class features that change numbers (ASIs, Fighting Style, Draconic Resilience, Jack of All Trades,
// Aura of Protection and so on) are applied here by feature id; the rest are listed in `features`.
import { ABILITIES, type Ability, SKILLS, abilityMod, profBonus, spellSlots, fmtMod } from './rules';
import type { CharacterData, ClassDef, Derived, FeatureDef, FeatureEntry, FeatureUses, RefData, InventoryItem, SubclassDef, UsesDef } from './types';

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
    personality: { traits: '', ideals: '', bonds: '', flaws: '' }, notes: '', levels: [], featureUses: {},
  };
}

/** Fills fields added after a character was saved (e.g. `levels`), so older records load safely. */
export function normalizeCharacter(data: Partial<CharacterData>): CharacterData {
  const c = { ...emptyCharacter(), ...data };
  if (!Array.isArray(c.levels)) c.levels = [];
  if (!Array.isArray(c.hpGains)) c.hpGains = [];
  // Spent feature uses: keep whole, non-negative counts only.
  const uses = c.featureUses && typeof c.featureUses === 'object' && !Array.isArray(c.featureUses) ? c.featureUses : {};
  c.featureUses = Object.fromEntries(Object.entries(uses)
    .filter(([, n]) => typeof n === 'number' && Number.isFinite(n) && n > 0)
    .map(([k, n]) => [k, Math.floor(n)]));
  return c;
}

export function findClass(refs: RefData, id: string): ClassDef {
  return refs.classes.find(c => c.id === id) ?? refs.classes[0];
}

/** The character's subclass, matched by id or (for older free-text values) by name. */
export function findSubclass(cls: ClassDef, id: string | undefined): SubclassDef | undefined {
  if (!id) return undefined;
  const key = id.toLowerCase();
  return cls.subclasses?.find(s => s.id === key || s.name.toLowerCase() === key);
}

/** Class and subclass features gained up to `level`, in level order (class first within a level). */
export function featuresUpTo(cls: ClassDef, sub: SubclassDef | undefined, level: number): { def: FeatureDef; source: string }[] {
  const out = [
    ...(cls.progression ?? []).filter(f => f.level <= level).map(def => ({ def, source: cls.name })),
    ...(sub?.features ?? []).filter(f => f.level <= level).map(def => ({ def, source: sub!.name })),
  ];
  return out.sort((a, b) => a.def.level - b.def.level);
}

/** Option ids chosen for any feature that uses the option group (e.g. every Fighting Style taken). */
export function chosenOptions(c: CharacterData, cls: ClassDef, group: string): string[] {
  const groupOf = new Map<string, string>();
  for (const f of [...(cls.progression ?? []), ...(cls.subclasses ?? []).flatMap(s => s.features)]) if (f.choice) groupOf.set(f.id, f.choice.group);
  const out: string[] = [];
  for (const rec of c.levels ?? []) {
    for (const [fid, ids] of Object.entries(rec.options ?? {})) if (groupOf.get(fid) === group) out.push(...ids);
  }
  return out;
}

/** Ability score increases from Ability Score Improvements, summed over every level. */
export function asiTotals(c: CharacterData): Partial<Record<Ability, number>> {
  const out: Partial<Record<Ability, number>> = {};
  for (const rec of c.levels ?? []) for (const [a, n] of Object.entries(rec.asi ?? {})) out[a as Ability] = (out[a as Ability] ?? 0) + (n ?? 0);
  return out;
}

/** Final ability scores: base + racial bonuses + free choices + ASIs (never above 20; Primal Champion lifts STR and CON to 24). */
export function finalScores(c: CharacterData, refs: RefData): Record<Ability, number> {
  const race = refs.races.find(r => r.id === c.race);
  const asi = asiTotals(c);
  const primalChampion = c.className === 'barbarian' && c.level >= 20;
  const out = { ...c.baseScores } as Record<Ability, number>;
  for (const a of ABILITIES) {
    const champion = primalChampion && (a === 'str' || a === 'con');
    out[a] = (c.baseScores[a] ?? 10) + (race?.asi[a] ?? 0) + (c.racialChoices[a] ?? 0) + (asi[a] ?? 0);
    out[a] = Math.min(20, out[a]);
    if (champion) out[a] = Math.min(24, out[a] + 4);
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

function wornArmor(c: CharacterData, refs: RefData) {
  const shield = c.inventory.some(i => i.equipped && i.ref === 'shield');
  const body = c.inventory.filter(i => i.equipped && i.kind === 'armor' && i.ref)
    .map(i => refs.equipment.armor.find(a => a.id === i.ref))
    .filter((a): a is NonNullable<typeof a> => !!a && a.type !== 'shield')
    .sort((a, b) => b.ac - a.ac)[0];
  return { body, shield };
}

function armorValue(c: CharacterData, refs: RefData, mods: Record<Ability, number>, cls: ClassDef, has: (id: string) => boolean, styles: string[]) {
  const { body, shield } = wornArmor(c, refs);
  let ac: number;
  let source: string;
  if (body) {
    const dexPart = body.dexCap === null ? mods.dex : Math.min(mods.dex, body.dexCap);
    ac = body.ac + dexPart;
    source = body.name;
    if (styles.includes('defense')) { ac += 1; source += ' + Defense'; }
  } else if (cls.id === 'monk') {
    ac = 10 + mods.dex + mods.wis; source = 'Unarmored Defense';
  } else if (cls.id === 'barbarian') {
    ac = 10 + mods.dex + mods.con; source = 'Unarmored Defense';
  } else if (has('draconic-draconic-resilience-1')) {
    ac = 13 + mods.dex; source = 'Draconic Resilience';
  } else {
    ac = 10 + mods.dex; source = 'Unarmored';
  }
  if (shield) { ac += 2; source += ' + Shield'; }
  return { ac, source };
}

function itemWeight(i: InventoryItem): number {
  return i.weight * Math.max(0, i.qty);
}

/** Maximum uses of a feature at `level` (class level, or character level for racial traits); null = unlimited. */
export function usesMax(u: UsesDef, level: number, mods: Record<Ability, number>): number | null {
  if (typeof u.max === 'number') return u.max;
  if (Array.isArray(u.max)) {
    const v = u.max[Math.max(0, Math.min(u.max.length, level) - 1)];
    return v === null ? null : v ?? 0;
  }
  const f = u.max;
  return Math.max(f.min ?? 0, (f.level ?? 0) * level + (f.ability ? mods[f.ability] : 0) + (f.add ?? 0));
}

/** A feature's uses at `level`, with the spent count from `featureUses` clamped to the maximum. None when the
 *  feature has no uses yet (a table entry of 0, as Infernal Legacy before 3rd level). */
function featureUses(c: CharacterData, id: string, u: UsesDef | undefined, level: number, mods: Record<Ability, number>): FeatureUses | undefined {
  if (!u) return undefined;
  const max = usesMax(u, level, mods);
  if (max === 0) return undefined;
  const unlimited = max === null;
  return {
    max: max ?? 0, unlimited,
    used: unlimited ? 0 : Math.max(0, Math.min(max, c.featureUses?.[id] ?? 0)),
    recharge: u.shortFrom !== undefined && level >= u.shortFrom ? 'short' : u.recharge,
    kind: u.kind ?? 'pips', unit: u.unit, dc: u.dc,
  };
}

/** Spent uses with features the character no longer has (or no longer has uses of) dropped and the rest
 *  capped at their current maximum, e.g. after removing a level. */
export function clampFeatureUses(c: CharacterData, refs: RefData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of deriveCharacter(c, refs).features) if (f.uses && f.uses.used > 0) out[f.id] = f.uses.used;
  return out;
}

/** Spent uses after a rest: a short rest recovers short-rest features, a long rest recovers every feature.
 *  Sorcerous Restoration (sorcerer 20) also gives back 4 spent sorcery points on a short rest. */
export function restFeatureUses(c: CharacterData, refs: RefData, rest: 'short' | 'long'): Record<string, number> {
  const out: Record<string, number> = {};
  const features = deriveCharacter(c, refs).features;
  const restoration = rest === 'short' && features.some(f => f.id === 'sorcerer-sorcerous-restoration-20');
  for (const f of features) {
    if (!f.uses || f.uses.used <= 0) continue;
    if (rest === 'long' || f.uses.recharge === 'short') continue;
    const used = restoration && f.id === 'sorcerer-font-of-magic-2' ? Math.max(0, f.uses.used - 4) : f.uses.used;
    if (used > 0) out[f.id] = used;
  }
  return out;
}

/** Features gained so far, with the choices recorded for them. */
function featureEntries(c: CharacterData, refs: RefData, cls: ClassDef, sub: SubclassDef | undefined, mods: Record<Ability, number>): FeatureEntry[] {
  const byLevel = new Map((c.levels ?? []).map(r => [r.level, r]));
  const spellName = (id: string) => refs.spells.find(s => s.id === id)?.name ?? id;
  const skillName = (id: string) => SKILLS.find(s => s.id === id)?.name ?? id;
  // Subclass features below the level where the subclass was chosen were recorded with that level.
  const subRec = (c.levels ?? []).find(r => r.subclass);
  const out: FeatureEntry[] = [];
  for (const { def: f, source } of featuresUpTo(cls, sub, c.level)) {
    const rec = sub && source === sub.name && subRec && f.level < subRec.level ? subRec : byLevel.get(f.level);
    const choices: FeatureEntry['choices'] = [];
    let asks = false;
    if (f.subclass) {
      asks = true;
      if (sub) choices.push({ name: sub.name, description: sub.description });
    }
    if (f.choice) {
      asks = true;
      const group = refs.options.find(g => g.id === f.choice!.group);
      for (const id of rec?.options?.[f.id] ?? []) {
        const o = group?.options.find(x => x.id === id);
        choices.push({ name: o?.name ?? id, description: o?.description ?? '' });
        for (const [key, ids] of Object.entries(rec?.spells ?? {})) {
          if (key.startsWith(`${f.id}:${id}:`)) ids.forEach(s => choices.push({ name: spellName(s), description: 'Spell' }));
        }
      }
    }
    if (f.expertise) {
      asks = true;
      (rec?.expertise ?? []).forEach(s => choices.push({ name: skillName(s), description: 'Expertise' }));
    }
    if (f.skills) {
      asks = true;
      (rec?.skills ?? []).forEach(s => choices.push({ name: skillName(s), description: 'Proficiency' }));
    }
    if (f.grants?.length) {
      asks = true;
      for (const [key, ids] of Object.entries(rec?.spells ?? {})) {
        if (key.startsWith(`${f.id}:`) && !key.slice(f.id.length + 1).includes(':')) ids.forEach(s => choices.push({ name: spellName(s), description: 'Spell' }));
      }
    }
    if (f.asi) {
      asks = true;
      const feat = rec?.feat ? refs.feats.find(x => x.id === rec.feat) : undefined;
      if (feat) choices.push({ name: `Feat: ${feat.name}`, description: feat.description });
      const parts = Object.entries(rec?.asi ?? {}).filter(([, n]) => n).map(([a, n]) => `${a.toUpperCase()} +${n}`);
      if (parts.length) choices.push({ name: parts.join(', '), description: 'Ability scores' });
    }
    out.push({
      id: f.id, level: f.level, name: f.name, description: f.description, source, kind: 'class',
      uses: featureUses(c, f.id, f.uses, c.level, mods), choices, pending: asks && !rec && !(f.subclass && sub),
    });
  }
  return out;
}

export function deriveCharacter(c: CharacterData, refs: RefData): Derived {
  const cls = findClass(refs, c.className);
  const sub = findSubclass(cls, c.subclass);
  const race = refs.races.find(r => r.id === c.race);
  const scores = finalScores(c, refs);
  const mods = Object.fromEntries(ABILITIES.map(a => [a, abilityMod(scores[a])])) as Record<Ability, number>;
  const prof = profBonus(c.level);
  const gained = featuresUpTo(cls, sub, c.level).map(f => f.def);
  const featureIds = new Set(gained.map(f => f.id));
  const has = (id: string) => featureIds.has(id);
  const styles = chosenOptions(c, cls, 'fighting-style');
  const { body, shield } = wornArmor(c, refs);

  // Saves: Diamond Soul (all), Slippery Mind (WIS), Aura of Protection (+CHA, min +1, to every save).
  const aura = has('paladin-aura-of-protection-6') ? Math.max(1, mods.cha) : 0;
  const saves = Object.fromEntries(ABILITIES.map(a => {
    const proficient = cls.saves.includes(a) || has('monk-diamond-soul-14') || (a === 'wis' && has('rogue-slippery-mind-15'));
    return [a, { value: mods[a] + (proficient ? prof : 0) + aura, proficient }];
  })) as Derived['saves'];

  // Checks without proficiency: Jack of All Trades (half, rounded down, any ability) or
  // Remarkable Athlete (half, rounded up, STR/DEX/CON). Initiative is a DEX check, so it gets them too.
  const halfProf = (ab: Ability) => has('bard-jack-of-all-trades-2') ? Math.floor(prof / 2)
    : has('champion-remarkable-athlete-7') && (ab === 'str' || ab === 'dex' || ab === 'con') ? Math.ceil(prof / 2) : 0;
  const checks = Object.fromEntries(ABILITIES.map(a => [a, mods[a] + halfProf(a)])) as Record<Ability, number>;
  const skills: Derived['skills'] = {};
  for (const s of SKILLS) {
    const proficient = c.skillProfs.includes(s.id);
    const expertise = c.skillExpertise.includes(s.id);
    skills[s.id] = {
      proficient, expertise, ability: s.ability,
      value: mods[s.ability] + (proficient ? prof : halfProf(s.ability)) + (expertise ? prof : 0),
    };
  }

  const { ac, source } = armorValue(c, refs, mods, cls, has, styles);
  const passivePerception = 10 + skills['perception'].value;
  const maxHp = hpForLevel(c, cls.hitDie, mods.con) + (has('draconic-draconic-resilience-1') ? c.level : 0);

  let speed = race?.speed ?? 30;
  if (has('barbarian-fast-movement-5') && body?.type !== 'heavy') speed += 10;
  if (has('monk-unarmored-movement-2') && !body && !shield) speed += c.level >= 18 ? 30 : c.level >= 14 ? 25 : c.level >= 10 ? 20 : c.level >= 6 ? 15 : 10;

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
    const bonus = mods[useAbility] + (proficient ? prof : 0) + (ranged && styles.includes('archery') ? 2 : 0);
    const range = w.properties.find(p => p.startsWith('ammunition') || p.startsWith('thrown'))?.replace(/^(ammunition|thrown) /, '') ?? 'melee';
    attacks.push({ id: it.uid, name: w.name, bonus, damage: `${w.damage}${mods[useAbility] ? (mods[useAbility] > 0 ? '+' : '') + mods[useAbility] : ''}`, damageType: w.damageType, range: ranged ? `ammo ${range}` : range === 'melee' ? '5 ft.' : `${range} ft.`, finesse });
  }

  const armorProfs = [...new Set([...cls.armor, ...gained.flatMap(f => f.armor ?? [])])];
  const features = featureEntries(c, refs, cls, sub, mods);
  for (const rec of c.levels ?? []) {
    const feat = rec.feat ? refs.feats.find(f => f.id === rec.feat) : undefined;
    if (feat) features.push({ id: `feat-${feat.id}-${rec.level}`, level: rec.level, name: feat.name, description: feat.description, source: 'Feat', kind: 'feat', choices: [], pending: false });
  }
  // Racial traits (by character level) and the background feature, after the class features.
  // An older seed without trait descriptions lists the trait names alone.
  const traits: FeatureDef[] = race?.features ?? (race?.traits ?? []).map(t => ({ id: `${race!.id}-${t}`, level: 1, name: t, description: '' }));
  for (const f of traits) {
    if (f.level > c.level) continue;
    features.push({ id: f.id, level: f.level, name: f.name, description: f.description, source: race!.name, kind: 'race', uses: featureUses(c, f.id, f.uses, c.level, mods), choices: [], pending: false });
  }
  const background = refs.backgrounds.find(b => b.id === c.background);
  if (background) {
    features.push({ id: `background-${background.id}`, level: 1, name: background.feature, description: background.featureDescription ?? '', source: background.name, kind: 'background', choices: [], pending: false });
  }

  return {
    scores, mods, prof, saves, checks, skills,
    ac, acSource: source,
    initiative: checks.dex,
    speed,
    passivePerception,
    maxHp,
    hitDice: { die: cls.hitDie, total: c.level, remaining: Math.max(0, c.level - c.hitDiceUsed) },
    spellcasting,
    weight: Math.round(weight * 10) / 10,
    carryCapacity,
    encumbrance,
    attacks,
    armorProfs,
    features,
  };
}

export const fmt = fmtMod;
