import type { HTMLAttributes } from 'react';
import { cx } from './cx';
import { resolveResponsive, type Responsive, type ResponsiveTable } from './Grid';

// Responsive keys (viewport and container) and the `@container` requirement are documented in ./Grid.tsx.
// Gap scale: 4px grid. `md` is the documented 12px gap token (DESIGN.md Space and shape).
type Gap = 'none' | '0.5' | 'xs' | '1.5' | 'sm' | 'md' | 'lg';
type Align = 'start' | 'center' | 'end' | 'baseline' | 'stretch';
type Justify = 'start' | 'center' | 'end' | 'between' | 'around';
type Direction = 'row' | 'col';

// Fixed track widths in px. Each value maps to a literal class in WIDTH and SIZING, so Tailwind generates it.
// To add a width: add it here, then add it to every row of WIDTH and to `SIZING.basis`.
export type FixedWidth = 12 | 72 | 81 | 90 | 94 | 280 | 316 | 317 | 616;
// `full` is `w-full`: the element fills its parent, which is how a fixed track stacks below a breakpoint.
export type WidthValue = FixedWidth | 'full';

// Shared by Row and Column. Every breakpoint row is a literal class, so the object form can switch width by container.
const WIDTH: ResponsiveTable<WidthValue> = {
  xs: { 12: 'w-[12px]', 72: 'w-[72px]', 81: 'w-[81px]', 90: 'w-[90px]', 94: 'w-[94px]', 280: 'w-[280px]', 316: 'w-[316px]', 317: 'w-[317px]', 616: 'w-[616px]', full: 'w-full' },
  sm: { 12: 'sm:w-[12px]', 72: 'sm:w-[72px]', 81: 'sm:w-[81px]', 90: 'sm:w-[90px]', 94: 'sm:w-[94px]', 280: 'sm:w-[280px]', 316: 'sm:w-[316px]', 317: 'sm:w-[317px]', 616: 'sm:w-[616px]', full: 'sm:w-full' },
  md: { 12: 'md:w-[12px]', 72: 'md:w-[72px]', 81: 'md:w-[81px]', 90: 'md:w-[90px]', 94: 'md:w-[94px]', 280: 'md:w-[280px]', 316: 'md:w-[316px]', 317: 'md:w-[317px]', 616: 'md:w-[616px]', full: 'md:w-full' },
  lg: { 12: 'lg:w-[12px]', 72: 'lg:w-[72px]', 81: 'lg:w-[81px]', 90: 'lg:w-[90px]', 94: 'lg:w-[94px]', 280: 'lg:w-[280px]', 316: 'lg:w-[316px]', 317: 'lg:w-[317px]', 616: 'lg:w-[616px]', full: 'lg:w-full' },
  xl: { 12: 'xl:w-[12px]', 72: 'xl:w-[72px]', 81: 'xl:w-[81px]', 90: 'xl:w-[90px]', 94: 'xl:w-[94px]', 280: 'xl:w-[280px]', 316: 'xl:w-[316px]', 317: 'xl:w-[317px]', 616: 'xl:w-[616px]', full: 'xl:w-full' },
  '@sm': { 12: '@sm:w-[12px]', 72: '@sm:w-[72px]', 81: '@sm:w-[81px]', 90: '@sm:w-[90px]', 94: '@sm:w-[94px]', 280: '@sm:w-[280px]', 316: '@sm:w-[316px]', 317: '@sm:w-[317px]', 616: '@sm:w-[616px]', full: '@sm:w-full' },
  '@md': { 12: '@md:w-[12px]', 72: '@md:w-[72px]', 81: '@md:w-[81px]', 90: '@md:w-[90px]', 94: '@md:w-[94px]', 280: '@md:w-[280px]', 316: '@md:w-[316px]', 317: '@md:w-[317px]', 616: '@md:w-[616px]', full: '@md:w-full' },
  '@lg': { 12: '@lg:w-[12px]', 72: '@lg:w-[72px]', 81: '@lg:w-[81px]', 90: '@lg:w-[90px]', 94: '@lg:w-[94px]', 280: '@lg:w-[280px]', 316: '@lg:w-[316px]', 317: '@lg:w-[317px]', 616: '@lg:w-[616px]', full: '@lg:w-full' },
  '@xl': { 12: '@xl:w-[12px]', 72: '@xl:w-[72px]', 81: '@xl:w-[81px]', 90: '@xl:w-[90px]', 94: '@xl:w-[94px]', 280: '@xl:w-[280px]', 316: '@xl:w-[316px]', 317: '@xl:w-[317px]', 616: '@xl:w-[616px]', full: '@xl:w-full' },
  '@1200': { 12: '@[1200px]:w-[12px]', 72: '@[1200px]:w-[72px]', 81: '@[1200px]:w-[81px]', 90: '@[1200px]:w-[90px]', 94: '@[1200px]:w-[94px]', 280: '@[1200px]:w-[280px]', 316: '@[1200px]:w-[316px]', 317: '@[1200px]:w-[317px]', 616: '@[1200px]:w-[616px]', full: '@[1200px]:w-full' },
};

// `direction` on Row. Scalar `row` emits nothing (the flex default); scalar `col` emits `flex-col`.
const DIRECTION: ResponsiveTable<Direction> = {
  xs: { row: 'flex-row', col: 'flex-col' },
  sm: { row: 'sm:flex-row', col: 'sm:flex-col' },
  md: { row: 'md:flex-row', col: 'md:flex-col' },
  lg: { row: 'lg:flex-row', col: 'lg:flex-col' },
  xl: { row: 'xl:flex-row', col: 'xl:flex-col' },
  '@sm': { row: '@sm:flex-row', col: '@sm:flex-col' },
  '@md': { row: '@md:flex-row', col: '@md:flex-col' },
  '@lg': { row: '@lg:flex-row', col: '@lg:flex-col' },
  '@xl': { row: '@xl:flex-row', col: '@xl:flex-col' },
  '@1200': { row: '@[1200px]:flex-row', col: '@[1200px]:flex-col' },
};

// Sizing shared by Row and Column. `basis`, `grow` and `shrink` are not responsive.
const SIZING: {
  basis: Record<FixedWidth, string>;
  grow: string;
  growMin: Record<'8rem' | '10rem' | '12rem', string>;
  shrink: string;
} = {
  basis: { 12: 'basis-[12px]', 72: 'basis-[72px]', 81: 'basis-[81px]', 90: 'basis-[90px]', 94: 'basis-[94px]', 280: 'basis-[280px]', 316: 'basis-[316px]', 317: 'basis-[317px]', 616: 'basis-[616px]' },
  grow: 'flex-1 min-w-0',
  growMin: { '8rem': 'flex-1 min-w-[8rem]', '10rem': 'flex-1 min-w-[10rem]', '12rem': 'flex-1 min-w-[12rem]' },
  shrink: 'shrink-0',
};

// Each component owns its config. Container rows are literal classes; `wrap` is only used by Row.
const ROW: {
  base: string;
  gap: ResponsiveTable<Gap>;
  align: ResponsiveTable<Align>;
  justify: ResponsiveTable<Justify>;
  wrap: ResponsiveTable<boolean>;
} = {
  base: 'flex',
  gap: {
    xs: { none: 'gap-0', xs: 'gap-1', '0.5': 'gap-0.5', '1.5': 'gap-1.5', sm: 'gap-2', md: 'gap-3', lg: 'gap-4' },
    sm: { none: 'sm:gap-0', xs: 'sm:gap-1', '0.5': 'sm:gap-0.5', '1.5': 'sm:gap-1.5', sm: 'sm:gap-2', md: 'sm:gap-3', lg: 'sm:gap-4' },
    md: { none: 'md:gap-0', xs: 'md:gap-1', '0.5': 'md:gap-0.5', '1.5': 'md:gap-1.5', sm: 'md:gap-2', md: 'md:gap-3', lg: 'md:gap-4' },
    lg: { none: 'lg:gap-0', xs: 'lg:gap-1', '0.5': 'lg:gap-0.5', '1.5': 'lg:gap-1.5', sm: 'lg:gap-2', md: 'lg:gap-3', lg: 'lg:gap-4' },
    xl: { none: 'xl:gap-0', xs: 'xl:gap-1', '0.5': 'xl:gap-0.5', '1.5': 'xl:gap-1.5', sm: 'xl:gap-2', md: 'xl:gap-3', lg: 'xl:gap-4' },
    '@sm': { none: '@sm:gap-0', xs: '@sm:gap-1', '0.5': '@sm:gap-0.5', '1.5': '@sm:gap-1.5', sm: '@sm:gap-2', md: '@sm:gap-3', lg: '@sm:gap-4' },
    '@md': { none: '@md:gap-0', xs: '@md:gap-1', '0.5': '@md:gap-0.5', '1.5': '@md:gap-1.5', sm: '@md:gap-2', md: '@md:gap-3', lg: '@md:gap-4' },
    '@lg': { none: '@lg:gap-0', xs: '@lg:gap-1', '0.5': '@lg:gap-0.5', '1.5': '@lg:gap-1.5', sm: '@lg:gap-2', md: '@lg:gap-3', lg: '@lg:gap-4' },
    '@xl': { none: '@xl:gap-0', xs: '@xl:gap-1', '0.5': '@xl:gap-0.5', '1.5': '@xl:gap-1.5', sm: '@xl:gap-2', md: '@xl:gap-3', lg: '@xl:gap-4' },
    '@1200': { none: '@[1200px]:gap-0', xs: '@[1200px]:gap-1', '0.5': '@[1200px]:gap-0.5', '1.5': '@[1200px]:gap-1.5', sm: '@[1200px]:gap-2', md: '@[1200px]:gap-3', lg: '@[1200px]:gap-4' },
  },
  align: {
    xs: { start: 'items-start', center: 'items-center', end: 'items-end', baseline: 'items-baseline', stretch: 'items-stretch' },
    sm: { start: 'sm:items-start', center: 'sm:items-center', end: 'sm:items-end', baseline: 'sm:items-baseline', stretch: 'sm:items-stretch' },
    md: { start: 'md:items-start', center: 'md:items-center', end: 'md:items-end', baseline: 'md:items-baseline', stretch: 'md:items-stretch' },
    lg: { start: 'lg:items-start', center: 'lg:items-center', end: 'lg:items-end', baseline: 'lg:items-baseline', stretch: 'lg:items-stretch' },
    xl: { start: 'xl:items-start', center: 'xl:items-center', end: 'xl:items-end', baseline: 'xl:items-baseline', stretch: 'xl:items-stretch' },
    '@sm': { start: '@sm:items-start', center: '@sm:items-center', end: '@sm:items-end', baseline: '@sm:items-baseline', stretch: '@sm:items-stretch' },
    '@md': { start: '@md:items-start', center: '@md:items-center', end: '@md:items-end', baseline: '@md:items-baseline', stretch: '@md:items-stretch' },
    '@lg': { start: '@lg:items-start', center: '@lg:items-center', end: '@lg:items-end', baseline: '@lg:items-baseline', stretch: '@lg:items-stretch' },
    '@xl': { start: '@xl:items-start', center: '@xl:items-center', end: '@xl:items-end', baseline: '@xl:items-baseline', stretch: '@xl:items-stretch' },
    '@1200': { start: '@[1200px]:items-start', center: '@[1200px]:items-center', end: '@[1200px]:items-end', baseline: '@[1200px]:items-baseline', stretch: '@[1200px]:items-stretch' },
  },
  justify: {
    xs: { start: 'justify-start', center: 'justify-center', end: 'justify-end', between: 'justify-between', around: 'justify-around' },
    sm: { start: 'sm:justify-start', center: 'sm:justify-center', end: 'sm:justify-end', between: 'sm:justify-between', around: 'sm:justify-around' },
    md: { start: 'md:justify-start', center: 'md:justify-center', end: 'md:justify-end', between: 'md:justify-between', around: 'md:justify-around' },
    lg: { start: 'lg:justify-start', center: 'lg:justify-center', end: 'lg:justify-end', between: 'lg:justify-between', around: 'lg:justify-around' },
    xl: { start: 'xl:justify-start', center: 'xl:justify-center', end: 'xl:justify-end', between: 'xl:justify-between', around: 'xl:justify-around' },
    '@sm': { start: '@sm:justify-start', center: '@sm:justify-center', end: '@sm:justify-end', between: '@sm:justify-between', around: '@sm:justify-around' },
    '@md': { start: '@md:justify-start', center: '@md:justify-center', end: '@md:justify-end', between: '@md:justify-between', around: '@md:justify-around' },
    '@lg': { start: '@lg:justify-start', center: '@lg:justify-center', end: '@lg:justify-end', between: '@lg:justify-between', around: '@lg:justify-around' },
    '@xl': { start: '@xl:justify-start', center: '@xl:justify-center', end: '@xl:justify-end', between: '@xl:justify-between', around: '@xl:justify-around' },
    '@1200': { start: '@[1200px]:justify-start', center: '@[1200px]:justify-center', end: '@[1200px]:justify-end', between: '@[1200px]:justify-between', around: '@[1200px]:justify-around' },
  },
  // `false` is `flex-nowrap` so a breakpoint can unwrap. A scalar `wrap={false}` emits nothing (see Row).
  wrap: {
    xs: { true: 'flex-wrap', false: 'flex-nowrap' },
    sm: { true: 'sm:flex-wrap', false: 'sm:flex-nowrap' },
    md: { true: 'md:flex-wrap', false: 'md:flex-nowrap' },
    lg: { true: 'lg:flex-wrap', false: 'lg:flex-nowrap' },
    xl: { true: 'xl:flex-wrap', false: 'xl:flex-nowrap' },
    '@sm': { true: '@sm:flex-wrap', false: '@sm:flex-nowrap' },
    '@md': { true: '@md:flex-wrap', false: '@md:flex-nowrap' },
    '@lg': { true: '@lg:flex-wrap', false: '@lg:flex-nowrap' },
    '@xl': { true: '@xl:flex-wrap', false: '@xl:flex-nowrap' },
    '@1200': { true: '@[1200px]:flex-wrap', false: '@[1200px]:flex-nowrap' },
  },
};

const COLUMN: {
  base: string;
  gap: ResponsiveTable<Gap>;
  align: ResponsiveTable<Align>;
  justify: ResponsiveTable<Justify>;
} = {
  base: 'flex flex-col',
  gap: {
    xs: { none: 'gap-0', xs: 'gap-1', '0.5': 'gap-0.5', '1.5': 'gap-1.5', sm: 'gap-2', md: 'gap-3', lg: 'gap-4' },
    sm: { none: 'sm:gap-0', xs: 'sm:gap-1', '0.5': 'sm:gap-0.5', '1.5': 'sm:gap-1.5', sm: 'sm:gap-2', md: 'sm:gap-3', lg: 'sm:gap-4' },
    md: { none: 'md:gap-0', xs: 'md:gap-1', '0.5': 'md:gap-0.5', '1.5': 'md:gap-1.5', sm: 'md:gap-2', md: 'md:gap-3', lg: 'md:gap-4' },
    lg: { none: 'lg:gap-0', xs: 'lg:gap-1', '0.5': 'lg:gap-0.5', '1.5': 'lg:gap-1.5', sm: 'lg:gap-2', md: 'lg:gap-3', lg: 'lg:gap-4' },
    xl: { none: 'xl:gap-0', xs: 'xl:gap-1', '0.5': 'xl:gap-0.5', '1.5': 'xl:gap-1.5', sm: 'xl:gap-2', md: 'xl:gap-3', lg: 'xl:gap-4' },
    '@sm': { none: '@sm:gap-0', xs: '@sm:gap-1', '0.5': '@sm:gap-0.5', '1.5': '@sm:gap-1.5', sm: '@sm:gap-2', md: '@sm:gap-3', lg: '@sm:gap-4' },
    '@md': { none: '@md:gap-0', xs: '@md:gap-1', '0.5': '@md:gap-0.5', '1.5': '@md:gap-1.5', sm: '@md:gap-2', md: '@md:gap-3', lg: '@md:gap-4' },
    '@lg': { none: '@lg:gap-0', xs: '@lg:gap-1', '0.5': '@lg:gap-0.5', '1.5': '@lg:gap-1.5', sm: '@lg:gap-2', md: '@lg:gap-3', lg: '@lg:gap-4' },
    '@xl': { none: '@xl:gap-0', xs: '@xl:gap-1', '0.5': '@xl:gap-0.5', '1.5': '@xl:gap-1.5', sm: '@xl:gap-2', md: '@xl:gap-3', lg: '@xl:gap-4' },
    '@1200': { none: '@[1200px]:gap-0', xs: '@[1200px]:gap-1', '0.5': '@[1200px]:gap-0.5', '1.5': '@[1200px]:gap-1.5', sm: '@[1200px]:gap-2', md: '@[1200px]:gap-3', lg: '@[1200px]:gap-4' },
  },
  align: {
    xs: { start: 'items-start', center: 'items-center', end: 'items-end', baseline: 'items-baseline', stretch: 'items-stretch' },
    sm: { start: 'sm:items-start', center: 'sm:items-center', end: 'sm:items-end', baseline: 'sm:items-baseline', stretch: 'sm:items-stretch' },
    md: { start: 'md:items-start', center: 'md:items-center', end: 'md:items-end', baseline: 'md:items-baseline', stretch: 'md:items-stretch' },
    lg: { start: 'lg:items-start', center: 'lg:items-center', end: 'lg:items-end', baseline: 'lg:items-baseline', stretch: 'lg:items-stretch' },
    xl: { start: 'xl:items-start', center: 'xl:items-center', end: 'xl:items-end', baseline: 'xl:items-baseline', stretch: 'xl:items-stretch' },
    '@sm': { start: '@sm:items-start', center: '@sm:items-center', end: '@sm:items-end', baseline: '@sm:items-baseline', stretch: '@sm:items-stretch' },
    '@md': { start: '@md:items-start', center: '@md:items-center', end: '@md:items-end', baseline: '@md:items-baseline', stretch: '@md:items-stretch' },
    '@lg': { start: '@lg:items-start', center: '@lg:items-center', end: '@lg:items-end', baseline: '@lg:items-baseline', stretch: '@lg:items-stretch' },
    '@xl': { start: '@xl:items-start', center: '@xl:items-center', end: '@xl:items-end', baseline: '@xl:items-baseline', stretch: '@xl:items-stretch' },
    '@1200': { start: '@[1200px]:items-start', center: '@[1200px]:items-center', end: '@[1200px]:items-end', baseline: '@[1200px]:items-baseline', stretch: '@[1200px]:items-stretch' },
  },
  justify: {
    xs: { start: 'justify-start', center: 'justify-center', end: 'justify-end', between: 'justify-between', around: 'justify-around' },
    sm: { start: 'sm:justify-start', center: 'sm:justify-center', end: 'sm:justify-end', between: 'sm:justify-between', around: 'sm:justify-around' },
    md: { start: 'md:justify-start', center: 'md:justify-center', end: 'md:justify-end', between: 'md:justify-between', around: 'md:justify-around' },
    lg: { start: 'lg:justify-start', center: 'lg:justify-center', end: 'lg:justify-end', between: 'lg:justify-between', around: 'lg:justify-around' },
    xl: { start: 'xl:justify-start', center: 'xl:justify-center', end: 'xl:justify-end', between: 'xl:justify-between', around: 'xl:justify-around' },
    '@sm': { start: '@sm:justify-start', center: '@sm:justify-center', end: '@sm:justify-end', between: '@sm:justify-between', around: '@sm:justify-around' },
    '@md': { start: '@md:justify-start', center: '@md:justify-center', end: '@md:justify-end', between: '@md:justify-between', around: '@md:justify-around' },
    '@lg': { start: '@lg:justify-start', center: '@lg:justify-center', end: '@lg:justify-end', between: '@lg:justify-between', around: '@lg:justify-around' },
    '@xl': { start: '@xl:justify-start', center: '@xl:justify-center', end: '@xl:justify-end', between: '@xl:justify-between', around: '@xl:justify-around' },
    '@1200': { start: '@[1200px]:justify-start', center: '@[1200px]:justify-center', end: '@[1200px]:justify-end', between: '@[1200px]:justify-between', around: '@[1200px]:justify-around' },
  },
};

export type FlexTag = 'div' | 'span' | 'section' | 'ul' | 'ol' | 'nav' | 'header' | 'footer' | 'form' | 'fieldset';

// Shared by Row and Column. `width` takes a FixedWidth or `full`; object form applies per breakpoint or container width.
interface FlexSizing {
  /** Width (`w-[Npx]` or `w-full`). Object form switches it by breakpoint or container width, e.g. `{ xs: 'full', '@1200': 280 }`. */
  width?: Responsive<WidthValue>;
  /** Flex basis (`basis-[Npx]`). */
  basis?: FixedWidth;
  /** Takes the free space: `flex-1 min-w-0`. `minWidth` keeps it at least 10rem wide instead of letting it shrink to 0. */
  grow?: boolean;
  minWidth?: '8rem' | '10rem' | '12rem';
  /** Lets the element shrink below its content width: `min-w-0`. */
  minWidth0?: boolean;
  /** Lets the element shrink below its content height: `min-h-0`. */
  minHeight0?: boolean;
  /** Takes the free space in a flex column and may shrink: `flex-1 min-h-0`. */
  fill?: boolean;
  /** Pushes the element to the near end of a flex row: `ml-auto`. */
  pushStart?: boolean;
  /** Stops the element shrinking below its size: `shrink-0`. */
  shrink?: boolean;
  /** Pushes the element to the far end of its flex column: `mt-auto`. */
  pushEnd?: boolean;
}

export interface RowProps extends HTMLAttributes<HTMLElement>, FlexSizing {
  as?: FlexTag;
  /**
   * Main-axis direction. Default `row`. Object form applies per breakpoint or container width, e.g.
   * `{ xs: 'col', '@1200': 'row' }` stacks below 1200px and lays out in a row above it. Container keys need an `@container` ancestor.
   */
  direction?: Responsive<Direction>;
  /** Gap between items. Object form applies per breakpoint or container width. Default `sm`. */
  gap?: Responsive<Gap>;
  /** Cross-axis alignment (`items-*`). Object form applies per breakpoint or container width. Default `center`. */
  align?: Responsive<Align>;
  /** Main-axis distribution (`justify-*`). Object form applies per breakpoint or container width. Default `start`. */
  justify?: Responsive<Justify>;
  /**
   * Lets items wrap onto new lines. Off by default. Object form applies per breakpoint or container width;
   * `false` in the object emits `flex-nowrap` so a breakpoint can unwrap. Container keys need an `@container` ancestor.
   */
  wrap?: Responsive<boolean>;
}

export interface ColumnProps extends HTMLAttributes<HTMLElement>, FlexSizing {
  as?: FlexTag;
  /** Gap between items. Object form applies per breakpoint or container width. Default `sm`. */
  gap?: Responsive<Gap>;
  /** Cross-axis alignment (`items-*`). Object form applies per breakpoint or container width. Default `stretch`. */
  align?: Responsive<Align>;
  /** Main-axis distribution (`justify-*`). Object form applies per breakpoint or container width. Default `start`. */
  justify?: Responsive<Justify>;
  /** Disables the controls inside an `as="fieldset"` element. Ignored by other tags. */
  disabled?: boolean;
}

function sizingClasses({ width, basis, grow, minWidth, minWidth0, minHeight0, fill, shrink, pushEnd, pushStart }: FlexSizing): string {
  const growClass = grow && (minWidth ? SIZING.growMin[minWidth] : SIZING.grow);
  return cx(
    width !== undefined && resolveResponsive(WIDTH, width), basis && SIZING.basis[basis], growClass,
    minWidth0 && !grow && 'min-w-0', minHeight0 && 'min-h-0', fill && 'flex-1 min-h-0',
    shrink && SIZING.shrink, pushEnd && 'mt-auto', pushStart && 'ml-auto',
  );
}

// Scalar `row` emits nothing so existing Row call sites keep their class list. The object form always writes its
// base key (`row` unless given), so a breakpoint can flip back to row.
function directionClasses(direction: Responsive<Direction>): string {
  if (typeof direction === 'object') return resolveResponsive(DIRECTION, { xs: 'row', ...direction });
  return direction === 'col' ? DIRECTION.xs.col : '';
}

/**
 * Horizontal flex container. Items centre vertically by default. `direction` can stack it by breakpoint.
 * Container keys (`@sm`, `@md`, `@lg`, `@xl`, `@1200`) respond to the nearest `@container` ancestor, which the consumer must set.
 */
export function Row({ as: Tag = 'div', direction = 'row', gap = 'sm', align = 'center', justify = 'start', wrap = false, width, basis, grow, minWidth, minWidth0, minHeight0, fill, shrink, pushEnd, pushStart, className, ...rest }: RowProps) {
  // Scalar `wrap={false}` emits no class, so existing call sites keep their class list.
  const wrapClass = typeof wrap === 'object' ? resolveResponsive(ROW.wrap, wrap) : wrap && ROW.wrap.xs.true;
  return (
    <Tag
      className={cx(ROW.base, directionClasses(direction), resolveResponsive(ROW.gap, gap), resolveResponsive(ROW.align, align), resolveResponsive(ROW.justify, justify), wrapClass, sizingClasses({ width, basis, grow, minWidth, minWidth0, minHeight0, fill, shrink, pushEnd, pushStart }), className)}
      {...rest}
    />
  );
}

/**
 * Vertical flex container. Items stretch across the column by default.
 * Container keys (`@sm`, `@md`, `@lg`, `@xl`, `@1200`) respond to the nearest `@container` ancestor, which the consumer must set.
 */
export function Column({ as: Tag = 'div', gap = 'sm', align = 'stretch', justify = 'start', width, basis, grow, minWidth, minWidth0, minHeight0, fill, shrink, pushEnd, pushStart, className, ...rest }: ColumnProps) {
  return (
    <Tag
      className={cx(COLUMN.base, resolveResponsive(COLUMN.gap, gap), resolveResponsive(COLUMN.align, align), resolveResponsive(COLUMN.justify, justify), sizingClasses({ width, basis, grow, minWidth, minWidth0, minHeight0, fill, shrink, pushEnd, pushStart }), className)}
      {...rest}
    />
  );
}
