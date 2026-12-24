import type { ReactNode } from 'react';
import { ChevronRight } from './icons';
import { cx } from './cx';

const DISCLOSURE = {
  button: 'group flex flex-1 min-w-0 items-start gap-1.5 rounded-sm text-left',
  // The margin centres it on the first line of a title that wraps.
  chevron: 'mt-[3px] shrink-0 transition-transform motion-reduce:transition-none',
  open: 'rotate-90 text-gold',
  closed: 'text-muted group-hover:text-gold',
} as const;

/** Button that shows or hides a region: a chevron, a quarter turned while open, then the title. The caller renders the region. */
export function Disclosure({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={open} className={DISCLOSURE.button} onClick={onClick}>
      <ChevronRight size="sm" className={cx(DISCLOSURE.chevron, open ? DISCLOSURE.open : DISCLOSURE.closed)} />
      {children}
    </button>
  );
}
