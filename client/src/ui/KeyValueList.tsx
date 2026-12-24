import type { ReactNode } from 'react';

/** A fact: its key (unique within the list) and value. */
export type KeyValue = readonly [key: string, value: ReactNode];

/**
 * Stat-block facts: one paragraph each, the key run in before its value. The paragraphs have no wrapper, so they share
 * the spacing of the stat block around them. `sb-tag` is styled under `.statblock`.
 */
export function KeyValueList({ items }: { items: readonly KeyValue[] }) {
  return <>{items.map(([key, value]) => <p key={key}><span className="sb-tag">{key}</span> {value}</p>)}</>;
}
