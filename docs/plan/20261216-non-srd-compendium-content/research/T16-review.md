# T16 review: full diff, gates, ruleset separation, paraphrase sample

Verdict: **warning**. Nothing blocks. Two acceptance criteria are only partly met: one by a change the user made outside the plan (inferred), the other needs a fix or a user decision.

## Gates (rerun 2026-12-17, working tree)

| Gate | Result |
|---|---|
| npm run typecheck | pass |
| npm run build | pass |
| npm run content-check | 3808 checks, 0 failures |
| npx tsx tools/levelup-check.ts | 3257 checks, 0 failed |
| npm run coverage | exit 0, every category resolved (subclasses 122/122) |
| npx tsx tools/ruleset-server-check.ts | 23 checks, 0 failures (temp dir, data/vtt.db untouched) |

## Independent audits (scratch: /tmp/claude-1000/s/400688216452/scratchpad/t16/)

- R1 (`r1.ts`: parseIndex copied from tools/compendium-coverage.ts without its main() call, editions from shared/sources.ts):
  - 113 non-artificer subclass entries cite a 2014-edition book.
  - All 12 entries with no copy are exactly the 12 SRD twins.
  - 0 copies lack a 2014 citation.
  - 0 copies have a book that differs from the first 2014 book in their citation. Dual-cited copies carry phb14.
  - **R1 met.**
- Ruleset views (`audit.mts`, real seed):
  - The 2014 view has 0 entries from the 2024 edition.
  - The 2024 view has 2 SRD entries next to their `-2024` twins, both option groups: `metamagic` and `eldritch-invocations` (finding 6).
- R2 (derivation does not change with the ruleset): 7 characters auto-leveled to 12 (SRD and 2024 classes; battle-master-2014, order-domain-2014, oath-of-the-crown-2014) derive byte-identical under no ruleset, 2014 and 2024.
- R4: half-orc + soldier-2024 derives the same under 2014 and with no ruleset. Under 2024 only the race ASI is dropped (STR 19→17, CON 15→14).
- R3: `levelUpRefs(refs,'2014',c,'fighter-2024')` offers fighter-2024 and all 72 PHB24 feats, and the view is stamped `2014`.
- Server (`server/index.ts`): every derive path goes through `refsOf`, which serves FULL refs plus the stamp from `withRuleset` (L63, L301, L887, L893 syncCharacterTokens). No server code calls `rulesetRefs`. `/api/ref` sends unstamped refs. POST defaults to 2024 and rejects an invalid ruleset with 400. `campaign:update` is gmOnly, validates its input, calls forgetCampaignRefs and emits to the room. `migrate()` is idempotent (PRAGMA guard; the server check covers a second start).
- Client: deriveCharacter and finalScores use `useDeriveRefs` in Builder, Sheet, Characters and Initiative, and LevelUp uses its full-refs prop. `useRulesetRefs` and `levelUpRefs` only feed offer lists and planLevel/commit.

## Scope items

- T20 additions:
  - Characters.tsx and Initiative.tsx use `useDeriveRefs`. This is correct, because R2 needs these values to match the sheet and the server.
  - Table.tsx combines `api.monsters(null)` (unfiltered seed monsters) with the campaign's list. The result is used only to look up stat blocks for tokens, so it is correct.
  - The ruleset control sits in the Shell panel header. Players see a read-only chip.
  - All of this is accepted.
- T19 rewrote three content-check assertions so they no longer depend on fixed counts. The original intent is preserved:
  - L148 still catches mutation of the base refs, now by checking source rather than a count of 1. It is slightly weaker: an append without the homebrew tag would no longer be caught.
  - L149 checks the exact ordered list, base plus `hb-brute`.
  - L447 compares against the SRD (book-less) wizard subclasses, because the fixture tree replaces expanded/.
- T21 open items:
  - Item (a), warlock expanded spells kept as description only: accepted as an engine gap (finding 5).
  - Item (b), spells missing from the seed named in text only: accepted. The SRD seed is a known subset.
  - Item (c), spells that exist only as PHB'24 entries used in `alwaysPrepared`: 13 distinct ids. Derivation uses full refs, so these spells appear on 2014 sheets, but with an "Outside 2014 rules" badge and the 2024 text (finding 4).

## Findings (severity-ranked)

1. **MEDIUM shared/ruleset.ts:47 (pick → classes) + L46 keepSub**
   - Problem: in a 2024 campaign, homebrew subclasses whose `classId` is an SRD class with a `-2024` twin are never offered to a new character. The 2024 view drops the SRD class (e.g. `fighter`), and the homebrew subclass is attached to that class, not to `fighter-2024`.
   - Why it matters: every homebrew subclass created before this change targets an SRD class. The T16 criterion "homebrew appears under both rulesets" therefore holds for the homebrew list and for existing characters (kept through the keep set, and through levelUpRefs for SRD classes), but not for new characters in 2024 campaigns. content-check only tests the 2014 view (tools/content-check.ts:1361).
   - Fix options:
     - (a) In the 2024 view, also list homebrew subclasses of a dropped SRD class on its `-2024` twin.
     - (b) Document this, and have the Homebrew editor suggest the `-2024` class.
   - Owner: T19, or a user decision.
2. **MEDIUM data/seed/monsters.json (214 lines changed)**
   - Problem: the T16 criterion "no diff to top-level data/seed/*.json" is not met literally.
   - What changed: only `portrait` values, which now point to `/tokens/toomanytokens/*.webp`.
   - Attribution: the file's mtime is 2026-12-16 19:21. That is after wave 8 (around 11:30) and before rev3. No plan task writes portraits; T13 forbade touching this file. The paths match the untracked folder `client/public/tokens/toomanytokens/` that the user added.
   - Inference: this is a user change outside the plan, like the beasts deletions. It needs the user to confirm it; no task needs rework.
3. **LOW data/seed/expanded/subclasses/monk.json, druid.json**
   - Problem: 14 features in the mechanical `-2014` monk copies use the 2024 term "Focus Point(s)" (e.g. `way-of-the-sun-soul-2014-radiant-sun-bolt-3`, `way-of-the-astral-self-2014-arms-of-the-astral-self-3`). Other `-2014` monk copies and the SRD monk say Ki.
   - Also: `circle-of-wildfire-2014-summon-wildfire-spirit-2` says "Magic action".
   - Impact: wording only; no engine resource is involved.
   - Owner: T21 (a terminology pass in the generator).
4. **LOW client/src/pages/Sheet.tsx:209/304**
   - Problem: always-prepared spells that a 2014 subclass grants by a PHB'24-only id appear on a 2014 sheet with an "Outside 2014 rules" badge, even though an in-ruleset feature grants them.
   - The ids: command, wall-of-fire, faerie-fire, speak-with-animals, spike-growth, mass-healing-word, slow, call-lightning, moonbeam, armor-of-agathys, wall-of-force, dissonant-whispers, telekinesis.
   - Derivation is correct (R2).
   - Fix: suppress the badge for ids in `d.spellcasting.alwaysPrepared`, or accept as is.
   - Owner: T20.
5. **LOW warlock.json (2014 copies)**
   - Problem: the expanded spells of 2014 patrons are description only. The SpellPicker (`classSpells` with `onClassList`) cannot offer them, so a 2014 Fathomless, Archfey or similar warlock cannot learn its expanded spells from the picker. There is no engine field that adds a set of spell ids to a class list (`spellLists` adds whole class lists).
   - This was a documented decision. A future engine field could close it.
   - Owner: T21, or the backlog.
6. **LOW shared/ruleset.ts:49**
   - Problem: option groups are not passed through twin resolution, so the 2024 view keeps SRD `metamagic` and `eldritch-invocations` next to `metamagic-2024` and `eldritch-invocations-2024`.
   - Impact: no 2024 class uses them, and levelUpRefs gives SRD classes the 2014 view, so the only effect is on reference browsers. It does break the ruleset-audit criterion literally.
   - Fix: apply `dropTwins(…, true)` to options in the 2024 view, unless they are kept.
   - Owner: T19.
7. **LOW server/index.ts:910-917 + client/src/components/RulesetControl.tsx:45-49**
   - Problem 1: a ruleset switch does not resync character tokens. When an R4 switch changes CON and therefore max HP, the token stays stale until the next `character:save`.
   - Problem 2: the dialog explains R4 only for 2014 → 2024. Switching back to 2014 re-adds the race ASI for characters whose background ASI is stored in `racialChoices`. That falls within the documented R4 scope, but users are not told.
   - Owner: T19 (optional resync on campaign:update) and T20 (dialog text).

## Over-engineering pass

Nothing material.
- Table.tsx makes two monster requests; one request with an "unfiltered" flag would work, but the gain is small.
- `useOutsideRuleset` rebuilds its id sets only when refs or the ruleset change, which is fine.

## Paraphrase sample

Sample (random seed): 10 monsters, 10 spells, 11 subclasses (4 of them `-2014`: samurai, light-domain, way-of-the-sun-soul, fathomless-patron). Book text is not available here, so I checked the sample for style and against the index.

- Monsters (elder-tempest, niv-mizzet, aspect-of-bahamut, demilich, demogorgon, beholder-zombie, death-tyrant, flumph, beholder, blob-of-annihilation): trait and action text is short, written in the app's own words, and taken from the index. Statted numbers are in the house format ("Melee attack: +5 to hit … Hit: 4d6 piercing"). Beholder bite +5/4d6 is correct. Verbatim book prose: none found.
- Spells (crown-of-stars, mage-armor-2024, guiding-bolt-2024, wall-of-force, faerie-fire, chill-touch-2024, aid-2024, hold-person-2024, blade-of-disaster, moonbeam): one or two sentence summaries, none verbatim.
- Subclasses: summaries with real levels and uses, none verbatim. Samurai Fighting Spirit, Light Warding Flare and Oathbreaker channel options match 2014 mechanics.
- Only issue found: the terminology drift in finding 3.

Paraphrase findings: severity LOW only (finding 3).

## Risk check (plan.yaml replan.new_risks)

- Migration idempotence: verified.
- Keep set: verified for kept ids in both views.
- R4 intended change: confirmed to be the only change on a switch in the 2014 → 2024 direction. The reverse direction is finding 7.
- GM role is self-declared at join: unchanged and documented, so accepted.
