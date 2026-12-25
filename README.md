# Grimoire — a local D&D 5e virtual tabletop

A browser-based tabletop for D&D 5e (SRD). It runs entirely on your machine: no cloud services, no accounts,
no external requests. Campaigns, characters, homebrew content, custom monsters and map state live in one SQLite file
(`data/vtt.db`). Anyone on your network can join from a browser.

- **Character creator**: six steps (concept, abilities, proficiencies, equipment, spells, review) with a live
  derived preview. Standard array, point buy, or manual scores.
- **Interactive sheet**: derived AC, initiative, saves, skills, attacks, HP, hit dice, short and long rests,
  spell slots, prepared spells, inventory, encumbrance, currency, death saves. Every roll goes to the log.
- **Battlemap**: uploaded maps with calibration, square or flat-top hex grids, five layers (map, grid, drawings,
  tokens, fog), pan and zoom, snap-to-grid token drag, 5-10-5 diagonal measurement (hex: hex steps),
  cone, circle, cube and line templates, freehand drawing, pings. Right-click while dragging a token to drop
  waypoints: each leg and the total are measured, and on release the token walks the route for everyone, revealing
  dynamic fog at every waypoint. Escape during a drag puts the token back.
  Shift-click selects several tokens; dragging one of them moves them all, in formation.
- **Fog of war**: brush, rectangle, circle and polygon, reveal or hide. Players only receive what the GM revealed.
- **Dynamic fog (line of sight)**: turn it on per scene in scene settings. The GM draws walls and doors on the map
  (click a door with the select tool to open or close it; a door placed on a wall replaces that part of it,
  and erasing a door between two walls puts a wall in its place);
  each player sees what their character's tokens can see past
  them, and receives only the tokens in that sight (other PCs always). Lighting is bright, dim or dark: in bright and
  dim light sight is unlimited, in darkness a token sees as far as its race's darkvision, plus whatever any token's
  carried light (set in the token menu: candle, torch, lamp, lantern) lights within its line of sight; a hidden or
  secret-layer token's light lights nothing. Explored areas are stored
  per scene, shared by all players and stay dimmed when out of sight; "Cover the whole map" clears them, and the GM's
  manual fog reveals count as explored too. The GM sees what all player characters see together, with explored areas
  darkened and unexplored ones much darker, with explored areas and what is in sight slightly brightened. Players never receive the walls, only their sight.
- **Secret layer and hidden tokens**: filtered on the server, so players never receive them. The GM always
  sees them on the map, dimmed with a dashed ring, unless the Tokens layer is off.
- **Initiative**: a strip of portraits across the top of the map. The server rolls it (so the table cannot forge it), sorts it and
  counts rounds. Creatures with the same stat block share one roll and one turn; the GM can split one off.
- **Bestiary**: searchable SRD monsters (filter by name, CR, type). Parchment stat blocks with clickable attack
  and damage rolls. Custom monsters with token art are made on the Homebrew page.
- **Homebrew**: create, edit and delete a campaign's own spells, feats, races, backgrounds, classes (features by
  level, limited uses, spellcasting tables, option choices), subclasses, class options (a new group such as a homebrew
  fighting style list, or options added to an existing group such as new invocations), conditions, weapons, armor,
  gear and monsters, with forms built from one schema per type (`shared/content.ts`). SRD entries are read-only but
  can be duplicated as a starting point. Homebrew shows up at once for everyone at the table in the Spells tab, the
  builder, Level Up, the sheet, the token conditions and the bestiary; the Spells tab, the bestiary and the Homebrew
  page mark it "homebrew". Content in use cannot be deleted: a character's class, subclass, race or background, a
  condition active on a sheet or token, or an option group a character chose from or other homebrew names. A subclass
  in use cannot move to another class, and an option group in use cannot change its group or drop a chosen option.
- **Dice and log**: `1d20+5`, `2d6+3`, `4d6kh3`, advantage and disadvantage, critical and fumble highlights,
  blind rolls and whispers to the GM. Rolls resolve on the server.
- **Soundboard** (GM): upload tracks; they play for every connected player, with loop and stop.

## Requirements

- Node.js 22 or newer
- A C++ toolchain is not required on most systems (`better-sqlite3` ships prebuilt binaries). If the install
  compiles from source, install build tools for your OS.

## Run it

```bash
npm install
npm run dev
```

`npm run dev` starts two processes:

| Process | Port | What it serves |
|---|---|---|
| API and live sync (Express, Socket.io) | 3001 | REST, uploads, WebSocket |
| Client (Vite, hot reload) | 5173 | The app. Proxies `/api`, `/uploads` and `/socket.io` to 3001. |

Open <http://localhost:5173>.

On first start, the server creates `data/vtt.db` and loads the SRD data from `data/seed/*.json`. When those files
change, the next start reloads them (reference data and SRD monsters only; campaigns, characters, homebrew and custom monsters are kept).

## Hosting it on your LAN

Everyone on your network can play. The app binds to all interfaces (`0.0.0.0`) and the dev client runs with `--host`.

1. Find the host machine's LAN address:
   - Linux: `hostname -I` (take the `192.168.x.x` or `10.x.x.x` address)
   - macOS: `ipconfig getifaddr en0`
   - Windows: `ipconfig` (look at the IPv4 address of your Wi-Fi or Ethernet adapter)
2. Start the app on the host (`npm run dev`).
3. On other devices, open `http://<host-ip>:5173`.
4. Allow the ports through the host firewall if prompted: **5173** (client) and **3001** (API and live sync).

For a steadier setup without the dev server, build once and run the production server. It serves the app and the
API from one port:

```bash
npm run build
npm start          # then open http://<host-ip>:3001
```

To keep it running in the background, use your OS's service manager or `pm2`.

## Usage

1. **Lobby**: enter a name. Create a campaign.
   - **Run as GM** opens the table with full control.
   - **Play** asks which of the characters you created you play (or observe).
2. **GM**: open **Table**, upload a battlemap in **Layers and scene settings**, calibrate the grid, and drop tokens from
   **Bestiary**, or characters from the side panel's **Tokens** tab, onto the map. Right-click or double-click a token for HP, conditions, size and visibility.
3. **Players** claim one of their own characters on join; its sheet is a tab in the side panel, beside the log. They can
   move their own token, roll, and edit their sheet.
4. **Layers and scene settings** in the bottom toolbar also turns the scene's layers on and off, switches
   between scenes and creates new ones; **Show to players** there puts the scene on every screen.

### Keyboard shortcuts (on the Table)

`V` select and pan · `R` ruler · `P` ping · `D` freehand · `C` cone · `O` circle · `Q` cube · `L` line · `B` fog brush
(GM) · `Delete` removes selected tokens (GM).

## Data and files

| Path | Contents |
|---|---|
| `data/vtt.db` | Everything you have created. Back this file up to keep a campaign. |
| `data/seed/*.json` | Reference data (classes, races, backgrounds, spells, items (`items.json`: weapons, armor and gear; magic items are the entries with a rarity), conditions, monsters). Class levels, subclasses and features are in `class-progression.json`, class options (Fighting Style, invocations, ...) in `class-options.json`, feats in `feats.json`. Each content type is one file: SRD and sourcebook entries together (SRD entries have no `book`); `expanded/` holds only the per-class classes, subclasses and option groups. Sourcebook importers (`tools/books/`) append to these files. |
| `uploads/` | Battlemaps, portraits, token art, audio. |

Reload the SRD data (keeps campaigns, homebrew and custom monsters): `npm run seed`.

Homebrew is stored per campaign in the `homebrew` table (ids start with `hb-`; custom monsters stay in `monsters`
with `custom-` ids) and is merged into `GET /api/ref?campaignId=…`. Every SRD seed entry passes the same validator:
`npx tsx tools/content-check.ts` checks that, and that homebrew classes, subclasses, class options, spells, feats,
races and backgrounds work through the builder, Level Up and the sheet.

## Project layout

```
shared/        Pure rules used by both sides: dice, ability and spell math, character derivation, protocol types,
               content schemas and validation (content.ts)
server/        Express + Socket.io (index.ts), SQLite (db.ts), seeding, state rules and per-role filtering (game.ts)
data/seed/     Reference data JSON (one file per content type)
client/src/    React + Vite app
  lib/         Zustand store, socket client, REST helpers, audio
  ui/icons.ts  Icon-pack adapter and shared icon component contract
  pages/       Lobby, campaign shell, Table, Characters, Builder, Sheet, Bestiary, Spells, Homebrew
  vtt/         Konva battlemap, grid geometry, token menu, initiative, scene settings
```

UI components import icons through `client/src/ui/icons.ts`, not from an icon package directly. Lucide is currently
the only icon pack; its exports are mapped in `client/src/ui/icon-packs/lucide.ts`.

Derived values (modifiers, AC, HP, spell DC, attacks) are never stored. The sheet and the server both compute
them from the same `shared/character.ts`, so a sheet and a token always agree.

### Trust model

Hidden information is enforced on the **server**: each socket receives the scene filtered for its role, and
the server rejects player actions it should not allow (moving a token they do not own, placing tokens, editing fog,
starting combat, saving another player's sheet). Identity is a name you type. There are no passwords. This
app is built for a trusted home network. Do not expose it to the internet.

## Limits and known gaps

- **SRD coverage is a starter set**: 12 classes (one SRD subclass each), 9 races, 10 backgrounds, 104 spells, 1 feat (Grappler), 395 monsters (322 SRD-style, 73 beast sheets added from the token pack), 16 conditions and
  the common weapons, armour and gear. Add more by editing `data/seed/*.json` and running `npm run seed`.
- **Level up is single-class.** Characters are created at level 1; **Level up** on the sheet walks through hit points
  (average, rolled or entered), the subclass, new features and their options, Ability Score Improvement or feat, and
  spells, then a summary to confirm. The top level can be removed, which reverts its choices. Multiclassing is not supported.
  Swapping an eldritch invocation on level-up is not offered.
- **Most class features are listed, not automated.** The sheet lists every feature with its source and choices. Derived
  values apply ASIs, Primal Champion, Fighting Style (Defense, Archery), Draconic Resilience, Unarmored Movement, Fast
  Movement, Jack of All Trades, Remarkable Athlete, Aura of Protection, Diamond Soul, Slippery Mind, expertise and the Life
  Domain's heavy armour. Others (Sneak Attack damage, Rage, Dueling, and so on) are text only. `npx tsx tools/levelup-check.ts`
  levels every class from 1 to 20 and checks the derived values.
- **Dice are 2D.** The roll shows an animated die and plays a synthesized clatter, not a physics-based 3D roller.
- **Dynamic fog is simple.** Sight comes from the character's race darkvision only (not feats or class features);
  dim light is not drawn differently; sight is measured from the token's centre; the GM sees
  the party's combined sight but has no preview of a single player's view.
- **Hex grids** are flat-top. Snapping and distance follow the hex rules; hex templates are not implemented
  (cones, circles and cubes use pixel geometry on either grid).
- **Spell preparation** is a toggle on the sheet, not a per-day limit check.
- **Mobile layout** is not tuned. The table works best on a laptop or desktop; phones can view the log and sheet.
- **Not tested on a real multi-device LAN.** Server behaviour was checked with scripted socket clients; the UI was
  checked in headless Chromium at 1440 px width.

## Verification performed

- `npm run build` and the TypeScript checks for both client and server pass.
- Socket-level checks (27): player permissions, secret and hidden token filtering, whispers, fog, character-to-token sync
  in both directions, and server-side initiative.
- Dice and rules checks (21): dice notation, advantage, disadvantage, modifiers, proficiency, spell slots,
  hit points, armour class.
- Headless Chromium: lobby, table (GM and player), sheet, bestiary, and a full character creation through the
  builder, with no console errors.

## Credits

- Monster stat blocks are from the System Reference Document 5.1, © Wizards of the Coast, licensed under
  [CC-BY-4.0](https://creativecommons.org/licenses/by/4.0/legalcode). Converted from the Open5e `wotc-srd` document
  (<https://open5e.com>). `data/seed/monsters.json` holds 395 SRD monsters (no `book`), 20 index monsters and the sourcebook scans; the SRD ones are kept as converted. The 20 index monsters (listed in `monsters-approximate.json`) and the 73 beast sheets added with the token pack (`Skull-Shell Crab`, `Tyrannosaurus`, `Cat`, and so on) are approximate, written by hand from creature names and the SRD-style stat pattern, not copied from a source. Check them before relying on them.
- Monster token art (`client/public/tokens/monsters/`, 143 images) is from the "1st D&D Token Collection" pack, extracted from the zip you supplied. Check its licence before sharing the project. Monsters without pack art keep their generated SVG tokens in `client/public/tokens/`.
- To download the first available token for a monster from Too Many Tokens, run
  `python3 tools/download_toomanytokens.py "Goblin"`. It saves a WebP to
  `client/public/tokens/toomanytokens/`; pass `--output-dir` to choose another destination.
  Check the source's terms before sharing downloaded art.
