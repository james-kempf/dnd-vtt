# T17 results: browser verification (per-campaign 2014/2024 ruleset)

Date: 2026-12-17. Tester: gem-browser-tester. Result: **all 8 ACs pass. There are 2 defects (one medium, one low) and 3 observations.**

## Setup

- I ran a separate server, `tsx server/index.ts`, on port 3957. Its working directory was `/tmp/claude-1000/s/400688216452/scratchpad/t17/`. That directory has an SQLite `.backup` copy of `data/vtt.db`, and symlinks to `data/seed` and `client/dist`. `client/dist` was built at 18:33 and no source file is newer.
- The user's dev server (ports 3001 and 5173) and `data/vtt.db` were not touched. I stopped my server when I was done.
- Browser: headless Chromium 141 driven by playwright-core 1.56.1, at 1440x950. The GM and the player each had their own browser context, so each had its own localStorage identity.
- Test scripts: `research/T17/scripts/`. Screenshots: `research/T17/`.
- Fixtures: I created most data through the UI. Two characters were copied into the 2014 campaign with `POST /api/campaigns/2/characters`, because the 2014 Builder can't create them:
  - id 6 "Brakka 24 (in 2014)", a level 3 fighter-2024 copied from the 2024 campaign
  - id 7 "Ursa R4 (in 2014)", a half-orc with acolyte-2024

Campaigns: 1 `test` (it existed before testing), 2 `T17 Twenty-Fourteen` (2014), 3 `T17 Twenty-TwentyFour` (2024).

Console and network: across all runs there were **0 console errors, 0 page errors and 0 HTTP or request failures**. The only console messages were Konva warnings ("stage has 6 layers") on the Table page. I did not run an a11y audit because none was requested.

## Acceptance criteria

| # | AC | Verdict | Evidence |
|---|----|---------|----------|
| 1 | Lobby: a 2014 and a 2024 campaign; the list shows each ruleset; the pre-existing campaign shows 2014 | PASS | 01. The create form's select offers "2024 rules" (default) and "2014 rules". After a reload the list shows the chips "2024 rules", "2014 rules" and, for `test`, "2014 rules". The API agrees. |
| 2 | 2024: Spells Artificer + level + book filters combine; Builder 2024 species + PHB24 background (ASI applied) + fighter-2024 with 3 mastery picks; level to 3 with an expanded subclass; no console errors | PASS, with defect D1 | 02-11. Artificer + Level 2 gives 2 spells: Vortex Warp (SCC) and Web (PHB '24). Adding each Source narrows the list correctly: SRD 0, PHB '24 Web, SCC Vortex Warp. Built Goliath (PHB '24) + Soldier (2024) + Fighter (2024): the background gives +2 STR / +1 DEX (15→17, 14→15). Features step: "Weapon Mastery · choose 3", picked Club, Dagger and Greataxe. Levelled 1→2→3; the subclass list has 9 entries (Arcane Archer XGtE, Echo Knight EGtW, Rune Knight TCoE, Cavalier, Samurai and others); chose Arcane Archer (XGtE). No console errors. The Artificer list itself is incomplete: see D1. |
| 3 | 2014: Builder offers SRD fighter (no fighter-2024, no mastery step), Battle Master -2014 at level 3, a -2014 XGtE/TCoE subclass; Spells shows Fireball once (SRD), no PHB24-only spells; Bestiary has no MM '25 | PASS | 12-16, 02-spells-14, 18. Classes: 13, all SRD names plus Artificer (TCoE), none marked "(2024)". The Features step has Fighting Style + Second Wind and no mastery. Level-3 Martial Archetype list: Champion, Arcane Archer XGtE, Battle Master PHB '14, Cavalier XGtE, Echo Knight EGtW, Eldritch Knight PHB '14, Psi Warrior TCoE, Rune Knight TCoE, Samurai XGtE. The stored subclass is `battle-master-2014`. Spells: 118 entries, Fireball once with no badge (SRD), and no PHB '24 in the Source options. Bestiary: 413 monsters, 0 MM '25, and no MM '25 in Source. |
| 3b | 2014 Builder: flexible +2/+1 or +1/+1/+1 pick for a 2014-era race with empty asi | PASS | 12, 13. The Bugbear (MPMM) card reads "increase one ability by 2 and another by 1, or three abilities by 1". The default +2 STR / +1 DEX is applied, and changing +2 to CON moves the bonus. In "+1 to three" mode the counter shows 3/3 and Next stays enabled. |
| 4 | 2024: SRD half-orc + PHB24 background gives only the background ASI (R4) | PASS | 20, 21. Half-Orc + Cleric (2024) + Acolyte (2024): STR 15 and CON 13 (no racial +2/+1), INT 12+2, WIS 10+1. The page notes "Under 2024 rules your background's increases replace the Half-Orc's fixed increases." |
| 5 | fighter-2024 in a 2014 campaign levels 3→5 with no blocked required choice (R3) | PASS | 22-24. In campaign 2, char 6 has the badges "Outside 2014 rules" (Goliath, Fighter (2024), Arcane Archer, Soldier (2024), Unarmed Fighting). Level 4 offers ASI (STR +2) plus a 4th weapon mastery (Greatsword), and Confirm is enabled. Level 5 adds Extra Attack and Tactical Shift, and proficiency goes +2→+3. Result: Fighter (2024) 5, HP 39. |
| 6 | Bestiary shows an expanded monster with a book badge (2024); Homebrew browser lists magic items read-only | PASS | 17, 19, 19b. 2024 Bestiary: 415 monsters, with Arch-Hag and Blob of Annihilation badged "MM '25", and Beholder "MM '14" (its stat block shows "Source: Monster Manual (2014)"). Homebrew > Magic items > Reference: 61 items in 2024 (DMG '14, DMG '24, XGtE, ...) and 40 in 2014 (no DMG '24). The editor says "Reference content is read-only", has every field disabled (isEditable false), shows no Save button, and offers "Duplicate as homebrew". |
| 7 | GM switches 2014→2024: the player tab updates without reload, the player has no control, existing characters open with out-of-ruleset badges and unchanged numbers (except R4) | PASS, with defect D2 | 25-30. The player tab shows a read-only chip, "2014 rules", and has 0 ruleset buttons. The GM dialog explains the switch, and its button is disabled until a different ruleset is chosen ("Switch to 2024 rules"). After the GM confirmed, the player chip showed "2024 rules" and the open Spells class list changed live to "Bard (2024)…". A `window` marker survived, so the page did not reload. `GET /api/derive` before and after the switch: char 4 (Bugbear Battle Master) and char 6 (fighter-2024 L5) are byte-identical. Char 7 (R4) changes only as R4 predicts: STR 17→15, CON 14→13, max HP 10→9, attack +5→+4, carry 255→225. In 2024, char 4 shows the badge "Outside 2024 rules" (Fighter, Battle Master, Soldier), and the 2014-only badges on chars 6 and 7 are gone. |

## Defects

### D1 (medium): the 2024-campaign Artificer spell list is missing 11 Artificer spells
- Repro: open the 2024 campaign, go to Spells, set Class = Artificer. You get 23 spells. The 2014 campaign (`test`) shows 33.
- Missing in 2024: Guidance, Poison Spray, Prestidigitation, Ray of Frost, Cure Wounds, Detect Magic, Aid, Invisibility, Lesser Restoration, Dispel Magic, Greater Restoration. Each of these has a `-2024` twin whose `classes` doesn't include `artificer`. dropTwins hides the SRD original under 2024, so the spell is lost. Twins that do list artificer (Web, Fly, Haste, Revivify, Shocking Grasp) appear correctly.
- Evidence: 03b-spells24-artificer-all.png and 03-spells-24-artificer-l2-book.png. Data: `data/seed/expanded/spells.json` (twin `classes`) and `data/seed/expanded/spell-lists.json` (artificer list of 29).
- Likely fix: content only. Add `artificer` to the `classes` of those `-2024` twins, or have `classSpells` keep spell-lists.json members after twin resolution.

### D2 (low): after the R4 switch, current HP is above max HP
- Repro: in a 2014 campaign, a half-orc + acolyte-2024 character has HP 10/10. The GM switches to 2024, and the sheet then shows current 10 / max 9 (29-player-sheet-after-switch.png).
- Stored `hpCurrent` stays 10 until a later `character:save` clamps it. This happens only in the intended R4 case.

## Observations (outside the ACs, not failures)
- The weapon mastery pool lists only 17 weapons (the SRD equipment subset: no Battleaxe, Flail, Glaive, Halberd, Maul and others).
- Battle Master (-2014) at level 3 asks for no maneuver picks. Maneuvers are text-only, a gap already known from T10.
- The Builder lets a class skill pick duplicate a background skill. Example: Acolyte (2024) grants Insight, and Insight could still be chosen as a class skill, so the pick is wasted.
- As R8 expects, 2014 non-SRD spell and feat lists are sparse.
