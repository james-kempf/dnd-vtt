// Turn order: pure functions over a Combat. Creatures of one type act together as one turn (a bundle) with one
// initiative; the server applies these and sends each viewer their own view, and both sides use the same helpers.
import type { Combat, CombatMember, CombatTurn, Token } from './types';

export const emptyCombat = (): Combat => ({ active: false, round: 0, current: null, turns: [] });

/** What a token bundles under: its stat block and side. null for player characters and tokens with no stat block. */
export const bundleKey = (t: Pick<Token, 'kind' | 'refId' | 'faction'>): string | null =>
  t.kind === 'pc' || !t.refId ? null : `${t.refId}|${t.faction}`;

/** Out of the fight at 0 HP. Player characters never are: they still take turns for death saves. */
export const isDown = (t: Pick<Token, 'kind' | 'hp' | 'maxHp'>): boolean =>
  t.kind !== 'pc' && t.hp !== null && t.hp <= 0 && t.maxHp !== 0;

/** A turn's name, from its members alone, so a view that leaves members out names only those it holds. */
export function turnName(turn: Pick<CombatTurn, 'members'>): string {
  const names = turn.members.map(m => m.name);
  const first = names[0] ?? '';
  if (names.every(n => n === first)) return first;
  const bare = names.map(n => n.replace(/\s+#?\d+$/, ''));
  return bare.every(n => n === bare[0]) ? bare[0] : first;
}

/** Highest initiative first; ties keep their order. Until someone has advanced the fight, the top of the order is up. */
function settle(c: Combat): Combat {
  const turns = [...c.turns].sort((a, b) => b.initiative - a.initiative);
  return { ...c, turns, current: c.begun && turns.some(t => t.id === c.current) ? c.current : turns[0]?.id ?? null };
}

/** A stored combat. Rows from before bundling hold one entry per token: they are bundled here, each bundle at its
 *  first member's place and initiative, and the turn stays with the creature that had it. */
export function readCombat(raw: unknown, tokenOf: (id: string) => Token | undefined): Combat {
  const o = (raw ?? {}) as Partial<Combat> & { turn?: number; entries?: { tokenId: string; name: string; initiative: number }[] };
  if (Array.isArray(o.turns)) return o as Combat;
  if (!Array.isArray(o.entries) || !o.entries.length) return emptyCombat();
  const turns: CombatTurn[] = [];
  for (const e of o.entries) {
    const t = tokenOf(e.tokenId);
    const key = t && bundleKey(t);
    const member: CombatMember = { tokenId: e.tokenId, name: e.name };
    const bundle = key ? turns.find(x => x.key === key) : undefined;
    if (bundle) bundle.members.push(member);
    else turns.push({ id: `t-${e.tokenId}`, initiative: e.initiative, members: [member], ...(key ? { key } : {}) });
  }
  const at = o.turn ?? 0;
  const up = o.entries[Math.min(Math.max(at, 0), o.entries.length - 1)].tokenId;
  return {
    active: true, round: o.round || 1, begun: at > 0 || (o.round ?? 1) > 1,
    current: turns.find(x => x.members.some(m => m.tokenId === up))!.id, turns,
  };
}

export interface Joining { tokenId: string; name: string; bonus: number; key: string | null }

/**
 * Rolls initiative for tokens. A new token whose type already has a bundle joins it on that bundle's initiative; other
 * new tokens start a turn of their own. Tokens already in the fight have their turn (the whole bundle) rolled again.
 * `roll` is called once per turn.
 */
export function addToCombat(c: Combat, joining: Joining[], roll: (turn: CombatTurn, bonus: number) => number, newId: () => string): Combat {
  const turns = c.turns.map(t => ({ ...t, members: [...t.members] }));
  const rolls = new Map<CombatTurn, number>();
  for (const j of joining) {
    const own = turns.find(t => t.members.some(m => m.tokenId === j.tokenId));
    if (own) {
      if (!rolls.has(own)) rolls.set(own, j.bonus);
      continue;
    }
    const member: CombatMember = { tokenId: j.tokenId, name: j.name };
    const bundle = j.key ? turns.find(t => t.key === j.key) : undefined;
    if (bundle) { bundle.members.push(member); continue; }
    const turn: CombatTurn = { id: newId(), initiative: 0, members: [member], ...(j.key ? { key: j.key } : {}) };
    turns.push(turn);
    rolls.set(turn, j.bonus);
  }
  if (!turns.length) return c;
  for (const [turn, bonus] of rolls) turn.initiative = roll(turn, bonus);
  return settle({ ...c, active: true, round: c.round || 1, turns });
}

type Out = (turn: CombatTurn) => boolean;

/** The next (1) or previous (-1) turn, passing over those `out` of the fight; wrapping changes the round. When every
 *  turn is out it steps by one. Nothing comes before the first turn of round 1. */
export function stepTurn(c: Combat, dir: 1 | -1, out: Out = () => false): Combat {
  const n = c.turns.length;
  if (!n) return c;
  const skip: Out = c.turns.every(out) ? () => false : out;
  let i = c.turns.findIndex(t => t.id === c.current);
  if (i < 0 && dir < 0) i = 0;
  let round = c.round || 1;
  for (let k = 0; k < n; k++) {
    i += dir;
    if (i >= n) { i = 0; round += 1; }
    if (i < 0) {
      if (round <= 1) return c;
      i = n - 1;
      round -= 1;
    }
    if (!skip(c.turns[i])) return { ...c, active: true, begun: true, round, current: c.turns[i].id };
  }
  return c;
}

/** Combat without the given tokens; the same object when none is in it. A bundle keeps its turn while anyone is left in
 *  it. When the turn that is up empties, the next remaining one is up. The last one out ends the fight. */
export function dropMembers(c: Combat, tokenIds: ReadonlySet<string>, out: Out = () => false): Combat {
  const left = c.turns.map(t => ({ ...t, members: t.members.filter(m => !tokenIds.has(m.tokenId)) }));
  if (left.every((t, i) => t.members.length === c.turns[i].members.length)) return c;
  const turns = left.filter(t => t.members.length);
  if (!turns.length) return emptyCombat();
  if (turns.some(t => t.id === c.current)) return { ...c, turns };
  const gone: Out = t => !turns.some(x => x.id === t.id);
  const allOut = turns.every(out);
  const { round, current } = stepTurn(c, 1, t => gone(t) || (!allOut && out(t)));
  return settle({ ...c, turns, round, current });
}

export function setInitiative(c: Combat, turnId: string, initiative: number): Combat {
  if (!c.turns.some(t => t.id === turnId)) return c;
  return settle({ ...c, turns: c.turns.map(t => (t.id === turnId ? { ...t, initiative } : t)) });
}

/** Swaps a turn with its neighbour. It takes the neighbour's initiative, so the order still holds when sorted. */
export function moveTurn(c: Combat, turnId: string, dir: 1 | -1): Combat {
  const i = c.turns.findIndex(t => t.id === turnId), j = i + dir;
  if (i < 0 || j < 0 || j >= c.turns.length) return c;
  const turns = [...c.turns];
  turns[i] = c.turns[j];
  turns[j] = { ...c.turns[i], initiative: c.turns[j].initiative };
  return settle({ ...c, turns });
}

/** Takes one creature out of its bundle, to act right after it on the same initiative. */
export function splitMember(c: Combat, tokenId: string, newId: () => string): Combat {
  const i = c.turns.findIndex(t => t.members.some(m => m.tokenId === tokenId));
  const turn = c.turns[i];
  if (!turn || turn.members.length < 2) return c;
  const own: CombatTurn = { id: newId(), initiative: turn.initiative, members: turn.members.filter(m => m.tokenId === tokenId) };
  const turns = [...c.turns];
  turns.splice(i, 1, { ...turn, members: turn.members.filter(m => m.tokenId !== tokenId) }, own);
  return settle({ ...c, turns });
}

/** Puts a creature that acts alone back with its type. */
export function rejoinMember(c: Combat, tokenId: string, key: string | null): Combat {
  const turn = c.turns.find(t => t.members.some(m => m.tokenId === tokenId));
  if (!turn || !key || turn.key) return c;
  const bundle = c.turns.find(t => t.key === key);
  if (!bundle) return { ...c, turns: c.turns.map(t => (t === turn ? { ...t, key } : t)) };
  const turns = c.turns.filter(t => t !== turn).map(t => (t === bundle ? { ...t, members: [...t.members, ...turn.members] } : t));
  return settle({ ...c, turns, current: c.current === turn.id ? bundle.id : c.current });
}

/**
 * The fight as a player who sees only some of its tokens may know it. While a turn they cannot see is up, the marker
 * and the round stay where they last saw them, so neither tells that something unseen acts. Turn ids become a visible
 * member's token id and `key` is left out. No visible turn: no fight.
 */
export function playerCombat(c: Combat, sees: (tokenId: string) => boolean): Combat {
  const shown = c.turns.map(t => ({ ...t, members: t.members.filter(m => sees(m.tokenId)) }));
  const view = (t: CombatTurn): CombatTurn => ({ id: t.members[0].tokenId, initiative: t.initiative, members: t.members });
  const turns = shown.filter(t => t.members.length).map(view);
  if (!turns.length) return emptyCombat();
  let round = c.round, i = shown.findIndex(t => t.id === c.current);
  while (i >= 0 && !shown[i].members.length) {
    i -= 1;
    if (i < 0 && round > 1) { round -= 1; i = shown.length - 1; }
  }
  return { active: c.active, round, current: i < 0 ? turns[0].id : view(shown[i]).id, turns };
}
