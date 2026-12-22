# Design system: Grimoire

Tabletop at night: dark leather and wood, parchment text, gold leaf, crimson wax. Tokens live in
`client/src/index.css` (`@theme`). Add new tokens there and list them here.

## Colour
| Token | Value | Use |
|---|---|---|
| ink | #0a0705 | page ground |
| panel / panel-2 / panel-3 | #1b130d / #241910 / #2f2216 | cards, raised surfaces, selected states |
| line / line-soft | #5c4526 / #3b2c1a | borders, hairlines |
| parch | #f2e6c9 | primary text |
| muted | #b19a70 | secondary text, labels |
| gold / gold-deep | #e3b95f / #9d7330 | the one accent: primary action, focus, selection |
| ember | #c0462f | destructive |
| wax-deep | #5a2c28 | destructive borders, over-encumbered chip |
| ally / enemy | #7fb069 / #d0604f | status (always paired with text or icon) |
| ally-line | #2e5a44 | ally chip border |
| ink-top | #1a110b | page gradient top |
| well | #0d0906 | input and stepper wells |
| panel-2-top | #2a1d13 | top of raised panel gradient |
| chip | #140e09 | tag label ground |
| leather / leather-hi / leather-lit / leather-lo / leather-press | #2a1d12 / #3d2b19 / #4a351d / #32230f / #1c130a | button and step-button face: rest, top, hover, hover bottom, pressed |
| leather-edge | #6b4f2a | button border |
| bevel | #050302 | button base shadow |
| gold-leaf-hi / gold-leaf / gold-leaf-lo | #f2d284 / #b98a33 / #8c6523 | primary button face |
| gold-shade / gold-ink / gold-rim | #3f2a0c / #1a1107 / #efd28a | primary button shadow, label, border |
| gold-hover-hi / gold-hover / gold-hover-lo / gold-hover-rim | #f8dc95 / #c99840 / #9a7029 / #f6dc9c | primary button hover and pressed |
| wax / wax-lo / wax-lit / wax-deeper / wax-press | #4a1f18 / #32130e / #5c261d / #3d1811 / #26100b | destructive button face: rest, bottom, hover, hover bottom, pressed |
| wax-edge / wax-rim | #7a3a30 / #b65a4a | destructive button border: rest, hover |
| wax-text / wax-text-hi | #f2b3a8 / #ffd0c6 | destructive button label: rest, hover |
| stat-paper / stat-paper-hi | #f3e9d0 / #fbf4df | parchment stat block ground and highlight |
| stat-ink / stat-rule / stat-red / stat-brass | #2b1a10 / #c9b48a / #7a1f12 / #c9a66b | parchment stat block text, rule, heading, brass accent |
| draw-gold / draw-parchment / draw-ember / draw-blood / draw-rose | #e3b95f / #f2e6c9 / #e0643f / #b3261e / #e58bb0 | drawing palette (map ink), warm hues |
| draw-moss / draw-verdigris / draw-azure / draw-amethyst / draw-soot | #8cc36a / #9fd3c7 / #6f9ce0 / #b48ae0 / #2b1a10 | drawing palette (map ink), cool hues and a dark ink for light maps |

The drawing palette is the only set of colours for drawings and templates. The canvas paints with literal hex, so
`shared/drawColors.ts` mirrors these tokens (names and values); change both together.

## Type
- Display (Cinzel 600/700): headings, buttons, labels.
- Body (Inter Variable): everything else. Numbers use `stat-num` (tabular).
- Type scale (`ui/Text.tsx`): text is set only through these components, each fixing size, face, leading and a default
  tone. There is no generic text component and no size prop; pick the component for the role.
  - `H1` hero title (Cinzel, `text-5xl md:text-6xl`, leading 1.02). `H2` detail title (Cinzel, xl). `H3` card title
    (Cinzel, lg). `H4` panel title and small display text (Cinzel, sm). Headings are parchment; `as` sets the outline
    level (`<H3 as="h2">`) or a non-heading tag.
  - `P` body text (14px, inherited colour): paragraphs, descriptions (pass `tone="soft"`), list details, and inline
    runs inside them. `Caption` 12px muted: meta lines, fine print, dice breakdowns, and inline runs inside chips.
  - `Label` the caption token (`.label`: small uppercase Cinzel, muted).
  - Display numbers use a heading with `numeric` and a non-heading tag: `<H2 as="p" numeric>` for a score or roll
    total, `<H3 as="p" numeric>` for dense grids of values.
  - Props: `as`, `tone` (`inherit`, `muted`, `soft`, `parch`, `gold`, `enemy`, `ally`, `danger`), `numeric` (adds
    `stat-num`), and `className` for layout only (margins, truncation, alignment).
  - The character sheet's tile caption (9px) and tile value (1.7rem) are sheet-only steps: `TileLabel` and `TileValue`
    in `ui/CharacterSheet.tsx`. The stat block's title (2xl, leading tight) is `StatBlockTitle` in
    `components/StatBlock.tsx`.
- Stat-block serif ("Iowan Old Style", Georgia): body text inside the parchment stat block (`.statblock`) only, for the
  printed-page look; its headings stay Cinzel. Nowhere else.

## Space and shape
- 4px grid. Radius scale: 0.25rem (chips, small buttons), 0.35rem (inputs, buttons), 0.4rem (panels).
- Panel frame (`.panel` in `index.css`, `Card surface="raised"`): 1px `line` border plus an inset brass rule
  (`gold-deep` 32%) 3px inside. `.panel-round` makes it a circle (inset shadows follow the radius); the dice menu's ring
  (`.dice-fab`) uses it, with the same highlight as the sheet's ability tiles: `.card-hover` (border `gold-deep`, brass
  rule `gold` 55%) on hover and while open (`.card-hover[data-open]`), and the base `:focus-visible` gold ring.
- Card inset: one token per card, `INSET` in `ui/Box.tsx` (used by `ui/CharacterSheet.tsx`) = `px-4` (16px) below 1200px and `px-5` (20px) at 1200px+; vertical padding is set per card size.
  Exception: stat tiles (`ui/StatTile.tsx`) are controls, not cards. They have no fixed size: a tile fills its grid cell (`grow` sets a `flex-grow` share in a flex row) and keeps `p-2` padding.
- Character sheet layout (`pages/Sheet.tsx`): no fixed heights or pixel tracks. A header card, then one body `Grid` of five items in reading order: abilities, vitals (proficiency/speed/inspiration, hit points, then the combat strip of initiative, armor class and conditions), the saves stack, skills, the tabbed box. One column below 576px of the sheet's container (`@xl`); two from 576px (abilities, vitals and the tabbed box span both); from 1200px (`@1200`) `minmax(0, 280fr) minmax(0, 280fr) minmax(0, 616fr)` with rows `auto auto 1fr`: abilities over the first two columns, vitals in the third over two rows, saves and skills below the abilities, the tabbed box under the vitals. The combat strip is inside the vitals item, so it stays under the hit points at every width. Wrapping groups use `repeat(auto-fit, minmax(min(N, 100%), 1fr))` tracks so they break onto new lines instead of squeezing. Cards are `SheetCard` (fills its slot; `grow`, `bleed`, `tall`) and `CombatCard` (its own `@container`; sections side by side from `@sm`) in `ui/CharacterSheet.tsx`; the page sets layout only through `Grid`/`GridItem`/`Row`/`Column` props.
- Skill row height exception: `SkillRow` is `h-[25.7px]` (off the 4px grid), kept to match the prior skill list. It is set in `ui/CharacterSheet.tsx`.
- Container-sized layout (`ui/Layout.tsx`): a page that sits beside the rail and dock follows its own width, not the
  window's. Put `@container` on its wrapper, then use `TwoColumn ratio="listContainer"` (splits at 880px of the
  container, `TWO_COLUMN_SPLIT_PX`), `TwoColumnPane` for its second region (side by side it sticks 16px from the top,
  is capped to the window height and scrolls on its own), and `SearchBar responsive="container"` (field beside the
  two selects from 448px, `@md`). The bestiary, spells and homebrew pages use all three; below the split their detail (stat block, spell, homebrew editor) opens in a `Dialog`.
- Gap: one gap token, `gap-3` (12px), between stacked cards and as the column gutter at 1200px+. No other off-grid gaps between cards.
- Flex layout (`ui/Flex.tsx`, modelled on the salt-ds layouts): `Row` (FlexLayout: `gap`, `align`, `justify`, `wrap`) and `Column` (StackLayout: `gap`, `align`, `justify`). Either takes the FlexItem props `grow` and `basis` when it sits inside another flex container. Like salt FlexItem, an item defaults to grow 0, shrink 1, basis auto: it starts from its content size, so most items need no `basis`. `grow` (`true` or a ratio 1–4) adds a share of the leftover space (`<Column grow={2}>` takes twice the leftover of `<Column grow>` siblings) and lets the item shrink below its content (`min-w-0 min-h-0`) so it truncates or scrolls. `basis` is an optional override taking any CSS flex-basis value (a number is px), set inline: `basis={0}` for equal shares regardless of content, or a length as the wrap threshold in a `wrap` Row. Every prop is one plain value at every window size (no responsive objects). Fixed column tracks (the sheet's 280 | 280 | 616) are a grid, not a row: use `Grid`.
- Grid layout (`ui/Grid.tsx`, modelled on salt-ds GridLayout / GridItem): `Grid` takes `columns` and `rows` (a number N is N equal tracks; a string is any `grid-template-columns` / `grid-template-rows` value, e.g. `repeat(auto-fit, minmax(…))` so it wraps to fewer columns, or `280px 280px 616px`), `gap` (default `sm`) with `columnGap` / `rowGap` overrides (both default to `gap`; `Space` tokens), and container-level `align` / `justify`. `GridItem` takes `colSpan`, `rowSpan`, `horizontalAlignment` and `verticalAlignment` (start | center | end | stretch, i.e. justify-self / align-self), and `column` with `gap` to stack its children in the cell (a child with `grow` fills the rest of the cell's height). `columns`, `rows`, `colSpan` and `rowSpan` are responsive: one value, or an object keyed by viewport (`xs`, `sm`, `md`, `lg`, `xl`) or container width (`@sm`, `@md`, `@lg`, `@xl`, `@1200`; needs an `@container` ancestor; `@1200` is the named container token `--container-1200: 75rem` in `index.css`, in rem so its rules sort after `@xl` and win when one prop sets both), e.g. `columns={{ xs: 1, md: 2, '@1200': '280px 280px 616px' }}`. Values go through per-key CSS variables read by literal classes, so any count or template works.

## Controls
- Buttons: `btn` (default), `btn-gold` (primary, one per view), `btn-ghost` (toolbar), `btn-danger` (destructive).
  No transform on hover or press. Press = inset shadow.
- Number fields: one look everywhere. Native spin arrows are hidden. A stepper (`NumberStepper`) is
  a single joined control: − | value | +. A bare `input` is for free entry only.
- Dropdown (`ui/Dropdown.tsx`): the only choose-one-from-a-list control; there is no native `<select>`.
  Trigger is an input well (`input dropdown`) with a muted chevron, as wide as its longest option unless `width` is set.
  States: rest; hover (chevron gold); focus (gold-deep border plus soft ring, like inputs); open (gold-deep border,
  chevron turns gold and flips); disabled (45% opacity, not-allowed); empty (placeholder in muted).
  The list is a raised panel (`panel-2` gradient, `line` border) portalled to the page with fixed position, so scroll
  containers do not clip it; it opens upward when there is more room above. Options: active row `panel-3` with gold
  text, chosen option has a gold check, disabled option 45% opacity. Keys: closed, Enter, Space, arrows and Home/End open; open, arrows and
  Home/End move, Enter or Space chooses, Escape or Tab closes; typing jumps to a matching option. `searchable` (long lists,
  the sheet's equipment picker): typing filters the list to labels containing the text, shown in a first row ("Filter: …");
  Backspace edits it, Escape clears it before closing.
- Colour picker (`ui/ColorPicker.tsx`): the only way to choose a colour; there is no `<input type="color">` or system picker.
  Trigger is a ghost icon button holding a round swatch of the current colour; its name says the colour
  (`Drawing colour: Gold`). States: rest; hover (gold text tint like other ghost buttons); open (pressed look);
  focus (2px gold outline); disabled (45% opacity). The panel is a raised panel (as the Dropdown list) portalled with
  fixed position, centred on the trigger and above it when there is room. It shows the label and current colour name,
  then a 5-column radio group of 24px round swatches. Swatch states: rest (dark hairline); hover (gold-deep ring);
  chosen (4px gold ring, no glyph; a 2px CanvasText outline in forced-colors mode); focus (2px gold outline outside the ring). Keys: arrows and
  Home/End move and choose, Enter or Space chooses and closes, Escape or Tab closes and refocuses the trigger;
  a click chooses and closes, a press outside closes.
- Checkbox (`ui/Checkbox.tsx`): the native input with `appearance: none` (`check-box`), 16px, radius 0.25rem.
  States: unchecked (well, `line` border); hover (gold-deep border); checked (gold-leaf face, gold-ink tick);
  indeterminate (gold-leaf face, gold-ink dash); focus (2px gold outline); disabled (45% opacity, not-allowed).
  With `label`, the box and its muted xs text share one `<label>` row (`check`); text brightens to parch on hover.
- Info tip (`ui/InfoTip.tsx`): a muted `Info` glyph (gold on hover or focus) that shows a `panel-2` text panel on hover or keyboard
  focus. CSS only, text only; use it for descriptions that would otherwise sit inline (features, options, feats).
- Feature row (`FeatureRow`, `FeatureHead`, `FeatureDisclosure`, `FeatureUsage`, `UsePips` in `ui/CharacterSheet.tsx`): an inset
  row whose header holds a disclosure button (muted chevron that turns a quarter and goes gold when open)
  and, beside it rather than inside it, the usage marker. Markers: `Checkbox` pips (ticked = spent),
  a sm `NumberStepper` for pools (value = left, then `/ max`), or a stepper plus a gold DC chip; a `label` caption gives the
  recharge (Short rest / Long rest). Markers stay visible when the row is collapsed; using one never toggles the row.
- Schema form (`components/ContentForm.tsx`, used by the Homebrew page): generated from `shared/content.ts`, one control
  per field kind. Short fields (text, number, Dropdown) sit two to a row from 448px of the form's `@container`; long text,
  chip sets, lists and groups take the whole row. Required captions end in ` *`. Multiselect is a row of sm `Chip`
  toggles (`selected` tone when on); free-form lists are removable chips over an input and Add button.
  Optional groups (area of effect, limited uses, spellcasting) are switched on with a `Checkbox` beside their caption and
  sit in an `inset` card. Repeatable sub-records (features, traits, actions) are `inset` cards with a disclosure title
  (`Level 3 · Name`), move up, move down and remove; long lists start folded, new items and items with errors open
  (read-only lists start all open, as their toggles are disabled).
  Per-level tables are 20 compact number boxes captioned 1–20. Errors: shown after the first save attempt, then live;
  the message replaces the field's hint in `enemy` text, an item with an error gets a
  `wax-deep` border and "needs fixing", and the save bar counts the fields to fix. Read-only (SRD) entries render the
  same form in a disabled `fieldset` with a "Duplicate as homebrew" action. Leaving a form with unsaved edits (another
  entry, type or source, a rail link, the lobby, browser Back, closing the tab) asks first. Save is the one gold button (`Saving…`
  while busy); Delete is a ghost `ConfirmButton`.
- Section headings: sheet panels put the title in `CardFooter` (the card's last child, centred).
  Exceptions: the combat card labels its sub-sections at their top (compact blocks), the tabbed box's tab bar is its title, and the HP card's `Hit points` caption sits under its readout (compact stat block). None of them has a `CardFooter`.
- d20 roll controls (sheet checks, saves, skills, initiative, death save, attack and spell-attack chips, stat block
  to-hit, the dice menu's Roll): a plain click or Enter/Space uses the selected roll mode; Ctrl+click (Cmd+click on
  macOS) rolls with disadvantage and Shift+click with advantage for that roll only; Ctrl+Shift cancels to normal, as in
  5e. `rollModeFromEvent` (`lib/rollMode.ts`) picks the mode; `keepSelection` (`ui/modifierClick.ts`) on `onMouseDown`
  stops the modified click selecting text. Damage and healing buttons ignore the modifiers.
- Focus: 2px gold outline, or gold-deep border plus a soft ring on inputs. Inside the parchment stat block the outline is
  `stat-red`, because gold does not show on parchment.
- Stat block (`components/StatBlock.tsx`, `.statblock` in `index.css`): parchment ground, `stat-rule` border, radius
  0.4rem (`--radius-soft`). One text size for traits, actions, reactions and legendary actions; the type line is
  `text-sm` in `stat-ink/75`. Sections in order: traits, Actions, Reactions, Legendary Actions. Rolls are `.sb-roll`
  links (dice icon, bold `text-sm`, dotted underline, `stat-red` on hover) on their own line under the action text.
  Its parts are exported for other parchment entries: `StatBlockFrame` (the ground), `StatBlockTitle`,
  `StatBlockTypeLine` (italic line under the title), `StatBlockSource` (source caption), `StatBlockRule` (divider),
  `SectionHeading` and `StatBlockEntry` (run-in name and paragraphs); facts use `KeyValueList variant="runIn"`.
  The spell detail (`pages/Spells.tsx`) is built from them: title, type line and source; a rule; Casting Time, Range,
  Components and Duration; a rule; Classes; a rule; the description, then At Higher Levels when present.
