import type { ReactNode, Ref } from 'react';
import { cx } from './cx';
import { Box } from './Box';
import { Card } from './Card';

// Where the dice button floats over the page (Shell sets --dice-clear), the end of what scrolls gets room to clear it.
const PAGE = {
  base: 'mx-auto max-w-7xl p-6',
  flow: 'pb-[calc(1.5rem+var(--dice-clear,0px))]',
  fill: 'h-full flex flex-col',
} as const;

/** The page's width and padding. With `fill` it is as tall as its parent and its content scrolls instead (a `fill` Catalogue). */
export function Page({ fill = false, children }: { fill?: boolean; children: ReactNode }) {
  return <div className={cx(PAGE.base, fill ? PAGE.fill : PAGE.flow)}>{children}</div>;
}

const HEADER = {
  frame: 'flex flex-wrap items-end justify-between gap-4 border-b border-line-soft pb-4 mb-6 enter',
  title: 'text-2xl md:text-3xl text-parch font-semibold',
  actions: 'flex flex-wrap gap-2',
} as const;

/** The page title and the actions beside it. */
export function PageHeader({ title, actions }: { title: string; actions?: ReactNode }) {
  return (
    <header className={HEADER.frame}>
      <div>
        <h1 className={HEADER.title}>{title}</h1>
      </div>
      {actions && <div className={HEADER.actions}>{actions}</div>}
    </header>
  );
}

/** The page below its header: the container that `@` breakpoints measure, so the page follows its own width. */
export function PageBody({ ref, className, children }: { ref?: Ref<HTMLDivElement>; className?: string; children: ReactNode }) {
  return <div ref={ref} className={cx('@container', className)}>{children}</div>;
}

/** Container width (px) from which a Catalogue shows its pane beside the list. The `@[880px]` classes below repeat it. */
export const CATALOGUE_SPLIT_PX = 880;

const CATALOGUE = {
  frame: 'grid gap-6 @[880px]:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]',
  // The field takes the free width on a line with the first two dropdowns, which keep their own; a third wraps below.
  search: 'grid gap-2 @md:grid-cols-[1fr_auto_auto]',
  pane: 'min-w-0',
  // The page scrolls. Beside the list, the pane sticks 16px below the top and is capped to the window height, scrolling on
  // its own, so a pane taller than the window stays reachable.
  flow: {
    frame: 'items-start',
    pane: '@[880px]:sticky @[880px]:top-4 @[880px]:max-h-[calc(100dvh-2rem)] @[880px]:overflow-y-auto @[880px]:overscroll-contain',
  },
  // The catalogue is one row as tall as its parent; list and pane scroll on their own and the search stays put.
  fill: {
    frame: 'h-full min-h-0 grid-rows-[minmax(0,1fr)]',
    // The padding, cancelled by the margin, keeps focus and selection rings from being clipped. The end also clears the dice button.
    list: 'overscroll-contain p-1 -m-1 pb-[calc(0.25rem+var(--dice-clear,0px))]',
    pane: 'min-h-0 overflow-y-auto overscroll-contain',
  },
} as const;

/**
 * Searchable catalogue: a list column (search over the list) beside a detail pane. It splits by the width of the
 * nearest `@container` (a PageBody). Leave `pane` out when it is narrower than CATALOGUE_SPLIT_PX. `fill` needs a parent with a
 * definite height.
 */
export function Catalogue({ search, pane, fill = false, children }: {
  search: ReactNode; pane?: ReactNode; fill?: boolean; children: ReactNode;
}) {
  const mode = fill ? CATALOGUE.fill : CATALOGUE.flow;
  return (
    <div className={cx(CATALOGUE.frame, mode.frame)}>
      <Box as="section" column gap="lg" minWidth0 minHeight0={fill} className="@container">
        <div className={CATALOGUE.search}>{search}</div>
        {fill ? <Box column gap="lg" grow scroll="y" className={CATALOGUE.fill.list}>{children}</Box> : children}
      </Box>
      {pane ? <section className={cx(CATALOGUE.pane, mode.pane)}>{pane}</section> : null}
    </div>
  );
}

const DIVIDER = {
  vertical: 'w-px h-6 bg-line mx-1',
  horizontal: 'border-t border-line-soft',
} as const;

/** Thin rule: `vertical` (default) between groups of toolbar tools, `horizontal` between regions of a dialog. */
export function Divider({ orientation = 'vertical' }: { orientation?: keyof typeof DIVIDER }) {
  return orientation === 'vertical' ? <span className={DIVIDER.vertical} /> : <div className={DIVIDER.horizontal} />;
}

const CENTERED = {
  base: 'grid place-items-center p-6 text-center',
  height: { full: 'h-full', screen: 'h-screen' },
} as const;

/** Centred message for a loading or failed region: as tall as its parent, or as the window. */
export function Centered({ height, children }: { height: keyof typeof CENTERED.height; children: ReactNode }) {
  return <div className={cx(CENTERED.base, CENTERED.height[height])}>{children}</div>;
}

// Strips along the top and bottom edges. Clicks pass through them except on their Floating children.
const OVERLAY = {
  base: 'absolute z-20 inset-x-3 pointer-events-none',
  placement: { top: 'top-3 flex justify-center', bottom: 'bottom-3' },
} as const;

/** Positioned layer over a map or canvas. */
export function Overlay({ placement, children }: { placement: keyof typeof OVERLAY.placement; children: ReactNode }) {
  return <div className={cx(OVERLAY.base, OVERLAY.placement[placement])}>{children}</div>;
}

/** A toolbar that floats over a canvas: accepts clicks even inside a click-through Overlay. */
export function Floating({ children }: { children: ReactNode }) {
  return <Card surface="toolbar" className="pointer-events-auto shadow-xl">{children}</Card>;
}
