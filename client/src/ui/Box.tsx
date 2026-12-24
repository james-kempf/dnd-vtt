import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

// A plain container: padding, fill, scroll regions, measure and motion. Anything else (margins, a fixed height or
// height cap, `@container`) goes in `className`.
const BOX = {
  grow: 'flex-1 min-h-0',
  minHeight0: 'min-h-0',
  minWidth0: 'min-w-0',
  scroll: { y: 'overflow-y-auto', both: 'overflow-auto' },
  measure: { md: 'max-w-md', lg: 'max-w-lg' },
  enter: 'enter',
  column: 'flex flex-col',
} as const;

export interface BoxStyle {
  pad?: Space;
  /** Takes the remaining space in a flex column and may shrink below its content. */
  grow?: boolean;
  minHeight0?: boolean;
  minWidth0?: boolean;
  scroll?: keyof typeof BOX.scroll;
  /** Caps the width at a readable line length. */
  measure?: keyof typeof BOX.measure;
  /** Plays the entrance animation. */
  enter?: boolean;
  /** Lays children out in a column. Pair with `gap` for the spacing between them. */
  column?: boolean;
  gap?: Space;
}

/** Class string for a box, for elements that cannot be a Box. */
export function boxClass(box: BoxStyle): string {
  return cx(
    box.pad && SPACE.pad[box.pad],
    box.grow && BOX.grow,
    box.minHeight0 && BOX.minHeight0,
    box.minWidth0 && BOX.minWidth0,
    box.scroll && BOX.scroll[box.scroll],
    box.measure && BOX.measure[box.measure],
    box.enter && BOX.enter,
    box.column && BOX.column,
    box.gap && SPACE.gap[box.gap],
  );
}

interface BoxProps extends BoxStyle, HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'main' | 'aside' | 'article' | 'form' | 'fieldset';
  /** Disables the controls inside an `as="fieldset"` box. */
  disabled?: boolean;
  children?: ReactNode;
}

export function Box({ as: Tag = 'div', pad, grow, minHeight0, minWidth0, scroll, measure, enter, column, gap, className, ...rest }: BoxProps) {
  return <Tag className={cx(boxClass({ pad, grow, minHeight0, minWidth0, scroll, measure, enter, column, gap }), className)} {...rest} />;
}
