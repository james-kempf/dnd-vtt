import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { keepSelection } from './modifierClick';
import { Badge, Dices } from './icons';
import { cx } from './cx';
import { Button, TextButton } from './Button';
import { Box, INSET, boxClass } from './Box';
import { Card } from './Card';
import { Chip } from './Chip';
import { Input, type InputProps } from './Input';
import { Checkbox } from './Checkbox';
import { Pill } from './Pill';
import { P, Caption, Label, H2 } from './Text';
import { Column, Row } from './Flex';
import { Grid } from './Grid';
import { StatTile } from './StatTile';
import { TabList } from './Tabs';
import { Disclosure } from './Disclosure';

// Character sheet building blocks. The sheet's layout is set by the Grid/GridItem/Row/Column props in the page;
// these components own the literal class strings for the sheet's card frames, tiles, rows and tabs.

// Sheet cards. A card is a column (its CardFooter sits at the bottom) and never sizes itself: it takes the width of its
// grid cell or stack slot, and `grow` fills the rest of a column stack (a GridItem with `column`).
const SHEET_CARD = {
  base: 'flex flex-col',
  // The card's 12px plus 4px: the 16px sheet inset, 20px at the sides from 1200px of the sheet's container.
  inset: 'p-4 @[1200px]:px-5',
  // No padding: the card's sections carry their own inset (INSET). Clipped to the frame's rounded corners.
  bleed: 'p-0 overflow-hidden',
  grow: 'flex-1 min-h-0',
  // Keeps room for a scrolling panel (the tabbed box) when its cell is short.
  tall: 'min-h-[360px]',
} as const;

/** A sheet card: a framed section that fills its slot. `bleed` drops the padding for cards whose sections set their own. */
export function SheetCard({ grow = false, bleed = false, tall = false, children }: { grow?: boolean; bleed?: boolean; tall?: boolean; children: ReactNode }) {
  return (
    <Card as="section" pad="none" className={cx(SHEET_CARD.base, bleed ? SHEET_CARD.bleed : SHEET_CARD.inset, grow && SHEET_CARD.grow, tall && SHEET_CARD.tall)}>
      {children}
    </Card>
  );
}

/** Centred hint above a card's footer ("Click a save to roll it."). */
export function CardHint({ children }: { children: ReactNode }) {
  return <Caption className="text-center mt-2">{children}</Caption>;
}

// The character's name in the header: an input that reads as a title until focused.
const NAME_INPUT = 'font-display text-lg bg-transparent border-transparent px-0 focus:bg-ink focus:px-2';

export function SheetNameInput(props: Omit<InputProps, 'className'>) {
  return <Input {...props} className={NAME_INPUT} />;
}

/** The race, class, background and alignment line under the name. */
export function SheetSubtitle({ children }: { children: ReactNode }) {
  return <Caption className="capitalize">{children}</Caption>;
}

// Tile caption and value: the sheet's own type steps, smaller and larger than the library scale.
const TILE_TYPE = {
  label: 'label text-[9px]',
  oneLine: 'leading-none',
  twoLine: 'text-center leading-[11px]',
  parch: 'text-parch',
  value: 'font-display stat-num text-parch text-[1.7rem] leading-none',
} as const;

/** Caption on a tile or a sheet row: small, uppercase, display face. `twoLine` centres a caption split by LineBreak. */
export function TileLabel({ tone = 'muted', twoLine = false, children }: { tone?: 'muted' | 'parch'; twoLine?: boolean; children: ReactNode }) {
  return <span className={cx(TILE_TYPE.label, twoLine ? TILE_TYPE.twoLine : TILE_TYPE.oneLine, tone === 'parch' && TILE_TYPE.parch)}>{children}</span>;
}

/** Tile value: the big number in a stat tile. */
export function TileValue({ children }: { children: ReactNode }) {
  return <span className={TILE_TYPE.value}>{children}</span>;
}

// Ability score on the bottom edge of its tile.
export function ScoreBadge({ value }: { value: ReactNode }) {
  return <span className="absolute -bottom-[6px] inset-x-2 h-[22px] rounded-full border border-line bg-panel-2 text-center text-sm leading-[20px] stat-num text-parch">{value}</span>;
}

/** Inspiration mark: a square that lights gold when the hero is inspired. */
export function InspirationMark({ on }: { on: boolean }) {
  return (
    <span className={`grid place-items-center h-6 w-6 rounded-sm border ${on ? 'border-gold bg-gold/20 text-gold' : 'border-line text-muted'}`}>
      <Badge size="sm" />
    </span>
  );
}

/** Armor tile: armor class, captioned with its source (cut short, the full text on hover). Built like the vitals tiles. */
export function ArmorTile({ ac, source }: { ac: number; source: string }) {
  return (
    <StatTile
      top={<Label>Armor</Label>}
      value={<H2>{ac}</H2>}
      bottom={<Caption className="max-w-full truncate" title={source}>{source || 'Class'}</Caption>} />
  );
}

/** A stacked block inside the combat card. */
export function SheetSection({ children }: { children: ReactNode }) {
  return <Column gap="sm" className={cx(INSET, 'py-2 min-w-0')}>{children}</Column>;
}

// The active list is always exactly two chip lines tall (a chip is ~24px, plus the 4px gap), whether it holds nothing,
// one chip or many, so adding or removing a condition never changes the card's height. Past two lines it scrolls.
// `content-start` keeps the chip lines packed at the top instead of stretched over the fixed height.
const CONDITIONS = {
  list: 'h-[52px] content-start overflow-y-auto',
  // Portalled to <body> with fixed position (like Dropdown and ColorPicker): it floats over the page without
  // lengthening it, so opening it never adds a scrollbar or reflows the sheet.
  panel: 'fixed z-[70] w-72 panel-2 p-3 shadow-2xl',
} as const;

const PANEL_GAP = 4;
const PANEL_EDGE = 8;

/** Active conditions: a wrapping row of chips at a fixed two-line height. */
export function ConditionList({ children }: { children: ReactNode }) {
  return <Row wrap gap="xs" align="start" className={CONDITIONS.list}>{children}</Row>;
}

/**
 * Condition picker: a text button with a constant label that toggles a floating panel of option chips. The panel opens
 * under the button, right-aligned to it (above when there is no room below), and follows it on scroll and resize.
 * Escape closes it and returns focus to the button; a press outside closes it.
 */
export function ConditionPicker({ label, children }: { label: string; children: ReactNode }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!r || !panel) return;
      const w = panel.offsetWidth, h = panel.offsetHeight;
      const left = Math.min(Math.max(PANEL_EDGE, r.right - w), window.innerWidth - w - PANEL_EDGE);
      const down = r.bottom + PANEL_GAP + h <= window.innerHeight - PANEL_EDGE || r.top < window.innerHeight - r.bottom;
      setPos(down ? { left, top: r.bottom + PANEL_GAP } : { left, bottom: window.innerHeight - r.top + PANEL_GAP });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open]);

  return (
    <>
      <TextButton ref={triggerRef} onClick={() => { if (!open) setPos({ visibility: 'hidden' }); setOpen(o => !o); }}>{label}</TextButton>
      {open && createPortal(
        <div ref={panelRef} className={cx(CONDITIONS.panel, boxClass({ maxHeight: 'popover', scroll: 'y' }))} style={pos}>
          <Row wrap gap="xs">{children}</Row>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Death saves: three success and three failure boxes, and a death save roll. */
export function DeathSaves({ successes, failures, onChange, onRoll }: {
  successes: number; failures: number; onChange: (kind: 'successes' | 'failures', value: number) => void; onRoll: (e: MouseEvent) => void;
}) {
  return (
    <Row wrap gap="sm">
      <TileLabel>Death</TileLabel>
      <Row as="span" gap="xs">{[0, 1, 2].map(i => <Checkbox key={`s${i}`} checked={successes > i} onChange={e => onChange('successes', e.target.checked ? i + 1 : i)} />)}</Row>
      <Row as="span" gap="xs">{[0, 1, 2].map(i => <Checkbox key={`f${i}`} checked={failures > i} onChange={e => onChange('failures', e.target.checked ? i + 1 : i)} />)}</Row>
      <Button type="button" variant="ghost" size="sm" icon onClick={onRoll} onMouseDown={keepSelection} title="Roll death save">
        <Dices size="sm" />
      </Button>
    </Row>
  );
}

/** One spell-slot level: a card with its pips. Pips toggle used or free; `used` is the count spent. */
export function SlotLevel({ level, max, used, left, onToggle }: {
  level: number; max: number; used: number; left: number; onToggle: (index: number, wasUsed: boolean) => void;
}) {
  return (
    <Card surface="inset" textCenter>
      <Caption className="uppercase">L{level}</Caption>
      <div className="flex flex-wrap justify-center gap-0.5 mt-1">
        {Array.from({ length: max }).map((_, k) => {
          const wasUsed = k < used;
          return (
            <button key={k} type="button"
              onClick={() => onToggle(k, wasUsed)}
              className={`relative h-3.5 w-3.5 rounded-sm border before:absolute before:-inset-2 before:content-[''] ${wasUsed ? 'bg-ink border-line' : 'bg-gold border-gold-deep'} transition-colors`} />
          );
        })}
      </div>
      <Caption numeric className="mt-1">{left}/{max}</Caption>
    </Card>
  );
}

/** Grid of the six saving throws: fills by column, three rows (two columns of pills); one column of six below a
 *  288px sheet container (`@2xs`), where two pills do not fit side by side. */
export function SavesGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-flow-col grid-rows-6 @2xs:grid-rows-3 gap-x-2 gap-y-[13px] content-start">{children}</div>;
}

/** Saving throw as a pill: proficiency dot, ability, modifier. Clicking rolls the save. */
export function SavePill({ ability, value, proficient, onClick }: {
  ability: string; value: string; proficient: boolean; onClick: (e: MouseEvent) => void;
}) {
  return (
    <Pill onClick={onClick} onMouseDown={keepSelection}>
      <span className={`h-3 w-3 shrink-0 rounded-full border ${proficient ? 'border-gold bg-gold' : 'border-line'}`} />
      <span className="label text-parch text-[10px] w-7">{ability}</span>
      <span className="ml-auto stat-num text-xs text-center px-1 py-px">{value}</span>
    </Pill>
  );
}

/** Stack of passive senses. */
export function SenseList({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-[13px]">{children}</div>;
}

/** Passive sense: its value in a square, its name in a pill that tucks under it. */
export function SenseRow({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex items-center">
      <span className="relative z-10 w-[35px] h-5 shrink-0 grid place-items-center rounded-sm border border-line bg-well stat-num text-sm">{value}</span>
      <span className="-ml-2 flex-1 h-[26px] rounded-full border border-line-soft bg-panel-2 pl-4 pr-2 flex items-center label text-[10px] text-parch">Passive {name}</span>
    </div>
  );
}

/** A group of proficiencies: its caption, then the list (or None). */
export function ProfileGroup({ label, items }: { label: string; items: string[] }) {
  return (
    <div className="space-y-0.5 pb-2 border-b border-line-soft last:border-0 text-sm">
      <Label>{label}</Label>
      <P tone="soft" className="capitalize">{items.length ? items.join(', ') : <P as="span" tone="muted">None</P>}</P>
    </div>
  );
}

// Skills table columns: proficiency, modifier, name, expertise, bonus.
const SKILL_GRID = 'grid grid-cols-[22px_32px_minmax(0,1fr)_auto_29px] items-center gap-x-0';

export function SkillHeader() {
  return (
    <div className={`${SKILL_GRID} pb-1 border-b border-line text-[9px] label`}>
      <span className="text-center">Prof</span><span className="pl-[13px]">Mod</span><span className="pl-4">Skill</span><span /><span className="text-center">Bonus</span>
    </div>
  );
}

/** One skill row. The dot toggles proficiency, the name rolls the check, the chip toggles expertise. */
export function SkillRow({ name, ability, proficient, expertise, valueText, onProficiency, onExpertise, onRoll }: {
  name: string; ability: string; proficient: boolean; expertise: boolean; valueText: string;
  onProficiency: () => void; onExpertise: () => void; onRoll: (e: MouseEvent) => void;
}) {
  return (
    <li className={`${SKILL_GRID} h-[25.7px] border-b border-line-soft text-sm`}>
      <button type="button" className={`relative justify-self-center h-3.5 w-3.5 rounded-full border grid place-items-center before:absolute before:-inset-2 before:content-[''] ${proficient ? 'border-gold' : 'border-line'}`}
 onClick={onProficiency}>
        {proficient && <span className={`h-1.5 w-1.5 rounded-full ${expertise ? 'bg-gold' : 'bg-gold-deep'}`} />}
      </button>
      <span className="pl-[13px] text-[11px] text-muted uppercase stat-num">{ability}</span>
      <button type="button" className="pl-4 text-left truncate text-parch/90 hover:text-gold" onClick={onRoll} onMouseDown={keepSelection}>{name}</button>
      {proficient ? (
        <Chip as="button" type="button" tone={expertise ? 'gold' : 'muted'} className="justify-self-end uppercase tracking-wider" pressed={expertise} onClick={onExpertise}>x2</Chip>
      ) : <span />}
      <span className="justify-self-end h-5 w-[29px] grid place-items-center border border-line rounded-sm bg-well stat-num text-xs">{valueText}</span>
    </li>
  );
}

// The combat card fills its grid track (the page lays it out beside the initiative and armor tiles). It is its own
// container: its two sections sit side by side from 384px of the card's width (`@sm`) and stack below it, ruled apart
// either way.
const COMBAT_CARD = {
  frame: '@container',
  sections: 'grid h-full divide-y divide-line-soft @sm:grid-cols-2 @sm:divide-x @sm:divide-y-0',
} as const;

/** Exhaustion, death saves and conditions: the card in the combat strip. Children are its SheetSections. */
export function CombatCard({ children }: { children: ReactNode }) {
  return (
    <Card as="section" pad="none" className={COMBAT_CARD.frame}>
      <div className={COMBAT_CARD.sections}>{children}</div>
    </Card>
  );
}

/** Heading line of the attacks list: a caption, then the spell attack beside it when there is one. */
export function AttackHeader({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-baseline gap-x-3">{children}</div>;
}

/** Section bar of the tabbed box. Its tabs are the box's title. */
export function SheetTabBar({ label, children }: { label: string; children: ReactNode }) {
  return <TabList variant="underline" className={`${INSET} pt-3 overflow-x-auto`}>{children}</TabList>;
}

/** Chip row under the tab bar for the spell list filter. */
export function SpellFilter({ label, children }: { label: string; children: ReactNode }) {
  return <div className={`flex gap-1 ${INSET} pt-2`}>{children}</div>;
}

/** Scroll region of the tabbed box: the active tab's panel. */
export function SheetPanel({ id, labelledBy, children }: { id: string; labelledBy: string; children: ReactNode }) {
  return <div id={id} className={`flex-1 min-h-0 overflow-y-auto ${INSET} py-3`}>{children}</div>;
}

// Hit points card: heal and damage on the left, current and max in the middle, temp on the right.
const HP_TONE = { parch: 'text-parch', gold: 'text-gold', enemy: 'text-enemy' } as const;

export function HitPointsCard({ current, max, temp, amount, tone, onAmount, onHeal, onHurt, onStep, onCurrent, onTemp }: {
  current: number; max: number; temp: number; amount: number; tone: keyof typeof HP_TONE;
  /** Numbers come back as typed (0 for an empty or invalid entry); the owner clamps them. */
  onAmount: (n: number) => void; onHeal: () => void; onHurt: () => void; onStep: (delta: number) => void;
  onCurrent: (n: number) => void; onTemp: (n: number) => void;
}) {
  return (
    <Card>
      <Row gap="md">
        <Column gap="none">
          <Button type="button" size="sm" block onClick={onHeal}>Heal</Button>
          <Input type="number" align="center" numeric min={0} value={amount} onChange={e => onAmount(Number(e.target.value) || 0)} />
          <Button type="button" size="sm" block onClick={onHurt}>Hurt</Button>
        </Column>
        <Column grow>
          <Grid columns="minmax(0, 1fr) max-content max-content minmax(0, 1fr)" gap="sm" align="center">
            <Caption className="text-center">Current</Caption>
            <span />
            <Caption className="text-center">Max</Caption>
            <Caption className="text-center">Temp</Caption>
            <Input type="number" align="center" numeric min={0} max={max} value={current} onChange={e => onCurrent(Number(e.target.value) || 0)} />
            <P tone="muted" className="text-center">/</P>
            <P tone="muted" className="text-center">{max}</P>
            <Input type="number" align="center" numeric value={temp} onChange={e => onTemp(Number(e.target.value) || 0)} />
          </Grid>
          <Label className="text-center">Hit points</Label>
        </Column>
      </Row>
    </Card>
  );
}

/** Roll button inside an attack row: the to-hit bonus (attack) or the damage dice (damage). */
export function RollChip({ kind, onClick, children }: {
  kind: 'attack' | 'damage'; onClick: (e: MouseEvent) => void; children: ReactNode;
}) {
  const cls = kind === 'attack'
    ? 'stat-num border border-line rounded-sm bg-well px-2 py-0.5 hover:text-gold hover:border-gold-deep'
    : 'stat-num border border-gold-deep rounded-sm bg-well px-2 py-0.5 text-gold hover:border-gold text-left';
  return <button type="button" className={cls} onClick={onClick} onMouseDown={keepSelection}>{children}</button>;
}

/** Inventory line: a bordered row that wraps its controls. */
export function InventoryRow({ children }: { children: ReactNode }) {
  return <Card as="li" surface="inset" className="px-2.5 py-1.5 flex flex-wrap items-center gap-2 gap-y-1 text-sm">{children}</Card>;
}

/** Disclosure that opens a spell's description. */
export function SpellDisclosure({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return <Disclosure open={open} onClick={onClick}>{children}</Disclosure>;
}

/** One feature on the Features & Traits tab: a bordered row. The header line holds the disclosure and the
 *  usage marker side by side (never nested), so using a marker does not open or close the row. */
export function FeatureRow({ children }: { children: ReactNode }) {
  return <Card as="li" surface="inset" className="px-2.5 py-1.5 text-sm">{children}</Card>;
}

/** Header line of a FeatureRow: the disclosure, then the usage marker, wrapping below on a narrow pane. */
export function FeatureHead({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{children}</div>;
}

/** Disclosure that opens a feature's description: a chevron (turns a quarter when open) and the name line. */
export function FeatureDisclosure({ open, controls, onClick, children }: { open: boolean; controls: string; onClick: () => void; children: ReactNode }) {
  return (
    <Disclosure variant="feature" open={open} controls={controls} onClick={onClick}>
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{children}</span>
    </Disclosure>
  );
}

/** Usage marker beside a feature: the control (pips or a counter) and its recharge caption. */
export function FeatureUsage({ label, recharge, children }: { label: string; recharge: ReactNode; children: ReactNode }) {
  return (
    <div className="ml-auto flex items-center gap-2">
      {children}
      <span className="label text-[9px] text-muted whitespace-nowrap">{recharge}</span>
    </div>
  );
}

/** One checkbox per use; a ticked box is a spent use. Ticking box k spends uses up to k; clearing it gives back k and above. */
export function UsePips({ name, max, used, onChange }: { name: string; max: number; used: number; onChange: (used: number) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {Array.from({ length: max }, (_, k) => (
        <Checkbox key={k} checked={k < used}
          onChange={() => onChange(k < used ? k : k + 1)} />
      ))}
    </span>
  );
}

/** Option in the spell picker: a bordered row that shows the chosen state. */
export function PickerOption({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Card as="button" surface="row" selected={on} onClick={onClick}
      className={cx('w-full text-left text-sm px-2 py-1 transition-colors', on ? 'text-gold' : 'text-parch hover:bg-panel-3')}>
      {children}
    </Card>
  );
}
