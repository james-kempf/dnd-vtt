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
- Body (Inter Variable): everything else. Numbers use `stat-num` (tabular). `Chip` sets it too; a source chip beside a name in a
  list (`PHB '14`) turns it off with `normal-nums`, as its digits line up with nothing and the name needs the room. The chip goes below
  a name whose longest word leaves it no room (`Antipathy/Sympathy`).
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
  - The character sheet's block caption (9px) is a sheet-only step: `TileLabel` in `ui/CharacterSheet.tsx`. The stat
    block's title (2xl, leading tight) is `StatBlockTitle` in `components/StatBlock.tsx`.
- Stat-block serif ("Iowan Old Style", Georgia): body text inside the parchment stat block (`.statblock`) only, for the
  printed-page look; its headings stay Cinzel. Nowhere else.

## Space and shape
- 4px grid. Radius scale: 0.25rem (chips, small buttons), 0.35rem (inputs, buttons), 0.4rem (panels).
- Card outlines: a card that stands on the page has a double outline; a card inside another card has a single one, at any depth,
  and that includes the options one picks from (level up, character builder, spell and feature pickers).
  `Card` (`ui/Card.tsx`) finds out from where it is rendered, so there is nothing to pass and a component looks right in either place. A `Dialog` or `Popover`
  is itself the outer card, so cards in it are single. The dock and the page are not cards: cards in them are double.
  `surface` is only for the two frames that ignore nesting: `toolbar` (tools over the map: the bottom toolbar, the turn tracker; always single)
  and `floating` (popovers, the token menu; always double, with a deeper drop shadow, `.panel-float`, which `Dialog` and `ConditionPicker` also use).
  Exempt: toolbars, the parchment stat block (monster, spell and item details), and controls and their popups (inputs, chips, dropdown list, colour picker, info tip).
  Do not hand-roll a bordered box for a card. A library part with padding of its own takes its frame from `useCardFrame` (`EmptyState`).
- Panel frame (`.panel` in `index.css`, the double outline): 1px `line` border plus an inset brass rule
  (`gold-deep` 32%) 3px inside. `.panel-round` makes it a circle (inset shadows follow the radius); the dice menu's ring
  (`.dice-fab`) uses it, with the same highlight as the sheet's ability tiles: `.card-hover` (border `gold-deep`, brass
  rule `gold` 55%) on hover and while open (`.card-hover[data-open]`), and the base `:focus-visible` gold ring.
- Card padding: equal on all four sides, set by the outline the card draws: 8px inside a single outline (nested cards, toolbars), 12px inside a double one. It never changes with state or width, and neither does the number of lines. There is no padding prop: do not pass `p-*` / `px-*` / `py-*` classes to a card, wrap its content in more padding, or leave a margin above its first or below its last child. Only a `toolbar` takes a `shadow-*` class; on a double outline it would erase the brass rule.
  Card states. Double: hover lights the brass rule (`.card-hover`), selected has a `gold-deep` border, focus is the gold ring outside it. Single (`.panel-nested`: `line` border on the `panel-2` gradient): hover `gold-deep` border; selected `gold-deep` border on flat `panel-3`, `gold` on hover; the focus ring sits over the border, so a scroll region does not clip it.
  A card keeps its padding whatever is inside; the parts that reach the frame cancel it themselves through `--card-pad`, which each card sets, so they follow the card they are in. `CardDivider` (`ui/Card.tsx`) is the rule between two sections: it runs to the frame and brings the card's padding on each side, so put no `gap` or margin around it, and keep it at the card's full content width (a direct child, or inside wrappers that add no padding or width limit). `<CardDivider vertical />` stands upright between sections that sit side by side (the combat card). The sheet's tab bar and scroll panel (`SheetTabBar`, `SheetPanel`) reach the frame through the library-internal `CARD_EDGE`. `Divider` is for toolbars (upright, the default) and dialogs (`orientation="horizontal"`), not cards; it brings no space of its own above or below.
  Exception: stat tiles (`ui/StatTile.tsx`) are controls, not cards. They have no fixed size: a tile fills its `Grid` cell and keeps `p-2` padding.
- Character sheet layout (`pages/Sheet.tsx`): no fixed heights or pixel tracks. A header card, then one body `Grid` of five items in reading order: abilities, vitals (proficiency/speed/inspiration, hit points, then the combat strip of initiative, armor class and conditions), the saves stack, skills, the tabbed box. One column below 576px of the sheet's container (`@xl`); two from 576px (abilities, vitals and the tabbed box span both); from 1200px (`@1200`) `minmax(0, 280fr) minmax(0, 280fr) minmax(0, 616fr)` with rows `auto auto 1fr`: abilities over the first two columns, vitals in the third over two rows, saves and skills below the abilities, the tabbed box under the vitals. The combat strip is inside the vitals item, so it stays under the hit points at every width. Wrapping groups use `repeat(auto-fit, minmax(min(N, 100%), 1fr))` tracks so they break onto new lines instead of squeezing. Cards are `SheetCard` (fills its slot; `grow`, `tall`) and `CombatCard` (its two sections always side by side) in `ui/CharacterSheet.tsx`; the page sets layout only through `Grid`/`GridItem`/`Row`/`Column` props.
  Read-only (a viewer who is neither the owner nor the GM): `EditControls` in `pages/Sheet.tsx` disables every control that edits or rolls; tabs, the spell filter, opening and closing spell, inventory and feature rows and their "Post to chat" buttons keep working. A new control goes inside an `EditControls` unless it only reads.
  A hint on how to edit shows only to who can. "Place on map" shows only to the GM, the one who places tokens.
  Spell row: with less than 128px left for the name, the controls after it break onto the next line.
  Coins: each field is at least 86px wide so four digits fit; the five share a row where there is room (446px), else they wrap.
- Skill row height exception: `SkillRow` is `h-[25.7px]` (off the 4px grid), kept to match the prior skill list. It is set in `ui/CharacterSheet.tsx`.
- Container-sized layout (`ui/Layout.tsx`): a page that sits beside the rail and dock follows its own width, not the
  window's. `PageBody` is the `@container`; inside it, `Catalogue` lays out a searchable list beside a detail `pane`,
  splitting at 880px of the container (`CATALOGUE_SPLIT_PX`). Side by side, the pane sticks 16px from the top, is capped
  to the window height and scrolls on its own; with `fill` (the bestiary) the catalogue is as tall as its parent, and list
  and pane each scroll. `search` takes the search field and its dropdowns: field and first two dropdowns share a line from
  448px of the list column (`@md`). The bestiary, items, spells and homebrew pages use it; below the split they leave
  `pane` out and open the detail (stat block, item, spell, homebrew editor) in a `Dialog`.
- Dice button: it floats over the bottom left of every campaign page. `Shell` sets `--dice-clear` (72px), and what scrolls ends that much
  lower, so the last control can be scrolled clear of it: `Page` adds it to its bottom padding, and a `fill` page (the bestiary) to
  the end of the `Catalogue` list instead. Outside the campaign there is no button and no extra room.
- Gap: one gap token, `gap-3` (12px), between stacked cards and as the column gutter at 1200px+. No other off-grid gaps between cards.
- Flex layout (`ui/Flex.tsx`, modelled on the salt-ds layouts): `Row` (FlexLayout: `gap`, `align`, `justify`, `wrap`) and `Column` (StackLayout: `gap`, `align`, `justify`). Either takes `grow` when it sits inside another flex container. An item starts from its content size; `grow` (on or off) adds an equal share of the leftover space and lets the item shrink below its content (`min-w-0 min-h-0`) so it truncates or scrolls. The width at which an item of a `wrap` Row breaks onto a new line is a `basis-*` class in `className`. Every prop is one plain value at every window size (no responsive objects). Fixed column tracks (the sheet's 280 | 280 | 616) are a grid, not a row: use `Grid`.
- Grid layout (`ui/Grid.tsx`, modelled on salt-ds GridLayout / GridItem): `Grid` takes `columns` and `rows` (a number N is N equal tracks; a string is any `grid-template-columns` / `grid-template-rows` value, e.g. `repeat(auto-fit, minmax(…))` so it wraps to fewer columns, or `280px 280px 616px`), `gap` (default `sm`) with a `rowGap` override (`Space` tokens), and `align` (`start` or `center`; cells stretch without it). `GridItem` takes `colSpan`, `rowSpan`, and `column` with `gap` to stack its children in the cell (a child with `grow` fills the rest of the cell's height). `columns`, `rows`, `colSpan` and `rowSpan` are responsive: one value, or an object keyed by viewport (`xs`, `sm`, `md`, `xl`) or container width (`@sm`, `@md`, `@xl`, `@1200`; needs an `@container` ancestor; `@1200` is the named container token `--container-1200: 75rem` in `index.css`, in rem so its rules sort after `@xl` and win when one prop sets both), e.g. `columns={{ xs: 1, md: 2, '@1200': '280px 280px 616px' }}`. Values go through per-key CSS variables read by literal classes, so any count or template works.

## Controls
- Buttons: `btn` (default), `btn-gold` (primary, one per view), `btn-ghost` (toolbar), `btn-danger` (destructive).
  No transform on hover or press. Press = inset shadow.
- Cursor: every enabled `<button>` (cards, stat tiles, chips, tabs) shows the hand pointer from one base rule in `index.css`;
  do not add `cursor-pointer` to a button. Disabled controls never show it.
- Number fields: one look everywhere. Native spin arrows are hidden. A stepper (`NumberStepper`) is
  a single joined control: − | value | +. A bare `input` is for free entry only.
  Disabled: not-allowed cursor; the value of an `Input`, `Textarea` or stepper keeps full strength, as a read-only sheet or entry is
  there to be read. Only the stepper's − and + dim (45% opacity) and do not light up on hover.
  An `Input` fills its row by default; give it a fixed size with `width` (`sm` 80px, `md` 144px, `lg` 176px), never a
  `w-*` class (the default would win). `size="sm"` is the dense field for tables.
- Control labels: every control has an accessible name: its visible text, a `Field`, a `title`, or else an `aria-label` that names the
  thing it acts on (`Delete Tavern music`). A lone search or entry field may take its name from a clear placeholder. `NumberStepper` and `Segmented` always take a `label`, rendered as the accessible name (the stepper's
  buttons say "Decrease" or "Increase" and the label); a `Dropdown` outside a `Field` takes one too; `Segmented` is a
  `radiogroup` of `radio` options and marks the chosen one with `aria-checked` (it is the tab stop; with none chosen, the first
  option is); an icon-only `ConfirmButton` takes a
  `label` for its idle state, one with visible text does not.
- Field errors: pass `error` to `Field`. The message shows under the control in `enemy` text, and the control gets `aria-invalid` and is
  described by it. A group of controls has no invalid state: its `fieldset` is described by the message.
- Segmented (`ui/Segmented.tsx`): options share one row equally. None gets narrower than its longest word; where they do not all
  fit (three long names on a phone) the last ones take a line of their own.
- State for screen readers: a control that looks on, open or current says so. `Disclosure`, `Dropdown`, `ColorPicker` and
  `ConditionPicker` set `aria-expanded`; `StatTile` (when given `selected`) and `PickerOption` set `aria-pressed`. `selected` on `Chip`, `Button` and
  `Card` is only a look: a toggle or choice also passes `aria-pressed` and keeps one name in both states (a chip whose text
  changes, equipped / stowed, takes an `aria-label`: `Dagger equipped`), a step of a wizard `aria-current="step"`, the open entry of a list `aria-current`.
  One that looks unavailable but still takes the press passes `aria-disabled`.
- Tabs (`ui/Tabs.tsx`): `TabList` and `Tab` are a `tablist` of `tab`s that mark the chosen one with `aria-selected`; arrows and Home/End move and choose.
  Each `Tab` takes the `panelId` of the one `tabpanel` they share (the dock's body, `SheetPanel`), which is named after the chosen tab.
- Confirm button (`ui/ConfirmButton.tsx`): the first press arms it (danger look, says what the second press does) and keeps the focus on it;
  Escape or moving the focus away disarms it. Holding Enter arms it and no more: the second step takes a press of its own.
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
  For screen readers the trigger is a `combobox` that keeps the focus and points at the active `option` of its `listbox`; its value is the
  chosen option. A `status` speaks the search text and the first match.
- Colour picker (`ui/ColorPicker.tsx`): the only way to choose a colour; there is no `<input type="color">` or system picker.
  Trigger is a ghost icon button holding a round swatch of the current colour; its name says the colour
  (`Drawing colour: Gold`). States: rest; hover (gold text tint like other ghost buttons); open (the `selected` button look);
  focus (2px gold outline). The panel is a raised panel (as the Dropdown list) portalled with
  fixed position, centred on the trigger and above it when there is room. It shows the label and current colour name,
  then a 5-column `radiogroup` (named by the label) of 24px round `radio` swatches. Swatch states: rest (dark hairline); hover (gold-deep ring);
  chosen (4px gold ring, no glyph; a 2px CanvasText outline in forced-colors mode); focus (2px gold outline outside the ring). Keys: arrows and
  Home/End move and choose, Enter or Space chooses and closes, Escape or Tab closes and refocuses the trigger;
  a click chooses and closes, a press outside closes.
- Checkbox (`ui/Checkbox.tsx`): the native input with `appearance: none` (`check-box`), 16px, radius 0.25rem.
  States: unchecked (well, `line` border); hover (gold-deep border); checked (gold-leaf face, gold-ink tick);
  indeterminate (gold-leaf face, gold-ink dash); focus (2px gold outline); disabled (45% opacity, not-allowed).
  With `label`, the box and its muted xs text share one `<label>` row (`check`); text brightens to parch on hover.
- Dialog (`ui/Dialog.tsx`): named by its title; Escape, the backdrop and Close dismiss it. `trapFocus` keeps Tab inside the
  frame and marks it modal.
- Welcome tour (`components/WelcomeTour.tsx`): a `lg` Dialog with `trapFocus` that opens on the home page when the app is opened,
  and from the ghost "Take the tour" button there. One screenshot (16:9, `client/public/tour/*.webp`, 1536 x 864), a page count,
  a title and one or two sentences per page; Back and Next (gold; Done on the last page), or the left and right arrows. The dialog
  keeps one size on every page. "Don't show again" is a `Checkbox`, stored on the device. Screenshots show SRD content and invented
  names only; retake them when a pictured screen changes.
- Popover (`ui/Popover.tsx`): a floating card of controls under the button that opened it, portalled with fixed position and kept in
  the window (above the button when only there it has room; it scrolls when taller than its room). It takes focus; Escape, or Tab past either end, closes it and returns
  focus to the button; a press outside closes it, and with `backdrop` does nothing else (for a button among clickable things, such as the menu on a character card).
  `below` names a second element it must clear. Widths `sm` 240px, `md` 320px.
- Avatar (`ui/Avatar.tsx`): the picture of a character, creature or entry. Display: a circle, `sm` 36px, `md` 40px (default), `lg` 56px,
  on `panel-2` with a 1px `line` border; the file picker shapes below share that border and ground.
  No picture: `fallback`, a short gold text (initial, challenge rating, spell level). `size="fill"` fills a round parent that owns the ring,
  size, ground and font size (the turn tracker); its fallback is parchment. With `onFile` it picks an image file:
  `shape="token"` is an 80px circle (the sheet's portrait), `shape="square"` a 64px square with soft corners
  (Homebrew token art). `label` is the caption at its foot. States: empty (upload icon and caption); with art (`square` keeps the caption,
  `token` shows it on hover or focus, and always on touch screens); hover (pointer); focus (2px gold outline); busy (caption stays and
  says so, `…` when empty, input disabled); disabled (not clickable, not-allowed cursor in a disabled `fieldset`).
- Thumbnail (`ui/Thumbnail.tsx`): a 128px wide 16:9 map picture in a card row (the Scenes page), cover-fitted and lazy-loaded, on `panel-2`
  with a `line-soft` border. No image, or one that fails to load: a muted image-off icon.
  In a narrow pane the row's buttons break onto a line below the name, at the right.
- Turn tracker (`vtt/Initiative.tsx`, `ui/TurnPortrait.tsx`, `.turn-order` in `index.css`): a floating card at the top of the map
  (`Overlay placement="top"`), only during a fight, centred. The card is only as tall as its text and buttons. Left to right: round and who acts, one portrait per turn, then
  the GM's previous, next (gold), options, and hide. The portraits hang over the card's bottom edge onto the map; the space between
  and around them lets the pointer through to the map, and popovers open below them. A portrait is a round token
  (a circle with a 2px side-coloured ring) of 52px; the turn that is up is
  72px with a gold ring and is kept in the middle of the row. Side: ring colour plus a badge at the lower left (shield ally, crossed
  swords enemy, dashed circle neutral, people mixed). A bundle carries a gold `×N`, the creatures still standing. A bar
  under the circle holds the HP left (all members together) when the viewer may see it. No art: initials. Everyone at 0 HP: grey with a skull.
  Hidden from players (GM only): dashed ring and an eye-off mark. The row scrolls sideways and fades at an end with more beyond it
  (a thin scrollbar where scroll-driven animations are missing); in a card under 384px it hangs whole from the bottom edge, below
  the round and buttons. Keys: one tab stop, arrows and Home/End move, Enter opens the turn's popover (members, HP, conditions,
  show on the map; for the GM also initiative, order, split, remove). Hidden, it is one button with the round and who acts.
  Outside a fight the GM gets a "Roll initiative" button in its place and players nothing.
- Scene button (`pages/Table.tsx`, GM only, layers icon) in the bottom toolbar: opens the scene dialog (`vtt/SceneSettings.tsx`), which starts with
  the scene picker (`vtt/ScenePicker.tsx`): the scene on the GM's screen (the live one is marked "· live" in the list), a Live chip or
  the name of the scene players are on with "Show to players" (gold), and a new scene's name with Create. Under a rule
  follow the scene's own settings: map and grid on the left; dynamic fog, lighting, then layers (map, grid, tokens, fog;
  one `Checkbox` each) and Delete on the right.
  While players are on another scene the button carries a gold eye-off badge and its tooltip names that scene.
  The Award XP icon button is next to it. The GM's toolbar starts beside the dice button and wraps. With no scene on screen the picker and an "Award XP" button stand in a card under the empty state.
- Tokens tab (`components/Dock.tsx`, GM only, beside the log): the campaign's characters as cards (portrait, name, grip)
  that drag onto the map. With no map on screen the cards do not drag (no grip or hover) and a caption says what to open.
- Toast (`ui/Toast.tsx`): a short message at the bottom of the window, `wax` border and text for an error. `showToast` in the store raises it;
  `components/ToastHost.tsx`, mounted once at the root, shows it on every screen, the lobby and a popped-out sheet included. Do not mount another.
  Screen readers hear it once from the host's own live regions: an error at once (`alert`), others politely (`status`).
- Info tip (`ui/InfoTip.tsx`): a muted `Info` glyph (gold on hover or focus) that shows a `panel-2` text panel on hover or keyboard
  focus; a click or tap pins it until the next press elsewhere. Its name is "Details" and the open text its description. Text only; use it for descriptions that
  would otherwise sit inline (features, options, feats). Beside a name that can truncate it is a sibling of the name, never inside it.
  It never goes inside a button. An option card with a tip is an `interactive`
  `Card` holding a `CardButton` (it covers the whole card, which shows its focus ring) and then the tip; `PickerOption` does this with `info`.
- Disclosure row (`DisclosureCard` in `ui/Disclosure.tsx`; spell, inventory and feature rows): a click anywhere on the card, its open details included,
  opens or closes it. It has the hand pointer and the hover of an interactive card, but no role or tab stop: the `Disclosure` in it is the control for the keyboard and
  screen readers. Controls in the row, disabled ones too, and the menus they open never toggle it; nor does dragging to select text, or a press that dismisses an open menu.
- Feature row (`FeatureRow`, `FeatureHead`, `FeatureUsage`, `UsePips` in `ui/CharacterSheet.tsx`): a disclosure row
  whose header holds a `Disclosure` (muted chevron, gold on hover, that turns a quarter and stays gold while open)
  and, beside it rather than inside it, the usage marker. Markers: `Checkbox` pips (ticked = spent),
  a `NumberStepper` for pools (value = left, then `/ max`), or a stepper plus a gold DC chip; a `label` caption gives the
  recharge (Short rest / Long rest). Markers stay visible when the row is collapsed; using one never toggles the row.
- Schema form (`components/ContentForm.tsx`, used by the Homebrew page): generated from `shared/content.ts`, one control
  per field kind. Short fields (text, number, Dropdown) sit two to a row from 448px of the form's `@container`; long text,
  chip sets, lists and groups take the whole row. Required captions end in ` *`. Multiselect is a row of `Chip`
  toggles (`selected` and `aria-pressed` when on: gold text and border on a lighter ground); free-form lists are removable chips over an input and Add button.
  Optional groups (area of effect, limited uses, spellcasting) are switched on with a `Checkbox` beside their caption and
  sit in a nested card. Repeatable sub-records (features, traits, actions) are nested cards with a disclosure title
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
  Its parts are exported for other parchment entries: `StatBlockFrame` (the ground, a focus stop named by its `label`, the entry's name; `compact` in the log: 12px padding, no focus stop), `StatBlockTitle`,
  `StatBlockTypeLine` (italic line under the title), `StatBlockSource` (source caption), `StatBlockRule` (divider),
  `SectionHeading` and `StatBlockEntry` (run-in name and paragraphs); facts use `KeyValueList`.
  `components/Listings.tsx` builds the spell, item and feature listings from them, for the detail panes and the log alike. The spell detail (`SpellDetail`): title, type line and source; a rule; Casting Time, Range,
  Components and Duration; a rule; Classes; a rule; the description, then At Higher Levels when present.
- Posted listings: an open spell, inventory or feature row of the sheet ends with a small "Post to chat" button (message icon), which stays enabled for
  read-only viewers. The log shows the entry as its author's name over a `compact` listing (`PostedListing`); a toast confirms it, since the log may be out of sight.
- Inventory row (`InventoryRow` in `ui/CharacterSheet.tsx`): a disclosure row whose name line is the `Disclosure`; it opens the item's facts and description across the
  full width of the row; the equipped chip directly after the name, then the base picker, weight, quantity and drop controls, sit beside it and stay visible.
