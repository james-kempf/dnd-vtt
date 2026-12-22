// Check for the crit / fumble rule in shared/dice.ts: only a lone d20 or one advantage/disadvantage (keep-one of two)
// d20 sets `natural`, `crit` and `fumble`; pools of d20s never do. Pure shared code only.
// Usage: npx tsx tools/dice-check.ts (exits non-zero on any failure).
import { roll, type RollMode } from '../shared/dice';

let failures = 0;
let checks = 0;
function eq(actual: unknown, expected: unknown, label: string) {
  checks++;
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failures++;
    console.error(`FAIL ${label}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}
// rng that makes every die show `face` (d20 face f needs rng in [(f-1)/20, f/20)).
const all = (face: number) => () => (face - 0.5) / 20;
// rng that yields the given d20 faces in order, then repeats the last.
const seq = (...faces: number[]) => { let i = 0; return () => (faces[Math.min(i++, faces.length - 1)] - 0.5) / 20; };
const flags = (expr: string, rng: () => number, mode: RollMode = 'normal') => {
  const r = roll(expr, { rng, mode });
  return { natural: r.natural, crit: r.crit, fumble: r.fumble };
};
const crit = { natural: 20, crit: true };
const fumble = { natural: 1, fumble: true };
const plain = {};

// Single d20, with modifiers or extra non-d20 dice: styled.
eq(flags('1d20', all(20)), crit, '1d20 nat 20');
eq(flags('d20', all(1)), fumble, 'd20 nat 1');
eq(flags('1d20+5', all(20)), crit, '1d20+5 nat 20');
eq(flags('1d20-2', all(1)), fumble, '1d20-2 nat 1');
eq(flags('1d20+1d4+3', seq(20, 4)), crit, '1d20+1d4 (Bless) nat 20');
eq(flags('1d20', all(14)), { natural: 14 }, '1d20 plain 14');

// Advantage / disadvantage via mode: the kept die decides.
eq(flags('1d20+5', seq(20, 3), 'advantage'), crit, 'advantage keeps 20');
eq(flags('1d20+5', seq(1, 15), 'advantage'), { natural: 15 }, 'advantage drops the 1');
eq(flags('1d20', seq(20, 1), 'disadvantage'), fumble, 'disadvantage keeps 1');
eq(flags('1d20', seq(20, 12), 'disadvantage'), { natural: 12 }, 'disadvantage drops the 20');

// Advantage / disadvantage written as notation.
eq(flags('2d20kh1+3', seq(4, 20)), crit, '2d20kh1 nat 20');
eq(flags('2d20kl1', seq(1, 9)), fumble, '2d20kl1 nat 1');
eq(flags('2d20kh1', seq(1, 9)), { natural: 9 }, '2d20kh1 drops the 1');

// Pools and anything else with d20s: never styled, whatever the faces.
eq(flags('8d20', all(20)), plain, '8d20 all 20s');
eq(flags('8d20', all(1)), plain, '8d20 all 1s');
eq(flags('8d20', seq(20, 5, 5, 5, 5, 5, 5, 5)), plain, '8d20 one 20 first');
eq(flags('2d20', all(20)), plain, '2d20 summed');
eq(flags('3d20kh1', all(20)), plain, '3d20kh1');
eq(flags('2d20kh2', all(20)), plain, '2d20kh2');
eq(flags('1d20+1d20', all(20)), plain, 'two separate d20 terms');
eq(flags('-1d20', all(20)), plain, 'subtracted d20');
eq(flags('8d20', all(20), 'advantage'), plain, '8d20 with advantage mode');

// Rolls stay the same: the rule only touches the styling flags.
eq(roll('8d20', { rng: all(20) }).total, 160, '8d20 total unchanged');
eq(roll('1d20+5', { rng: seq(20, 3), mode: 'advantage' }).total, 25, 'advantage total unchanged');

console.log(`${checks - failures}/${checks} dice checks passed`);
if (failures) process.exit(1);
