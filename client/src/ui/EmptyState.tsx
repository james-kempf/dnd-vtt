import type { ReactNode } from 'react';
import { useCardFrame } from './Card';
import { cx } from './cx';

const EMPTY = {
  frame: 'p-8 text-center flex flex-col items-center gap-3 enter',
  icon: 'text-gold-deep',
  title: 'text-lg text-parch',
  body: 'text-sm text-muted max-w-md',
} as const;

export function EmptyState({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className={cx(useCardFrame(), EMPTY.frame)}>
      <div className={EMPTY.icon}>{icon}</div>
      <h3 className={EMPTY.title}>{title}</h3>
      {children && <div className={EMPTY.body}>{children}</div>}
    </div>
  );
}
