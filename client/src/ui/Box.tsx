import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

// Box model for a plain container: padding, flex fill, scroll regions, measure and motion.
// Every class is a literal so Tailwind scans it. Card, Box and the sheet components build on boxClass.
// One inset token for every sheet card: 16px sides below 1200px, 20px from 1200px of the container.
export const INSET = 'px-4 @[1200px]:px-5';

export type Pad = '0' | '1' | '1.5' | '2' | '2.5' | '3' | '3.5' | '4' | '5' | '6' | '8';

const BOX = {
  pad: {
    '0': 'p-0', '1': 'p-1', '1.5': 'p-1.5', '2': 'p-2', '2.5': 'p-2.5', '3': 'p-3', '3.5': 'p-3.5', '4': 'p-4', '5': 'p-5', '6': 'p-6', '8': 'p-8',
  },
  padX: {
    '0': 'px-0', '1': 'px-1', '1.5': 'px-1.5', '2': 'px-2', '2.5': 'px-2.5', '3': 'px-3', '3.5': 'px-3.5', '4': 'px-4', '5': 'px-5', '6': 'px-6', '8': 'px-8',
  },
  padY: {
    '0': 'py-0', '1': 'py-1', '1.5': 'py-1.5', '2': 'py-2', '2.5': 'py-2.5', '3': 'py-3', '3.5': 'py-3.5', '4': 'py-4', '5': 'py-5', '6': 'py-6', '8': 'py-8',
  },
  padTop: { '0': 'pt-0', '1': 'pt-1', '2': 'pt-2', '3': 'pt-3', '4': 'pt-4' },
  padRight: { '0': 'pr-0', '1': 'pr-1', '2': 'pr-2' },
  // Named padding sets owned here. `inset` is the sheet's card inset (16px, 20px from 1200px of the container).
  special: {
    page: 'p-5 md:p-6',
    inset: INSET,
    window: 'p-2 md:p-4',
    sheetEdge: 'px-3 md:px-4 @[1200px]:px-0',
  },
  fill: 'flex-1 min-h-0',
  sticky: 'lg:sticky lg:top-4',
  minHeight0: 'min-h-0',
  block: 'w-full',
  minWidth0: 'min-w-0',
  centered: 'mx-auto',
  relative: 'relative',
  scroll: {
    x: 'overflow-x-auto',
    y: 'overflow-y-auto',
    both: 'overflow-auto',
    // Scrolls vertically only from the 1200px container width up; below it the box grows with its content.
    wideY: '@[1200px]:overflow-y-auto',
  },
  maxHeight: {
    list: 'max-h-[52vh]',
    picker: 'max-h-56',
    popover: 'max-h-64',
    chips: 'max-h-[52px]',
  },
  measure: {
    md: 'max-w-md',
    lg: 'max-w-lg',
    narrow: 'max-w-5xl',
    sheet: 'max-w-[1200px]',
  },
  enter: 'enter',
  height: { full: 'h-full', screen: 'min-h-screen', minFull: 'min-h-full' },
  mt: { '1': 'mt-1', '2': 'mt-2', '3': 'mt-3', '4': 'mt-4', '5': 'mt-5', '8': 'mt-8' },
  mb: { '1': 'mb-1', '4': 'mb-4', '6': 'mb-6' },
  container: '@container',
  width: { '14': 'w-14' },
  textRight: 'text-right',
  textCenter: 'text-center',
  column: 'flex flex-col',
  gap: { '1': 'gap-1', '2': 'gap-2', '3': 'gap-3', '4': 'gap-4', '5': 'gap-5', '6': 'gap-6' },
  textLeft: 'text-left',
} as const;

export type BoxPadSpecial = keyof typeof BOX.special;
export type BoxScroll = keyof typeof BOX.scroll;
export type BoxMaxHeight = keyof typeof BOX.maxHeight;
export type BoxMeasure = keyof typeof BOX.measure;

export interface BoxStyle {
  pad?: Pad | BoxPadSpecial;
  padX?: Pad;
  padY?: Pad;
  padTop?: keyof typeof BOX.padTop;
  padRight?: keyof typeof BOX.padRight;
  /** Takes the remaining space in a flex column and may shrink below its content: `flex-1 min-h-0`. */
  fill?: boolean;
  minHeight0?: boolean;
  /** Sticks to the top of the viewport from the lg breakpoint. */
  sticky?: boolean;
  /** Full width of the parent. */
  block?: boolean;
  minWidth0?: boolean;
  /** Centres a measured box in its parent. Use with `measure`. */
  centered?: boolean;
  relative?: boolean;
  scroll?: BoxScroll;
  maxHeight?: BoxMaxHeight;
  measure?: BoxMeasure;
  enter?: boolean;
  /** Fills the parent's height (`h-full`), or the viewport's minimum height (`min-h-screen`). */
  height?: 'full' | 'screen' | 'minFull';
  /** Space above, in the 4px scale. */
  mt?: '1' | '2' | '3' | '4' | '5' | '8';
  mb?: '1' | '4' | '6';
  /** Makes the box a container for `@` breakpoints below it. */
  container?: boolean;
  /** Fixed width in the 4px scale (`w-14` is 56px). */
  width?: '14';
  textRight?: boolean;
  textCenter?: boolean;
  /** Lays children out in a column. Pair with `gap` for the spacing between them. */
  column?: boolean;
  gap?: keyof typeof BOX.gap;
  textLeft?: boolean;
}

/** Class string for a box. Card, Box and the sheet components use it so the box model has one owner. */
export function boxClass({ pad, padX, padY, padTop, padRight, fill, minHeight0, sticky, block, minWidth0, centered, relative, scroll, maxHeight, measure, enter, height, mt, mb, width, column, gap, textLeft, textRight, textCenter, container }: BoxStyle = {}): string {
  const special = pad && pad in BOX.special ? BOX.special[pad as BoxPadSpecial] : undefined;
  return cx(
    special ?? (pad !== undefined && BOX.pad[pad as Pad]),
    padX !== undefined && BOX.padX[padX],
    padY !== undefined && BOX.padY[padY],
    padTop !== undefined && BOX.padTop[padTop],
    padRight !== undefined && BOX.padRight[padRight],
    fill && BOX.fill,
    minHeight0 && BOX.minHeight0,
    sticky && BOX.sticky,
    block && BOX.block,
    minWidth0 && BOX.minWidth0,
    centered && BOX.centered,
    relative && BOX.relative,
    scroll && BOX.scroll[scroll],
    maxHeight && BOX.maxHeight[maxHeight],
    measure && BOX.measure[measure],
    enter && BOX.enter,
    height && BOX.height[height],
    mt !== undefined && BOX.mt[mt],
    mb !== undefined && BOX.mb[mb],
    width !== undefined && BOX.width[width],
    textRight && BOX.textRight,
    column && BOX.column,
    gap && BOX.gap[gap],
    textLeft && BOX.textLeft,
    textCenter && BOX.textCenter,
    container && BOX.container,
  );
}

export interface BoxProps extends BoxStyle, HTMLAttributes<HTMLElement> {
  as?: 'div' | 'section' | 'main' | 'article' | 'header' | 'footer' | 'nav' | 'aside' | 'form' | 'fieldset' | 'ul' | 'li';
  children?: ReactNode;
}

export function Box({ as: Tag = 'div', children, ...rest }: BoxProps) {
  const { pad, padX, padY, padTop, padRight, fill, minHeight0, sticky, block, minWidth0, centered, relative, scroll, maxHeight, measure, enter, height, mt, mb, width, column, gap, textLeft, textRight, textCenter, container, ...html } = rest as BoxProps;
  return (
    <Tag className={boxClass({ pad, padX, padY, padTop, padRight, fill, minHeight0, sticky, block, minWidth0, centered, relative, scroll, maxHeight, measure, enter, height, mt, mb, width, column, gap, textLeft, textRight, textCenter, container })} {...html}>{children}</Tag>
  );
}
