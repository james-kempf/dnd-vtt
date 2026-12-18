import type { HTMLAttributes, ReactNode, Ref } from 'react';
import { cx } from './cx';
import { Box } from './Box';
import { Card } from './Card';
import { SPACE, type Space } from './space';

const PAGE = {
  base: 'mx-auto',
  width: 'max-w-7xl',
  padding: 'p-6',
} as const;

// The page heading and the row that holds its actions.
const HEADER = {
  frame: 'flex flex-wrap items-end justify-between gap-4 border-b border-line-soft pb-4 mb-6 enter',
  title: 'text-2xl md:text-3xl text-parch font-semibold',
  actions: 'flex flex-wrap gap-2',
} as const;

const TOOLBAR = {
  base: 'flex flex-wrap items-center gap-2',
  justify: { start: '', end: 'justify-end', between: 'justify-between' },
  // `strip` is the footer bar under a panel: ruled on top, on the well colour.
  variant: { plain: '', strip: 'px-3 py-2 border-t border-line-soft bg-well' },
} as const;

export function Page({ className, children }: {
  className?: string; children: ReactNode;
}) {
  return <div className={cx(PAGE.base, PAGE.width, PAGE.padding, className)}>{children}</div>;
}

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

export function PageBody({ ref, className, children, ...rest }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  return <div ref={ref} className={cx('@container', className)} {...rest}>{children}</div>;
}

export function Toolbar({ justify = 'start', variant = 'plain', className, children, ...rest }: { justify?: keyof typeof TOOLBAR.justify; variant?: keyof typeof TOOLBAR.variant; className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return <div className={cx(TOOLBAR.base, TOOLBAR.justify[justify], TOOLBAR.variant[variant], className)} {...rest}>{children}</div>;
}

const SECTION = { base: 'enter' } as const;

/** A page region. `stack` spaces its children on the Space scale. `delay` staggers its entrance after the one before it (80ms). */
export function Section({ delay = false, stack = 'none', children, ...rest }: { delay?: boolean; stack?: Space; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return <section className={cx(SECTION.base, SPACE.stack[stack])} style={delay ? { animationDelay: '80ms' } : undefined} {...rest}>{children}</section>;
}

// Two regions side by side from the lg breakpoint, stacked below it.
// `listContainer` splits at 880px of the nearest `@container` instead of the window, so a page beside the rail and
// dock follows its own width. The consumer sets `@container` on an ancestor; use `TwoColumnPane` for its second region.
export const TWO_COLUMN_SPLIT_PX = 880;
const TWO_COLUMN = {
  intro: 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]',
  listContainer: 'grid gap-6 items-start @[880px]:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]',
  // As `listContainer`, but fills its parent's height in one row so each region can scroll on its own.
  listContainerFill: 'grid gap-6 h-full min-h-0 grid-rows-[minmax(0,1fr)] @[880px]:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]',
} as const;

export function TwoColumn({ ratio, children }: { ratio: keyof typeof TWO_COLUMN; children: ReactNode }) {
  return <div className={TWO_COLUMN[ratio]}>{children}</div>;
}

// Second region of a `listContainer` TwoColumn. Once the columns sit side by side it sticks 16px below the top of the
// scroll area and is capped to the window height, scrolling on its own, so a pane taller than the window stays reachable.
const TWO_COLUMN_PANE = 'min-w-0 @[880px]:sticky @[880px]:top-4 @[880px]:max-h-[calc(100dvh-2rem)] @[880px]:overflow-y-auto @[880px]:overscroll-contain';

export function TwoColumnPane({ 'aria-label': label, className, children }: { 'aria-label': string; className?: string; children: ReactNode }) {
  return <section className={className ?? TWO_COLUMN_PANE} aria-label={label}>{children}</section>;
}

// A search field beside two selects: the field takes the free width, the selects keep their own.
// Splits at 448px (`@md`) of the nearest `@container`.
const SEARCH_BAR = 'grid gap-2 @md:grid-cols-[1fr_auto_auto]';

export function SearchBar({ children }: { children: ReactNode }) {
  return <div className={SEARCH_BAR}>{children}</div>;
}

// `fill`: the catalogue takes its parent's height and each column scrolls on its own; the search bar stays put.
// The list scroller's 4px padding (cancelled by a negative margin) keeps focus and selection rings from being clipped.
const CATALOGUE_FILL = {
  list: 'overscroll-contain p-1 -m-1',
  pane: 'min-w-0 min-h-0 overflow-y-auto overscroll-contain',
} as const;

/**
 * Searchable catalogue: a list column (search bar over the list) beside a detail pane. Splits like a `listContainer`
 * TwoColumn; the consumer sets `@container` on an ancestor. `pane` renders only when given (leave it out when narrow).
 * `fill` needs a parent with a definite height.
 */
export function Catalogue({ 'aria-label': label, search, pane, paneLabel, fill = false, children }: {
  'aria-label': string; search: ReactNode; pane?: ReactNode; paneLabel: string; fill?: boolean; children: ReactNode;
}) {
  return (
    <TwoColumn ratio={fill ? 'listContainerFill' : 'listContainer'}>
      <Box as="section" container column gap="lg" minWidth0 minHeight0={fill} aria-label={label}>
        <SearchBar>{search}</SearchBar>
        {fill ? <Box column gap="lg" grow scroll="y" className={CATALOGUE_FILL.list}>{children}</Box> : children}
      </Box>
      {pane ? <TwoColumnPane aria-label={paneLabel} className={fill ? CATALOGUE_FILL.pane : undefined}>{pane}</TwoColumnPane> : null}
    </TwoColumn>
  );
}

const DIVIDER = {
  vertical: 'w-px h-6 bg-line mx-1',
  horizontal: 'border-t border-line-soft',
} as const;

export type DividerProps =
  | { orientation?: 'vertical' }
  | { orientation: 'horizontal'; pad?: Space; className?: string; children?: ReactNode };

/**
 * Thin rule. `vertical` (default) sits between groups of toolbar tools and is hidden from assistive technology.
 * `horizontal` rules off the region it wraps along its top edge; `pad` is the space between the line and that region.
 */
export function Divider(props: DividerProps) {
  if (props.orientation !== 'horizontal') return <span className={DIVIDER.vertical} aria-hidden />;
  const { pad, className, children } = props;
  return <div className={cx(DIVIDER.horizontal, pad && SPACE.pt[pad], className)}>{children}</div>;
}

// Centred message for an empty, loading or failed region. Fills its parent's height.
const CENTERED = {
  height: { full: 'h-full', screen: 'h-screen' },
  tone: { default: '', muted: 'text-muted', parch: 'text-parch' },
  base: 'grid place-items-center',
  center: 'text-center',
} as const;

export function Centered({ height, pad, tone = 'default', center = false, children }: { height: keyof typeof CENTERED.height; pad?: Space; tone?: keyof typeof CENTERED.tone; center?: boolean; children: ReactNode }) {
  return <div className={cx(CENTERED.base, CENTERED.height[height], pad && SPACE.pad[pad], CENTERED.tone[tone], center && CENTERED.center)}>{children}</div>;
}

const OVERLAY = {
  base: 'absolute z-20',
  placement: {
    'top-left': 'top-3 left-3',
    'top-right': 'top-3 right-3 max-w-[calc(100%-6rem)]',
    // Full-width strip along the bottom edge. Clicks pass through it except on its floating children.
    bottom: 'bottom-3 inset-x-3 pointer-events-none',
  },
} as const;

/** Positioned layer over a map or canvas. Placement is fixed by the library. */
export function Overlay({ placement, children }: { placement: keyof typeof OVERLAY.placement; children: ReactNode }) {
  return <div className={cx(OVERLAY.base, OVERLAY.placement[placement])}>{children}</div>;
}

const FLOATING = 'pointer-events-auto shadow-xl';

/** A panel that floats over a canvas: accepts clicks even inside a click-through overlay. */
export function Floating({ role, 'aria-label': label, children }: { role?: string; 'aria-label'?: string; children: ReactNode }) {
  return <Card className={FLOATING} role={role} aria-label={label}>{children}</Card>;
}

// An input or select beside a button: the field takes the free width, the button keeps its own. Stacks below 640px.
const FIELD_AND_ACTION = 'grid gap-2 sm:grid-cols-[1fr_auto]';

export function FieldAndAction({ children }: { children: ReactNode }) {
  return <div className={FIELD_AND_ACTION}>{children}</div>;
}
