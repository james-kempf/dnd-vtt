import type { HTMLAttributes } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

// Row and Column are the flex layouts. Every prop takes one plain value that applies at every window size.
// Fixed column tracks (e.g. 280 | 280 | 616) are a grid: use `Grid`. Anything else (margins, a height cap, the
// `basis-*` at which an item of a `wrap` Row breaks onto a new line) goes in `className`.
const FLEX = {
  row: 'flex',
  column: 'flex flex-col',
  align: { start: 'items-start', center: 'items-center', end: 'items-end', stretch: 'items-stretch' },
  justify: { start: 'justify-start', center: 'justify-center', end: 'justify-end', 'space-between': 'justify-between' },
  wrap: 'flex-wrap',
  // Starts from the content size (basis auto), and may shrink below it so long content truncates or scrolls.
  grow: 'grow min-w-0 min-h-0',
} as const;

interface FlexProps extends HTMLAttributes<HTMLElement> {
  /** Space between items. Default `sm` (8px). */
  gap?: Space;
  /** Cross-axis alignment. Default `center` in a Row, `stretch` in a Column. */
  align?: keyof typeof FLEX.align;
  /** Main-axis distribution. Default `start`. */
  justify?: keyof typeof FLEX.justify;
  /** Takes a share of the free space when it sits inside another flex container. */
  grow?: boolean;
}

interface RowProps extends FlexProps {
  as?: 'div' | 'span' | 'ol' | 'form';
  /**
   * Lets items break onto new lines when the row runs out of width. A line is as tall as its tallest item, not the
   * Row: in a fixed-height Row, cap a scrolling item with `className="max-h-full"`.
   */
  wrap?: boolean;
}

interface ColumnProps extends FlexProps {
  as?: 'div' | 'span' | 'ol' | 'nav' | 'form' | 'fieldset';
  /** Disables the controls inside an `as="fieldset"` column. */
  disabled?: boolean;
}

/** Horizontal flex layout. */
export function Row({ as: Tag = 'div', gap = 'sm', align = 'center', justify = 'start', wrap, grow, className, ...rest }: RowProps) {
  return <Tag className={cx(FLEX.row, SPACE.gap[gap], FLEX.align[align], FLEX.justify[justify], wrap && FLEX.wrap, grow && FLEX.grow, className)} {...rest} />;
}

/** Vertical stack. */
export function Column({ as: Tag = 'div', gap = 'sm', align = 'stretch', justify = 'start', grow, className, ...rest }: ColumnProps) {
  return <Tag className={cx(FLEX.column, SPACE.gap[gap], FLEX.align[align], FLEX.justify[justify], grow && FLEX.grow, className)} {...rest} />;
}
