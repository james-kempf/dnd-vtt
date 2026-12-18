# T20 results - ruleset UI

Status: completed (2026-12-17). All gates pass.

## Gates

| Gate | Result |
|---|---|
| npm run typecheck | pass |
| npm run build | pass |
| npm run content-check | 3808 checks, 0 failures |
| npx tsx tools/levelup-check.ts | 3257 checks, 0 failed |
| npm run coverage | exit 0 |
| scratchpad t20-check.mts (UI data contracts, not committed) | 24 checks, 0 failed |

## Files

- new `client/src/lib/ruleset.ts`: `useRuleset`, `useDeriveRefs` (withRuleset, FULL refs), `useRulesetRefs(keepFrom?)` (rulesetRefs view, memo keyed by characterRefIds), `useOutsideRuleset` (id in full refs but not in the plain view), `RULESET_LABEL`.
- new `client/src/components/RulesetControl.tsx`: in the Shell panel header (the campaign route's chrome; Campaign.tsx renders Shell). GM: button "2014 rules"/"2024 rules" -> dialog with labelled Segmented + text explaining existing characters keep picks (and the R4 note) -> `live.setRuleset` (campaign:update, ack) -> toast. Player: read-only Chip.
- new `client/src/components/OutsideRulesetBadge.tsx`: text Chip "<name>: Outside <ruleset> rules".
- `lib/store.ts` setCampaign; `lib/socket.ts` 'campaign:updated' handler (update store.campaign, refetch refs, bus 'campaign:updated') + `live.setRuleset`; `lib/api.ts` createCampaign(name, ruleset).
- `pages/Lobby.tsx`: labelled ruleset Dropdown in the create form (default 2024), ruleset Chip on every campaign row.
- `pages/Builder.tsx`: offers (race/class/background dropdowns, equipment catalogue, spell step) from `useRulesetRefs()` (no keep set: a new character has no picks to preserve); level-1 choices/missingChoices/commitFirstLevel from `levelUpRefs(fullRefs, ruleset, draft, class)`; derive from `useDeriveRefs()`. Defaults normalised into the view (2024: human-2024 / fighter-2024 / soldier-2024; re-run after a GM switch). ASI preview: R4 via `raceAsiIgnored` (race asi and half-elf +1/+1 dropped, note shown), background increase only when `backgroundAsiOffered`, new `FlexibleRacePicker` (+2/+1 dropdowns with swap, or +1x3 toggle chips with count) when `flexibleRaceAsi`, applied through `flexibleIncrease` into racialChoices; Next blocked until the pick is valid.
- `components/LevelUp.tsx`: `refs` prop is the full stamped refs; plan/missingChoices/commitLevel use `levelUpRefs(refs, refs.ruleset, c, c.className)` (R3); deriveCharacter/finalScores/featAllowed/preparedCount/Summary use full refs. Subclass footnote no longer claims "one per class".
- `pages/Sheet.tsx`: derive and lookups on `useDeriveRefs()`; SpellPicker (classSpells with ruleset), AddItem catalogue and conditions list from `useRulesetRefs(draft)`; header row of OutsideRulesetBadge for race/class/subclass/background/feats outside the ruleset; spell rows badge too.
- `pages/Spells.tsx`: list, class filter and Source options from `useRulesetRefs()`; classSpells gets the ruleset.
- `pages/Bestiary.tsx`: server-filtered list reloads on ruleset change; Source options derive from that list.
- `pages/Homebrew.tsx`: reference ("SRD") browser and its Source options from `useRulesetRefs()`; reference monsters refetched on ruleset change; editor keeps full refs; homebrew list unfiltered.
- `pages/Characters.tsx`, `vtt/Initiative.tsx`: derive on `useDeriveRefs()` (R2/R4 consistency with the server).
- `pages/Table.tsx`: token stat-block lookup merges `api.monsters(null)` (all seed, unfiltered) with the campaign list, so tokens placed before a ruleset switch keep their stat blocks (not an offer list). No server change needed.

No shared/ or server/ edits.

## Acceptance -> evidence

- Builder 2014/2024 lists, R1 (battle-master-2014 at fighter 3), no mastery pick in 2014, 2024 defaults, flexible +2/+1 reaching derived scores, R4 switch, one spell per twin per ruleset, keep set + outside detection for fighter-2024 in 2014, R3 3->5 satisfiable: scratchpad t20-check.mts (24 checks) + T19's levelup-check R3 block.
- R2 grep: every client `deriveCharacter|finalScores|restFeatureUses|togglePrepared|removeTopLevel|characterDrop|preparedCount|featAllowed` call receives `refs` from `useDeriveRefs()` (Builder, Sheet, Characters, Initiative) or LevelUpDialog's full-refs prop; `useRulesetRefs`/`levelUpRefs` results feed only offers and planLevel/missingChoices/commitLevel (by design, stamped with the campaign ruleset).
- Live update: GM switch -> server emits campaign:updated to the room -> every tab's store.campaign changes -> all hooks recompute; Bestiary/Homebrew monster lists refetch. Player tab renders only the read-only Chip.
- Accessibility: Dropdown/Segmented have aria labels; control button has aria-label + aria-haspopup; badges carry text; flexible picker chips aria-pressed with count text.

## Not verified here (T17)

- Browser run with GM + player tabs (no client test harness in the repo; build + typecheck only).
