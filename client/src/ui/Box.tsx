import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

// Box model for a plain container: padding, flex fill, scroll regions, measure and motion.
// Every class is a literal so Tailwind scans it. Card, Box and the sheet components build on boxClass.
// One inset token for every sheet card: 16px sides below 1200px, 20px from 1200px of the container.
export const INSET = 'px-4 @[1200px]:px-5';

const BOX = {
  // Named padding sets owned here, beside the Space scale.
  special: {
    window: 'p-2 md:p-4',
  },
  grow: 'flex-1 min-h-0',
  minHeight0: 'min-h-0',
  minWidth0: 'min-w-0',
  relative: 'relative',
  scroll: {
    x: 'overflow-x-auto',
    y: 'overflow-y-auto',
    both: 'overflow-auto',
  },
  maxHeight: {
    list: 'max-h-[52vh]',
    picker: 'max-h-56',
    popover: 'max-h-64',
  },
  measure: {
    md: 'max-w-md',
    lg: 'max-w-lg',
  },
  enter: 'enter',
  height: { full: 'h-full', screen: 'min-h-screen', minFull: 'min-h-full' },
  container: '@container',
  textCenter: 'text-center',
  column: 'flex flex-col',
} as const;

export type BoxPadSpecial = keyof typeof BOX.special;
export type BoxScroll = keyof typeof BOX.scroll;
export type BoxMaxHeight = keyof typeof BOX.maxHeight;
export type BoxMeasure = keyof typeof BOX.measure;

export interface BoxStyle {
  pad?: Space | BoxPadSpecial;
  /** Takes the remaining space in a flex column and may shrink below its content: `flex-1 min-h-0`. A number other than 1
   *  is that share of the space (`flex-grow: n`, set inline on Box). */
  grow?: boolean | number;
  minHeight0?: boolean;
  minWidth0?: boolean;
  relative?: boolean;
  scroll?: BoxScroll;
  maxHeight?: BoxMaxHeight;
  measure?: BoxMeasure;
  enter?: boolean;
  /** Fills the parent's height (`h-full`), or the viewport's minimum height (`min-h-screen`). */
  height?: 'full' | 'screen' | 'minFull';
  mt?: Space;
  mb?: Space;
  /** Makes the box a container for `@` breakpoints below it. */
  container?: boolean;
  textCenter?: boolean;
  /** Lays children out in a column. Pair with `gap` for the spacing between them. */
  column?: boolean;
  gap?: Space;
}

/** Class string for a box. Card, Box and the sheet components use it so the box model has one owner. */
export function boxClass({ pad, grow, minHeight0, minWidth0, relative, scroll, maxHeight, measure, enter, height, mt, mb, column, gap, textCenter, container }: BoxStyle = {}): string {
  const special = pad && pad in BOX.special ? BOX.special[pad as BoxPadSpecial] : undefined;
  return cx(
    special ?? (pad !== undefined && SPACE.pad[pad as Space]),
    !!grow && BOX.grow,
    minHeight0 && BOX.minHeight0,
    minWidth0 && BOX.minWidth0,
    relative && BOX.relative,
    scroll && BOX.scroll[scroll],
    maxHeight && BOX.maxHeight[maxHeight],
    measure && BOX.measure[measure],
    enter && BOX.enter,
    height && BOX.height[height],
    mt !== undefined && SPACE.mt[mt],
    mb !== undefined && SPACE.mb[mb],
    column && BOX.column,
    gap && SPACE.gap[gap],
    textCenter && BOX.textCenter,
    container && BOX.container,
  );
}

export interface BoxProps extends BoxStyle, HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'main' | 'article' | 'header' | 'footer' | 'nav' | 'aside' | 'form' | 'fieldset' | 'ul' | 'li';
  /** Disables controls inside an `as="fieldset"` box. */
  disabled?: boolean;
  children?: ReactNode;
}

export function Box({ as: Tag = 'div', className, children, style, ...rest }: BoxProps) {
  const { pad, grow, minHeight0, minWidth0, relative, scroll, maxHeight, measure, enter, height, mt, mb, column, gap, textCenter, container, ...html } = rest as BoxProps;
  // flex-1's grow is 1; any other ratio goes inline. A caller's `style` still wins.
  const ratio = typeof grow === 'number' && grow > 0 && grow !== 1 ? { flexGrow: grow, ...style } : style;
  return (
    <Tag className={cx(boxClass({ pad, grow, minHeight0, minWidth0, relative, scroll, maxHeight, measure, enter, height, mt, mb, column, gap, textCenter, container }), className)} style={ratio} {...html}>{children}</Tag>
  );
}
