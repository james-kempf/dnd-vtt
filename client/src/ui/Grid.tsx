import type { CSSProperties, HTMLAttributes } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

// Responsive keys, each with the suffix of its CSS variables. `xs` is the unprefixed base; `sm`, `md` and `xl` are
// viewport breakpoints; `@` keys are container widths (384, 448, 576 and 1200px) and never match without an
// `@container` ancestor, which the consumer sets. `@1200` is `--container-1200` (75rem, index.css): a rem value, so its
// rules sort after `@xl` and win at 1200px+.
// To add a key: add it here with its literal class in every table below (typecheck fails until each has it); a new
// container width also needs `--container-N` (in rem) in `@theme`.
const SUFFIX = { xs: '', sm: '-sm', md: '-md', xl: '-xl', '@sm': '-csm', '@md': '-cmd', '@xl': '-cxl', '@1200': '-c1200' } as const;

type Key = keyof typeof SUFFIX;
const KEYS = Object.keys(SUFFIX) as Key[];

/** One value for every width, or an object of values per key. */
type Responsive<T extends string | number> = T | Partial<Record<Key, T>>;

// The value of each key goes inline through a CSS variable that a literal class reads, so any count or template works
// without a class per value. Only the keys a prop sets get a class, so variables of an outer Grid are never read.
interface Track { name: string; classes: Record<Key, string> }

const COLUMNS: Track = {
  name: '--grid-cols',
  classes: { xs: 'grid-cols-(--grid-cols)', sm: 'sm:grid-cols-(--grid-cols-sm)', md: 'md:grid-cols-(--grid-cols-md)', xl: 'xl:grid-cols-(--grid-cols-xl)', '@sm': '@sm:grid-cols-(--grid-cols-csm)', '@md': '@md:grid-cols-(--grid-cols-cmd)', '@xl': '@xl:grid-cols-(--grid-cols-cxl)', '@1200': '@1200:grid-cols-(--grid-cols-c1200)' },
};
const ROWS: Track = {
  name: '--grid-rows',
  classes: { xs: 'grid-rows-(--grid-rows)', sm: 'sm:grid-rows-(--grid-rows-sm)', md: 'md:grid-rows-(--grid-rows-md)', xl: 'xl:grid-rows-(--grid-rows-xl)', '@sm': '@sm:grid-rows-(--grid-rows-csm)', '@md': '@md:grid-rows-(--grid-rows-cmd)', '@xl': '@xl:grid-rows-(--grid-rows-cxl)', '@1200': '@1200:grid-rows-(--grid-rows-c1200)' },
};
// `col-span-(--v)` is `grid-column: span var(--v) / span var(--v)`, so these variables hold the bare count.
const COL_SPAN: Track = {
  name: '--col-span',
  classes: { xs: 'col-span-(--col-span)', sm: 'sm:col-span-(--col-span-sm)', md: 'md:col-span-(--col-span-md)', xl: 'xl:col-span-(--col-span-xl)', '@sm': '@sm:col-span-(--col-span-csm)', '@md': '@md:col-span-(--col-span-cmd)', '@xl': '@xl:col-span-(--col-span-cxl)', '@1200': '@1200:col-span-(--col-span-c1200)' },
};
const ROW_SPAN: Track = {
  name: '--row-span',
  classes: { xs: 'row-span-(--row-span)', sm: 'sm:row-span-(--row-span-sm)', md: 'md:row-span-(--row-span-md)', xl: 'xl:row-span-(--row-span-xl)', '@sm': '@sm:row-span-(--row-span-csm)', '@md': '@md:row-span-(--row-span-cmd)', '@xl': '@xl:row-span-(--row-span-cxl)', '@1200': '@1200:row-span-(--row-span-c1200)' },
};

/** The classes and inline variables that apply `value` to a track. */
function responsive(track: Track, value: Responsive<string | number> | undefined, toCss: (v: string | number) => string = String) {
  const values = typeof value === 'object' ? value : { xs: value };
  const set = KEYS.filter(key => values[key] !== undefined);
  return {
    className: cx(...set.map(key => track.classes[key])),
    style: Object.fromEntries(set.map(key => [track.name + SUFFIX[key], toCss(values[key]!)])) as CSSProperties,
  };
}

/** A number is that many equal tracks; a string is any `grid-template-columns` / `grid-template-rows` value. */
const template = (v: string | number) => (typeof v === 'number' ? `repeat(${v}, minmax(0, 1fr))` : v);

const GRID = {
  base: 'grid',
  align: { start: 'items-start', center: 'items-center' },
  itemColumn: 'flex flex-col',
} as const;

interface GridProps extends HTMLAttributes<HTMLElement> {
  as?: 'div' | 'ul';
  /** Column tracks: a count of equal columns or a template, e.g. `{ xs: 1, md: 3, '@1200': '1fr 2fr' }`. Default 1. */
  columns?: Responsive<number | string>;
  /** Row tracks, same values as `columns`. Omitted, rows size to their content. */
  rows?: Responsive<number | string>;
  /** Gap on both axes. Default `sm`. */
  gap?: Space;
  /** Gap between rows. Defaults to `gap`. */
  rowGap?: Space;
  /** Aligns items vertically within their cells. Omitted, they stretch. */
  align?: keyof typeof GRID.align;
}

/** CSS grid container. Items past the column count wrap to the next row. */
export function Grid({ as: Tag = 'div', columns = 1, rows, gap = 'sm', rowGap, align, className, style, ...rest }: GridProps) {
  const cols = responsive(COLUMNS, columns, template);
  const rws = responsive(ROWS, rows, template);
  return (
    <Tag
      className={cx(GRID.base, cols.className, rws.className, rowGap ? cx(SPACE.gapX[gap], SPACE.gapY[rowGap]) : SPACE.gap[gap], align && GRID.align[align], className)}
      style={{ ...cols.style, ...rws.style, ...style }}
      {...rest}
    />
  );
}

interface GridItemProps extends HTMLAttributes<HTMLDivElement> {
  /** Columns spanned. Default 1. */
  colSpan?: Responsive<number>;
  /** Rows spanned. Default 1. */
  rowSpan?: Responsive<number>;
  /** Stacks the children in a column as tall as the cell, so a child with `grow` fills the rest of its height. */
  column?: boolean;
  /** Space between stacked children, with `column`. */
  gap?: Space;
}

/** A cell in a Grid that can span columns and rows. */
export function GridItem({ colSpan = 1, rowSpan, column, gap, className, style, ...rest }: GridItemProps) {
  const col = responsive(COL_SPAN, colSpan);
  const row = responsive(ROW_SPAN, rowSpan);
  return (
    <div
      className={cx(col.className, row.className, column && GRID.itemColumn, column && gap && SPACE.gap[gap], className)}
      style={{ ...col.style, ...row.style, ...style }}
      {...rest}
    />
  );
}
