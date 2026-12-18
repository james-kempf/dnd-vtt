# T21 results - 2014-rules subclass copies

status: completed

## Output
- data/seed/expanded/subclasses/{barbarian,bard,cleric,druid,fighter,monk,paladin,ranger,rogue,sorcerer,warlock,wizard}.json: 101 subclasses `<id>-2014`, `classId` = SRD class, feature ids `<id>-2014-<slug>-<level>`.
- Per class: barbarian 7, bard 7, cleric 13, druid 7, fighter 8, monk 9, paladin 8, ranger 7, rogue 8, sorcerer 7, warlock 8, wizard 12 (= T18 (d)).
- tools/content-check-subclasses-2014.ts exports `checkSubclasses2014(refs, assert)`; T19's registration (tools/content-check.ts L1468) already loads it.
- No edits to `*-2024.json`, top-level data/seed/*.json, tools/content-check.ts.

## Source list
- Parsed with `parseIndex` (copy of tools/compendium-coverage.ts without its trailing `main()` call): 113 subclass entries cite a 2014-edition book (artificer skipped). 10 are SRD twins by name; `draconic-sorcery-2024` and `fiend-patron-2024` are excluded as twins of Draconic Bloodline / The Fiend. 101 remain, 31 of them dual-cited.
- Book: the first 2014-edition book in the citation. The 19 PHB'14 dual-cited copies get `phb14`; TCoE/PHB'24 copies get `tcoe`, XGtE/PHB'24 get `xgte`, and Oath of Glory (MOT/TCOE/PHB24) gets `mot`.

## Remap breakdown
- mechanical (56): copied, with level 3 replaced by the 2014 subclass level (cleric/sorcerer/warlock 1, druid/wizard 2, others 3). `alwaysPrepared` `x-2024` ids are mapped to the SRD id `x` where one exists.
- partial (4): circle-of-spores, circle-of-wildfire and lunar-sorcery get their 2014 circle/lunar spell tables (2/3/5/7/9 and 1/3/5/7/9). shadow-magic is the 57th mechanical entry, adjusted so Eyes of the Dark gives darkvision at 1 and the darkness spell only from 3.
- PHB'24 rewrites (31): hand-authored 2014 feature sets with factual levels and uses and short paraphrased descriptions. Examples: Battle Master (Student of War = artisan's tool, Know Your Enemy = observe for 1 minute, Relentless at 15), Assassin (Bonus Proficiencies, Impostor 13), Abjuration (Savant 2, Improved Abjuration 10), Light/Trickery/War with L8 Divine Strike or Potent Spellcasting, Moon (Combat Wild Shape, Primal Strike, Elemental Wild Shape, Thousand Forms), and Wild Magic (Spell Bombardment).
- cleric domains (10, non-PHB'24): the domain's own features are re-leveled (L3 to L1, Channel Divinity L3 to L2), the 2014 domain spell tables are at 1/3/5/7/9, and an L8 Divine Strike (with damage type) or Potent Spellcasting is added.

## Decisions (flag if wrong)
- Warlock 2014 expanded spell lists (Archfey, Celestial, GOO rewrites) are description-only, with no `alwaysPrepared`, because 2014 expanded spells only widen the list. Mechanical patrons keep their data as-is (it already had no `alwaysPrepared` for expanded spells). Celestial bonus cantrips light and sacred flame are `alwaysPrepared`.
- Spells not in the seed (e.g. blink, daylight, shield of faith, magic weapon) are named in the description only. Spells that exist only as PHB'24 entries (command, moonbeam, faerie fire, wall of fire, slow, etc.) are referenced because derivation uses full refs (R2). A 2014 view under R8 hides them from spell pickers, but they still show as always prepared on the sheet.
- Eldritch Knight and Arcane Trickster spellcasting stays description-only (the engine has no one-third caster), the same as the 2024 data.
- Battle Master maneuvers stay description-only (there is no maneuver option group), the same as the 2024 data.

## Checks (checkSubclasses2014)
- Subclass and subclass-feature ids are unique across all classes.
- There are exactly 101 copies, with per-class counts.
- battle-master/assassin/school-of-abjuration-2014 exist and carry their 2014 marker features (Know Your Enemy, Impostor, Improved Abjuration).
- The 19 PHB'14 dual-cited copies have book phb14.
- No copy exists of the 12 SRD twins.
- Each copy: is on an SRD class; copies `<base>` on `<class>-2024`; has no SRD-name duplicate; has a book of edition 2014; first feature level = class `subclassLevel`; feature ids are prefixed and levels are 1-20; `alwaysPrepared` spells exist.
- One copy per SRD class auto-levels 1 to 20 with zero `missingChoices`, and the subclass is picked at the 2014 level (cleric/sorcerer/warlock 1, druid/wizard 2).
- Negative injections (scratch /tmp/claude-1000/s/400688216452/scratchpad/t21/neg.ts) were all caught: a cleric copy starting at 3, a phb24 book, a removed 2014 marker feature, a missing copy and a duplicate feature id. A choice with an unfillable count did not fail auto-level, which is engine behavior and outside T21.

## Verification
- Scratch runner /tmp/claude-1000/s/400688216452/scratchpad/t21/run.ts --all: 885 pass, 0 fail (all 101 copies auto-level 1-20).
- npm run typecheck: OK. npm run build: OK.
- npm run content-check: 3808 checks, 0 failures (includes checkSubclasses2014 via T19's registration).
- npx tsx tools/levelup-check.ts: 3257 checks, 0 failed.
- npm run coverage: complete, exit 0 (subclasses 122/122).

## Generators (scratchpad)
- /tmp/claude-1000/s/400688216452/scratchpad/t21/list.ts: parses the index to list.json, which is filtered to list101.json.
- /tmp/claude-1000/s/400688216452/scratchpad/t21/gen.py with /tmp/claude-1000/s/400688216452/scratchpad/t21/rewrites.py writes the 12 files; run `python3 /tmp/claude-1000/s/400688216452/scratchpad/t21/gen.py` from the repo root.
