import { createContext, useContext, type ReactNode } from 'react';
import { cx } from './cx';
import { rovingKeyDown } from './roving';

// `underline` is the sheet's section bar; `filled` is the dock's icon tabs.
const TABS = {
  underline: {
    list: 'flex gap-4 border-b border-line-soft overflow-x-auto overflow-y-hidden',
    tab: 'label shrink-0 self-stretch whitespace-nowrap pb-3 -mb-px border-b-2 transition-colors',
    on: 'text-gold border-gold',
    off: 'border-transparent hover:text-parch',
  },
  filled: {
    list: 'flex gap-1 p-2 border-b border-line-soft',
    tab: 'flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-sm transition-colors',
    on: 'bg-panel-3 text-gold',
    off: 'text-muted hover:text-parch',
  },
} as const;

type TabVariant = keyof typeof TABS;

const VariantContext = createContext<TabVariant>('filled');

/** The row of Tabs; its `variant` styles them too. Arrow keys, Home and End move focus between the tabs and select the one reached. */
export function TabList({ variant, className, children }: { variant: TabVariant; className?: string; children: ReactNode }) {
  return (
    <VariantContext value={variant}>
      <div role="tablist" className={cx(TABS[variant].list, className)} onKeyDown={e => rovingKeyDown(e, '[data-tab]')}>{children}</div>
    </VariantContext>
  );
}

/** Roving tabindex: only the selected tab is in the tab order. `panelId` is the id of the `tabpanel` it shows; only the selected
 *  tab points at it, as the other panels are not rendered. */
export function Tab({ selected, onSelect, panelId, children }: { selected: boolean; onSelect: () => void; panelId: string; children: ReactNode }) {
  const style = TABS[useContext(VariantContext)];
  return (
    <button type="button" role="tab" aria-selected={selected} aria-controls={selected ? panelId : undefined} data-tab tabIndex={selected ? 0 : -1} onClick={onSelect}
      className={cx(style.tab, selected ? style.on : style.off)}>{children}</button>
  );
}
