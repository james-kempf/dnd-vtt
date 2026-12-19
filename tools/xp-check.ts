// Check for the GM-controlled XP rules: the XP floor in normalizeCharacter, the level gate, the XP bar progress,
// the character:save guard, the REST create pin and the xp:award validation. Pure shared code only: no database,
// no server modules. Usage: npx tsx tools/xp-check.ts (exits non-zero on any failure).
import { emptyCharacter, newCharacterData, normalizeCharacter } from '../shared/character';
import { XP_THRESHOLDS, applyXpAward, canLevelUp, guardCharacterSave, parseXpAward, xpFloor, xpProgress } from '../shared/rules';
import type { CharacterData } from '../shared/types';

let failures = 0;
let checks = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  checks++;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures++;
    console.error(`FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
const char = (level: number, xp: number): CharacterData => ({ ...emptyCharacter(), level, xp });
const bad = <T>(v: T) => v as unknown as number;

// ----- floor and level clamp (normalizeCharacter is also the migration) -----
eq(xpFloor(1), 0, 'floor level 1');
eq(xpFloor(5), 6500, 'floor level 5');
eq(xpFloor(20), 355000, 'floor level 20');
eq(normalizeCharacter({ level: 5, xp: 0 }).xp, 6500, 'level 5 with 0 xp lifted to 6500');
eq(normalizeCharacter({ level: 5, xp: 9000 }).xp, 9000, 'higher xp kept');
eq(normalizeCharacter({ level: 3, xp: bad(NaN) }).xp, 900, 'NaN xp becomes the floor');
eq(normalizeCharacter({ level: 1, xp: bad('abc') }).xp, 0, 'non-numeric xp becomes 0');
eq(normalizeCharacter({ level: bad(NaN) }).level, 1, 'NaN level becomes 1');
eq(normalizeCharacter({ level: bad('abc') }).level, 1, 'non-numeric level becomes 1');
eq(normalizeCharacter({ level: 0 }).level, 1, 'level 0 clamped to 1');
eq(normalizeCharacter({ level: -3 }).level, 1, 'negative level clamped to 1');
eq(normalizeCharacter({ level: 21 }).level, 20, 'level 21 clamped to 20');
eq(normalizeCharacter({ level: bad(Infinity) }).level, 1, 'infinite level becomes 1');
eq(normalizeCharacter({ level: 2.5 }).level, 2, 'fractional level made whole');
eq(normalizeCharacter({ level: 21, xp: 0 }).xp, 355000, 'clamped level gets its floor');
eq(normalizeCharacter({}).level, 1, 'missing level is 1');

// ----- level gate -----
eq(canLevelUp(1, 299), false, 'level 1 at 299 xp cannot level');
eq(canLevelUp(1, 300), true, 'level 1 at 300 xp can level');
eq(canLevelUp(19, XP_THRESHOLDS[19] - 1), false, 'level 19 one short of 355000');
eq(canLevelUp(19, 355000), true, 'level 19 to 20 at 355000');
eq(canLevelUp(20, 9_999_999), false, 'level 20 never levels');
eq(canLevelUp(bad(NaN), 9_999_999), false, 'invalid level never levels');

// ----- XP bar progress -----
eq(xpProgress(355000, 20), { current: 355000, next: null, pct: 100 }, 'level 20 has no next threshold');
eq(xpProgress(0, 1), { current: 0, next: 300, pct: 0 }, 'start of level 1');
eq(xpProgress(150, 1), { current: 150, next: 300, pct: 50 }, 'half way through level 1');
eq(xpProgress(4000, 2), { current: 4000, next: 900, pct: 100 }, 'xp past the next threshold caps at 100');
eq(xpProgress(1800, 3), { current: 1800, next: 2700, pct: 50 }, 'progress measured within the current level');

// ----- character:save guard (runs on the raw payload, before normalizeCharacter) -----
const prev = char(1, 300);
const g1 = guardCharacterSave(prev, { ...prev, xp: 999999 }, false);
eq(g1.ok && g1.data.xp, 300, 'player xp is ignored, stored xp kept');
const g2 = guardCharacterSave(prev, { ...prev, level: 3 }, false);
eq(g2, { ok: false, error: 'Not enough XP to level up.' }, 'player over-level refused');
const g3 = guardCharacterSave(char(1, 299), { ...char(1, 299), level: 2 }, false);
eq(g3, { ok: false, error: 'Not enough XP to level up.' }, 'player one xp short refused');
const g4 = guardCharacterSave(prev, { ...prev, level: 2 }, false);
eq(g4.ok && [g4.data.level, g4.data.xp], [2, 300], 'player valid level-up allowed');
const g5 = guardCharacterSave(prev, { ...prev, level: 2, xp: 999999 }, false);
eq(g5.ok && g5.data.xp, 300, 'player level-up keeps stored xp, not the sent one');
const g6 = guardCharacterSave(char(4, 2700), { ...char(4, 2700), level: 3 }, false);
eq(g6.ok && g6.data.level, 3, 'player may remove a level');
const g7 = guardCharacterSave(char(5, 6500), char(5, 6500), false);
eq(g7.ok, true, 'player save at the same level allowed');
const gm = guardCharacterSave(char(1, 0), { ...char(1, 0), level: 6, xp: 999999 }, true);
eq(gm.ok && [gm.data.level, gm.data.xp], [6, 0], 'GM bypasses the level gate, stored xp kept');
eq(gm.ok && normalizeCharacter(gm.data).xp, 14000, 'GM level-up saves the new level threshold');
for (const level of [NaN, 'abc', 0, 21, 2.5, undefined, null, '5']) {
  eq(guardCharacterSave(prev, { ...prev, level: bad(level) }, false), { ok: false, error: 'Invalid level.' }, `player level ${String(level)} refused`);
  eq(guardCharacterSave(prev, { ...prev, level: bad(level) }, true), { ok: false, error: 'Invalid level.' }, `GM level ${String(level)} refused`);
}

// ----- save order: guard on raw payload, then normalize (a stale autosave can't overwrite an award) -----
const stored = normalizeCharacter(char(2, 2000)); // after an award
const stale = { ...char(2, 900), name: 'edited' };
const guarded = guardCharacterSave(stored, stale, false);
eq(guarded.ok && normalizeCharacter(guarded.data).xp, 2000, 'stale autosave keeps the awarded xp');
eq(guarded.ok && normalizeCharacter(guarded.data).name, 'edited', 'other fields still save');

// ----- REST create pin -----
const created = newCharacterData({ ...char(20, 999999), name: 'Cheat' });
eq([created.level, created.xp, created.name], [1, 0, 'Cheat'], 'REST create pins level 1 and xp 0');
eq(newCharacterData(bad('junk') as never).level, 1, 'REST create tolerates a junk payload');
eq(newCharacterData(undefined).xp, 0, 'REST create tolerates a missing payload');

// ----- xp:award validation and applied delta -----
eq(parseXpAward({ characterIds: [3, 1, 3], amount: 100 }), { ok: true, ids: [3, 1], amount: 100 }, 'ids deduped in order');
eq(parseXpAward({ characterIds: [1], amount: -355000 }), { ok: true, ids: [1], amount: -355000 }, 'negative max amount allowed');
const refused = (p: unknown, error: string, label: string) => eq(parseXpAward(p), { ok: false, error }, label);
refused({ characterIds: 'x', amount: 1 }, 'Choose at least one character.', 'ids not an array');
refused({ amount: 1 }, 'Choose at least one character.', 'ids missing');
refused({ characterIds: [], amount: 1 }, 'Choose at least one character.', 'ids empty');
refused({ characterIds: [1, 2.5], amount: 1 }, 'Invalid character id.', 'non-integer id');
refused({ characterIds: [0], amount: 1 }, 'Invalid character id.', 'zero id');
refused({ characterIds: [-1], amount: 1 }, 'Invalid character id.', 'negative id');
refused({ characterIds: ['1'], amount: 1 }, 'Invalid character id.', 'string id');
refused({ characterIds: Array.from({ length: 51 }, (_, i) => i + 1), amount: 1 }, 'Too many characters (max 50).', '51 ids');
eq(parseXpAward({ characterIds: Array.from({ length: 50 }, (_, i) => i + 1), amount: 1 }).ok, true, '50 ids allowed');
refused({ characterIds: [1], amount: 0 }, 'XP amount must be a non-zero whole number.', 'zero amount');
refused({ characterIds: [1], amount: 1.5 }, 'XP amount must be a non-zero whole number.', 'fractional amount');
refused({ characterIds: [1], amount: '100' }, 'XP amount must be a non-zero whole number.', 'string amount');
refused({ characterIds: [1], amount: NaN }, 'XP amount must be a non-zero whole number.', 'NaN amount');
refused({ characterIds: [1], amount: 355001 }, 'XP amount must be between -355000 and 355000.', 'amount over the cap');
refused({ characterIds: [1], amount: -355001 }, 'XP amount must be between -355000 and 355000.', 'amount under the cap');
refused(null, 'Choose at least one character.', 'null payload');

eq(applyXpAward({ level: 1, xp: 0 }, 300), 300, 'award adds xp');
eq(applyXpAward({ level: 5, xp: 7000 }, -1000), 6500, 'negative award stops at the level floor');
eq(applyXpAward({ level: 5, xp: 7000 }, -200), 6800, 'negative award above the floor applies in full');
eq(applyXpAward({ level: 1, xp: 100 }, -355000), 0, 'negative award never below 0');

console.log(`${checks} checks, ${failures} failed`);
if (failures) process.exit(1);
