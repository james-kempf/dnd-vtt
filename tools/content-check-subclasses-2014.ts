// Content-check cases for the 2014-rules subclass copies (data/seed/expanded/subclasses/{srdClass}.json, ids `<id>-2014`):
// 2014-era-book subclasses of the -2024 classes, attached to the SRD classes with 2014 levels so a 2014 campaign offers them.
// Registered from tools/content-check.ts; `refs` is the loaded seed (SRD + expanded).
import { findSource } from '../shared/sources';
import type { ClassDef, RefData } from '../shared/types';
import { autoLevel } from './autolevel';

/** Copies per SRD class (T18 (d): 101, 31 of them dual-cited PHB'14/PHB'24 and stored with their 2014 book). */
const EXPECTED: Record<string, number> = {
  barbarian: 7, bard: 7, cleric: 13, druid: 7, fighter: 8, monk: 9, paladin: 8, ranger: 7, rogue: 8, sorcerer: 7, warlock: 8, wizard: 12,
};
/** Copies of subclasses cited "PHB '14 / PHB '24" (beast master also TCoE): stored with book phb14. */
const PHB14_DUAL = ['college-of-valor', 'light-domain', 'trickery-domain', 'war-domain', 'circle-of-the-moon', 'battle-master', 'eldritch-knight',
  'way-of-shadow', 'oath-of-the-ancients', 'oath-of-vengeance', 'beast-master', 'arcane-trickster', 'assassin', 'wild-magic', 'archfey-patron',
  'great-old-one-patron', 'school-of-abjuration', 'school-of-divination', 'school-of-illusion'].map(id => `${id}-2014`);
/** -2024 subclasses that have an SRD twin, so they get no copy (the SRD subclass is the 2014 version). */
const SRD_TWINS = ['path-of-the-berserker', 'college-of-lore', 'life-domain', 'circle-of-the-land', 'champion-2024', 'way-of-the-open-hand-2024',
  'oath-of-devotion-2024', 'hunter-2024', 'thief-2024', 'draconic-sorcery-2024', 'fiend-patron-2024', 'school-of-evocation-2024'];
/** Copies whose stored 2024 data was a PHB'24 rewrite: each must carry the 2014 feature set, not the 2024 one. */
const REWRITE_MARKERS: Record<string, string> = {
  'battle-master-2014': 'Know Your Enemy', 'assassin-2014': 'Impostor', 'school-of-abjuration-2014': 'Improved Abjuration',
};
/** Subclass auto-leveled 1->20 per SRD class. */
const AUTO: Record<string, string> = {
  barbarian: 'path-of-the-zealot-2014', bard: 'college-of-valor-2014', cleric: 'light-domain-2014', druid: 'circle-of-the-moon-2014',
  fighter: 'battle-master-2014', monk: 'way-of-shadow-2014', paladin: 'oath-of-vengeance-2014', ranger: 'gloom-stalker-2014',
  rogue: 'assassin-2014', sorcerer: 'clockwork-soul-2014', warlock: 'hexblade-patron-2014', wizard: 'school-of-abjuration-2014',
};

export function checkSubclasses2014(refs: RefData, assert: (ok: boolean, msg: string) => void): void {
  const srd = refs.classes.filter(c => EXPECTED[c.id] !== undefined);
  assert(srd.length === 12, `2014 subclasses: all 12 SRD classes loaded (${srd.map(c => c.id)})`);

  // Unique subclass and feature ids across every class.
  const subIds = refs.classes.flatMap(c => (c.subclasses ?? []).map(s => s.id));
  const dupSubs = subIds.filter((id, i) => subIds.indexOf(id) !== i);
  assert(!dupSubs.length, `2014 subclasses: subclass ids unique (${dupSubs})`);
  const featIds = refs.classes.flatMap(c => (c.subclasses ?? []).flatMap(s => s.features.map(f => f.id)));
  const dupFeats = featIds.filter((id, i) => featIds.indexOf(id) !== i);
  assert(!dupFeats.length, `2014 subclasses: subclass feature ids unique (${dupFeats.slice(0, 5)})`);

  const copies = refs.classes.flatMap(c => (c.subclasses ?? []).filter(s => s.id.endsWith('-2014')).map(s => ({ cls: c, sub: s })));
  assert(copies.length === 101, `2014 subclasses: 101 copies (${copies.length})`);
  for (const id of PHB14_DUAL) assert(copies.find(x => x.sub.id === id)?.sub.book === 'phb14', `2014 subclasses: dual-cited ${id} has book phb14`);
  for (const [classId, n] of Object.entries(EXPECTED)) {
    const got = copies.filter(x => x.cls.id === classId).length;
    assert(got === n, `2014 subclasses: ${classId} has ${n} copies (${got})`);
  }
  for (const id of ['battle-master-2014', 'assassin-2014', 'school-of-abjuration-2014']) {
    assert(copies.some(x => x.sub.id === id), `2014 subclasses: ${id} exists`);
  }
  for (const [id, name] of Object.entries(REWRITE_MARKERS)) {
    const sub = copies.find(x => x.sub.id === id)?.sub;
    assert(!!sub?.features.some(f => f.name === name), `2014 subclasses: ${id} has the 2014 feature ${name}`);
  }
  for (const twin of SRD_TWINS) {
    assert(!copies.some(x => x.sub.id === `${twin.replace(/-2024$/, '')}-2014` || x.sub.id === `${twin}-2014`), `2014 subclasses: no copy of SRD twin ${twin}`);
  }

  const twentyFour = new Map(refs.classes.filter(c => c.id.endsWith('-2024')).flatMap(c => (c.subclasses ?? []).map(s => [s.id, c] as [string, ClassDef])));
  const spellIds = new Set(refs.spells.map(s => s.id));
  for (const { cls, sub } of copies) {
    const tag = `2014 subclasses: ${sub.id}`;
    assert(EXPECTED[cls.id] !== undefined && !cls.book, `${tag} attached to an SRD class (${cls.id})`);
    const base = sub.id.replace(/-2014$/, '');
    assert(twentyFour.get(base)?.id === `${cls.id}-2024`, `${tag} copies ${base} of ${cls.id}-2024`);
    assert(!cls.subclasses!.some(s => s !== sub && !s.id.endsWith('-2014') && s.name === sub.name), `${tag} does not duplicate an SRD subclass name`);
    assert(!!sub.book && findSource(sub.book)?.edition === '2014', `${tag} has a 2014-edition book (${sub.book})`);
    const first = Math.min(...sub.features.map(f => f.level));
    assert(first === cls.subclassLevel, `${tag} starts at the class's 2014 subclass level ${cls.subclassLevel} (${first})`);
    assert(sub.features.every(f => f.id.startsWith(`${sub.id}-`) && f.level >= 1 && f.level <= 20), `${tag} feature ids prefixed and levels 1-20`);
    const badSpells = sub.features.flatMap(f => f.alwaysPrepared ?? []).filter(id => !spellIds.has(id));
    assert(!badSpells.length, `${tag} always-prepared spells exist (${badSpells})`);
  }

  // One copy per SRD class levels 1 -> 20 with nothing left to choose, the subclass picked at the 2014 level.
  for (const [classId, subclass] of Object.entries(AUTO)) {
    const cls = srd.find(c => c.id === classId);
    if (!cls) continue;
    const r = autoLevel(refs, classId, 20, { subclass });
    const open = r.missing.filter(m => m.items.length);
    assert(!open.length && r.history.length === 20, `2014 subclasses: ${classId} with ${subclass} auto-levels 1-20 (${JSON.stringify(open[0] ?? r.history.length)})`);
    const picked = r.history.findIndex(c => c.subclass === subclass) + 1;
    assert(picked === cls.subclassLevel, `2014 subclasses: ${subclass} chosen at level ${cls.subclassLevel} (${picked})`);
  }
}
