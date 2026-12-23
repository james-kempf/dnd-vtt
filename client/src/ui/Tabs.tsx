import type { HTMLAttributes, KeyboardEvent, ReactNode } from 'react';
import { cx } from './cx';
import { rovingKeyDown } from './roving';

// `underline` is the sheet's section bar; `filled` is the dock's icon tabs.
const TAB_LIST = {
  underline: 'flex gap-4 border-b border-line-soft overflow-x-auto overflow-y-hidden',
  filled: 'flex gap-1 p-2 border-b border-line-soft',
} as const;

const TAB = {
  underline: {
    base: 'label shrink-0 self-stretch whitespace-nowrap pb-3 -mb-px border-b-2 transition-colors',
    on: 'text-gold border-gold',
    off: 'border-transparent hover:text-parch',
  },
  filled: {
    base: 'flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm transition-colors',
    on: 'bg-panel-3 text-gold',
    off: 'text-muted hover:text-parch',
  },
} as const;

export type TabVariant = keyof typeof TAB_LIST;

/** Arrow keys, Home and End move focus between the tabs and select the one reached. */
export function TabList({ variant = 'filled', className, children, onKeyDown, ...rest }: HTMLAttributes<HTMLDivElement> & { variant?: TabVariant; children: ReactNode }) {
  return (
    <div className={cx(TAB_LIST[variant], className)}
      onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => { onKeyDown?.(e); if (!e.defaultPrevented) rovingKeyDown(e, '[data-tab]'); }}
      {...rest}>{children}</div>
  );
}

export interface TabProps extends Omit<HTMLAttributes<HTMLButtonElement>, 'onSelect'> {
  selected: boolean;
  onSelect: () => void;
  variant?: TabVariant;
  children: ReactNode;
}

/** Roving tabindex: only the selected tab is in the tab order. */
export function Tab({ selected, onSelect, variant = 'filled', className, children, ...rest }: TabProps) {
  const style = TAB[variant];
  return (
    <button type="button" data-tab tabIndex={selected ? 0 : -1} onClick={onSelect}
      className={cx(style.base, selected ? style.on : style.off, className)} {...rest}>{children}</button>
  );
}
