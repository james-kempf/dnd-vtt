// Spell, item and feature listings on parchment, laid out as the bestiary's stat block: header, facts, then the text.
// The spell and item pages show them as details, the log as posted entries (`compact`).
import { ordinal } from '../../../shared/rules';
import { bookAbbr } from '../../../shared/sources';
import type { ArmorDef, ChatListing, FeatureListing, ItemListing, MagicProps, SpellDef } from '../../../shared/types';
import { KeyValueList, type KeyValue } from '../ui';
import { StatBlockEntry, StatBlockFrame, StatBlockRule, StatBlockSource, StatBlockTitle, StatBlockTypeLine } from './StatBlock';

export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Evocation cantrip" or "3rd-level evocation". */
export const spellTypeLine = (s: SpellDef) => (s.level === 0 ? `${s.school} cantrip` : `${ordinal(s.level)}-level ${s.school.toLowerCase()}`);

export const attunementText = (d: MagicProps) => (d.attunement ? `requires attunement${d.attunementReq ? ` ${d.attunementReq}` : ''}` : '');

/** "Martial melee weapon", "Medium armor", "Wondrous item, rare (requires attunement by a wizard)". */
export function itemTypeLine(i: ItemListing): string {
  const d = i.def;
  if (d.rarity) {
    const att = attunementText(d);
    return `${d.itemType || cap(i.kind)}, ${d.rarity}${att ? ` (${att})` : ''}`;
  }
  switch (i.kind) {
    case 'weapon': return `${cap(i.def.category)} weapon`;
    case 'armor': return i.def.type === 'shield' ? 'Shield' : `${cap(i.def.type)} armor`;
    case 'gear': return 'Adventuring gear';
    case 'custom': return 'Custom item';
  }
}

/** "11 + Dex modifier", "14 + Dex modifier (max 2)", "18", "+2". */
export function armorClass(a: ArmorDef): string {
  if (a.type === 'shield') return `+${a.ac}`;
  if (a.dexCap === null) return `${a.ac} + Dex modifier`;
  if (a.dexCap > 0) return `${a.ac} + Dex modifier (max ${a.dexCap})`;
  return String(a.ac);
}

/** The facts each kind has, skipping blanks. A `generic` item has those of its chosen base. Mastery is a 2024 rule, so it
 *  shows only under 2024 rules. */
export function itemFacts(i: ItemListing, showMastery: boolean): [key: string, value: string][] {
  const rows: [string, string | undefined | false][] = [];
  const base = i.kind === 'weapon' || i.kind === 'armor' ? i.base : undefined;
  if (i.kind === 'weapon') {
    const w = i.def.generic ? i.base : i.def;
    if (w) rows.push(
      ['Damage', `${w.damage} ${w.damageType}`],
      ['Properties', w.properties.map(cap).join(', ')],
      ['Mastery', showMastery && w.mastery && cap(w.mastery)],
    );
  }
  if (i.kind === 'armor') {
    const a = i.def.generic ? i.base : i.def;
    if (a) rows.push(
      ['Armor Class', armorClass(a)],
      ['Strength', a.strReq > 0 && `Str ${a.strReq}`],
      ['Stealth', a.stealthDisadv && 'Disadvantage'],
    );
  }
  if ((i.kind === 'weapon' || i.kind === 'armor') && i.def.bonus) rows.push([i.kind === 'weapon' ? 'Attack and damage' : 'Armor Class bonus', `+${i.def.bonus}`]);
  if ((i.kind === 'weapon' || i.kind === 'armor') && i.def.generic) rows.push(['Base', base?.name ?? `You choose the ${i.kind} on your character sheet.`]);
  const weight = i.def.weight || base?.weight || 0;
  rows.push(['Cost', i.def.cost], ['Weight', weight > 0 && `${weight} lb.`]);
  return rows.flatMap(([k, v]): [string, string][] => (v && v.trim() ? [[k, v]] : []));
}

/** The source caption's own text. No book means SRD 5.1 (bookAbbr), which the monster block leaves unsaid but spells and items cite. */
const sourceLabel = (d: { source?: string; book?: string }) => (d.source === 'homebrew' ? 'Homebrew' : d.book ? undefined : bookAbbr(d.book));

export function SpellDetail({ s, classNames, compact }: { s: SpellDef; classNames: string[]; compact?: boolean }) {
  const casting: KeyValue[] = [
    ['Casting Time', s.ritual ? `${s.castingTime} (ritual)` : s.castingTime],
    ['Range', s.range],
    ['Components', s.components],
    ['Duration', s.concentration ? `Concentration, ${s.duration.charAt(0).toLowerCase()}${s.duration.slice(1)}` : s.duration],
  ];
  // The seed has no separate higher-level text; scaling is written into the description.
  const higher = (s as SpellDef & { higherLevels?: string }).higherLevels;
  return (
    <StatBlockFrame label={s.name} compact={compact}>
      <StatBlockTitle>{s.name}</StatBlockTitle>
      <StatBlockTypeLine>{spellTypeLine(s)}</StatBlockTypeLine>
      <StatBlockSource book={s.book} label={sourceLabel(s)} />
      <StatBlockRule />
      <KeyValueList items={casting} />
      <StatBlockRule />
      <KeyValueList items={[['Classes', classNames.join(', ') || '—']]} />
      <StatBlockRule />
      <StatBlockEntry desc={s.description} />
      {higher && <StatBlockEntry name="At Higher Levels" desc={higher} />}
    </StatBlockFrame>
  );
}

export function ItemDetail({ item, showMastery, compact }: { item: ItemListing; showMastery: boolean; compact?: boolean }) {
  const { def } = item;
  const rows = itemFacts(item, showMastery);
  return (
    <StatBlockFrame label={def.name} compact={compact}>
      <StatBlockTitle>{def.name}</StatBlockTitle>
      <StatBlockTypeLine>{itemTypeLine(item)}</StatBlockTypeLine>
      {/* A custom item is from no book. */}
      {item.kind !== 'custom' && <StatBlockSource book={def.book} label={sourceLabel(def)} />}
      {rows.length > 0 && <><StatBlockRule /><KeyValueList items={rows} /></>}
      {def.description?.trim() && <><StatBlockRule /><StatBlockEntry desc={def.description} /></>}
    </StatBlockFrame>
  );
}

/** "Rogue feature, level 3", "Feat, level 4", "Half-Elf trait", "Sage background". */
function featureTypeLine(f: FeatureListing): string {
  switch (f.kind) {
    case 'class': return `${f.source} feature, level ${f.level}`;
    case 'feat': return `Feat, level ${f.level}`;
    case 'race': return `${f.source} trait`;
    case 'background': return `${f.source} background`;
  }
}

function FeatureDetail({ f, compact }: { f: FeatureListing; compact?: boolean }) {
  return (
    <StatBlockFrame label={f.name} compact={compact}>
      <StatBlockTitle>{f.name}</StatBlockTitle>
      <StatBlockTypeLine>{featureTypeLine(f)}</StatBlockTypeLine>
      {(f.description.trim() || f.choices.length > 0) && <StatBlockRule />}
      {f.description.trim() && <StatBlockEntry desc={f.description} />}
      {f.choices.map((c, i) => <StatBlockEntry key={i} name={c.name} desc={c.description} />)}
    </StatBlockFrame>
  );
}

/** A posted listing, sized for the log. */
export function PostedListing({ listing, showMastery }: { listing: ChatListing; showMastery: boolean }) {
  switch (listing.type) {
    case 'spell': return <SpellDetail s={listing.spell} classNames={listing.classNames} compact />;
    case 'item': return <ItemDetail item={listing.item} showMastery={showMastery} compact />;
    case 'feature': return <FeatureDetail f={listing.feature} compact />;
  }
}
