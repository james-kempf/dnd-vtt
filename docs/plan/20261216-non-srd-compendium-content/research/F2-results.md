# F2 results: fixes for review findings in the ruleset UI and 2014 subclass wording

Status: completed. All gates pass.

## Changes
- `client/src/pages/Sheet.tsx` (L206-207, L304): a spell in derived `spellcasting.alwaysPrepared` no longer gets the "Outside <ruleset> rules" badge, because a feature the character has grants it. Spells the player picked still get the badge as before.
- `client/src/components/RulesetControl.tsx` (L46-49): the dialog now explains both directions. Switching to 2024 drops a race's fixed ability increases for characters whose background gives ability increases. Switching back to 2014 gives those increases back. It still says that existing picks are kept and are marked on sheets.
- Subclass wording: I added a `wording_2014` pass to the `mechanical()` copy in the generator `/tmp/claude-1000/s/400688216452/scratchpad/t21/gen.py`. It replaces "Focus Point(s)" with "ki point(s)", "a Magic action" with "an action" and "Magic action" with "action". I then regenerated the files.
  - Before the edit I checked the generator: on a temp copy it reproduced the current files byte for byte.
  - After regenerating, exactly 15 descriptions changed: 14 `-2014` monk features in `monk.json` and `circle-of-wildfire-2014-summon-wildfire-spirit-2` in `druid.json`. No ids or other fields changed.
  - Grep of all `-2014` subclass features for other 2024-only terms (Magic/Study/Utilize/Influence/Search action, Focus Point, Weapon Mastery, Heroic Inspiration, Bloodied, Epic Boon, Origin feat): none left. "Rage damage", "Bardic Inspiration die" and "Wild Shape use" are also valid 2014 wording, so I left them.

## Gates
- typecheck: 0
- build: 0
- content-check: 3808/0
- levelup-check: 3257/0
- ruleset-server-check: 23/0
- coverage: complete

## Not done (outside F2 scope)
- The token resync after a ruleset switch (T16 finding 7, problem 1) is server work and belongs to F1.
