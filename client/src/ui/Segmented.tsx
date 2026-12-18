import { cx } from './cx';
import type { Size } from './size';
import { rovingKeyDown } from './roving';

// A joined radio group: one option is on at a time. Used for roll modes and mutually exclusive choices.
const SEGMENTED = {
  base: 'grid gap-0.5 p-0.5 rounded-lg bg-ink border border-line-soft',
  item: {
    md: 'rounded-md py-1.5 text-xs',
    lg: 'rounded-md py-1.5 text-sm',
    sm: 'rounded-md px-2 py-0.5 text-[11px]',
  },
  itemBase: 'transition-colors',
  on: 'bg-panel-3 text-gold',
  off: 'text-muted hover:text-parch',
} as const;

// Column class by option count. Tailwind needs each class written out. Supported counts are 1 to 4;
// any other count falls back to a single row of equal-width options.
const COLUMNS: Partial<Record<number, string>> = { 1: 'grid-cols-1', 2: 'grid-cols-2', 3: 'grid-cols-3', 4: 'grid-cols-4' };
const COLUMNS_FALLBACK = 'grid-flow-col auto-cols-fr';

export interface SegmentedOption<T extends string> { value: T; label: string }

/** Roving tabindex: only the chosen option is in the tab order; arrow keys and Home/End move and choose. */
export function Segmented<T extends string>({ options, value, onChange, label, size = 'md', className }: {
  options: readonly SegmentedOption<T>[]; value: T; onChange: (v: T) => void; label: string;
  size?: Extract<Size, keyof typeof SEGMENTED.item>; className?: string;
}) {
  return (
    <div className={cx(SEGMENTED.base, COLUMNS[options.length] ?? COLUMNS_FALLBACK, className)} role="radiogroup" aria-label={label}
      onKeyDown={e => rovingKeyDown(e, '[role="radio"]')}>
      {options.map(o => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(o.value)}
            className={cx(SEGMENTED.item[size], SEGMENTED.itemBase, on ? SEGMENTED.on : SEGMENTED.off)}>{o.label}</button>
        );
      })}
    </div>
  );
}
