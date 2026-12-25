import type { InputHTMLAttributes, MouseEvent, ReactNode } from 'react';
import { keepSelection } from './modifierClick';
import { Badge, Dices } from './icons';
import { cx } from './cx';
import { Button } from './Button';
import { Card, CardButton, CARD_EDGE } from './Card';
import { Chip } from './Chip';
import { DisclosureCard } from './Disclosure';
import { Input } from './Input';
import { Checkbox } from './Checkbox';
import { InfoTip } from './InfoTip';
import { P, Caption, Label } from './Text';
import { Column, Row } from './Flex';
import { Grid } from './Grid';
import { TabList } from './Tabs';

// Character sheet building blocks. The page sets the layout with Grid, GridItem, Row and Column; these components own
// the class strings of the sheet's cards, rows and tabs.

// Sheet cards. A card is a column (its CardFooter sits at the bottom) and never sizes itself: it takes the width of its
// grid cell or stack slot, and `grow` fills the rest of a column stack (a GridItem with `column`).
const SHEET_CARD = {
  grow: 'flex-1 min-h-0',
  // Keeps room for a scrolling panel (the tabbed box) when its cell is short.
  tall: 'min-h-[360px]',
} as const;

/** A sheet card: a framed section that fills its slot. */
export function SheetCard({ grow = false, tall = false, children }: { grow?: boolean; tall?: boolean; children: ReactNode }) {
  return (
    <Card as="section" column className={cx(grow && SHEET_CARD.grow, tall && SHEET_CARD.tall)}>
      {children}
    </Card>
  );
}

// The character's name in the header: an input that reads as a title until focused, on a read-only sheet too.
const NAME_INPUT = 'font-display text-lg bg-transparent border-transparent px-0 focus:bg-ink focus:px-2';

export function SheetNameInput(props: Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'width' | 'className'>) {
  return <Input aria-label="Character name" {...props} className={NAME_INPUT} />;
}

// Smaller than the library's Label: 9px.
const TILE_LABEL = 'label text-[9px] leading-none';

/** Caption of a block inside a sheet card. */
export function TileLabel({ children }: { children: ReactNode }) {
  return <span className={TILE_LABEL}>{children}</span>;
}

const SCORE_BADGE = 'absolute -bottom-[6px] inset-x-2 h-[22px] rounded-full border border-line bg-panel-2 text-center text-sm leading-[20px] stat-num text-parch';

/** Ability score on the bottom edge of its StatTile, which positions it. */
export function ScoreBadge({ value }: { value: ReactNode }) {
  return <span className={SCORE_BADGE}>{value}</span>;
}

const INSPIRATION_MARK = {
  base: 'grid place-items-center h-6 w-6 rounded-sm border',
  on: 'border-gold bg-gold/20 text-gold',
  off: 'border-line text-muted',
} as const;

/** Inspiration mark: a square that lights gold when the hero is inspired. */
export function InspirationMark({ on }: { on: boolean }) {
  return (
    <span className={cx(INSPIRATION_MARK.base, on ? INSPIRATION_MARK.on : INSPIRATION_MARK.off)}>
      <Badge size="sm" />
    </span>
  );
}

/** A block inside the combat card. Sections share its width when side by side. */
export function SheetSection({ children }: { children: ReactNode }) {
  return <Column gap="sm" className="flex-1 min-w-0">{children}</Column>;
}

// The active list is always exactly two chip lines tall (a chip is ~24px, plus the 4px gap), whether it holds nothing,
// one chip or many, so adding or removing a condition never changes the card's height. Past two lines it scrolls.
// `content-start` keeps the chip lines packed at the top instead of stretched over the fixed height.
const CONDITION_LIST = 'h-[52px] content-start overflow-y-auto';

/** Active conditions: a wrapping row of chips at a fixed two-line height. */
export function ConditionList({ children }: { children: ReactNode }) {
  return <Row wrap gap="xs" align="start" className={CONDITION_LIST}>{children}</Row>;
}

/** Death saves: three success and three failure boxes, and a death save roll. */
export function DeathSaves({ successes, failures, onChange, onRoll }: {
  successes: number; failures: number; onChange: (kind: 'successes' | 'failures', value: number) => void; onRoll: (e: MouseEvent) => void;
}) {
  return (
    <Row wrap gap="sm">
      <TileLabel>Death</TileLabel>
      <Row as="span" gap="xs">{[0, 1, 2].map(i => <Checkbox key={`s${i}`} aria-label={`Death save success ${i + 1}`} checked={successes > i} onChange={e => onChange('successes', e.target.checked ? i + 1 : i)} />)}</Row>
      <Row as="span" gap="xs">{[0, 1, 2].map(i => <Checkbox key={`f${i}`} aria-label={`Death save failure ${i + 1}`} checked={failures > i} onChange={e => onChange('failures', e.target.checked ? i + 1 : i)} />)}</Row>
      <Button variant="ghost" size="sm" icon onClick={onRoll} onMouseDown={keepSelection} title="Roll death save">
        <Dices size="sm" />
      </Button>
    </Row>
  );
}

const SLOT = {
  pips: 'flex flex-wrap justify-center gap-0.5 mt-1',
  // The pseudo-element widens the press area.
  pip: "relative h-3.5 w-3.5 rounded-sm border before:absolute before:-inset-2 before:content-[''] transition-colors",
  used: 'bg-ink border-line',
  free: 'bg-gold border-gold-deep',
} as const;

/** One spell-slot level: a card with its pips. Pips toggle used or free; `used` is the count spent. */
export function SlotLevel({ level, max, used, left, onToggle }: {
  level: number; max: number; used: number; left: number; onToggle: (index: number, wasUsed: boolean) => void;
}) {
  return (
    <Card className="text-center">
      <Caption className="uppercase">L{level}</Caption>
      <div role="group" aria-label={`Level ${level} slots, ${left} of ${max} left`} className={SLOT.pips}>
        {Array.from({ length: max }).map((_, k) => {
          const wasUsed = k < used;
          return (
            <button key={k} type="button" aria-label={`Level ${level} slot ${k + 1} used`} aria-pressed={wasUsed}
              onClick={() => onToggle(k, wasUsed)}
              className={cx(SLOT.pip, wasUsed ? SLOT.used : SLOT.free)} />
          );
        })}
      </div>
    </Card>
  );
}

/** Grid of the six saving throws: fills by column, three rows (two columns of pills); one column of six below a
 *  288px sheet container (`@2xs`), where two pills do not fit side by side. */
export function SavesGrid({ children }: { children: ReactNode }) {
  return <div className="grid grid-flow-col grid-rows-6 @2xs:grid-rows-3 gap-x-2 gap-y-[13px] content-start">{children}</div>;
}

const SAVE_PILL = {
  base: 'flex items-center gap-2 h-[26px] rounded-full border border-line-soft bg-well pl-2 pr-1 text-sm transition-colors hover:text-gold hover:border-gold-deep',
  dot: 'h-3 w-3 shrink-0 rounded-full border',
  proficient: 'border-gold bg-gold',
  untrained: 'border-line',
  ability: 'label text-parch text-[10px] w-7',
  value: 'ml-auto stat-num text-xs text-center px-1 py-px',
} as const;

/** Saving throw as a pill: proficiency dot, ability, modifier. Clicking rolls the save. */
export function SavePill({ ability, value, proficient, onClick }: {
  ability: string; value: string; proficient: boolean; onClick: (e: MouseEvent) => void;
}) {
  return (
    <button type="button" className={SAVE_PILL.base} onClick={onClick} onMouseDown={keepSelection}>
      {/* The dot alone shows proficiency, so a filled one has a name; it becomes part of the button's. */}
      <span role={proficient ? 'img' : undefined} aria-label={proficient ? 'Proficient' : undefined}
        className={cx(SAVE_PILL.dot, proficient ? SAVE_PILL.proficient : SAVE_PILL.untrained)} />
      <span className={SAVE_PILL.ability}>{ability}</span>
      <span className={SAVE_PILL.value}>{value}</span>
    </button>
  );
}

/** Stack of passive senses. */
export function SenseList({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-[13px]">{children}</div>;
}

const SENSE_ROW = {
  value: 'relative z-10 w-[35px] h-5 shrink-0 grid place-items-center rounded-sm border border-line bg-well stat-num text-sm',
  name: '-ml-2 flex-1 h-[26px] rounded-full border border-line-soft bg-panel-2 pl-4 pr-2 flex items-center label text-[10px] text-parch',
} as const;

/** Passive sense: its value in a square, its name in a pill that tucks under it. */
export function SenseRow({ name, value }: { name: string; value: string }) {
  return (
    <div className="flex items-center">
      <span className={SENSE_ROW.value}>{value}</span>
      <span className={SENSE_ROW.name}>Passive {name}</span>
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

const SKILL = {
  // Columns: proficiency, modifier, name, expertise, bonus.
  grid: 'grid grid-cols-[22px_32px_minmax(0,1fr)_auto_29px] items-center gap-x-0',
  header: 'pb-1 border-b border-line text-[9px] label',
  row: 'h-[25.7px] border-b border-line-soft text-sm',
  // The pseudo-element widens the press area.
  dot: "relative justify-self-center h-3.5 w-3.5 rounded-full border grid place-items-center before:absolute before:-inset-2 before:content-['']",
  dotOn: 'border-gold',
  dotOff: 'border-line',
  pip: 'h-1.5 w-1.5 rounded-full',
  pipProficient: 'bg-gold-deep',
  pipExpert: 'bg-gold',
  ability: 'pl-[13px] text-[11px] text-muted uppercase stat-num',
  name: 'pl-4 text-left truncate text-parch/90 hover:text-gold',
  expertise: 'h-6 justify-self-end uppercase tracking-wider',
  bonus: 'justify-self-end h-5 w-[29px] grid place-items-center border border-line rounded-sm bg-well stat-num text-xs',
} as const;

/** Column captions above the SkillRows. */
export function SkillHeader() {
  return (
    <div className={cx(SKILL.grid, SKILL.header)}>
      <span className="text-center">Prof</span><span className="pl-[13px]">Mod</span><span className="pl-4">Skill</span><span /><span className="justify-self-end">Bonus</span>
    </div>
  );
}

/** One skill row. The dot toggles proficiency, the name rolls the check, the chip toggles expertise. */
export function SkillRow({ name, ability, proficient, expertise, valueText, onProficiency, onExpertise, onRoll }: {
  name: string; ability: string; proficient: boolean; expertise: boolean; valueText: string;
  onProficiency: () => void; onExpertise: () => void; onRoll: (e: MouseEvent) => void;
}) {
  return (
    <li className={cx(SKILL.grid, SKILL.row)}>
      <button type="button" aria-label={`${name} proficiency`} aria-pressed={proficient} className={cx(SKILL.dot, proficient ? SKILL.dotOn : SKILL.dotOff)} onClick={onProficiency}>
        {proficient && <span className={cx(SKILL.pip, expertise ? SKILL.pipExpert : SKILL.pipProficient)} />}
      </button>
      <span className={SKILL.ability}>{ability}</span>
      <button type="button" className={SKILL.name} onClick={onRoll} onMouseDown={keepSelection}>{name}</button>
      {proficient ? <Chip tone="muted" selected={expertise} aria-pressed={expertise} aria-label={`${name} expertise x2`} className={SKILL.expertise} onClick={onExpertise}>x2</Chip> : <span />}
      <span className={SKILL.bonus}>{valueText}</span>
    </li>
  );
}

// The combat card fills its grid track (the page lays it out beside the initiative and armor tiles). Its two sections
// always share the width side by side, with a `CardDivider vertical` between them.
const COMBAT_SECTIONS = 'flex h-full';

/** Exhaustion, death saves and conditions: the card in the combat strip. Children are its SheetSections and the divider between them. */
export function CombatCard({ children }: { children: ReactNode }) {
  return (
    <Card as="section">
      <div className={COMBAT_SECTIONS}>{children}</div>
    </Card>
  );
}

/** Heading line of the attacks list: a caption, then the spell attack beside it when there is one. */
export function AttackHeader({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-baseline gap-x-3">{children}</div>;
}

/** Section bar of the tabbed box. Its tabs are the box's title. */
export function SheetTabBar({ children }: { children: ReactNode }) {
  return <TabList variant="underline" className={cx(CARD_EDGE.sides, 'shrink-0')}>{children}</TabList>;
}

/** Chip row under the tab bar for the spell list filter. */
export function SpellFilter({ children }: { children: ReactNode }) {
  return <div className={cx('flex flex-wrap gap-1', CARD_EDGE.below)}>{children}</div>;
}

/** Scroll region of the tabbed box: the panel of the active tab. `id` is its tabs' `panelId`, `label` the tab's text. */
export function SheetPanel({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return <div id={id} role="tabpanel" aria-label={label} className={cx('flex-1 min-h-0 overflow-y-auto', CARD_EDGE.fill)}>{children}</div>;
}

/** Hit points card: heal and damage on the left, current and max in the middle, temp on the right. */
export function HitPointsCard({ current, max, temp, amount, onAmount, onHeal, onHurt, onCurrent, onTemp }: {
  current: number; max: number; temp: number; amount: number;
  /** Numbers come back as typed (0 for an empty or invalid entry); the owner clamps them. */
  onAmount: (n: number) => void; onHeal: () => void; onHurt: () => void;
  onCurrent: (n: number) => void; onTemp: (n: number) => void;
}) {
  return (
    <Card>
      <Row gap="md">
        <Column gap="none">
          <Button size="sm" block onClick={onHeal}>Heal</Button>
          <Input type="number" aria-label="Amount to heal or hurt" center numeric min={0} value={amount} onChange={e => onAmount(Number(e.target.value) || 0)} />
          <Button size="sm" block onClick={onHurt}>Hurt</Button>
        </Column>
        <Column grow>
          <Grid columns="minmax(0, 1fr) max-content max-content minmax(0, 1fr)" gap="sm" align="center">
            <Caption className="text-center">Current</Caption>
            <span />
            <Caption className="text-center">Max</Caption>
            <Caption className="text-center">Temp</Caption>
            <Input type="number" aria-label="Current hit points" center numeric min={0} max={max} value={current} onChange={e => onCurrent(Number(e.target.value) || 0)} />
            <P tone="muted" className="text-center">/</P>
            <P tone="muted" className="text-center">{max}</P>
            <Input type="number" aria-label="Temporary hit points" center numeric value={temp} onChange={e => onTemp(Number(e.target.value) || 0)} />
          </Grid>
          <Label className="text-center">Hit points</Label>
        </Column>
      </Row>
    </Card>
  );
}

const ROLL_CHIP = {
  base: 'stat-num border rounded-sm bg-well px-2 py-0.5',
  attack: 'border-line hover:text-gold hover:border-gold-deep',
  damage: 'border-gold-deep text-gold hover:border-gold text-left',
} as const;

/** Roll button inside an attack row: the to-hit bonus (attack) or the damage dice (damage). */
export function RollChip({ kind, onClick, children }: {
  kind: 'attack' | 'damage'; onClick: (e: MouseEvent) => void; children: ReactNode;
}) {
  return <button type="button" className={cx(ROLL_CHIP.base, ROLL_CHIP[kind])} onClick={onClick} onMouseDown={keepSelection}>{children}</button>;
}

/** Inventory line: a DisclosureCard that wraps its controls. */
export function InventoryRow({ onToggle, children }: { onToggle: () => void; children: ReactNode }) {
  return <DisclosureCard onToggle={onToggle} className="flex flex-wrap items-center gap-2 gap-y-1 text-sm">{children}</DisclosureCard>;
}

/** One feature on the Features & Traits tab: a DisclosureCard. The header line holds the disclosure and the
 *  usage marker side by side (never nested), so using a marker does not open or close the row. */
export function FeatureRow({ onToggle, children }: { onToggle: () => void; children: ReactNode }) {
  return <DisclosureCard onToggle={onToggle} className="text-sm">{children}</DisclosureCard>;
}

/** Header line of a FeatureRow: the disclosure, then the usage marker, wrapping below on a narrow pane. */
export function FeatureHead({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-3 gap-y-1">{children}</div>;
}

/** Usage marker beside a feature: the control (pips or a counter) and its recharge caption. */
export function FeatureUsage({ recharge, children }: { recharge: ReactNode; children: ReactNode }) {
  return (
    <div className="ml-auto flex items-center gap-2">
      {children}
      <span className="label text-[9px] text-muted whitespace-nowrap">{recharge}</span>
    </div>
  );
}

/** One checkbox per use; a ticked box is a spent use. Ticking box k spends uses up to k; clearing it gives back k and above. */
export function UsePips({ label, max, used, onChange }: { /** The feature, for each box's accessible name. */ label: string; max: number; used: number; onChange: (used: number) => void }) {
  return (
    <span className="flex flex-wrap items-center gap-1">
      {Array.from({ length: max }, (_, k) => (
        <Checkbox key={k} aria-label={`${label} use ${k + 1} spent`} checked={k < used}
          onChange={() => onChange(k < used ? k : k + 1)} />
      ))}
    </span>
  );
}

/** One option of a dense list (spells, feats, features): a row that lights up while chosen. */
export function PickerOption({ selected, onClick, info, children }: {
  selected: boolean; onClick: () => void;
  /** A description, in an InfoTip after the text. */
  info?: string;
  children: ReactNode;
}) {
  const className = cx('text-sm', selected ? 'text-gold' : 'text-parch');
  if (!info) return <Card as="button" selected={selected} aria-pressed={selected} onClick={onClick} className={className}>{children}</Card>;
  return (
    <Card interactive selected={selected} className={className}>
      <CardButton aria-pressed={selected} onClick={onClick}>{children}</CardButton> <InfoTip>{info}</InfoTip>
    </Card>
  );
}
