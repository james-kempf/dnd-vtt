# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Grimoire: a local-first D&D 5e (2014 and 2024 rules) virtual tabletop. One Node process, one SQLite file, players join over the LAN from a browser. No accounts, no cloud services. Node >= 22. See `README.md` for features, LAN hosting and known gaps.

## Commands

```bash
npm install
npm run dev            # server (tsx watch, :3001) + Vite client (:5173, --host; proxies /api, /uploads, /socket.io)
npm run build          # vite build of client/ + server typecheck
npm start              # production: Express serves the built app and API on :3001
npm run typecheck      # tsc for server/ and client/ (separate tsconfigs)
npm run seed           # reload SRD reference data from data/seed (keeps campaigns, characters, homebrew)
npm run content-check  # tools/content-check.ts
npm run coverage       # tools/compendium-coverage.ts (against the repo-root compendium index)
```

- There is no lint script and no test runner. Checks are standalone scripts in `tools/` that exit non-zero on failure; run one with `npx tsx tools/<name>.ts`:
  - `content-check.ts`: every seed entry passes its `shared/content.ts` validator; homebrew flows through builder, Level Up and sheet.
  - `levelup-check.ts`: levels every class 1-20 and back, asserting derived values.
  - `xp-check.ts`: GM XP rules (pure shared code).
  - `ruleset-server-check.ts`: starts a real server on a temp DB and checks ruleset migration and endpoints over HTTP and socket.io.
  - `hpbars-check.ts`: real server; the GM's health bar setting strips hp/maxHp from players' tokens per kind, `hideAll` overrides.
  - `claim-check.ts`: real server; a player joins only with a character they created (or none).
  - `listing-check.ts`: sheet entries posted to the log (`shared/listing.ts`): real server; built from the stored sheet, never from client text, and readable after the entry is gone.
  - `initiative-check.ts`: turn order (`shared/initiative.ts`): one turn per creature type, stepping, removal, old rows; then a real server: players learn nothing of tokens they cannot see.
  - `group-move-check.ts`: tokens dragged together (`snapGroup` in `client/src/vtt/geometry.ts`) keep their arrangement and stay on the square or hex grid.
  - `calibration-check.ts`: grid calibration (`client/src/vtt/geometry.ts`): the clicked corner lands on the new square or hex grid.
  - `vision-check.ts`: dynamic fog: visibility polygons and darkvision range (`shared/vision.ts`), then a real server: players get no walls and only the tokens in their sight.
- Plans in `docs/plan/` use `npm run typecheck`, `npm run build` and `npm run content-check` as the gate.

## Architecture

- `shared/`: pure TypeScript used by both sides (imported by relative path, no alias). Protocol and data types (`types.ts`), dice (`dice.ts`), rules math (`rules.ts`), character derivation (`character.ts`), level-up (`levelup.ts`), content schemas and validation (`content.ts`), ruleset view (`ruleset.ts`), turn order (`initiative.ts`), sheet entries posted to the log (`listing.ts`), books and editions (`sources.ts`).
- `server/`: Express 5 + Socket.io in `index.ts` (REST, uploads via multer, all socket handlers). `game.ts` holds campaign state operations and `viewFor`, the per-role scene filter. `db.ts` is better-sqlite3 (synchronous, WAL) on `data/vtt.db`; scenes, characters and chat are stored as JSON documents whose shapes live in `shared/types.ts`. `refs.ts` merges a campaign's homebrew and custom monsters into the SRD refs. `seed.ts`/`seedFiles.ts` load `data/seed/*.json` (one file per content type, SRD and book entries together; per-class files in `data/seed/expanded/`) on start when the files change.
- `client/src/`: React 19 + Vite + Tailwind 4, react-router.
  - `lib/store.ts`: Zustand store. The server is the source of truth; store fields are the `session:join` snapshot plus broadcasts. Only identity and per-viewer display choices (dice theme, app theme) persist locally.
  - `lib/socket.ts`: the one socket connection; applies broadcasts to the store. `lib/api.ts`: REST helpers for reference data, campaigns and uploads. Changes that depend on the caller's role go through the socket, not REST. `lib/bus.ts`: event bus for transient UI moments (pings).
  - `pages/`: routed screens. `components/`: app-level composites (Shell, Dock, StatBlock, ContentForm, LevelUp, DiceOverlay, ...).
  - `vtt/`: the battlemap. Konva canvas (`MapCanvas.tsx`), grid geometry for square and flat-top hex (`geometry.ts`), grid detection, token menu, turn tracker (`Initiative.tsx`), scene settings.
  - `dice3d/`: 3D dice. `sim.ts` runs a seeded cannon-es simulation to rest up front, `view.ts` renders it with three.js, `themes.ts` holds dice themes (each roller's theme is shown to everyone).
  - `ui/`: the shared component library, imported from `ui/index.ts`. Pages and components build from these primitives (`Row`/`Column`/`Grid`, `Box`, `Card`, `Button`, `Dropdown`, `Dialog`, text components, `CharacterSheet` parts) instead of raw markup and classes.

### Realtime and trust model

- Socket handlers are registered through a local `on(event, fn)` wrapper in `server/index.ts` that catches errors (one bad payload must not kill the process) and reports refusals through the ack or an `error:msg` toast. Clients join a `campaign:<id>` room.
- Hidden information is enforced on the server: each socket receives scenes filtered for its role (fog, secret layer, hidden tokens), and the server rejects player actions it should not allow. Dice and initiative resolve on the server; each player gets their own view of the turn order (`syncCombat`), resent when what they see changes. Never move a visibility or permission check to the client.
- Identity is a typed name with no password; the app is for a trusted home network.

### Rules and content

- Derived values (modifiers, AC, HP, spell DC, attacks) are never stored. Server and client both compute them with `shared/character.ts`.
- Ruleset (`shared/ruleset.ts`, `client/src/lib/ruleset.ts`): a campaign is 2014 or 2024. The ruleset is a view over full reference data, never a cut of it. Derivation always uses full refs stamped with `withRuleset` (`useDeriveRefs`); `rulesetRefs` (`useRulesetRefs`) is only for offer lists and browsers. Switching ruleset must not change an existing sheet.
- Items: `data/seed/items.json` is `{ weapons, armor, gear }`. A magic item is one of those entries that carries `rarity`, `itemType`, `attunement`, `description` and, on weapons and armor, `bonus` (applied to attacks, damage and AC by `shared/character.ts`). A weapon or armor of no single kind ("any sword") is `generic`: the sheet asks for a base (`InventoryItem.base`). Other magic effects stay text. `tools/books/magic_route.py` routes scanned items into the three lists.
- Content: one schema per type in `shared/content.ts` drives both validation and the generated Homebrew form (`components/ContentForm.tsx`). Homebrew is per campaign in the `homebrew` table (ids `hb-`); custom monsters live in `monsters` (ids `custom-`); both are merged into `GET /api/ref?campaignId=…`. SRD entries are read-only. Content in use cannot be deleted.

## UI conventions (DESIGN.md)

`DESIGN.md` is the design system; read it before UI work and update it when adding tokens or components. Key rules:

- Tokens live in `client/src/index.css` (`@theme`); add new tokens there and list them in `DESIGN.md`. The drawing palette is mirrored in `shared/drawColors.ts` (canvas paints literal hex); change both together.
- Text only through `ui/Text.tsx` (`H1`-`H4`, `P`, `Caption`, `Label`); no generic text component and no size prop. `className` on them is for layout only.
- Layout: `Row`/`Column` (`ui/Flex.tsx`) for flex, `Grid` with `columns` for fixed columns. 4px grid, `gap-3` between cards. Pages beside the rail and dock use container queries (`PageBody`, `Catalogue`, `CATALOGUE_SPLIT_PX`).
- Controls: `Dropdown` is the only select (no native `<select>`); `ColorPicker` is the only colour input; `NumberStepper` for steppers; one `btn-gold` primary per view. Use `confirmDialog`/`promptDialog` (`ui/AskDialog.tsx`), not native `confirm`/`prompt`.
- Icons are imported through `client/src/ui/icons.ts` (adapter over `ui/icon-packs/lucide.ts`), never from `lucide-react` directly.
- Components keep Tailwind classes as literal strings in per-component lookup tables (Tailwind scans source) and expose class helpers (`boxClass`, `buttonClass`) for elements that cannot be the component.

## Data

- `data/vtt.db`: all user-created state. `data/seed/*.json`: SRD reference data. `uploads/`: maps, portraits, token art, audio.
- Add SRD content by editing `data/seed/*.json` and running `npm run seed`.
