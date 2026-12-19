import type { CSSProperties, HTMLAttributes } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

// Grid and GridItem follow salt-ds GridLayout / GridItem (saltdesignsystem.com/salt/components/layouts/grid-layout).
// Responsive keys. `xs` is the unprefixed base class; `sm` to `xl` are viewport breakpoints (Tailwind defaults).
// Container keys need an ancestor with `@container` (Tailwind v4), or their classes never match. Nothing in this
// library adds `@container` to a wrapper; the consumer sets it. `@sm`/`@md`/`@lg`/`@xl` are Tailwind's container sizes
// (384, 448, 512, 576px). `@1200` is the named container width `--container-1200` (75rem, index.css): a rem value, so
// its rules sort after `@xl` and a prop that combines `@xl` with `@1200` takes the `@1200` value at 1200px+.
// To add a container width: add `--container-N` (in rem) to `@theme`, add the key to `ContainerBreakpoint` and
// `CONTAINER_BREAKPOINTS`, then add a row with the literal `@N:` class to every table below. The `Record` table types
// fail typecheck until each row exists.
export type Breakpoint = 'xs' | 'sm' | 'md' | 'lg' | 'xl';
export type ContainerBreakpoint = '@sm' | '@md' | '@lg' | '@xl' | '@1200';
export type ResponsiveKey = Breakpoint | ContainerBreakpoint;

// Viewport keys first, then container keys. Classes are joined in this order.
const CONTAINER_BREAKPOINTS: ContainerBreakpoint[] = ['@sm', '@md', '@lg', '@xl', '@1200'];
const RESPONSIVE_KEYS: ResponsiveKey[] = ['xs', 'sm', 'md', 'lg', 'xl', ...CONTAINER_BREAKPOINTS];

export type Responsive<T> = T | Partial<Record<ResponsiveKey, T>>;
// Keys are the string form of each value, so a boolean value (`wrap`) indexes as 'true' / 'false'.
export type ResponsiveTable<T extends string | number | boolean> = Record<ResponsiveKey, Record<`${T}`, string>>;

// Scalar values apply at the base (xs); an object applies each value at its key, in RESPONSIVE_KEYS order.
export function resolveResponsive<T extends string | number | boolean>(table: ResponsiveTable<T>, value: Responsive<T>): string {
  if (typeof value !== 'object') return table.xs[`${value}`];
  return cx(...RESPONSIVE_KEYS.map((key) => {
    const v = value[key];
    return v === undefined ? undefined : table[key][`${v}`];
  }));
}

/** A track count (N equal columns or rows) or any CSS `grid-template-columns` / `grid-template-rows` value. */
export type GridTemplate = number | string;
type Alignment = 'start' | 'center' | 'end' | 'stretch';

// Templates and spans go through one CSS variable per responsive key: the value is set inline and a literal class per key
// reads it, so any number or template string works without a class per value. A class is added only for keys the prop
// sets, on the element that sets the variable, so variables inherited from an outer Grid are never read.
type VarTable = { vars: Record<ResponsiveKey, `--${string}`>; classes: Record<ResponsiveKey, string> };

const COLUMNS: VarTable = {
  vars: { xs: '--grid-cols', sm: '--grid-cols-sm', md: '--grid-cols-md', lg: '--grid-cols-lg', xl: '--grid-cols-xl', '@sm': '--grid-cols-csm', '@md': '--grid-cols-cmd', '@lg': '--grid-cols-clg', '@xl': '--grid-cols-cxl', '@1200': '--grid-cols-c1200' },
  classes: { xs: 'grid-cols-(--grid-cols)', sm: 'sm:grid-cols-(--grid-cols-sm)', md: 'md:grid-cols-(--grid-cols-md)', lg: 'lg:grid-cols-(--grid-cols-lg)', xl: 'xl:grid-cols-(--grid-cols-xl)', '@sm': '@sm:grid-cols-(--grid-cols-csm)', '@md': '@md:grid-cols-(--grid-cols-cmd)', '@lg': '@lg:grid-cols-(--grid-cols-clg)', '@xl': '@xl:grid-cols-(--grid-cols-cxl)', '@1200': '@1200:grid-cols-(--grid-cols-c1200)' },
};
const ROWS: VarTable = {
  vars: { xs: '--grid-rows', sm: '--grid-rows-sm', md: '--grid-rows-md', lg: '--grid-rows-lg', xl: '--grid-rows-xl', '@sm': '--grid-rows-csm', '@md': '--grid-rows-cmd', '@lg': '--grid-rows-clg', '@xl': '--grid-rows-cxl', '@1200': '--grid-rows-c1200' },
  classes: { xs: 'grid-rows-(--grid-rows)', sm: 'sm:grid-rows-(--grid-rows-sm)', md: 'md:grid-rows-(--grid-rows-md)', lg: 'lg:grid-rows-(--grid-rows-lg)', xl: 'xl:grid-rows-(--grid-rows-xl)', '@sm': '@sm:grid-rows-(--grid-rows-csm)', '@md': '@md:grid-rows-(--grid-rows-cmd)', '@lg': '@lg:grid-rows-(--grid-rows-clg)', '@xl': '@xl:grid-rows-(--grid-rows-cxl)', '@1200': '@1200:grid-rows-(--grid-rows-c1200)' },
};
// `col-span-(--v)` is `grid-column: span var(--v) / span var(--v)`, so these variables hold the bare count.
const COL_SPAN: VarTable = {
  vars: { xs: '--col-span', sm: '--col-span-sm', md: '--col-span-md', lg: '--col-span-lg', xl: '--col-span-xl', '@sm': '--col-span-csm', '@md': '--col-span-cmd', '@lg': '--col-span-clg', '@xl': '--col-span-cxl', '@1200': '--col-span-c1200' },
  classes: { xs: 'col-span-(--col-span)', sm: 'sm:col-span-(--col-span-sm)', md: 'md:col-span-(--col-span-md)', lg: 'lg:col-span-(--col-span-lg)', xl: 'xl:col-span-(--col-span-xl)', '@sm': '@sm:col-span-(--col-span-csm)', '@md': '@md:col-span-(--col-span-cmd)', '@lg': '@lg:col-span-(--col-span-clg)', '@xl': '@xl:col-span-(--col-span-cxl)', '@1200': '@1200:col-span-(--col-span-c1200)' },
};
const ROW_SPAN: VarTable = {
  vars: { xs: '--row-span', sm: '--row-span-sm', md: '--row-span-md', lg: '--row-span-lg', xl: '--row-span-xl', '@sm': '--row-span-csm', '@md': '--row-span-cmd', '@lg': '--row-span-clg', '@xl': '--row-span-cxl', '@1200': '--row-span-c1200' },
  classes: { xs: 'row-span-(--row-span)', sm: 'sm:row-span-(--row-span-sm)', md: 'md:row-span-(--row-span-md)', lg: 'lg:row-span-(--row-span-lg)', xl: 'xl:row-span-(--row-span-xl)', '@sm': '@sm:row-span-(--row-span-csm)', '@md': '@md:row-span-(--row-span-cmd)', '@lg': '@lg:row-span-(--row-span-clg)', '@xl': '@xl:row-span-(--row-span-cxl)', '@1200': '@1200:row-span-(--row-span-c1200)' },
};

type VarResult = { classes: string[]; style: Record<string, string> };

function responsiveVars<T>(table: VarTable, value: Responsive<T> | undefined, toCss: (v: T) => string): VarResult {
  const out: VarResult = { classes: [], style: {} };
  if (value === undefined) return out;
  const entries = typeof value === 'object' && value !== null ? value as Partial<Record<ResponsiveKey, T>> : { xs: value as T };
  for (const key of RESPONSIVE_KEYS) {
    const v = entries[key];
    if (v === undefined) continue;
    out.classes.push(table.classes[key]);
    out.style[table.vars[key]] = toCss(v);
  }
  return out;
}

// A number N is N equal tracks (Tailwind's `grid-cols-N`); a string is the raw template.
const template = (v: GridTemplate) => (typeof v === 'number' ? `repeat(${v}, minmax(0, 1fr))` : v);

// Every class is a literal so Tailwind's scanner generates it. Composition only joins these strings.
const GRID = {
  base: 'grid',
  align: { start: 'items-start', center: 'items-center', end: 'items-end', baseline: 'items-baseline', stretch: 'items-stretch' } satisfies Record<Alignment | 'baseline', string>,
  justify: { start: 'justify-items-start', center: 'justify-items-center', end: 'justify-items-end', stretch: 'justify-items-stretch' } satisfies Record<Alignment, string>,
};

const GRID_ITEM = {
  horizontal: { start: 'justify-self-start', center: 'justify-self-center', end: 'justify-self-end', stretch: 'justify-self-stretch' } satisfies Record<Alignment, string>,
  vertical: { start: 'self-start', center: 'self-center', end: 'self-end', stretch: 'self-stretch' } satisfies Record<Alignment, string>,
  column: 'flex flex-col',
};

// Like salt, `columnGap` and `rowGap` default to `gap`. With neither set, one `gap-*` class covers both axes.
function gapClasses({ gap = 'sm', columnGap, rowGap }: Pick<GridProps, 'gap' | 'columnGap' | 'rowGap'>): string {
  if (columnGap === undefined && rowGap === undefined) return SPACE.gap[gap];
  return cx(SPACE.gapX[columnGap ?? gap], SPACE.gapY[rowGap ?? gap]);
}

export interface GridProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'ul' | 'ol' | 'nav';
  /**
   * Column tracks. A number N is N equal columns; a string is any `grid-template-columns` value, e.g.
   * `repeat(auto-fill, minmax(min(100%, 13.5rem), 1fr))` or `280px 280px 616px`. Object form applies per breakpoint or
   * container width: `{ xs: 1, md: 3, '@1200': '1fr 2fr' }`. Container keys need an ancestor with `@container`. Default 1.
   */
  columns?: Responsive<GridTemplate>;
  /** Row tracks, same values as `columns` (`grid-template-rows`). Omitted, rows are implicit and size to content. */
  rows?: Responsive<GridTemplate>;
  /** Gap on both axes. Default `sm`. */
  gap?: Space;
  /** Gap between columns. Defaults to `gap`. */
  columnGap?: Space;
  /** Gap between rows. Defaults to `gap`. */
  rowGap?: Space;
  /** Aligns items within their cells (`align-items`). Omitted keeps the browser default. */
  align?: Alignment | 'baseline';
  /** Aligns items horizontally within their cells (`justify-items`). Omitted keeps the browser default. */
  justify?: Alignment;
}

/**
 * CSS grid container (salt GridLayout). Items past the column count wrap to the next row.
 * Container keys (`@sm`, `@md`, `@lg`, `@xl`, `@1200`) respond to the nearest `@container` ancestor, which the consumer must set.
 */
export function Grid({ as: Tag = 'div', columns = 1, rows, gap, columnGap, rowGap, align, justify, className, style, ...rest }: GridProps) {
  const cols = responsiveVars(COLUMNS, columns, template);
  const rws = responsiveVars(ROWS, rows, template);
  return (
    <Tag
      className={cx(GRID.base, ...cols.classes, ...rws.classes, gapClasses({ gap, columnGap, rowGap }), align && GRID.align[align], justify && GRID.justify[justify], className)}
      style={{ ...cols.style, ...rws.style, ...style } as CSSProperties}
      {...rest}
    />
  );
}

export interface GridItemProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'li';
  /** Columns spanned. Object form applies per breakpoint or container width. Default 1. */
  colSpan?: Responsive<number>;
  /** Rows spanned. Object form applies per breakpoint or container width. Omitted spans one row (no class). */
  rowSpan?: Responsive<number>;
  /** Places the item horizontally in its area (`justify-self`). Omitted follows the Grid's `justify`. */
  horizontalAlignment?: Alignment;
  /** Places the item vertically in its area (`align-self`). Omitted follows the Grid's `align`. */
  verticalAlignment?: Alignment;
  /**
   * Stacks the children in a column (`flex flex-col`) inside the cell, which is as tall as its row(s), so a child
   * with `grow` fills the rest of the cell's height. Omitted, children are blocks of their content height.
   */
  column?: boolean;
  /** Space between stacked children, with `column`. Default `none`. */
  gap?: Space;
}

/** A cell in a Grid (salt GridItem) that can span columns and rows. Container keys need an `@container` ancestor. */
export function GridItem({ as: Tag = 'div', colSpan = 1, rowSpan, horizontalAlignment, verticalAlignment, column = false, gap, className, style, ...rest }: GridItemProps) {
  const col = responsiveVars(COL_SPAN, colSpan, String);
  const row = responsiveVars(ROW_SPAN, rowSpan, String);
  return (
    <Tag
      className={cx(...col.classes, ...row.classes, horizontalAlignment && GRID_ITEM.horizontal[horizontalAlignment], verticalAlignment && GRID_ITEM.vertical[verticalAlignment], column && GRID_ITEM.column, column && gap && SPACE.gap[gap], className)}
      style={{ ...col.style, ...row.style, ...style } as CSSProperties}
      {...rest}
    />
  );
}
