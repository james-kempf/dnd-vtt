import type { ReactNode, Ref } from 'react';
import { ChevronRight, Dices, Sparkles } from 'lucide-react';
import { cx } from './cx';
import { Button } from './Button';
import { INSET } from './Box';
import { Card } from './Card';
import { Chip } from './Chip';
import { Input } from './Input';
import { Checkbox } from './Checkbox';
import { Pill } from './Pill';
import { Label, Text } from './Text';
import { Column as Col, Row } from './Flex';
import { StatTile } from './StatTile';
import { TabList } from './Tabs';

// Character sheet building blocks. The sheet's layout is set by the Row/Column/Grid props in the page;
// these components own the literal class strings for the sheet's card frames, tiles, rows and tabs.
// Layout values (the 1200px container breakpoint, 280/616 tracks, 12px gaps) are fixed here on purpose.

// Each card size owns its full padding and box model, so no size relies on class order to win.
const CARD_SIZE = {
  header: `flex flex-wrap items-center gap-x-4 gap-y-2 ${INSET} py-3 @[1200px]:h-[100px] @[1200px]:py-0`,
  // Below 1200px the readout and Temp wrap onto a second line, so the tile grows instead of clipping.
  hp: `flex flex-wrap items-stretch gap-x-3.5 gap-y-2 min-h-[95px] w-full shrink-0 ${INSET} py-2 @[1200px]:h-[95px] @[1200px]:w-[316px] @[1200px]:flex-nowrap`,
  saves: `flex flex-col ${INSET} py-4 @[1200px]:h-[200px]`,
  senses: `flex flex-col ${INSET} py-4 @[1200px]:h-[200px]`,
  proficiencies: `flex flex-col min-h-0 flex-1 ${INSET} py-4`,
  skills: `flex flex-col min-h-0 ${INSET} py-4 @[1200px]:h-full`,
  combat: 'grid grid-cols-1 divide-y divide-line-soft @[1200px]:grid-cols-2 @[1200px]:divide-x @[1200px]:divide-y-0 grow basis-0 min-w-[min(280px,100%)]',
  tabs: 'flex flex-col flex-1 min-h-[360px] overflow-hidden @[1200px]:min-h-0',
} as const;

export type SheetCardSize = keyof typeof CARD_SIZE;

/** A sheet card frame. Padding and box model come from its size; the frame comes from the panel token. */
export function SheetCard({ size, children }: { size: SheetCardSize; children: ReactNode }) {
  return <Card as="section" className={CARD_SIZE[size]}>{children}</Card>;
}

// The sheet's root: a fieldset (so the whole sheet is disabled for read-only viewers), 12px apart.
const FRAME = 'enter mx-auto w-full max-w-[1200px] min-w-0 p-3 md:p-4 @[1200px]:p-0 @[1200px]:pb-1.5 @[1200px]:h-[max(967px,calc(100dvh-3rem))]';

export function SheetFrame({ disabled, label, children }: { disabled: boolean; label: string; children: ReactNode }) {
  return (
    <Col as="fieldset" disabled={disabled} aria-label={label} gap="md" className={FRAME}>{children}</Col>
  );
}

/** Caption on a tile or a sheet row: small, uppercase, display face. */
export function TileLabel({ children }: { children: ReactNode }) {
  return <Label size="tile" leading="none">{children}</Label>;
}

/** Tile value: the big number in a stat tile. */
export function TileValue({ children }: { children: ReactNode }) {
  return <Text as="span" size="value" font="display" numeric tone="parch">{children}</Text>;
}

// Ability score on the bottom edge of its tile.
export function ScoreBadge({ value }: { value: ReactNode }) {
  return <span className="absolute -bottom-[6px] inset-x-2 h-[22px] rounded-full border border-line bg-panel-2 text-center text-sm leading-[20px] stat-num text-parch">{value}</span>;
}

/** Inspiration mark: a square that lights gold when the hero is inspired. */
export function InspirationMark({ on }: { on: boolean }) {
  return (
    <span className={`grid place-items-center h-6 w-6 rounded-sm border ${on ? 'border-gold bg-gold/20 text-gold' : 'border-line text-muted'}`}>
      <Sparkles size={13} />
    </span>
  );
}

/** Initiative tile: its value is a button that rolls initiative. */
export function InitiativeTile({ value, onRoll, ariaLabel }: { value: string; onRoll: () => void; ariaLabel: string }) {
  return (
    <StatTile className="justify-start gap-3.5"
      top={<TileLabel>Initiative</TileLabel>}
      value={<Card as="button" type="button" tone="inset" interactive className="w-[60px] h-[30px] grid place-items-center font-display text-lg stat-num text-parch" onClick={onRoll} aria-label={ariaLabel}>{value}</Card>} />
  );
}

/** Armor tile: armor class with its source underneath, captioned Class. */
export function ArmorTile({ ac, source }: { ac: number; source: string }) {
  return (
    <StatTile
      top={<TileLabel>Armor</TileLabel>}
      value={<>
        <span className="font-display text-2xl leading-none stat-num text-parch">{ac}</span>
        <span className="max-w-full truncate text-[9px] leading-none text-muted" title={source}>{source}</span>
      </>}
      bottom={<TileLabel>Class</TileLabel>} />
  );
}

/** A stacked block inside the combat card. It scrolls on its own from 1200px up. */
export function SheetSection({ wideScroll = false, relative = false, innerRef, children }: { wideScroll?: boolean; relative?: boolean; innerRef?: Ref<HTMLDivElement>; children: ReactNode }) {
  return (
    <div ref={innerRef} className={cx(INSET, 'py-2 min-w-0 flex flex-col gap-1.5', wideScroll && '@[1200px]:min-h-0 @[1200px]:overflow-y-auto', relative && 'relative')}>
      {children}
    </div>
  );
}

/** Wraps active conditions: a row of chips that wraps, with a scroll cap below 1200px. */
export function ConditionList({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap gap-1 max-h-[52px] overflow-y-auto @[1200px]:flex-1 @[1200px]:min-h-0">{children}</div>;
}

/** Condition picker that opens over the combat card. */
export function ConditionPopover({ label, children }: { label: string; children: ReactNode }) {
  return <Card tone="inset" className="absolute z-20 right-2 top-full mt-1 w-72 max-h-64 overflow-y-auto p-2 flex flex-wrap gap-1 shadow-2xl" role="group" aria-label={label}>{children}</Card>;
}

/** Death saves: three success and three failure boxes, and a death save roll. */
export function DeathSaves({ successes, failures, onChange, onRoll }: {
  successes: number; failures: number; onChange: (kind: 'successes' | 'failures', value: number) => void; onRoll: () => void;
}) {
  return (
    <div role="group" aria-label="Death saves" className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
      <TileLabel>Death</TileLabel>
      <span className="flex gap-1">{[0, 1, 2].map(i => <Checkbox key={`s${i}`} aria-label={`Success ${i + 1}`} checked={successes > i} onChange={e => onChange('successes', e.target.checked ? i + 1 : i)} />)}</span>
      <span className="flex gap-1">{[0, 1, 2].map(i => <Checkbox key={`f${i}`} aria-label={`Failure ${i + 1}`} checked={failures > i} onChange={e => onChange('failures', e.target.checked ? i + 1 : i)} />)}</span>
      <Button type="button" variant="ghost" size="sm-tight" onClick={onRoll} aria-label="Roll death save" title="Roll death save">
        <Dices size={13} />
      </Button>
    </div>
  );
}

/** One spell-slot level: a card with its pips. Pips toggle used or free; `used` is the count spent. */
export function SlotLevel({ level, max, used, left, onToggle }: {
  level: number; max: number; used: number; left: number; onToggle: (index: number, wasUsed: boolean) => void;
}) {
  return (
    <Card tone="inset" pad="2" textCenter>
      <Text size="micro" tone="muted" uppercase>L{level}</Text>
      <div className="flex flex-wrap justify-center gap-0.5 mt-1">
        {Array.from({ length: max }).map((_, k) => {
          const wasUsed = k < used;
          return (
            <button key={k} type="button" aria-pressed={wasUsed} aria-label={`Level ${level} slot ${k + 1}`}
              onClick={() => onToggle(k, wasUsed)}
              className={`relative h-3.5 w-3.5 rounded-sm border before:absolute before:-inset-2 before:content-[''] ${wasUsed ? 'bg-ink border-line' : 'bg-gold border-gold-deep'} transition-colors`} />
          );
        })}
      </div>
      <Text size="micro" tone="muted" numeric mt="0.5">{left}/{max}</Text>
    </Card>
  );
}

/** Grid of the six saving throws: fills by column, three rows. */
export function SavesGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-flow-col grid-rows-3 gap-x-2 gap-y-[13px] content-start">{children}</div>;
}

/** Saving throw as a pill: proficiency dot, ability, modifier. Clicking rolls the save. */
export function SavePill({ ability, value, proficient, onClick, ariaLabel }: {
  ability: string; value: string; proficient: boolean; onClick: () => void; ariaLabel: string;
}) {
  return (
    <Pill onClick={onClick} aria-label={ariaLabel}>
      <span className={`h-3 w-3 shrink-0 rounded-full border ${proficient ? 'border-gold bg-gold' : 'border-line'}`} aria-hidden />
      <span className="label text-parch text-[10px] w-7">{ability}</span>
      <span className="ml-auto stat-num text-xs min-w-[2.25rem] text-center border border-line rounded-sm px-1 py-px">{value}</span>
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
      <Label size="micro" as="p">{label}</Label>
      <Text tone="parch90" capitalize leading="snug">{items.length ? items.join(', ') : <Text as="span" tone="muted">None</Text>}</Text>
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
  onProficiency: () => void; onExpertise: () => void; onRoll: () => void;
}) {
  return (
    <li className={`${SKILL_GRID} h-[25.7px] border-b border-line-soft text-sm`}>
      <button type="button" className={`relative justify-self-center h-3.5 w-3.5 rounded-full border grid place-items-center before:absolute before:-inset-2 before:content-[''] ${proficient ? 'border-gold' : 'border-line'}`}
        aria-pressed={proficient} aria-label={`${name} proficiency`} onClick={onProficiency}>
        {proficient && <span className={`h-1.5 w-1.5 rounded-full ${expertise ? 'bg-gold' : 'bg-gold-deep'}`} />}
      </button>
      <span className="pl-[13px] text-[11px] text-muted uppercase stat-num">{ability}</span>
      <button type="button" className="pl-4 text-left truncate text-parch/90 hover:text-gold" onClick={onRoll}>{name}</button>
      {proficient ? (
        <Chip as="button" type="button" tone={expertise ? 'gold' : 'muted'} interactive={!expertise} className="justify-self-end uppercase tracking-wider" aria-pressed={expertise} aria-label={`${name} expertise`} onClick={onExpertise}>x2</Chip>
      ) : <span />}
      <span className="justify-self-end h-5 w-[29px] grid place-items-center border border-line rounded-sm bg-well stat-num text-xs">{valueText}</span>
    </li>
  );
}

/**
 * The top row of the combat card's strip: initiative, armor and the combat card. 95px tall from 1200px.
 * The row wraps by available space: the combat card (`CARD_SIZE.combat`) starts from 0 with a 280px minimum width (capped
 * at the row), so its chips' content width never forces a wrap. It drops to its own line only when 280px does not fit beside
 * the two 85px tiles, and grows to fill its line. At 1200px it has 422px, so it never wraps.
 */
export function CombatStrip({ children }: { children: ReactNode }) {
  return <Row gap="md" align="stretch" wrap className="@[1200px]:h-[95px]">{children}</Row>;
}

/** Heading line of the attacks list: a caption, then the spell attack beside it when there is one. */
export function AttackHeader({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-baseline gap-x-3">{children}</div>;
}

/** Section bar of the tabbed box. Its tabs are the box's title. */
export function SheetTabBar({ label, children }: { label: string; children: ReactNode }) {
  return <TabList variant="underline" aria-label={label} className={`${INSET} pt-3 overflow-x-auto`}>{children}</TabList>;
}

/** Chip row under the tab bar for the spell list filter. */
export function SpellFilter({ label, children }: { label: string; children: ReactNode }) {
  return <div className={`flex gap-1 ${INSET} pt-2`} role="group" aria-label={label}>{children}</div>;
}

/** Scroll region of the tabbed box: the active tab's panel. */
export function SheetPanel({ id, labelledBy, children }: { id: string; labelledBy: string; children: ReactNode }) {
  return <div id={id} role="tabpanel" aria-labelledby={labelledBy} className={`flex-1 min-h-0 overflow-y-auto ${INSET} py-3`}>{children}</div>;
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
    <SheetCard size="hp">
      <div className="flex w-[70px] shrink-0 flex-col justify-between">
        <Button type="button" size="sm" block onClick={onHeal}>Heal</Button>
        <Input type="number" min={0} value={amount} onChange={e => onAmount(Number(e.target.value) || 0)} numeric tone="hpAmount" aria-label="Hit point amount" />
        <Button type="button" size="sm" block onClick={onHurt}>Damage</Button>
      </div>
      <div className="flex flex-col justify-center">
        <div className="flex items-center gap-1 leading-none">
          <span className="w-6" />
          <span className="label text-[9px] whitespace-nowrap w-11 text-center">Current</span>
          <span className="w-2.5" />
          <span className="label text-[9px] w-[42px] text-center">Max</span>
        </div>
        <div className="flex items-center gap-1 font-display text-2xl leading-none stat-num">
          <div className="flex w-6 shrink-0 flex-col">
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => onStep(1)} aria-label="Increase Current HP">+</Button>
            <Button type="button" variant="ghost" size="icon-sm" onClick={() => onStep(-1)} aria-label="Decrease Current HP">−</Button>
          </div>
          <input type="number" min={0} max={max} value={current} onChange={e => onCurrent(Number(e.target.value) || 0)} aria-label="Current hit points" className={`input h-8 w-11 px-0 py-0 text-center stat-num ${HP_TONE[tone]}`} />
          <span className="w-2.5 text-center text-muted text-lg">/</span>
          <span className="w-[42px] text-center text-parch">{max}</span>
        </div>
        <p className="label text-[9px] text-center w-[128px] mt-1">Hit points</p>
      </div>
      <div className="ml-auto flex flex-col items-center justify-center gap-1">
        <span className="label text-[9px]">Temp</span>
        <Input type="number" numeric tone="temp" min={0} value={temp} onChange={e => onTemp(Number(e.target.value) || 0)} aria-label="Temporary hit points" />
      </div>
    </SheetCard>
  );
}

/** Roll button inside an attack row: the to-hit bonus (attack) or the damage dice (damage). */
export function RollChip({ kind, onClick, ariaLabel, children }: {
  kind: 'attack' | 'damage'; onClick: () => void; ariaLabel: string; children: ReactNode;
}) {
  const cls = kind === 'attack'
    ? 'stat-num border border-line rounded-sm bg-well px-2 py-0.5 hover:text-gold hover:border-gold-deep'
    : 'stat-num border border-gold-deep rounded-sm bg-well px-2 py-0.5 text-gold hover:border-gold text-left';
  return <button type="button" className={cls} onClick={onClick} aria-label={ariaLabel}>{children}</button>;
}

/** Inventory line: a bordered row that wraps its controls. */
export function InventoryRow({ children }: { children: ReactNode }) {
  return <Card as="li" tone="inset" className="px-2.5 py-1.5 flex flex-wrap items-center gap-2 gap-y-1 text-sm">{children}</Card>;
}

/** Disclosure that opens a spell's description. */
export function SpellDisclosure({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return <button className="flex-1 text-left min-w-0" onClick={onClick} aria-expanded={open}>{children}</button>;
}

/** One feature on the Features & Traits tab: a bordered row. The header line holds the disclosure and the
 *  usage marker side by side (never nested), so using a marker does not open or close the row. */
export function FeatureRow({ children }: { children: ReactNode }) {
  return <Card as="li" tone="inset" className="px-2.5 py-1.5 text-sm">{children}</Card>;
}

/** Header line of a FeatureRow: the disclosure, then the usage marker, wrapping below on a narrow pane. */
export function FeatureHead({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{children}</div>;
}

/** Disclosure that opens a feature's description: a chevron (turns a quarter when open) and the name line. */
export function FeatureDisclosure({ open, controls, onClick, children }: { open: boolean; controls: string; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={open} aria-controls={controls} onClick={onClick}
      className="group flex flex-1 basis-[14rem] min-w-0 items-start gap-1.5 rounded-sm py-0.5 text-left">
      <ChevronRight size={14} aria-hidden className={cx('mt-[3px] shrink-0 text-muted transition-transform motion-reduce:transition-none group-hover:text-gold', open && 'rotate-90 text-gold')} />
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">{children}</span>
    </button>
  );
}

/** Usage marker beside a feature: the control (pips or a counter) and its recharge caption. */
export function FeatureUsage({ label, recharge, children }: { label: string; recharge: ReactNode; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="ml-auto flex items-center gap-2">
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
        <Checkbox key={k} checked={k < used} aria-label={`${name} use ${k + 1} of ${max} spent`}
          onChange={() => onChange(k < used ? k : k + 1)} />
      ))}
    </span>
  );
}

/** Option in the spell picker: a bordered row that shows the chosen state. */
export function PickerOption({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Card as="button" type="button" tone={on ? 'rowSelected' : 'row'} aria-pressed={on} onClick={onClick}
      className={cx('w-full text-left text-sm px-2 py-1 transition-colors', on ? 'text-gold' : 'text-parch hover:bg-panel-3')}>
      {children}
    </Card>
  );
}
