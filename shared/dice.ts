// Dice notation parser + roller. Pure and deterministic when given an rng, so it
// runs identically on the server (authoritative rolls) and in the browser (previews).
//
// Supported: NdS, dS, NdSkhK, NdSklK, +/- constants and terms, d20 advantage/disadvantage.

export type RollMode = 'normal' | 'advantage' | 'disadvantage';

export interface DieGroup {
  sides: number;
  rolls: number[];   // every die rolled
  kept: number[];    // dice that count (after kh/kl)
  sign: 1 | -1;
}

export interface RollResult {
  expression: string;
  total: number;
  groups: DieGroup[];
  constant: number;
  mode: RollMode;
  /** d20 natural value for single-d20 checks (drives crit / fumble highlight). */
  natural?: number;
  /** For advantage/disadvantage: both d20 results, the one used is first. */
  alternatives?: number[];
  crit?: boolean;
  fumble?: boolean;
}

const TERM = '(?:\\d*d\\d+(?:k[hl]\\d+)?|\\d+)';
const FULL = new RegExp(`^\\s*[+-]?\\s*${TERM}(?:\\s*[+-]\\s*${TERM})*\\s*$`, 'i');
const PIECE = /([+-]?)\s*(?:(\d*)d(\d+)(?:(k[hl])(\d+))?|(\d+))/gi;

export class DiceError extends Error {}

export function isValidExpression(expr: string): boolean {
  if (!FULL.test(expr)) return false;
  const dice = [...expr.matchAll(PIECE)].filter(m => m[3] !== undefined);
  return dice.every(m => {
    const count = m[2] === '' || m[2] === undefined ? 1 : Number(m[2]);
    const sides = Number(m[3]);
    return count >= 1 && count <= 100 && sides >= 2 && sides <= 1000;
  });
}

export function roll(
  expr: string,
  opts: { mode?: RollMode; rng?: () => number } = {},
): RollResult {
  const mode = opts.mode ?? 'normal';
  const rng = opts.rng ?? Math.random;
  const src = expr.replace(/\s+/g, '');
  if (!isValidExpression(expr)) throw new DiceError(`Invalid dice expression: ${expr}`);

  const groups: DieGroup[] = [];
  let constant = 0;
  let natural: number | undefined;
  let alternatives: number[] | undefined;

  for (const m of src.matchAll(PIECE)) {
    const sign: 1 | -1 = m[1] === '-' ? -1 : 1;
    if (m[3] === undefined) {
      constant += sign * Number(m[6]);
      continue;
    }
    const count = m[2] === '' || m[2] === undefined ? 1 : Number(m[2]);
    const sides = Number(m[3]);
    const rolls = Array.from({ length: count }, () => 1 + Math.floor(rng() * sides));
    let kept = [...rolls];
    if (m[4]) {
      const keep = Number(m[5]);
      const sorted = [...rolls].sort((a, b) => a - b);
      kept = m[4].toLowerCase() === 'kh' ? sorted.slice(-keep) : sorted.slice(0, keep);
    }
    groups.push({ sides, rolls, kept, sign });
  }

  // Advantage / disadvantage applies to a lone d20 check (e.g. "1d20+5").
  const isSingleD20 = groups.length === 1 && groups[0].sides === 20 && groups[0].rolls.length === 1 && mode !== 'normal';
  if (isSingleD20) {
    const g = groups[0];
    const a = g.rolls[0];
    const b = 1 + Math.floor(rng() * 20);
    alternatives = [a, b];
    const used = mode === 'advantage' ? Math.max(a, b) : Math.min(a, b);
    g.rolls = [a, b];
    g.kept = [used];
  }

  const total = groups.reduce(
    (sum, g) => sum + g.sign * g.kept.reduce((s, v) => s + v, 0),
    0,
  ) + constant;

  const d20 = groups.find(g => g.sides === 20 && g.rolls.length >= 1);
  if (groups.length === 1 && groups[0].sides === 20) natural = groups[0].kept[0];
  else if (d20 && isSingleD20) natural = d20.kept[0];

  return {
    expression: src,
    total,
    groups,
    constant,
    mode,
    natural,
    alternatives,
    crit: natural === 20 ? true : undefined,
    fumble: natural === 1 ? true : undefined,
  };
}

/** Human-readable breakdown, e.g. "1d20 [14] + 5 = 19". */
export function describe(r: RollResult): string {
  const parts: string[] = [];
  for (const g of r.groups) {
    const label = g.rolls.length > 1 && r.mode !== 'normal' && g.sides === 20
      ? `d20 [${g.rolls.join(',')}→${g.kept[0]}]`
      : `${g.rolls.length}d${g.sides} [${g.rolls.join(',')}]`;
    parts.push((g.sign < 0 ? '- ' : parts.length ? '+ ' : '') + label);
  }
  if (r.constant) parts.push(`${r.constant < 0 ? '- ' : parts.length ? '+ ' : ''}${Math.abs(r.constant)}`);
  return `${parts.join(' ')} = ${r.total}`;
}

/** Cheap average for previews (no randomness). */
export function average(expr: string): number {
  if (!isValidExpression(expr)) return 0;
  let total = 0;
  for (const m of expr.replace(/\s+/g, '').matchAll(PIECE)) {
    const sign = m[1] === '-' ? -1 : 1;
    if (m[3] === undefined) { total += sign * Number(m[6]); continue; }
    const count = m[2] === '' || m[2] === undefined ? 1 : Number(m[2]);
    const sides = Number(m[3]);
    let n = count;
    if (m[4]) n = Math.min(count, Number(m[5]));
    total += sign * n * (sides + 1) / 2;
  }
  return total;
}
