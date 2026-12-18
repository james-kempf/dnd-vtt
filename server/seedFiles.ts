// Reads the seed tree (data/seed) into reference data: the SRD files at the top level plus the non-SRD overlay in
// data/seed/expanded/. No database: server/seed.ts stores the result, tools/content-check.ts validates it.
//
// expanded/ layout (every file optional; a missing or empty file adds nothing):
//   classes/{classId}.json      one ClassDef (progression included) or an array of them
//   subclasses/{classId}.json   HomebrewSubclass[] (each names its `classId`), appended to that class's subclasses
//   options/{groupId}.json      one OptionGroupDef (or an array); a group id already loaded gets the new options appended
//   spells.json feats.json races.json backgrounds.json magic-items.json   arrays of that reference shape
//   monsters.json               MonsterDef[] or { monsters: MonsterDef[], approximate: string[] } (ids with estimated stats)
//   spell-lists.json            { classId: spellId[] }: adds the class to those spells' class lists (a `-2024` twin
//                               also inherits every class of its SRD original)
//   weapon-masteries.json       { weaponId: masteryProperty }: sets WeaponDef.mastery on those weapons in memory
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { TWIN_SUFFIX } from '../shared/sources';
import { WEAPON_MASTERIES, type ClassDef, type HomebrewSubclass, type MagicItemDef, type MonsterDef, type OptionGroupDef, type RefData, type SpellDef, type WeaponMastery } from '../shared/types';

export interface SeedData {
  refs: RefData;
  monsters: MonsterDef[];
  /** Expanded monster ids whose stats are approximate (not from the index). */
  approximate: string[];
  weaponMasteries: Record<string, string>;
}

const readJson = <T>(file: string, fallback: T): T => {
  if (!fs.existsSync(file)) return fallback;
  const text = fs.readFileSync(file, 'utf8').trim();
  if (!text) return fallback;
  try {
    return JSON.parse(text) as T;
  } catch (e) {
    throw new Error(`Seed file ${file}: ${(e as Error).message}`);
  }
};
const list = <T>(v: T | T[] | null | undefined): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);
/** The .json files of a directory, sorted (none when it does not exist). */
const jsonFiles = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().map(f => path.join(dir, f)) : []);

/** Loads base + expanded seed. `expandedDir` defaults to `<seedDir>/expanded` (tools point it at a fixture tree). */
export function loadSeed(seedDir: string, expandedDir = path.join(seedDir, 'expanded')): SeedData {
  const read = <T>(f: string): T => JSON.parse(fs.readFileSync(path.join(seedDir, f), 'utf8')) as T;
  const ex = <T>(f: string, fallback: T): T => readJson(path.join(expandedDir, f), fallback);

  // Class progression (subclasses, features, spell tables) lives beside classes.json and is merged in.
  const progression = read<Record<string, Partial<ClassDef>>>('class-progression.json');
  const classes: ClassDef[] = read<ClassDef[]>('classes.json').map(c => ({ ...c, ...(progression[c.id] ?? {}) }));
  const options: OptionGroupDef[] = read<OptionGroupDef[]>('class-options.json');
  const equipment = read<RefData['equipment']>('equipment.json');
  const spells: SpellDef[] = [...read<SpellDef[]>('spells.json'), ...list(ex<SpellDef[]>('spells.json', []))];

  for (const f of jsonFiles(path.join(expandedDir, 'classes'))) classes.push(...list(readJson<ClassDef | ClassDef[] | null>(f, null)));
  for (const f of jsonFiles(path.join(expandedDir, 'subclasses'))) {
    for (const s of list(readJson<HomebrewSubclass[] | null>(f, null))) {
      const { classId, ...sub } = s;
      const i = classes.findIndex(c => c.id === classId);
      if (i < 0) throw new Error(`Seed file ${f}: subclass ${s.id} names unknown class ${classId}`);
      classes[i] = { ...classes[i], subclasses: [...(classes[i].subclasses ?? []), sub] };
    }
  }
  for (const f of jsonFiles(path.join(expandedDir, 'options'))) {
    for (const g of list(readJson<OptionGroupDef | OptionGroupDef[] | null>(f, null))) {
      const i = options.findIndex(x => x.id === g.id);
      if (i < 0) { options.push(g); continue; }
      const added = g.options.filter(o => !options[i].options.some(x => x.id === o.id));
      options[i] = { ...options[i], options: [...options[i].options, ...added] };
    }
  }

  // Spell-list overlay: SRD spells stay unchanged on disk; the class joins their lists here.
  const spellLists = ex<Record<string, string[]>>('spell-lists.json', {});
  for (const [classId, ids] of Object.entries(spellLists)) {
    for (const id of ids) {
      const i = spells.findIndex(s => s.id === id);
      if (i < 0) throw new Error(`spell-lists.json: ${classId} lists unknown spell ${id}`);
      if (!spells[i].classes.includes(classId)) spells[i] = { ...spells[i], classes: [...spells[i].classes, classId] };
    }
  }

  // A `-2024` twin inherits its SRD original's class ids (overlay included): the 2024 view hides the original, so a
  // class missing on the twin (e.g. the Artificer) would lose the spell there.
  const spellIndex = new Map(spells.map((s, i) => [s.id, i]));
  for (const [i, s] of spells.entries()) {
    const orig = s.id.endsWith(TWIN_SUFFIX) ? spells[spellIndex.get(s.id.slice(0, -TWIN_SUFFIX.length)) ?? -1] : undefined;
    const added = orig?.classes.filter(c => !s.classes.includes(c)) ?? [];
    if (added.length) spells[i] = { ...s, classes: [...s.classes, ...added] };
  }

  // Weapon-mastery overlay: SRD weapons stay unchanged on disk; their 2024 mastery property is set here.
  const weaponMasteries = ex<Record<string, string>>('weapon-masteries.json', {});
  for (const [id, mastery] of Object.entries(weaponMasteries)) {
    const i = equipment.weapons.findIndex(w => w.id === id);
    if (i < 0) throw new Error(`weapon-masteries.json: unknown weapon ${id}`);
    if (!(WEAPON_MASTERIES as readonly string[]).includes(mastery)) throw new Error(`weapon-masteries.json: ${id} has unknown mastery ${mastery}`);
    equipment.weapons[i] = { ...equipment.weapons[i], mastery: mastery as WeaponMastery };
  }

  const exMonsters = ex<MonsterDef[] | { monsters?: MonsterDef[]; approximate?: string[] }>('monsters.json', []);
  const monsterRows = Array.isArray(exMonsters) ? exMonsters : exMonsters.monsters ?? [];
  const approximate = Array.isArray(exMonsters) ? [] : exMonsters.approximate ?? [];

  return {
    refs: {
      classes,
      races: [...read<RefData['races']>('races.json'), ...list(ex<RefData['races']>('races.json', []))],
      backgrounds: [...read<RefData['backgrounds']>('backgrounds.json'), ...list(ex<RefData['backgrounds']>('backgrounds.json', []))],
      conditions: read('conditions.json'),
      spells,
      equipment,
      options,
      feats: [...read<RefData['feats']>('feats.json'), ...list(ex<RefData['feats']>('feats.json', []))],
      magicItems: list(ex<MagicItemDef[]>('magic-items.json', [])),
    },
    monsters: [...read<MonsterDef[]>('monsters.json'), ...monsterRows],
    approximate,
    weaponMasteries,
  };
}

/** Bump when loadSeed's in-memory rules change (not the files), so existing databases reload: 2 = twin spell classes. */
const LOADER_VERSION = '2';

/** Hash of every .json file under the seed tree (relative path + bytes) and the loader version, so any change reloads
 *  the seed. */
export function seedHash(seedDir: string): string {
  const h = crypto.createHash('sha256');
  h.update(`loader:${LOADER_VERSION}`);
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.json')) {
        h.update(path.relative(seedDir, full).split(path.sep).join('/'));
        h.update(fs.readFileSync(full));
      }
    }
  };
  walk(seedDir);
  return h.digest('hex');
}
