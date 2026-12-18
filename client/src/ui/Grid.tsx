import type { CSSProperties, HTMLAttributes } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

// Responsive keys. `xs` is the unprefixed base class; `sm` to `xl` are viewport breakpoints (Tailwind defaults).
// Container keys need an ancestor with `@container` (Tailwind v4), or their classes never match. Nothing in this
// library adds `@container` to a wrapper; the consumer sets it. `@sm`/`@md`/`@lg`/`@xl` are Tailwind's container sizes
// (384, 448, 512, 576px). `@1200` is `@[1200px]`.
// To add a container width: add it to `ContainerBreakpoint` and `CONTAINER_BREAKPOINTS`, then add a row with the literal
// `@[Npx]:` class to every table below. The `Record` table types fail typecheck until each row exists.
export type Breakpoint = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type ContainerBreakpoint = '@sm' | '@md' | '@lg' | '@xl' | '@1200';
export type ResponsiveKey = Breakpoint | ContainerBreakpoint;

// Viewport keys first, then container keys. Classes are joined in this order.
const CONTAINER_BREAKPOINTS: ContainerBreakpoint[] = ['@sm', '@md', '@lg', '@xl', '@1200'];
const RESPONSIVE_KEYS: ResponsiveKey[] = ['xs', 'sm', 'md', 'lg', 'xl', ...CONTAINER_BREAKPOINTS];

export type Responsive<T> = T | Partial<Record<ResponsiveKey, T>>;
// Keys are the string form of each value, so a boolean value (`wrap`) indexes as 'true' / 'false'.
export type ResponsiveTable<T extends string | number | boolean> = Record<ResponsiveKey, Record<`${T}`, string>>;

type ColumnCount = 1 | 2 | 3 | 4 | 5 | 6 | 12;
type ColSpan = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
type Alignment = 'start' | 'center' | 'end' | 'stretch';

// Every class is a literal so Tailwind's scanner generates it. Composition only joins these strings.
const GRID: {
  base: string;
  columns: ResponsiveTable<ColumnCount>;
  align: Record<Alignment | 'baseline', string>;
  justify: Record<Alignment, string>;
} = {
  base: 'grid',
  columns: {
    xs: { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4', 5: 'grid-cols-5', 6: 'grid-cols-6', 12: 'grid-cols-12' },
    sm: { 1: 'sm:grid-cols-1', 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3', 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5', 6: 'sm:grid-cols-6', 12: 'sm:grid-cols-12' },
    md: { 1: 'md:grid-cols-1', 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-4', 5: 'md:grid-cols-5', 6: 'md:grid-cols-6', 12: 'md:grid-cols-12' },
    lg: { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5', 6: 'lg:grid-cols-6', 12: 'lg:grid-cols-12' },
    xl: { 1: 'xl:grid-cols-1', 2: 'xl:grid-cols-2', 3: 'xl:grid-cols-3', 4: 'xl:grid-cols-4', 5: 'xl:grid-cols-5', 6: 'xl:grid-cols-6', 12: 'xl:grid-cols-12' },
    '@sm': { 1: '@sm:grid-cols-1', 2: '@sm:grid-cols-2', 3: '@sm:grid-cols-3', 4: '@sm:grid-cols-4', 5: '@sm:grid-cols-5', 6: '@sm:grid-cols-6', 12: '@sm:grid-cols-12' },
    '@md': { 1: '@md:grid-cols-1', 2: '@md:grid-cols-2', 3: '@md:grid-cols-3', 4: '@md:grid-cols-4', 5: '@md:grid-cols-5', 6: '@md:grid-cols-6', 12: '@md:grid-cols-12' },
    '@lg': { 1: '@lg:grid-cols-1', 2: '@lg:grid-cols-2', 3: '@lg:grid-cols-3', 4: '@lg:grid-cols-4', 5: '@lg:grid-cols-5', 6: '@lg:grid-cols-6', 12: '@lg:grid-cols-12' },
    '@xl': { 1: '@xl:grid-cols-1', 2: '@xl:grid-cols-2', 3: '@xl:grid-cols-3', 4: '@xl:grid-cols-4', 5: '@xl:grid-cols-5', 6: '@xl:grid-cols-6', 12: '@xl:grid-cols-12' },
    '@1200': { 1: '@[1200px]:grid-cols-1', 2: '@[1200px]:grid-cols-2', 3: '@[1200px]:grid-cols-3', 4: '@[1200px]:grid-cols-4', 5: '@[1200px]:grid-cols-5', 6: '@[1200px]:grid-cols-6', 12: '@[1200px]:grid-cols-12' },
  },
  align: { start: 'items-start', center: 'items-center', end: 'items-end', baseline: 'items-baseline', stretch: 'items-stretch' },
  justify: { start: 'justify-items-start', center: 'justify-items-center', end: 'justify-items-end', stretch: 'justify-items-stretch' },
};

const GRID_ITEM: {
  colSpan: ResponsiveTable<ColSpan>;
} = {
  colSpan: {
    xs: { 1: 'col-span-1', 2: 'col-span-2', 3: 'col-span-3', 4: 'col-span-4', 5: 'col-span-5', 6: 'col-span-6', 7: 'col-span-7', 8: 'col-span-8', 9: 'col-span-9', 10: 'col-span-10', 11: 'col-span-11', 12: 'col-span-12' },
    sm: { 1: 'sm:col-span-1', 2: 'sm:col-span-2', 3: 'sm:col-span-3', 4: 'sm:col-span-4', 5: 'sm:col-span-5', 6: 'sm:col-span-6', 7: 'sm:col-span-7', 8: 'sm:col-span-8', 9: 'sm:col-span-9', 10: 'sm:col-span-10', 11: 'sm:col-span-11', 12: 'sm:col-span-12' },
    md: { 1: 'md:col-span-1', 2: 'md:col-span-2', 3: 'md:col-span-3', 4: 'md:col-span-4', 5: 'md:col-span-5', 6: 'md:col-span-6', 7: 'md:col-span-7', 8: 'md:col-span-8', 9: 'md:col-span-9', 10: 'md:col-span-10', 11: 'md:col-span-11', 12: 'md:col-span-12' },
    lg: { 1: 'lg:col-span-1', 2: 'lg:col-span-2', 3: 'lg:col-span-3', 4: 'lg:col-span-4', 5: 'lg:col-span-5', 6: 'lg:col-span-6', 7: 'lg:col-span-7', 8: 'lg:col-span-8', 9: 'lg:col-span-9', 10: 'lg:col-span-10', 11: 'lg:col-span-11', 12: 'lg:col-span-12' },
    xl: { 1: 'xl:col-span-1', 2: 'xl:col-span-2', 3: 'xl:col-span-3', 4: 'xl:col-span-4', 5: 'xl:col-span-5', 6: 'xl:col-span-6', 7: 'xl:col-span-7', 8: 'xl:col-span-8', 9: 'xl:col-span-9', 10: 'xl:col-span-10', 11: 'xl:col-span-11', 12: 'xl:col-span-12' },
    '@sm': { 1: '@sm:col-span-1', 2: '@sm:col-span-2', 3: '@sm:col-span-3', 4: '@sm:col-span-4', 5: '@sm:col-span-5', 6: '@sm:col-span-6', 7: '@sm:col-span-7', 8: '@sm:col-span-8', 9: '@sm:col-span-9', 10: '@sm:col-span-10', 11: '@sm:col-span-11', 12: '@sm:col-span-12' },
    '@md': { 1: '@md:col-span-1', 2: '@md:col-span-2', 3: '@md:col-span-3', 4: '@md:col-span-4', 5: '@md:col-span-5', 6: '@md:col-span-6', 7: '@md:col-span-7', 8: '@md:col-span-8', 9: '@md:col-span-9', 10: '@md:col-span-10', 11: '@md:col-span-11', 12: '@md:col-span-12' },
    '@lg': { 1: '@lg:col-span-1', 2: '@lg:col-span-2', 3: '@lg:col-span-3', 4: '@lg:col-span-4', 5: '@lg:col-span-5', 6: '@lg:col-span-6', 7: '@lg:col-span-7', 8: '@lg:col-span-8', 9: '@lg:col-span-9', 10: '@lg:col-span-10', 11: '@lg:col-span-11', 12: '@lg:col-span-12' },
    '@xl': { 1: '@xl:col-span-1', 2: '@xl:col-span-2', 3: '@xl:col-span-3', 4: '@xl:col-span-4', 5: '@xl:col-span-5', 6: '@xl:col-span-6', 7: '@xl:col-span-7', 8: '@xl:col-span-8', 9: '@xl:col-span-9', 10: '@xl:col-span-10', 11: '@xl:col-span-11', 12: '@xl:col-span-12' },
    '@1200': { 1: '@[1200px]:col-span-1', 2: '@[1200px]:col-span-2', 3: '@[1200px]:col-span-3', 4: '@[1200px]:col-span-4', 5: '@[1200px]:col-span-5', 6: '@[1200px]:col-span-6', 7: '@[1200px]:col-span-7', 8: '@[1200px]:col-span-8', 9: '@[1200px]:col-span-9', 10: '@[1200px]:col-span-10', 11: '@[1200px]:col-span-11', 12: '@[1200px]:col-span-12' },
  },
};

// Scalar values apply at the base (xs); an object applies each value at its key, in RESPONSIVE_KEYS order.
export function resolveResponsive<T extends string | number | boolean>(table: ResponsiveTable<T>, value: Responsive<T>): string {
  if (typeof value !== 'object') return table.xs[`${value}`];
  return cx(...RESPONSIVE_KEYS.map((key) => {
    const v = value[key];
    return v === undefined ? undefined : table[key][`${v}`];
  }));
}

// `gap` alone sets both axes. Setting `rowGap` switches to per-axis classes so the row value wins.
function gapClasses({ gap, rowGap }: Pick<GridProps, 'gap' | 'rowGap'>): string {
  if (rowGap === undefined) return SPACE.gap[gap ?? 'sm'];
  return cx(SPACE.gapX[gap ?? 'sm'], SPACE.gapY[rowGap]);
}

export interface GridProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'ul' | 'ol' | 'nav';
  /**
   * Track count (1 to 6, or 12). Object form applies per breakpoint or container width:
   * `{ xs: 1, md: 3, '@1200': 6 }`. Container keys need an ancestor with `@container`. Default 1.
   */
  columns?: Responsive<ColumnCount>;
  /**
   * Explicit tracks: any CSS `grid-template-columns` value, set through the `--grid-tracks` variable. Replaces
   * `columns`. Use it for unequal or content-driven tracks, e.g. `repeat(auto-fit, minmax(min(280px, 100%), 1fr))`
   * wraps to fewer columns as the grid narrows. A prefixed `grid-cols-*` class in `className` still overrides it at
   * that width, because variant classes come after the base class.
   */
  tracks?: string;
  /** Gap on both axes. Default `sm`. */
  gap?: Space;
  /** Row gap only. Overrides `gap` for the vertical axis. */
  rowGap?: Space;
  /** Aligns items within their cells (`align-items`). Omitted keeps the browser default. */
  align?: Alignment | 'baseline';
  /** Aligns items horizontally within their cells (`justify-items`). Omitted keeps the browser default. */
  justify?: Alignment;
}

/**
 * CSS grid container with a fixed number of equal columns. Items past the column count wrap to the next row.
 * Container keys (`@sm`, `@md`, `@lg`, `@xl`, `@1200`) respond to the nearest `@container` ancestor, which the consumer must set.
 */
export function Grid({ as: Tag = 'div', columns = 1, tracks, gap, rowGap, align, justify, className, style, ...rest }: GridProps) {
  return (
    <Tag
      className={cx(GRID.base, tracks === undefined ? resolveResponsive(GRID.columns, columns) : 'grid-cols-(--grid-tracks)', gapClasses({ gap, rowGap }), align && GRID.align[align], justify && GRID.justify[justify], className)}
      style={tracks === undefined ? style : { '--grid-tracks': tracks, ...style } as CSSProperties}
      {...rest}
    />
  );
}

export interface GridItemProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'li';
  /** Columns spanned (1 to 12). Object form applies per breakpoint or container width. Default 1. */
  colSpan?: Responsive<ColSpan>;
}

/** A cell in a Grid that can span several columns. Container keys need an `@container` ancestor. */
export function GridItem({ as: Tag = 'div', colSpan = 1, className, ...rest }: GridItemProps) {
  return (
    <Tag
      className={cx(resolveResponsive(GRID_ITEM.colSpan, colSpan), className)}
      {...rest}
    />
  );
}
