# T19 results - ruleset core

Status: completed. All gates pass (2026-12-17).

## Gates

| Gate | Result |
|---|---|
| npm run typecheck | pass |
| npm run build | pass |
| npm run content-check | 3808 checks, 0 failures (includes T21 checkSubclasses2014 via the R5 registration; it ran because tools/content-check-subclasses-2014.ts now exists) |
| npx tsx tools/levelup-check.ts | 3257 checks, 0 failed (+12 R3 checks) |
| npm run coverage | exit 0 (same as before) |
| npx tsx tools/ruleset-server-check.ts (new) | 23 checks, 0 failures |

## Files

- new `shared/ruleset.ts`: Ruleset, RULESETS, isRuleset, entryEdition, inRuleset, withRuleset, rulesetRefs(refs, ruleset?, keep?), characterRefIds, monsterInRuleset, monstersForRuleset, levelUpRefs (view by class edition when outside the campaign view; stamped with the CAMPAIGN ruleset), prefer2024, raceAsiIgnored (R4), backgroundAsiOffered, flexibleRaceAsi (T18 a3).
- `shared/types.ts`: Ruleset; RefData.ruleset?; CampaignSummary.ruleset; ClientToServer 'campaign:update' ({ruleset}, ack?); ServerToClient 'campaign:updated' ({campaign}).
- `shared/character.ts`: classSpells 4th param `ruleset?` (twin by prefer2024); finalScores R4 switch; FlexibleIncrease + flexibleIncrease(pick) check.
- `shared/levelup.ts`: asiFeats, planLevel class list / anyClass grants / featChoice picks use prefer2024(refs.ruleset, cls).
- `server/db.ts`: exported idempotent migrate(db) (PRAGMA table_info guard, ALTER ... ruleset TEXT NOT NULL DEFAULT '2014').
- `server/index.ts`: refsOf = withRuleset(full campaign refs, campaign ruleset), used by every derive path unchanged; GET /api/ref sends campaignRefs (no ruleset key); GET /api/monsters filtered by monstersForRuleset; campaignSummary returns ruleset; POST /api/campaigns ruleset (missing -> '2024', invalid -> 400, INSERT writes it explicitly); socket 'campaign:update' gmOnly + validate + UPDATE + forgetCampaignRefs + emit 'campaign:updated' to the room.
- `tools/content-check.ts`: T19 block + R5 registration (env SUBCLASSES_2014_CHECK overrides the path, only for testing the registration). Also 3 pre-existing assertions made independent of T21's seed subclasses on SRD classes (see Notes).
- `tools/levelup-check.ts`: R3 block.
- new `tools/ruleset-server-check.ts`: starts the real server in a temp dir on a pre-change DB.

## Acceptance criteria -> evidence

- Migration: ruleset-server-check "existing campaigns get ruleset 2014"; "second start is a no-op".
- R2: ruleset-server-check: no server rulesetRefs call; GET /api/derive under 2014 == in-process no-ruleset derive; after GM switch to 2024 and after character:save == 2024 derive; srd fighter and fighter-2024 byte-identical across the switch. content-check T19/R2 (in-process, 3 fixtures).
- R4: content-check T19/R4 (half-orc + acolyte-2024: 2024 = base + background only; 2014 and undefined keep race asi; derived sheet); server check R4 line (str 12 -> 10, con 11 -> 10 after switch).
- R6: ruleset-server-check R6 lines (default 2024, explicit 2014, invalid 400, rows verified in SQLite).
- rulesetRefs view: content-check T19 (2014 has no 2024-edition / -2024 / phb24/dmg24/mm25 entries and no -2024 class; 2024 has fighter-2024 not fighter, fireball-2024 not fireball, every non-twin SRD weapon/armor/condition, artificer; homebrew in both; keep ids survive both; undefined returns refs; view stamped).
- autoLevel/R7: fighter (2014 view) and fighter-2024 (2024 view) reach 20 with zero missing; 2014 ASI picker at 4/19 offers no PHB24/origin/epic-boon feats; 2014 fighter level-ups have no masteryPick or featPicks; 2014 origin feats are only scc/sotdq/bgg/sato; background ASI only under 2024.
- T18 'needs ruleset switch' items: a1 R4 (finalScores), a3 flexible race ASI (flexibleRaceAsi: 43 races under 2014; flexibleIncrease validation), a10/(b) twin preference (classSpells, asiFeats with stamped ruleset).
- R3: levelup-check "R3: fighter-2024 in a 2014 campaign" and "fighter in a 2024 campaign" levels 4-5 with no missing choices; level-up scores equal sheet scores.
- R5: content-check runs checkSubclasses2014 when the file exists (verified with a stub that fails deliberately -> failure counted; now runs T21's real file) and passes without it (earlier run before T21's file: 2922 checks, 0 failures).
- Socket: player campaign:update refused and row unchanged; invalid value refused; GM update changes row and both GM and player sockets receive campaign:updated with 2024.
- Monsters: 2014 campaign returns no MM25; 2024 returns MM25 and no SRD monster beside its -2024 twin (no monster twins exist in data today; unit case with a synthetic twin in content-check).

## Notes for T20 / orchestrator

- Client must stamp refs itself: `withRuleset(refs, store.campaign.ruleset)` for derivation, `rulesetRefs(refs, ruleset, characterRefIds(c))` for offers, `levelUpRefs(refs, ruleset, c, classId)` for Level Up; handle 'campaign:updated' (update store.campaign). Builder: mirror R4 via raceAsiIgnored in the preview (Builder L193); offer background ASI only when backgroundAsiOffered; offer the free racial increase when flexibleRaceAsi, applying flexibleIncrease into racialChoices. Lobby create form must send ruleset (server default 2024).
- levelUpRefs: "outside" = 2024 class in a 2014 campaign, or a 2014 class with a `-2024` twin in a 2024 campaign (SRD fighter gets the 2014 view, so no PHB24 feats).
- flexibleRaceAsi also covers T18 a3's 2024 case (2014-era race + background without abilityOptions under 2024), per T18 (a3).
- Out-of-scope edits (flag): T21's subclass files on SRD classes broke 3 pre-existing content-check assertions that assumed SRD fighter/wizard have only SRD subclasses ("merging leaves the SRD refs unchanged", "homebrew subclass joins its SRD class", "base entries unchanged by the overlay"). T21 cannot edit content-check.ts, so they were rewritten to the same intent without fixed counts.
- The user's running dev server (tsx watch) reloaded and already migrated data/vtt.db (campaigns.ruleset = '2014' for existing rows), as designed.
