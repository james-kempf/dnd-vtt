import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { Card } from './Card';

const PAGE = {
  base: 'mx-auto',
  padding: { default: 'p-5 md:p-8', airy: 'px-5 py-10 md:py-16' },
  width: { narrow: 'max-w-5xl', lg: 'max-w-6xl', xl: 'max-w-7xl' },
} as const;

// The page heading and the row that holds its actions.
const HEADER = {
  frame: 'flex flex-wrap items-end justify-between gap-4 border-b border-line-soft pb-4 mb-6 enter',
  kicker: 'label mb-1',
  title: 'text-2xl md:text-3xl text-parch font-semibold',
  actions: 'flex flex-wrap gap-2',
} as const;

const TOOLBAR = {
  base: 'flex flex-wrap items-center gap-2',
  align: { start: '', end: 'justify-end', between: 'justify-between' },
  // `strip` is the footer bar under a panel: ruled on top, on the well colour.
  variant: { plain: '', strip: 'px-3 py-2 border-t border-line-soft bg-well' },
} as const;

export function Page({ width = 'lg', padding = 'default', className, children }: {
  width?: keyof typeof PAGE.width; padding?: keyof typeof PAGE.padding; className?: string; children: ReactNode;
}) {
  return <div className={cx(PAGE.base, PAGE.width[width], PAGE.padding[padding], className)}>{children}</div>;
}

export function PageHeader({ title, kicker, actions }: { title: string; kicker?: string; actions?: ReactNode }) {
  return (
    <header className={HEADER.frame}>
      <div>
        {kicker && <p className={HEADER.kicker}>{kicker}</p>}
        <h1 className={HEADER.title}>{title}</h1>
      </div>
      {actions && <div className={HEADER.actions}>{actions}</div>}
    </header>
  );
}

export function Toolbar({ align = 'start', variant = 'plain', className, children, ...rest }: { align?: keyof typeof TOOLBAR.align; variant?: keyof typeof TOOLBAR.variant; className?: string; children: ReactNode } & HTMLAttributes<HTMLDivElement>) {
  return <div className={cx(TOOLBAR.base, TOOLBAR.align[align], TOOLBAR.variant[variant], className)} {...rest}>{children}</div>;
}

const SECTION = { base: 'enter', gap: { '6': 'space-y-6' } } as const;

/** A page region. `stack` spaces its children 24px apart. `delay` staggers its entrance after the one before it (80ms). */
export function Section({ delay = false, stack = false, children, ...rest }: { delay?: boolean; stack?: boolean; children: ReactNode } & HTMLAttributes<HTMLElement>) {
  return <section className={cx(SECTION.base, stack && SECTION.gap['6'])} style={delay ? { animationDelay: '80ms' } : undefined} {...rest}>{children}</section>;
}

// Two regions side by side from the lg breakpoint, stacked below it.
const TWO_COLUMN = {
  list: 'grid gap-6 items-start lg:grid-cols-[minmax(0,1fr)_minmax(0,0.95fr)]',
  intro: 'grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]',
} as const;

export function TwoColumn({ ratio, children }: { ratio: keyof typeof TWO_COLUMN; children: ReactNode }) {
  return <div className={TWO_COLUMN[ratio]}>{children}</div>;
}

// A search field beside two selects: the field takes the free width, the selects keep their own.
const SEARCH_BAR = 'grid gap-2 sm:grid-cols-[1fr_auto_auto]';

export function SearchBar({ children }: { children: ReactNode }) {
  return <div className={SEARCH_BAR}>{children}</div>;
}

const DIVIDER = { vertical: 'w-px h-6 bg-line mx-1' } as const;

/** Thin rule between groups of toolbar tools. Hidden from assistive technology. */
export function Divider() {
  return <span className={DIVIDER.vertical} aria-hidden />;
}

// Centred message for an empty, loading or failed region. Fills its parent's height.
const CENTERED = {
  height: { full: 'h-full', screen: 'h-screen' },
  pad: { '6': 'p-6', '8': 'p-8' },
  tone: { default: '', muted: 'text-muted', parch: 'text-parch' },
  base: 'grid place-items-center',
  center: 'text-center',
} as const;

export function Centered({ height, pad, tone = 'default', center = false, children }: { height: keyof typeof CENTERED.height; pad?: keyof typeof CENTERED.pad; tone?: keyof typeof CENTERED.tone; center?: boolean; children: ReactNode }) {
  return <div className={cx(CENTERED.base, CENTERED.height[height], pad && CENTERED.pad[pad], CENTERED.tone[tone], center && CENTERED.center)}>{children}</div>;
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
export function Floating({ role, 'aria-label': ariaLabel, children }: { role?: string; 'aria-label'?: string; children: ReactNode }) {
  return <Card pad="1.5" className={FLOATING} role={role} aria-label={ariaLabel}>{children}</Card>;
}

// An input or select beside a button: the field takes the free width, the button keeps its own. Stacks below 640px.
const FIELD_AND_ACTION = 'grid gap-2 sm:grid-cols-[1fr_auto]';

export function FieldAndAction({ children }: { children: ReactNode }) {
  return <div className={FIELD_AND_ACTION}>{children}</div>;
}
