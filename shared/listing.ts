// Entries of a character sheet posted to the log (chat:listing): what the sheet, the item browser and the log show for a
// spell, item or feature. The server builds each listing from the stored character and the reference data, never from
// text a client sends, and stores it whole, so it stays readable after the entry is changed or removed.
import { classBrowseFilter, deriveCharacter, normalizeInventory, onClassList, spellListId } from './character';
import { rulesetRefs } from './ruleset';
import type { ArmorDef, CharacterData, ChatListing, ClassDef, InventoryItem, ItemListing, ListingType, RefData, SpellDef, WeaponDef } from './types';

export const LISTING_TYPES: readonly ListingType[] = ['spell', 'item', 'feature'];
export const isListingType = (v: unknown): v is ListingType => (LISTING_TYPES as readonly unknown[]).includes(v);

// Limits on text that comes from the saved character, which a client wrote, rather than from validated content.
const NAME_MAX = 120;
const TEXT_MAX = 8000;
const CHOICES_MAX = 60;
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** Names of the classes with a spell: the lists that tag it, then classes that reach it only through a feature or option. */
export function spellClassNames(spell: SpellDef, refs: RefData): string[] {
  // Under 2024 rules a class has given way to its twin, which uses the same list.
  const byList = (id: string): ClassDef | undefined => refs.classes.find(c => c.id === id) ?? refs.classes.find(c => spellListId(c) === id);
  return [...new Set([
    ...spell.classes.map(id => byList(id)?.name ?? id),
    ...refs.classes.filter(c => !onClassList(spell, c) && classBrowseFilter(c, refs.options)(spell)).map(c => c.name),
  ])];
}

/** A carried item with its catalogue entry. A custom item, or one whose entry is gone, is described by what the sheet holds. */
export function itemListing(it: InventoryItem, refs: RefData): ItemListing {
  const { weapons, armor, gear } = refs.equipment;
  const find = <T extends { id: string }>(list: T[], id: string | undefined) => list.find(x => x.id === id);
  const based = <T extends WeaponDef | ArmorDef>(def: T, list: T[]): { def: T; base?: T } => {
    const base = def.generic ? list.find(x => x.id === it.base && !x.generic) : undefined;
    return base ? { def, base } : { def };
  };
  const weapon = it.kind === 'weapon' ? find(weapons, it.ref) : undefined;
  if (weapon) return { kind: 'weapon', ...based(weapon, weapons) };
  const worn = it.kind === 'armor' ? find(armor, it.ref) : undefined;
  if (worn) return { kind: 'armor', ...based(worn, armor) };
  const def = it.kind === 'gear' ? find(gear, it.ref) : undefined;
  if (def) return { kind: 'gear', def };
  const weight = Number(it.weight);
  return {
    kind: 'custom',
    def: { id: '', name: text(it.name, NAME_MAX) || 'Item', cost: '', weight: Number.isFinite(weight) ? weight : 0, description: text(it.notes, TEXT_MAX) },
  };
}

/**
 * One entry of a character's sheet by id (a spell id, an inventory uid or a feature id), or null when the sheet has none.
 * `refs` are the campaign's full references stamped with its ruleset.
 */
export function chatListing(type: ListingType, id: string, character: CharacterData, refs: RefData): ChatListing | null {
  if (type === 'item') {
    const it = normalizeInventory(character.inventory, refs).find(x => x.uid === id);
    return it ? { type, item: itemListing(it, refs) } : null;
  }
  const derived = deriveCharacter(character, refs);
  if (type === 'spell') {
    const known = character.spellsKnown.includes(id) || derived.spellcasting?.alwaysPrepared.includes(id);
    const spell = known ? refs.spells.find(s => s.id === id) : undefined;
    return spell ? { type, spell, classNames: spellClassNames(spell, rulesetRefs(refs, refs.ruleset)) } : null;
  }
  const f = derived.features.find(x => x.id === id);
  return f ? {
    type,
    feature: {
      name: text(f.name, NAME_MAX), description: text(f.description, TEXT_MAX), level: f.level, source: text(f.source, NAME_MAX), kind: f.kind,
      // A choice whose option is gone is named by the id saved on the character.
      choices: f.choices.slice(0, CHOICES_MAX).map(c => ({ name: text(c.name, NAME_MAX), description: text(c.description, TEXT_MAX) })),
    },
  } : null;
}
