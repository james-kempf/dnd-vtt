// Compendium coverage gate. Parses the repo-root compendium index into (category, name, book) entries, checks the
// parse against pinned counts (exit 2 on drift, so an edited index is noticed), then resolves every entry against the
// seed (data/seed/*.json, SRD entries without a `book`, non-SRD with one) plus the per-class tree (data/seed/expanded/, a missing
// folder or file counts as empty) and lists what is missing (exit 1). Reads files directly (no database).
// Usage: npx tsx tools/compendium-coverage.ts [--category <name>] [--approximate] [--self-test]
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const INDEX_FILE = join(ROOT, 'D&D 5e & 5.5e (2024) Comprehensive Compendium Index.md');
const SEED = join(ROOT, 'data', 'seed');
const EXP = join(SEED, 'expanded');
const ALIASES_FILE = join(ROOT, 'tools', 'compendium-aliases.json');

export const CATEGORIES = ['sources', 'classes', 'subclasses', 'spells', 'monsters', 'weapon-mastery', 'magic-items', 'bastion', 'species', 'backgrounds', 'feats'] as const;
export type Category = typeof CATEGORIES[number];

/** Index entries per category (one per bold name or enumerated item; a slash-list parenthetical counts once here). */
export const PINNED: Record<Category, number> = {
  sources: 36, classes: 13, subclasses: 122, spells: 118, monsters: 33, 'weapon-mastery': 8, 'magic-items': 60,
  bastion: 18, // 13 special facilities + 5 core orders
  species: 53, // 10 core PHB24 + 26 MPMM + 3 VRGR + 6 AAG + 8 setting (Genasi counted once, as the index lists it)
  backgrounds: 41, // 16 PHB24 + 25 setting
  feats: 76, // 70 index feats (Magic Initiate once) + 6 setting origin feats; Magic Initiate expands to 3 required ids
};

const TWENTY24 = new Set(['PHB24', 'DMG24', 'MM25']);

export interface Entry { category: Category; name: string; books: string[]; line: number; classId?: string; abbr?: string }
export interface Pool { names: Map<string, string[]>; ids: Set<string> }
type Rec = Record<string, unknown>;
export type Aliases = Partial<Record<Category, Record<string, string[]>>>;

// ---------- normalization ----------

const unescapeMd = (s: string) => s.replace(/\\(.)/g, '$1');
const clean = (s: string) => unescapeMd(s).replace(/\*\*/g, '').trim();

/** Case, whitespace, markdown-escape, apostrophe, hyphen and diacritic folding; [source] tags dropped. */
export function norm(s: string): string {
  return unescapeMd(s).normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/\[[^\]]*\]/g, ' ').replace(/[*_`]/g, '').replace(/[‘’ʼ']/g, '')
    .replace(/[‐-―-]/g, ' ').toLowerCase().replace(/\s+/g, ' ').trim();
}
export const slug = (s: string) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
/** "PHB '24" -> PHB24, "SRD 5.1" -> SRD51. */
export const bookKey = (s: string) => unescapeMd(s).replace(/['’]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
export const splitCitation = (s: string) => clean(s).split('/').map(bookKey).filter(Boolean);

const PAREN = /^(.*?)\s*\(([^()]*)\)\s*$/;

/** Each requirement is a list of acceptable names; a slash-list parenthetical yields one requirement per variant. */
export function requirements(name: string, aliases: string[] = []): string[][] {
  const m = PAREN.exec(name);
  if (m && m[2].includes('/')) return m[2].split('/').map(v => [`${m[1]} (${v.trim()})`]);
  const cands = [name, ...aliases];
  for (const c of [...cands]) {
    const p = PAREN.exec(c);
    if (p && !cands.includes(p[1])) cands.push(p[1]); // parenthetical fallback, e.g. 'Demilich (Acererak)' -> 'Demilich'
  }
  return [cands];
}

// ---------- pools and resolution ----------

export function makePool(rows: Rec[]): Pool {
  const pool: Pool = { names: new Map(), ids: new Set() };
  for (const r of rows) {
    const id = typeof r.id === 'string' ? r.id : '';
    if (id) pool.ids.add(id);
    if (typeof r.name === 'string') {
      const k = norm(r.name);
      pool.names.set(k, [...(pool.names.get(k) ?? []), id]);
    }
  }
  return pool;
}
const EMPTY: Pool = makePool([]);
const has = (p: Pool, c: string) => p.names.has(norm(c)) || p.ids.has(slug(c));
const has2024 = (p: Pool, c: string) => p.ids.has(`${slug(c)}-2024`) || (p.names.get(norm(c)) ?? []).some(id => id.endsWith('-2024'));

/**
 * Dual citation + SRD entry of that name -> the SRD entry represents it. Single 2024-book citation (PHB24/DMG24/MM25)
 * colliding with an SRD name -> needs a new `<id>-2024` expanded entry. Otherwise any SRD or expanded entry by name/id.
 */
export function resolveCandidates(cands: string[], books: string[], srd: Pool, exp: Pool): boolean {
  for (const c of cands) {
    const srdHit = has(srd, c);
    if (books.length === 1 && TWENTY24.has(books[0]) && srdHit) { if (has2024(exp, c)) return true; continue; }
    if (srdHit || has(exp, c)) return true;
  }
  return false;
}

export interface Pools {
  srd: Partial<Record<Category, Pool>>;
  exp: Partial<Record<Category, Pool>>;
  subclassesByClass: Map<string, Pool>;
  sources: Rec[] | null; // null when shared/sources.ts is absent
}

export const classTarget = (name: string) => (slug(name) === 'artificer' ? 'artificer' : `${slug(name)}-2024`);

/** Names of the unresolved requirements of an entry (empty = covered). */
export function missingFor(e: Entry, pools: Pools, aliases: Aliases): string[] {
  const alias = Object.entries(aliases[e.category] ?? {}).find(([k]) => norm(k) === norm(e.name))?.[1] ?? [];
  if (e.category === 'sources') {
    const ok = (pools.sources ?? []).some(s => (typeof s.name === 'string' && norm(s.name) === norm(e.name))
      || (!!e.abbr && [s.abbr, s.id].some(v => typeof v === 'string' && bookKey(v) === bookKey(e.abbr!))));
    return ok ? [] : [e.name];
  }
  if (e.category === 'classes') {
    // Classes resolve only to the expanded class: `<class>-2024` for the 12 core classes, `artificer` for Artificer.
    const target = classTarget(e.name);
    return (pools.exp.classes ?? EMPTY).ids.has(target) ? [] : [`${e.name} (id ${target})`];
  }
  if (e.category === 'subclasses') {
    // Subclasses always resolve to an expanded subclass attached to the 2024 (or artificer) class, never to SRD.
    const pool = pools.subclassesByClass.get(e.classId!) ?? EMPTY;
    const [cands] = requirements(e.name, alias);
    return cands.some(c => has(pool, c) || pool.ids.has(`${slug(c)}-2024`)) ? [] : [`${e.name} (classId ${e.classId})`];
  }
  const srd = pools.srd[e.category] ?? EMPTY;
  const exp = pools.exp[e.category] ?? EMPTY;
  return requirements(e.name, alias).filter(cands => !resolveCandidates(cands, e.books, srd, exp)).map(c => c[0]);
}

// ---------- index parsing ----------

interface GroupItem { name: string; book: string; probe?: string }
interface Group { category: Category; block: string; items: GroupItem[] }
const items = (book: string, names: string[]): GroupItem[] => names.map(name => ({ name, book }));

const ADVENTURES: [string, string][] = [
  ['Curse of Strahd', 'CoS'], ['Tomb of Annihilation', 'ToA'], ['Out of the Abyss', 'OotA'],
  ["Baldur's Gate: Descent into Avernus", 'BGDIA'], ['Icewind Dale: Rime of the Frostmaiden', 'IDRotF'],
  ['The Wild Beyond the Witchlight', 'WBtW'], ['Keys from the Golden Vault', 'KftGV'], ['Phandelver and Below: The Shattered Obelisk', 'PaB'],
];

/** Grouped bullets whose items the index lists inline; each item must appear in its block (else a parse error). */
const GROUPS: Group[] = [
  { category: 'bastion', block: 'bastion', items: items('DMG24', [
    'Alchemy Lab', 'Arcane Study', 'Armory', 'Barracks', 'Demiplane Gate', 'Garden', 'Library', 'Menagerie', 'Reliquary',
    'Sacristy', 'Scriptoria', 'Teleportation Circle', 'Workshop', 'Craft', 'Harvest', 'Recruit', 'Research', 'Trade']) },
  { category: 'species', block: 'lineages', items: [
    ...items('MPMM', ['Bugbear', 'Centaur', 'Changeling', 'Deep Gnome', 'Duergar', 'Eladrin', 'Fairy', 'Firbolg', 'Genasi',
      'Githyanki', 'Githzerai', 'Goblin', 'Harengon', 'Hobgoblin', 'Kenku', 'Kobold', 'Lizardfolk', 'Minotaur', 'Satyr',
      'Sea Elf', 'Shadar-kai', 'Shifter', 'Tabaxi', 'Tortle', 'Triton', 'Yuan-ti']),
    ...items('VRGR', ['Dhampir', 'Hexblood', 'Reborn']),
    ...items('AAG', ['Astral Elf', 'Autognome', 'Giff', 'Hadozee', 'Plasmoid', 'Thri-kreen']),
    ...items('ERFTLW', ['Warforged', 'Kalashtar']), ...items('MOT', ['Leonin']),
    ...items('GGR', ['Loxodon', 'Vedalken', 'Simic Hybrid']), ...items('SCC', ['Owlin']), ...items('SOTDQ', ['Kender'])] },
  { category: 'backgrounds', block: 'settingBackgrounds', items: [
    ...items('GGR', ['Azorius Senatus', 'Boros Legion', 'Dimir House', 'Golgari Swarm', 'Gruul Clans', 'Izzet League',
      'Orzhov Syndicate', 'Cult of Rakdos', 'Selesnya Conclave', 'Simic Combine']),
    ...['Lorehold', 'Prismari', 'Quandrix', 'Silverquill', 'Witherbloom'].map(p => ({ name: `${p} Student`, book: 'SCC', probe: p })),
    ...items('AAG', ['Astral Drifter', 'Wildspacer']), ...items('BMT', ['Rewarded', 'Ruined']),
    ...items('BGG', ['Giant Foundling', 'Rune Carver']), ...items('SOTDQ', ['Knight of Solamnia', 'Mage of High Sorcery']),
    ...items('SATO', ['Gate Warden', 'Planar Philosopher'])] },
  { category: 'feats', block: 'settingBackgrounds', items: [
    { name: 'Strixhaven Initiate', book: 'SCC' }, { name: 'Strike of the Giants', book: 'BGG' }, { name: 'Rune Carver Apprentice', book: 'BGG' },
    { name: 'Squire of Solamnia', book: 'SOTDQ' }, { name: 'Initiate of High Sorcery', book: 'SOTDQ' }, { name: 'Scion of the Outer Planes', book: 'SATO' }] },
];

export interface Parsed { entries: Entry[]; errors: string[] }

export function parseIndex(text: string): Parsed {
  const entries: Entry[] = [];
  const errors: string[] = [];
  const blocks = new Map<string, { line: number; text: string }[]>();
  const keep = (k: string, line: number, raw: string) => blocks.set(k, [...(blocks.get(k) ?? []), { line, text: norm(raw) }]);
  let sec = 0; let h2 = ''; let h3 = '';
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = i + 1;
    const h = /^(#{1,3})\s+(.*)$/.exec(raw);
    if (h) {
      const t = clean(h[2]);
      if (h[1] === '#') { sec = Number(/^(\d+)\./.exec(t)?.[1] ?? 0); h2 = ''; h3 = ''; } else if (h[1] === '##') { h2 = t; h3 = ''; } else h3 = t;
      return;
    }
    const add = (category: Category, name: string, books: string[], extra: Partial<Entry> = {}) =>
      entries.push({ category, name: clean(name).replace(/:$/, '').trim(), books, line, ...extra });
    const row = /^\|\s*\*\*(.+?)\*\*\s*\|(.*)$/.exec(raw);
    const cols = row ? row[2].split('|').map(c => c.trim()) : [];
    const bullet = /^\* \*\*(.+?)\*\*(.*)$/.exec(raw);
    const cite = bullet ? /^\s*\\?\[(.+?)\\?\]/.exec(bullet[2])?.[1] : undefined;

    if (sec === 1 && bullet) {
      const name = clean(bullet[1]).replace(/:$/, '');
      if (name.startsWith('Iconic Adventure Hardcovers')) {
        for (const [n, abbr] of ADVENTURES) {
          if (!norm(raw).includes(norm(`${n} (${abbr})`))) errors.push(`sources: '${n} (${abbr})' not found on line ${line}`);
          entries.push({ category: 'sources', name: n, abbr, books: [bookKey(abbr)], line });
        }
        return;
      }
      const m = PAREN.exec(name);
      if (!m) { errors.push(`sources: no abbreviation on line ${line}`); return; }
      entries.push({ category: 'sources', name: m[1], abbr: m[2], books: [bookKey(m[2])], line });
    } else if (sec === 2) {
      if (row && h2.startsWith('Master Class Matrix')) add('classes', row[1], ['PHB24']);
      else if (bullet && h3) add('subclasses', bullet[1], cite ? splitCitation(cite) : [], { classId: classTarget(h3) });
    } else if (sec === 3 && row) add('spells', row[1], splitCitation(cols[2] ?? ''));
    else if (sec === 4 && row) add('monsters', row[1], splitCitation(cols[4] ?? ''));
    else if (sec === 5) {
      if (h2.includes('Bastion')) keep('bastion', line, raw);
      else if (row && h2.includes('Weapon Mastery')) add('weapon-mastery', row[1], ['PHB24']);
      else if (bullet && /Magic Items|Artifacts/.test(h3)) add('magic-items', bullet[1], cite ? splitCitation(cite) : []);
    } else if (sec === 6) {
      if (h3.startsWith('Expansion & Setting Lineages')) keep('lineages', line, raw);
      else if (h3.startsWith('Notable Legacy')) keep('settingBackgrounds', line, raw);
      else if (bullet && h3.startsWith('Core 2024')) add('species', bullet[1], ['PHB24']);
      else if (row && h3.includes('Backgrounds Matrix')) add('backgrounds', row[1], ['PHB24']);
      else if (bullet && /^6\.[356] /.test(h2)) add('feats', bullet[1], ['PHB24']);
      else if (row && h2.startsWith('6.4 ')) add('feats', row[1], ['PHB24']);
    }
  });
  for (const g of GROUPS) {
    const lines = blocks.get(g.block) ?? [];
    for (const it of g.items) {
      const at = lines.find(l => l.text.includes(norm(it.probe ?? it.name)));
      if (!at) errors.push(`${g.category}: enumerated '${it.name}' not found in the ${g.block} block`);
      entries.push({ category: g.category, name: it.name, books: [it.book], line: at?.line ?? 0 });
    }
  }
  for (const c of CATEGORIES) {
    const n = entries.filter(e => e.category === c).length;
    if (n !== PINNED[c]) errors.push(`${c}: parsed ${n}, pinned ${PINNED[c]}`);
  }
  return { entries, errors };
}

// ---------- seed loading ----------

function readJson(path: string): unknown {
  if (!existsSync(path)) return undefined;
  const t = readFileSync(path, 'utf8').trim();
  return t ? JSON.parse(t) : undefined;
}
const isRec = (x: unknown): x is Rec => !!x && typeof x === 'object' && !Array.isArray(x);
/** Rows of a seed file: an array, a single entry (has id), or the first array of entries inside a wrapper object. */
function rows(x: unknown): Rec[] {
  if (Array.isArray(x)) return x.filter(isRec);
  if (!isRec(x)) return [];
  if (typeof x.id === 'string') return [x];
  const arr = Object.values(x).find(v => Array.isArray(v) && v.some(r => isRec(r) && typeof r.id === 'string'));
  return arr ? rows(arr) : [];
}
function dirRows(dir: string): Rec[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort().flatMap(f => rows(readJson(join(dir, f))));
}

async function loadSources(): Promise<Rec[] | null> {
  const file = join(ROOT, 'shared', 'sources.ts');
  if (!existsSync(file)) return null;
  const mod = await import(pathToFileURL(file).href) as Rec;
  for (const v of Object.values(mod)) {
    if (Array.isArray(v) && v.length && v.every(r => isRec(r) && typeof r.id === 'string')) return v as Rec[];
    if (isRec(v)) {
      const vals = Object.values(v);
      if (vals.length && vals.every(r => isRec(r) && typeof r.id === 'string')) return vals as Rec[];
    }
  }
  return [];
}

async function loadPools(): Promise<Pools> {
  // One seed file per type: SRD entries carry no `book`, the non-SRD ones do.
  const base = (f: string) => rows(readJson(join(SEED, f))).filter(r => !r.book);
  const booked = (f: string) => rows(readJson(join(SEED, f))).filter(r => !!r.book);
  // items.json holds weapons, armor and gear; the ones with a rarity are magic items.
  const allItems = Object.values(readJson(join(SEED, 'items.json')) as Rec).flatMap(rows);
  const plainItems = allItems.filter(r => !r.rarity), magicItems = allItems.filter(r => !!r.rarity);
  const groups = dirRows(join(EXP, 'options'));
  const groupOptions = (id: string) => groups.filter(g => g.id === id).flatMap(g => rows(g.options));
  const subclassesByClass = new Map<string, Rec[]>();
  for (const s of dirRows(join(EXP, 'subclasses'))) {
    const k = String(s.classId ?? '');
    subclassesByClass.set(k, [...(subclassesByClass.get(k) ?? []), s]);
  }
  return {
    srd: {
      spells: makePool(base('spells.json')), monsters: makePool(base('monsters.json')), species: makePool(base('races.json')),
      backgrounds: makePool(base('backgrounds.json')), feats: makePool(base('feats.json')),
      // SRD equipment (e.g. Potion of Healing in gear) can represent a dual-cited magic item.
      'magic-items': makePool(plainItems),
    },
    exp: {
      classes: makePool(dirRows(join(EXP, 'classes'))), spells: makePool(booked('spells.json')),
      monsters: makePool(booked('monsters.json')), species: makePool(booked('races.json')),
      backgrounds: makePool(booked('backgrounds.json')), feats: makePool(booked('feats.json')),
      'magic-items': makePool(magicItems),
      'weapon-mastery': makePool(groupOptions('weapon-mastery')), bastion: makePool(groupOptions('bastion')),
    },
    subclassesByClass: new Map([...subclassesByClass].map(([k, v]) => [k, makePool(v)])),
    sources: await loadSources(),
  };
}

// ---------- self-test ----------

function selfTest(): number {
  let fails = 0; let n = 0;
  const eq = (got: unknown, want: unknown, msg: string) => {
    n++;
    if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.error(`FAIL ${msg}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`); }
  };
  const P = (...r: [string, string][]) => makePool(r.map(([id, name]) => ({ id, name })));
  const pools = (srd: Partial<Record<Category, Pool>>, exp: Partial<Record<Category, Pool>>, subs: [string, Pool][] = []): Pools =>
    ({ srd, exp, subclassesByClass: new Map(subs), sources: [] });
  const E = (category: Category, name: string, books: string[], extra: Partial<Entry> = {}): Entry => ({ category, name, books, line: 0, ...extra });

  // Normalization
  eq(norm("Hunter’s  Mark"), norm("hunter's mark"), 'curly vs straight apostrophe and whitespace');
  eq(norm('**Rime\\\'s Binding Ice** \\[FToD\\]'), 'rimes binding ice', 'markdown bold/escape and [source] tag stripped');
  eq(norm('Moon-Touched Sword'), norm('moon touched  sword'), 'hyphen folding');
  eq(slug('Weapon, +2'), 'weapon-2', 'slug');
  eq(splitCitation("PHB '14 / PHB '24"), ['PHB14', 'PHB24'], 'dual citation split');
  eq(bookKey("MM '25"), 'MM25', 'book key');

  // Parenthetical fallback
  eq(requirements('Demilich (Acererak)'), [['Demilich (Acererak)', 'Demilich']], 'parenthetical fallback candidates');
  eq(missingFor(E('monsters', 'Demilich (Acererak)', ['MM14', 'TOA']), pools({ monsters: P(['demilich', 'Demilich']) }, {}), {}), [], 'fallback resolves to SRD Demilich');
  eq(missingFor(E('monsters', 'Demilich (Acererak)', ['MM14', 'TOA']), pools({}, {}), {}), ['Demilich (Acererak)'], 'fallback missing when absent');

  // Slash-list expansion
  const mi = E('feats', 'Magic Initiate (Cleric / Druid / Wizard)', ['PHB24']);
  eq(requirements(mi.name), [['Magic Initiate (Cleric)'], ['Magic Initiate (Druid)'], ['Magic Initiate (Wizard)']], 'slash expansion');
  eq(missingFor(mi, pools({}, { feats: P(['magic-initiate-cleric', 'Magic Initiate (Cleric)'], ['magic-initiate-druid', 'Magic Initiate (Druid)']) }), {}),
    ['Magic Initiate (Wizard)'], 'one variant missing');
  eq(missingFor(mi, pools({}, { feats: P(['magic-initiate', 'Magic Initiate']) }), {}).length, 3, 'base name does not satisfy variants');

  // Dual-citation rule
  const aboleth = (books: string[]) => E('monsters', 'Aboleth', books);
  const srdAboleth = { monsters: P(['aboleth', 'Aboleth']) };
  eq(missingFor(aboleth(['MM14', 'MM25']), pools(srdAboleth, {}), {}), [], 'dual citation represented by SRD entry');
  eq(missingFor(E('monsters', 'Arch-Hag', ['MM14', 'MM25']), pools({}, { monsters: P(['arch-hag', 'Arch-Hag']) }), {}), [], 'dual citation without SRD -> expanded');

  // -2024 collision rule
  const fb = E('spells', 'Fireball', ['PHB24']);
  const srdFb = { spells: P(['fireball', 'Fireball']) };
  eq(missingFor(fb, pools(srdFb, {}), {}), ['Fireball'], 'single 2024 citation + SRD name needs -2024');
  eq(missingFor(fb, pools(srdFb, { spells: P(['fireball', 'Fireball']) }), {}), ['Fireball'], 'plain id in expanded does not satisfy');
  eq(missingFor(fb, pools(srdFb, { spells: P(['fireball-2024', 'Fireball']) }), {}), [], 'fireball-2024 satisfies');
  eq(missingFor(aboleth(['MM25']), pools(srdAboleth, {}), {}), ['Aboleth'], 'single MM25 citation + SRD name needs -2024');
  eq(missingFor(E('spells', 'Booming Blade', ['TCOE']), pools(srdFb, { spells: P(['booming-blade', 'Booming Blade']) }), {}), [], 'non-colliding single citation');
  eq(missingFor(E('spells', 'Feeblemind / Befuddle', ['PHB24']), pools({ spells: P(['feeblemind', 'Feeblemind']) }, { spells: P(['befuddlement', 'Befuddlement']) }),
    { spells: { 'Feeblemind / Befuddle': ['Befuddlement', 'Feeblemind'] } }), [], 'alias candidate without collision');

  // Classes and subclasses resolve to the 2024 entry even when dual-cited
  eq(missingFor(E('classes', 'Fighter', ['PHB24']), pools({}, { classes: P(['fighter', 'Fighter']) }), {}), ['Fighter (id fighter-2024)'], 'class needs -2024 id');
  eq(missingFor(E('classes', 'Artificer', ['PHB24']), pools({}, { classes: P(['artificer', 'Artificer']) }), {}), [], 'artificer plain id');
  const berserker = E('subclasses', 'Path of the Berserker', ['PHB14', 'PHB24'], { classId: 'barbarian-2024' });
  eq(missingFor(berserker, pools({}, {}, [['barbarian', P(['berserker', 'Path of the Berserker'])]]), {}).length, 1, 'subclass on SRD class does not count');
  eq(missingFor(berserker, pools({}, {}, [['barbarian-2024', P(['path-of-the-berserker-2024', 'Path of the Berserker'])]]), {}), [], 'subclass on -2024 class');

  // Parser on a small synthetic index
  const mini = parseIndex(['# **3\\. Spells**', '| **Fireball** | Evocation | Sorcerer | PHB \'24 | x |', '# **4\\. Monsters**',
    '| **Aboleth** | 10 | Large | Aberration | x | MM \'14 / MM \'25 |'].join('\n'));
  eq(mini.entries.filter(e => e.category === 'spells' || e.category === 'monsters').map(e => [e.category, e.name, e.books]), [['spells', 'Fireball', ['PHB24']], ['monsters', 'Aboleth', ['MM14', 'MM25']]], 'parse table rows');
  eq(mini.errors.some(e => e.startsWith('spells: parsed 1, pinned')), true, 'count drift reported as parse error');

  console.log(`self-test: ${n - fails}/${n} passed`);
  return fails ? 1 : 0;
}

// ---------- main ----------

async function main(): Promise<number> {
  const args = process.argv.slice(2);
  if (args.includes('--self-test')) return selfTest();

  if (args.includes('--approximate')) {
    const ids = (readJson(join(SEED, 'monsters-approximate.json')) as unknown[]).map(String);
    const byId = new Map(rows(readJson(join(SEED, 'monsters.json'))).map(m => [String(m.id), String(m.name ?? m.id)]));
    console.log(`approximate monsters (${ids.length}):`);
    for (const id of ids) console.log(`  - ${id}${byId.has(id) ? ` (${byId.get(id)})` : ' [no such monster in monsters.json]'}`);
    return ids.every(id => byId.has(id)) ? 0 : 1;
  }

  const ci = args.indexOf('--category');
  const only = ci >= 0 ? args[ci + 1] : undefined;
  if (ci >= 0 && !CATEGORIES.includes(only as Category)) {
    console.error(`unknown category '${only ?? ''}'; one of: ${CATEGORIES.join(', ')}`);
    return 2;
  }

  const parsed = parseIndex(readFileSync(INDEX_FILE, 'utf8'));
  if (parsed.errors.length) {
    for (const e of parsed.errors) console.error(`PARSE ${e}`);
    return 2;
  }
  const aliases = (readJson(ALIASES_FILE) ?? {}) as Aliases;
  const pools = await loadPools();
  let missingTotal = 0;
  for (const c of CATEGORIES.filter(c => !only || c === only)) {
    const es = parsed.entries.filter(e => e.category === c);
    const missing = es.flatMap(e => missingFor(e, pools, aliases).map(m => ({ e, m })));
    const required = es.reduce((s, e) => s + (c === 'classes' || c === 'subclasses' || c === 'sources' ? 1 : requirements(e.name).length), 0);
    missingTotal += missing.length;
    const note = c === 'sources' && pools.sources === null ? ' (shared/sources.ts not found)' : '';
    console.log(`${missing.length ? 'MISSING' : 'OK     '} ${c}: ${required - missing.length}/${required} resolved${note}`);
    for (const { e, m } of missing) console.log(`    - ${m} [${e.books.join(' / ') || 'no book'}] (index line ${e.line})`);
  }
  console.log(missingTotal ? `coverage: ${missingTotal} missing` : 'coverage: complete');
  return missingTotal ? 1 : 0;
}

main().then(code => process.exit(code), err => { console.error(err); process.exit(2); });
