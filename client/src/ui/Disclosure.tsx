import type { ReactNode } from 'react';
import { ChevronRight } from './icons';
import { cx } from './cx';

// A button that shows or hides a region (aria-expanded). Each variant keeps its literal classes so Tailwind scans them.
const DISCLOSURE = {
  // The name line alone, no chevron: a spell row on the sheet.
  plain: { button: 'flex-1 text-left min-w-0' },
  // An item in a form list: chevron and title on one line, the title gold on hover.
  item: {
    button: 'flex flex-1 min-w-0 items-center gap-1.5 text-left text-sm text-parch hover:text-gold',
    chevron: 'transition-transform', open: 'rotate-90 text-gold', closed: 'text-muted',
  },
  // A feature row on the sheet: the chevron sits on the first line of a wrapping name and turns gold on row hover.
  feature: {
    button: 'group flex flex-1 basis-[14rem] min-w-0 items-start gap-1.5 rounded-sm py-0.5 text-left',
    chevron: 'mt-[3px] shrink-0 text-muted transition-transform motion-reduce:transition-none group-hover:text-gold',
    open: 'rotate-90 text-gold', closed: '',
  },
} as const;

export type DisclosureVariant = keyof typeof DISCLOSURE;

/** Toggle for a collapsible region. The chevron (item, feature) turns a quarter when open. */
export function Disclosure({ open, controls, onClick, variant = 'plain', children }: {
  open: boolean;
  /** Id of the region it shows or hides. */
  controls?: string;
  onClick: () => void;
  variant?: DisclosureVariant;
  children: ReactNode;
}) {
  const v = DISCLOSURE[variant];
  return (
    <button type="button" className={v.button} aria-expanded={open} aria-controls={controls} onClick={onClick}>
      {'chevron' in v && <ChevronRight size="sm" aria-hidden className={cx(v.chevron, open ? v.open : v.closed)} />}
      {children}
    </button>
  );
}
