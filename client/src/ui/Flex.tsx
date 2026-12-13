import type { CSSProperties, HTMLAttributes } from 'react';
import { cx } from './cx';

// Row and Column follow the salt-ds layouts (saltdesignsystem.com/salt/components/layouts):
// - Row is FlexLayout (direction row): gap, align, justify, wrap.
// - Column is StackLayout (a vertical stack): gap, align, justify.
// - `grow` and `basis` are FlexItem's props, set on the Row or Column itself when it sits inside another flex container.
//   Like salt FlexItem, an item defaults to grow 0, shrink 1, basis auto: it starts from its own content size.
// Fixed column tracks (e.g. 280 | 280 | 616) are a grid, not a flex row: use `Grid` (ui/Grid.tsx) for them.
// Every prop takes one plain value that applies at every window size; there are no per-breakpoint values.
// Anything else (margins, a height cap) goes in `className`.

// Gap scale: 4px grid. `md` is the documented 12px gap token (DESIGN.md Space and shape).
type Gap = 'none' | '0.5' | 'xs' | '1.5' | 'sm' | 'md' | 'lg';
type Align = 'start' | 'center' | 'end' | 'baseline' | 'stretch';
type Justify = 'start' | 'center' | 'end' | 'space-between' | 'space-around' | 'space-evenly';
/** Flex grow ratio. `true` is 1. Bounded so each value maps to a literal class that Tailwind generates. */
export type Grow = boolean | 1 | 2 | 3 | 4;

const GAP: Record<Gap, string> = { none: 'gap-0', xs: 'gap-1', '0.5': 'gap-0.5', '1.5': 'gap-1.5', sm: 'gap-2', md: 'gap-3', lg: 'gap-4' };
const ALIGN: Record<Align, string> = { start: 'items-start', center: 'items-center', end: 'items-end', baseline: 'items-baseline', stretch: 'items-stretch' };
const JUSTIFY: Record<Justify, string> = {
  start: 'justify-start', center: 'justify-center', end: 'justify-end',
  'space-between': 'justify-between', 'space-around': 'justify-around', 'space-evenly': 'justify-evenly',
};
// Only flex-grow is set, so the item keeps the browser defaults shrink 1 and basis auto (salt FlexItem's defaults).
// Literal classes so Tailwind generates each one.
const GROW = { 1: 'grow', 2: 'grow-2', 3: 'grow-3', 4: 'grow-4' } as const;

export type FlexTag = 'div' | 'span' | 'section' | 'ul' | 'ol' | 'nav' | 'header' | 'footer' | 'form' | 'fieldset';

/** FlexItem props, shared by Row and Column. */
interface FlexItemProps {
  as?: FlexTag;
  /**
   * Takes a share of the free space along the parent's main axis (`flex-grow`). The item starts from its content size
   * (basis auto) and grows into whatever is left after every sibling's size. A number is a ratio against its siblings
   * (salt FlexItem `grow`): `grow` and `grow={1}` are the same, and `<Column grow={2}>` takes twice the leftover share
   * of `<Column grow>` siblings. A growing item may also shrink below its content (`min-w-0 min-h-0`), so long content
   * truncates or scrolls instead of overflowing. For exactly equal shares regardless of content, add `basis={0}`.
   */
  grow?: Grow;
  /**
   * Overrides the initial main size (`flex-basis`, default `auto` = content size). Any CSS flex-basis value; a number
   * is px. In a `wrap` Row the basis is the size at which the item breaks onto a new line; with `grow` it then fills
   * its line. Set inline, so any value works without a Tailwind class.
   */
  basis?: CSSProperties['flexBasis'];
}

interface LayoutProps extends HTMLAttributes<HTMLElement>, FlexItemProps {
  /** Space between items. Default `sm` (8px). */
  gap?: Gap;
  /** Main-axis distribution (`justify-*`). Default `start`. */
  justify?: Justify;
}

export interface RowProps extends LayoutProps {
  /** Cross-axis alignment (`items-*`). Default `center`. */
  align?: Align;
  /**
   * Lets items break onto new lines when the row runs out of width (`flex-wrap`). Off by default. Each item keeps
   * its own content width (or `basis`) when deciding where to break, so nothing overlaps its neighbour. A line is as tall as its tallest
   * item, not the Row: in a fixed-height Row, cap a scrolling item with `className="max-h-full"`.
   */
  wrap?: boolean;
}

export interface ColumnProps extends LayoutProps {
  /** Cross-axis alignment (`items-*`). Default `stretch`. */
  align?: Align;
  /** Disables the controls inside an `as="fieldset"` element. Ignored by other tags. */
  disabled?: boolean;
}

function itemClasses(grow: Grow | undefined): string | undefined {
  if (!grow) return undefined;
  return cx(GROW[grow === true ? 1 : grow], 'min-w-0 min-h-0');
}

// A basis is inline so any value works; a caller's `style` still wins.
function itemStyle(basis: FlexItemProps['basis'], style: CSSProperties | undefined): CSSProperties | undefined {
  return basis === undefined ? style : { flexBasis: basis, ...style };
}

/** Horizontal flex layout (salt FlexLayout). Items centre vertically by default. */
export function Row({ as: Tag = 'div', gap = 'sm', align = 'center', justify = 'start', wrap = false, grow, basis, className, style, ...rest }: RowProps) {
  return <Tag className={cx('flex', GAP[gap], ALIGN[align], JUSTIFY[justify], wrap && 'flex-wrap', itemClasses(grow), className)} style={itemStyle(basis, style)} {...rest} />;
}

/** Vertical stack (salt StackLayout). Items stretch across the column by default. */
export function Column({ as: Tag = 'div', gap = 'sm', align = 'stretch', justify = 'start', grow, basis, className, style, ...rest }: ColumnProps) {
  return <Tag className={cx('flex flex-col', GAP[gap], ALIGN[align], JUSTIFY[justify], itemClasses(grow), className)} style={itemStyle(basis, style)} {...rest} />;
}
