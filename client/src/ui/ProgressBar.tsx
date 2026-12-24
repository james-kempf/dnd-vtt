import type { ReactNode } from 'react';
import { cx } from './cx';
import { Row } from './Flex';
import { Caption } from './Text';

const PROGRESS = {
  track: 'h-2 w-full overflow-hidden rounded-full border border-line-soft bg-well',
  fill: 'h-full transition-[width]',
  tone: { gold: 'bg-gold', enemy: 'bg-enemy' },
  caption: 'whitespace-nowrap shrink-0',
} as const;

/** A read-only bar that fills from 0 to `max`, with its reading in muted text to the right. */
export function ProgressBar({ value, max = 100, tone = 'gold', caption }: {
  value: number; max?: number; tone?: keyof typeof PROGRESS.tone; caption: ReactNode;
}) {
  // A max of 0 shows an empty bar rather than dividing by zero.
  const pct = max > 0 ? (Math.min(Math.max(value, 0), max) / max) * 100 : 0;
  return (
    <Row grow>
      <div className={PROGRESS.track}>
        <div className={cx(PROGRESS.fill, PROGRESS.tone[tone])} style={{ width: `${pct}%` }} />
      </div>
      <Caption numeric className={PROGRESS.caption}>{caption}</Caption>
    </Row>
  );
}
