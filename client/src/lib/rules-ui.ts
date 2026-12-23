// Helpers shared by roster, dock, sheet and bestiary: drag payloads, roll labels, item matching.
import type { CharacterRecord, ClassDef, EquipmentRef, RefData, Derived, InventoryItem } from '../../../shared/types';
import { deriveCharacter } from '../../../shared/character';
import type { DropPayload } from '../vtt/MapCanvas';

export const DRAG_TYPE = 'application/x-grimoire';

export function characterDrop(rec: CharacterRecord, refs: RefData | null): DropPayload {
  const d = refs ? deriveCharacter(rec.data, refs).maxHp : rec.data.hpCurrent;
  return { kind: 'pc', refId: String(rec.id), name: rec.data.name || 'Adventurer', portrait: rec.data.portrait, size: 1, hp: rec.data.hpCurrent, maxHp: d };
}

export function fmtMod(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

export function uid(): string {
  return Math.random().toString(36).slice(2, 10);
}

/** Map a free-text starting-equipment entry ("2 Handaxes", "Light crossbow + 20 bolts") to a catalogue item (never a magic one). */
export function matchEquipment(name: string, eq: EquipmentRef): InventoryItem {
  const base = name.toLowerCase().replace(/^\d+\s*/, '').split(/\s*\+\s*|\s+x\d+$/)[0].trim();
  const qty = Number((name.match(/^(\d+)\s/) ?? name.match(/x(\d+)$/) ?? [, '1'])[1]) || 1;
  const norm = (s: string) => s.toLowerCase().replace(/'/g, '').replace(/s$/, '');
  const key = norm(base);
  const w = eq.weapons.find(x => !x.rarity && (norm(x.name) === key || norm(x.name.replace(/\s*\(.*\)/, '')) === key));
  if (w) return { uid: uid(), name: w.name, kind: 'weapon', ref: w.id, qty, weight: w.weight, equipped: false };
  const a = eq.armor.find(x => !x.rarity && norm(x.name) === key);
  if (a) return { uid: uid(), name: a.name, kind: 'armor', ref: a.id, qty: 1, weight: a.weight, equipped: false };
  const g = eq.gear.find(x => !x.rarity && (norm(x.name.replace(/\s*\(.*\)/, '')) === key || norm(x.name) === key || x.name.toLowerCase().startsWith(base)));
  if (g) return { uid: uid(), name: g.name, kind: 'gear', ref: g.id, qty, weight: g.weight, equipped: false };
  return { uid: uid(), name, kind: 'custom', qty, weight: 0, equipped: false };
}

/** The alternatives of a starting-equipment entry: "Artisan's tools or musical instrument" is two options, any other entry one. */
export const equipmentOptions = (entry: string): string[] => entry.split(/\s+or\s+/i).map(o => o.trim()).filter(Boolean);

/** Which starting-equipment entries the builder leaves out (`off`) and the chosen option of each "X or Y" entry. */
export interface KitSelection { off: string[]; opt: Record<string, number> }

/** The starting kit: every checked entry, with the first (or chosen) option of each "X or Y" entry. */
export function classStartingItems(cls: ClassDef, eq: EquipmentRef, sel: KitSelection = { off: [], opt: {} }): InventoryItem[] {
  const items = cls.startingEquipment.filter(n => !sel.off.includes(n)).map(n => {
    const opts = equipmentOptions(n);
    return matchEquipment(opts[sel.opt[n] ?? 0] ?? n, eq);
  });
  // Wear the best body armour and the first weapon by default.
  const armor = items.filter(i => i.kind === 'armor').sort((a, b) => (eq.armor.find(x => x.id === b.ref)?.ac ?? 0) - (eq.armor.find(x => x.id === a.ref)?.ac ?? 0))[0];
  if (armor) armor.equipped = true;
  const weapon = items.find(i => i.kind === 'weapon');
  if (weapon) weapon.equipped = true;
  return items;
}

export function pickDerived(rec: CharacterRecord, refs: RefData | null): Derived | null {
  return refs ? deriveCharacter(rec.data, refs) : null;
}
