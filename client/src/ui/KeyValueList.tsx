import type { ReactNode } from 'react';

// Labelled facts. Every class is a literal so Tailwind scans it.
const KEY_VALUE = {
  // Two columns: caption keys beside parchment values.
  grid: {
    list: 'grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm',
    row: 'contents',
    key: 'label self-center',
    value: 'text-parch',
  },
  // Stat-block prose: one paragraph per fact, the key run in before its value. `sb-tag` is styled under `.statblock`.
  runIn: { key: 'sb-tag' },
} as const;

/** A fact: its key (unique within the list) and value. */
export type KeyValue = readonly [key: string, value: ReactNode];

/**
 * A list of facts. `grid` is a definition list in two columns. `runIn` emits bare paragraphs (no wrapper) so they
 * share the spacing of the stat block around them.
 */
export function KeyValueList({ items, variant = 'grid' }: { items: readonly KeyValue[]; variant?: 'grid' | 'runIn' }) {
  if (variant === 'runIn') {
    return <>{items.map(([k, v]) => <p key={k}><span className={KEY_VALUE.runIn.key}>{k}</span> {v}</p>)}</>;
  }
  const g = KEY_VALUE.grid;
  return (
    <dl className={g.list}>
      {items.map(([k, v]) => (
        <div key={k} className={g.row}>
          <dt className={g.key}>{k}</dt>
          <dd className={g.value}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
