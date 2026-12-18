// The campaign ruleset as the client sees it. Two kinds of reference data, never mixed (R2):
// - useDeriveRefs: FULL refs stamped with the ruleset, for every derivation (sheet values never depend on the view);
// - useRulesetRefs: the filtered view, for offer lists and browsers only.
import { useMemo } from 'react';
import { useStore } from './store';
import { characterRefIds, rulesetRefs, withRuleset } from '../../../shared/ruleset';
import type { CharacterData, RefData, Ruleset } from '../../../shared/types';

export const RULESET_LABEL: Record<Ruleset, string> = { '2014': '2014 rules', '2024': '2024 rules' };

/** The joined campaign's ruleset (undefined until the campaign is known). */
export const useRuleset = (): Ruleset | undefined => useStore(s => s.campaign?.ruleset);

/** Full reference data stamped with the campaign ruleset: what every deriveCharacter / finalScores call gets. */
export function useDeriveRefs(): RefData | null {
  const refs = useStore(s => s.refs);
  const ruleset = useRuleset();
  return useMemo(() => (refs ? withRuleset(refs, ruleset) : null), [refs, ruleset]);
}

/** The ruleset's offer view, keeping every entry `keepFrom` already uses (its picks stay listed). */
export function useRulesetRefs(keepFrom?: CharacterData | null): RefData | null {
  const refs = useStore(s => s.refs);
  const ruleset = useRuleset();
  // Keyed by the ids, not the character object, so sheet edits that change no reference do not rebuild the view.
  const keyIds = keepFrom ? [...characterRefIds(keepFrom)].sort().join('\n') : '';
  return useMemo(
    () => (refs ? rulesetRefs(refs, ruleset, keyIds ? new Set(keyIds.split('\n')) : undefined) : null),
    [refs, ruleset, keyIds],
  );
}

/**
 * Whether an entry a character uses lies outside the campaign ruleset: it is in the full refs but not in the ruleset's
 * plain view (no keep set), e.g. a 2024 book entry under 2014 rules, or an SRD entry beside its `-2024` twin under 2024.
 * Homebrew is never outside. Always false while the ruleset is unknown.
 */
export function useOutsideRuleset(): { ruleset: Ruleset | undefined; outside: (id: string | undefined) => boolean } {
  const refs = useStore(s => s.refs);
  const ruleset = useRuleset();
  const sets = useMemo(() => {
    if (!refs || !ruleset) return null;
    const ids = (r: RefData) => new Set([
      ...r.classes.flatMap(c => [c.id, ...(c.subclasses ?? []).map(s => s.id)]),
      ...r.races.map(x => x.id), ...r.backgrounds.map(x => x.id), ...r.spells.map(x => x.id), ...r.feats.map(x => x.id),
    ]);
    return { all: ids(refs), shown: ids(rulesetRefs(refs, ruleset)) };
  }, [refs, ruleset]);
  return { ruleset, outside: (id) => !!id && !!sets && sets.all.has(id) && !sets.shown.has(id) };
}
