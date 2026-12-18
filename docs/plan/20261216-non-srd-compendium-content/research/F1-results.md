# F1 results: ruleset engine and server fixes

Status: completed. All gates pass: typecheck, build, content-check (3815/0), levelup-check (3257/0), ruleset-server-check (29/0), coverage complete.

## R-a (T16 MEDIUM): homebrew subclasses of SRD classes in 2024
- Fix: `shared/content.ts` mergeHomebrew. A homebrew subclass whose `classId` is an SRD class (no book, not homebrew) is also attached in memory to that class's `-2024` twin, unless the twin already has that id or name. The stored entry keeps `classId: 'fighter'`.
- Why in mergeHomebrew and not only in rulesetRefs: derivation uses full refs (withRuleset). A remap that existed only in the view would let a 2024 character pick the subclass, but `findSubclass(fighter-2024, id)` would then not find it, and its features would be missing. Attaching it in the merged refs fixes the 2024 offer view and derivation together.
- Existing characters are unaffected: SRD-class characters still resolve the subclass on the SRD class. A twin's own subclasses come first, and the duplicate guard skips any name collision.
- content-check (next to the 2014 assertion): the 2024 view offers `hb-ruleset-sub` on fighter-2024; the full refs have it on both classes and the stored classId is unchanged; a fighter-2024 with a homebrew subclass derives that subclass's L3 feature under 2024.

## R-b (T16 LOW): option-group twins
- Fix: in `shared/ruleset.ts` rulesetRefs, the 2024 view applies `dropTwins(…, true)` to option groups. A group stays when it is kept (homebrew, keep ids, or chosen options), or when a class or subclass in the view names it in `choice.group`. Example: a kept SRD sorcerer keeps `metamagic`.
- content-check: the 2024 view has no group that sits beside its `-2024` twin, so `metamagic` and `eldritch-invocations` are gone while their twins are present. The 2014 view keeps `metamagic`, and so does a 2024 view that keeps the SRD sorcerer.

## D1 (T17 MEDIUM): 2024 Artificer spell list
- Fix (loader level): in `server/seedFiles.ts`, after the spell-lists.json overlay, every `-2024` spell twin inherits the class ids of its SRD original, overlay classes included. This affects 12 twins: the 11 Artificer spells from T17, plus `power-word-kill-2024`, which gains `bard`. That matches the 2024 list, and bard-2024 uses spellList `bard`.
- I added `LOADER_VERSION` to seedHash. Without it, existing databases (including the user's dev `data/vtt.db`) would never reseed, because no JSON file changed. The next server start reloads the reference rows; campaigns and characters are untouched.
- content-check:
  - New: every `-2024` twin's class set is a superset of its SRD original's.
  - New: the 2024 Artificer list includes all 11 T17 twins and has at least as many spells as the 2014 list.
  - Updated the T08 Artificer and `-2024` class-list expectations to include inherited twins.

## D2 + T16 LOW (server/index.ts campaign:update)
- Fix: campaign:update now runs in one transaction. It updates the ruleset and clears the refs cache, then re-derives every character in the campaign with the new refs. Any character whose `hpCurrent` is above the new max HP is clamped and saved, and character tokens are resynced (`syncCharacterTokens`). After the ack and `campaign:updated`, the server broadcasts `characters:list` (if anything was clamped) and each changed scene.
- ruleset-server-check: new fixture "R4 with max HP drop": half-orc, CON 13, acolyte-2024. Its HP is 10 under 2014 and its max is 9 under 2024. A pc token on a new scene is placed before the switch. Asserts:
  - the stored HP is clamped to 9;
  - characters:list is broadcast with 9;
  - the token reads 9/9;
  - the other characters keep their HP.
- The R2 byte-identical checks still pass for the non-R4 fixtures.

## Files
- shared/ruleset.ts, shared/content.ts, server/seedFiles.ts, server/index.ts, tools/content-check.ts, tools/ruleset-server-check.ts
