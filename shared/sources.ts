// Sourcebook catalog: every book the compendium index cites. A reference entry's optional `book` is one of these
// ids; an entry without `book` is SRD 5.1. `abbr` is the citation used in the index ("PHB '24").

export type SourceKind = 'core' | 'expansion' | 'setting' | 'adventure';

export interface SourceBook {
  id: string;
  abbr: string;
  name: string;
  /** '2014' rules (5e) or '2024' rules (5.5e). */
  edition: '2014' | '2024';
  kind: SourceKind;
  /** Open content under the SRD (CC-BY-4.0). */
  srd: boolean;
}

const b = (id: string, abbr: string, name: string, kind: SourceKind, edition: '2014' | '2024' = '2014', srd = false): SourceBook =>
  ({ id, abbr, name, edition, kind, srd });

export const SOURCES: readonly SourceBook[] = [
  // Core rulebooks and open game system
  b('phb14', "PHB '14", "Player's Handbook (2014)", 'core'),
  b('dmg14', "DMG '14", "Dungeon Master's Guide (2014)", 'core'),
  b('mm14', "MM '14", 'Monster Manual (2014)', 'core'),
  b('srd51', 'SRD 5.1', 'Systems Reference Document 5.1', 'core', '2014', true),
  b('phb24', "PHB '24", "Player's Handbook (2024)", 'core', '2024'),
  b('dmg24', "DMG '24", "Dungeon Master's Guide (2024)", 'core', '2024'),
  b('mm25', "MM '25", 'Monster Manual (2025)', 'core', '2024'),
  b('srd52', 'SRD 5.2', 'Systems Reference Document 5.2', 'core', '2024', true),
  // Major rules expansions
  b('xgte', 'XGtE', "Xanathar's Guide to Everything", 'expansion'),
  b('tcoe', 'TCoE', "Tasha's Cauldron of Everything", 'expansion'),
  b('ftod', 'FToD', "Fizban's Treasury of Dragons", 'expansion'),
  b('bgg', 'BGG', 'Bigby Presents: Glory of the Giants', 'expansion'),
  b('bmt', 'BMT', 'The Book of Many Things', 'expansion'),
  b('eepc', 'EEPC', "Elemental Evil Player's Companion", 'expansion'),
  b('ttp', 'TTP', 'The Tortle Package', 'expansion'),
  b('mtof', 'MToF', "Mordenkainen's Tome of Foes", 'expansion'),
  b('vgtm', 'VGtM', "Volo's Guide to Monsters", 'expansion'),
  b('mpmm', 'MPMM', 'Mordenkainen Presents: Monsters of the Multiverse', 'expansion'),
  b('evo32', 'Evo 3.2', 'Evolutionist v3.2 (GM Binder homebrew)', 'expansion'),
  // Campaign settings and campaign modules
  b('scag', 'SCAG', "Sword Coast Adventurer's Guide", 'setting'),
  b('ggr', 'GGR', "Guildmasters' Guide to Ravnica", 'setting'),
  b('ai', 'AI', 'Acquisitions Incorporated', 'setting'),
  b('erftlw', 'ERftLW', 'Eberron: Rising from the Last War', 'setting'),
  b('wge', 'WGtE', "Wayfinder's Guide to Eberron", 'setting'),
  b('egtw', 'EGtW', "Explorer's Guide to Wildemount", 'setting'),
  b('mot', 'MOT', 'Mythic Odysseys of Theros', 'setting'),
  b('vrgr', 'VRGR', "Van Richten's Guide to Ravenloft", 'setting'),
  b('scc', 'SCC', 'Strixhaven: A Curriculum of Chaos', 'setting'),
  b('aag', 'AAG', 'Spelljammer: Adventures in Space', 'setting'),
  b('sotdq', 'SotDQ', 'Dragonlance: Shadow of the Dragon Queen', 'setting'),
  b('sato', 'SatO', 'Planescape: Adventures in the Multiverse', 'setting'),
  b('veor', 'VEoR', 'Vecna: Eve of Ruin', 'setting'),
  // Iconic adventure hardcovers
  b('cos', 'CoS', 'Curse of Strahd', 'adventure'),
  b('toa', 'ToA', 'Tomb of Annihilation', 'adventure'),
  b('oota', 'OotA', 'Out of the Abyss', 'adventure'),
  b('bgdia', 'BGDIA', "Baldur's Gate: Descent into Avernus", 'adventure'),
  b('idrotf', 'IDRotF', 'Icewind Dale: Rime of the Frostmaiden', 'adventure'),
  b('wbtw', 'WBtW', 'The Wild Beyond the Witchlight', 'adventure'),
  b('kftgv', 'KftGV', 'Keys from the Golden Vault', 'adventure'),
  b('pab', 'PaB', 'Phandelver and Below: The Shattered Obelisk', 'adventure'),
];

export const SOURCE_IDS: ReadonlySet<string> = new Set(SOURCES.map(s => s.id));

/** Folds a citation for lookup: "PHB '24", "phb24", "PHB 24" all become "phb24". */
const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The book with this id or index citation (case, spaces and apostrophes ignored). */
export function findSource(idOrAbbr: string | undefined | null): SourceBook | undefined {
  if (!idOrAbbr) return undefined;
  const k = fold(idOrAbbr);
  return SOURCES.find(s => s.id === k || fold(s.abbr) === k);
}

/** The citation shown for an entry's `book` (no book: SRD 5.1). */
export const bookAbbr = (book: string | undefined | null): string => findSource(book)?.abbr ?? 'SRD 5.1';

/** True for an entry from a 2024-rules book (PHB '24, DMG '24, MM '25, SRD 5.2). */
export const is2024 = (x: { book?: string | null }): boolean => findSource(x.book)?.edition === '2024';

/** A 2024 entry whose name collides with an SRD entry gets this id suffix (`fireball` / `fireball-2024`). */
export const TWIN_SUFFIX = '-2024';

/**
 * Keeps one entry of each SRD / `-2024` twin pair found in `items`: the `-2024` one when `prefer2024`, else the SRD
 * one. An entry whose twin is not in `items` stays, so nothing drops out of a list that has only one of the pair.
 */
export function dropTwins<T extends { id: string }>(items: readonly T[], prefer2024: boolean): T[] {
  const ids = new Set(items.map(i => i.id));
  return items.filter(i => i.id.endsWith(TWIN_SUFFIX)
    ? prefer2024 || !ids.has(i.id.slice(0, -TWIN_SUFFIX.length))
    : !prefer2024 || !ids.has(i.id + TWIN_SUFFIX));
}

/** Source filter value: '' any, 'srd' (no book), 'homebrew', or a book id. */
export type BookFilter = string;

/** True when the entry passes the source filter. Homebrew is matched by `source`, books by `book`. */
export function matchesBook(x: { book?: string | null; source?: string }, filter: BookFilter): boolean {
  if (!filter) return true;
  if (filter === 'homebrew') return x.source === 'homebrew';
  if (filter === 'srd') return !x.book && x.source !== 'homebrew';
  return x.book === filter;
}

/** Source filter choices for these entries: any, SRD 5.1, each book present (catalog order), homebrew if present. */
export function bookFilterOptions(entries: readonly { book?: string | null; source?: string }[]): { value: BookFilter; label: string }[] {
  const books = new Set(entries.map(e => e.book).filter(Boolean));
  const out: { value: BookFilter; label: string }[] = [{ value: '', label: 'Any source' }];
  if (entries.some(e => matchesBook(e, 'srd'))) out.push({ value: 'srd', label: 'SRD 5.1' });
  for (const s of SOURCES) if (books.has(s.id)) out.push({ value: s.id, label: s.abbr });
  if (entries.some(e => e.source === 'homebrew')) out.push({ value: 'homebrew', label: 'Homebrew' });
  return out;
}
