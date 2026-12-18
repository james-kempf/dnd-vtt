# Research findings (source: plan 20261217-ui-component-params, gem-researcher)

Scanner used: /tmp/claude-1000/s/022765186525/scratchpad/props.py (regex JSX prop counter; Text counts include ~6 Konva <Text> false positives in vtt/MapCanvas.tsx).
Paths relative to client/src.

## Bug
- pages/Sheet.tsx:608 `<Row pad-b="2">` — not a Row prop; leaks to DOM, padding never applied.

## Inventory / usage
- Box ui/Box.tsx:74-110: pad(Pad|page|inset|window|sheetEdge) padX padY padTop padRight fill minHeight0 sticky block minWidth0 centered relative scroll(x|y|both|wideY) maxHeight(list|picker|popover|chips) measure(md|lg|narrow|sheet) enter height(full|screen|minFull) mt('1'..'8') mb('1'|'4'|'6') container width('14') textRight textCenter textLeft column gap('1'..'6') as disabled. 49 calls. Used: column 21, gap 20, measure 6, scroll 6, pad 5, minWidth0 5, container 4, mt 4, maxHeight 3, height 3, fill 3; textCenter/enter/mb 1-2. Unused: padX, padY, sticky, block, centered, textLeft, pad=page/inset/sheetEdge, measure=narrow/sheet, scroll=wideY, maxHeight=chips. padTop/padRight/width='14'/textRight 1 use each.
- Card ui/Card.tsx:25-33: tone(raised|raisedSelected|inset|row|rowSelected|choice|choiceOn) default raised, interactive, as, type + BoxStyle minus padding (base p-3). 52 calls. tone inset 29; Selected/On only via ternaries (raised/raisedSelected x3, choice/choiceOn x3, row/rowSelected x2). as=button 10, interactive 8, block 7, textLeft 7, column 13, gap 13, className 16 (mostly padding/flex overrides). Unused Box props on Card: fill, minWidth0, centered, relative, scroll, maxHeight, width, textRight, mb.
- Duplicate: `<Card as="button" type="button" interactive block textLeft tone={active?'raisedSelected':'raised'}>` at pages/Spells.tsx:116, pages/Bestiary.tsx:153, pages/Homebrew.tsx:292.
- Row/Column ui/Flex.tsx:14-74: gap(none|0.5|xs|1.5|sm|md|lg) default sm; align (Row default center, Column stretch); justify(start|center|end|space-between|space-around|space-evenly); wrap (Row); grow(bool|1-4); basis; as. Row 83 calls: gap md26 sm24 1.5x11 xs10; align=center explicit 23 (redundant). Column 59: gap sm14 md12 none11 xs10 lg4 0.5x1. Unused: justify=space-evenly, align=baseline, grow 3/4.
- Grid ui/Grid.tsx:107-131: columns, tracks, gap(none|xs|sm|2.5|md|lg), columnGap(0 uses), rowGap(1), align, justify(0), as. GridItem :147-157 colSpan, rowSpan(0), horizontalAlignment(0), verticalAlignment(0).
- Text ui/Text.tsx:67-87: mt mb measure mr size(...|base) tone(default|parch|parch90|parch85|muted|faint|gold|enemy|wax) font leading(...|'11') numeric truncate capitalize uppercase nowrap center block underline. Unused: underline, tone=wax, size=base. Once: mr, measure, leading=11. Label: as="p" 20/22. Heading: font=display 5/6 but default body (Text.tsx:140).
- List/ListItem ui/Lists.tsx accept full TextStyle; only size/tone used on ListItem (2 each); List gap(none|1|1.5|2|3|4|5|6) used 8.
- Button ui/Button.tsx:35-47: variant(default|gold|ghost|danger) size(md|sm|sm-tight|icon|icon-sm) block pressed selfEnd fill className. selfEnd 0, fill 0 on Button (1 on LinkButton), sm-tight 1, pressed 1, className 9 (flex-1 x2 dup of fill; 'mb-1 h-10 w-10 p-0' dup of size=icon).
- Chip ui/Chip.tsx:24-36: tone(plain|muted|gold|selected|ally|enemy) interactive size numeric capitalize spaced as type. `on?'selected':'plain'` 8+, interactive={!on} 7; className="shrink-0" 8 (Spells.tsx:123-124, Bestiary.tsx:163-164, Homebrew.tsx:299-300,398); spaced 2, capitalize 1.
- Input ui/Input.tsx:38-49: numeric align width(full|fill|11|12|14|20|24|28|32|36|44) scale(default|compact|base|xs) tone(default|title|hpAmount|hpValue|temp|currency) leadingIcon. hpValue 0 uses (CharacterSheet HitPointsCard copies classes into raw <input className="input h-8 w-11 ...">). scale xs 0. className="w-20" x2 bypasses width. Dropdown ui/Dropdown.tsx:20-34 scale used once.
- Segmented size(sm|md|lg). NumberStepper size(sm|md) all 10 sized = sm. Avatar size+tone required, as=span 4/5. ImageUpload `url` vs Avatar `src`. Dialog size(md|wide) wide 3. Toast tone(info|error). Icon tone+shrink 3 uses vs ~120 raw lucide size={N} (14x34, 13x25, 15x19, 28x15, 16x10, 12x7, + 11/17/18/20/30).
- Layout ui/Layout.tsx: Toolbar(align start|end|between) vs Row justify; TwoColumn ratio 'list' 0 uses; SearchBar responsive 'viewport' 0 uses; Centered pad=8 0 uses.
- Table ui/Table.tsx only in Sheet.tsx.
- ariaLabel (non-native) on StatTile ui/StatTile.tsx:16-25, CharacterSheet InitiativeTile:73, SavePill:157, RollChip:299. SheetSection:95 innerRef. SheetCard `size` holds slot names.
- Repeated inline UI: SearchInput 'Search by name' + Escape-to-clear in Scenes.tsx:39, Spells, Bestiary.tsx:121, Homebrew.tsx:248; catalogue TwoColumn/SearchBar/list/pane frame in Spells/Bestiary/Homebrew; 'border-t border-line-soft pt-3/4' Homebrew.tsx:420 + ContentForm Field; disclosure button ContentForm.tsx:301-304 vs CharacterSheet FeatureDisclosure/SpellDisclosure; key/value grid Spells.tsx:176-180 vs StatBlock sb-* rows; thumbnail frame Scenes.tsx:92.
- Raw className hotspots: components/Dock.tsx 35, components/StatBlock.tsx 35, vtt/TokenMenu.tsx 18, vtt/Initiative.tsx 17, components/Shell.tsx 14, vtt/SceneSettings.tsx 13, components/DiceOverlay.tsx 10.
- Convention: literal-class lookup tables per component (Tailwind scanning) + *Class() helpers (boxClass, textClass, buttonClass) reused by Card, Lists, Table, ColorPicker, Dock. Keep classes literal; update helpers with components.

## Shared vocabulary (APPROVED by user, "use the suggested scaling")
- Space (gap/pad/stack on Box, Card, Row, Column, Grid, List, Section, Centered, mt/mb): 'none'|'xs'(4px)|'sm'(8px)|'md'(12px)|'lg'(16px)|'xl'(24px)|'2xl'(32px). Fold off-scale: 0.5 -> xs, 1.5 -> xs, 2.5 -> sm, 5(20px) -> lg; numeric Box/List gaps map by px to nearest step.
- Size: 'sm'|'md'|'lg' everywhere (Button, Chip, Segmented, NumberStepper, Avatar, Textarea, Dialog md|lg replacing wide, Input/Dropdown `size` replacing `scale`). Button icon-only => `icon` boolean.
- Variant = emphasis: default|primary(was gold)|ghost|danger.
- Tone = text colour only: default|muted|soft(merges parch90/parch85/faint)|parch|gold|enemy|ally.
- Card: surface(raised|inset|row|choice) + `selected` boolean.
- State: `selected` boolean on Card, Chip, Tab, StatTile, Button (replaces pressed and *Selected/*On tones). `interactive` derived from onClick/as=button. `disabled`.
- Alignment: align (cross) / justify (main) everywhere; Toolbar align->justify; GridItem alignment props -> justifySelf/alignSelf (or delete, 0 uses).
- Width: block = w-full only; grow = flex-grow (Box fill, Button fill, Input width=fill -> grow).
- ARIA: native aria-label and ref.

## Per-component reductions
Box ~27 -> ~12 props (delete unused; fold 1-use props into className/tokens; mt/mb as Space). Card: surface, selected, interactive, as, pad(Space default md), className + needed layout; as=button implies type=button, block, textLeft. Row/Column: Space gap; drop space-evenly, baseline, grow 3/4. Grid: drop columnGap; GridItem drop rowSpan + alignment props. Text: drop underline, wax, base, leading '11' (tile token); collapse parch90/85/faint -> soft. Label default as='p'. Heading default font='display'. List/ListItem drop TextStyle passthrough except size/tone. Button: drop selfEnd, sm-tight; icon boolean; gold->primary. Chip: selected boolean, interactive derived, shrink-0 default, drop spaced/capitalize. Input: tone -> layout variant + width; delete hpValue but make HitPointsCard use Input; scale->size; drop scale xs and unused widths 11/12/14/28. NumberStepper default sm. Avatar default as='span', defaults for size/tone. ImageUpload url->src. ariaLabel->aria-label. SheetSection innerRef->ref. SheetCard size->slot. Layout: delete TwoColumn 'list', SearchBar 'viewport', Centered pad 8. Icon: adopt for lucide sites with size sm(13/14)|md(15/16)|lg(28), or delete.

## New shared components
(a) Card selected for catalogue list button (Spells/Bestiary/Homebrew) + LevelUp/Builder/Sheet pairs. (b) SearchInput onClear (Escape) x4 + catalogue frame. (c) Disclosure (ContentForm + CharacterSheet). (d) KeyValueList (Spells + StatBlock). (e) Divider horizontal / Section ruled for top-rule pattern. (f) MediaFrame (Scenes thumbnail, Avatar, ImageUpload).

## Migration order (lowest risk first)
1. Fix Sheet.tsx:608; delete 0-use props/values.
2. Defaults to match usage; strip redundant explicit props (~70 sites).
3. Renames (~17 sites).
4. Selection state -> `selected` (~30 sites; visual check).
5. Space vocabulary (~190 sites; codemod with value map).
6. Input tone->variant + HitPointsCard; Button icon; Text tone collapse.
7. Extract new shared components.
8. Hotspots onto ui API: Dock, StatBlock, TokenMenu, Initiative, Shell, SceneSettings, DiceOverlay.
