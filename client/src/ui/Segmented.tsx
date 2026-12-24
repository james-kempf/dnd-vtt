import { cx } from './cx';
import { rovingKeyDown } from './roving';

// Equal-width options in one row. An option never gets narrower than its longest word: where they do not all fit, the last ones
// take a line of their own.
const SEGMENTED = {
  base: 'flex flex-wrap gap-0.5 p-0.5 rounded-lg bg-ink border border-line-soft',
  option: 'flex-1 min-w-min rounded-md transition-colors',
  size: { sm: 'px-2 py-0.5 text-[11px]', md: 'py-1.5 text-xs' },
  on: 'bg-panel-3 text-gold',
  off: 'text-muted hover:text-parch',
} as const;

/**
 * A joined radio group: one option is on at a time. Used for roll modes and mutually exclusive choices.
 * Roving tabindex: only the chosen option (the first when `value` matches none) is in the tab order; arrow keys and Home/End move and choose.
 */
export function Segmented<T extends string>({ label, options, value, onChange, size = 'md' }: {
  /** Accessible name of the group. */
  label: string;
  options: readonly { value: T; label: string }[]; value: T; onChange: (v: T) => void;
  size?: keyof typeof SEGMENTED.size;
}) {
  const chosen = Math.max(0, options.findIndex(o => o.value === value));
  return (
    <div role="radiogroup" aria-label={label} data-radiogroup className={SEGMENTED.base} onKeyDown={e => rovingKeyDown(e, '[data-radio]')}>
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button key={o.value} type="button" role="radio" aria-checked={on} data-radio tabIndex={i === chosen ? 0 : -1} onClick={() => onChange(o.value)}
            className={cx(SEGMENTED.option, SEGMENTED.size[size], on ? SEGMENTED.on : SEGMENTED.off)}>{o.label}</button>
        );
      })}
    </div>
  );
}
