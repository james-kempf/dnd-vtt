import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { Row } from './Flex';
import { Caption } from './Text';

// A read-only bar that fills from `min` to `max`. The caller names it with `label`; an optional `caption` shows
// beside it as muted text.
const PROGRESS = {
  track: 'h-2 overflow-hidden rounded-full border border-line-soft bg-well',
  fill: 'h-full transition-[width]',
  tone: { gold: 'bg-gold', ally: 'bg-ally', enemy: 'bg-enemy' },
  width: { full: 'w-full', '16': 'w-16', '20': 'w-20', '24': 'w-24', '32': 'w-32' },
} as const;

export type ProgressTone = keyof typeof PROGRESS.tone;
export type ProgressWidth = keyof typeof PROGRESS.width;

export interface ProgressBarProps extends Omit<HTMLAttributes<HTMLDivElement>, 'role' | 'children'> {
  value: number;
  min?: number;
  max?: number;
  tone?: ProgressTone;
  width?: ProgressWidth;
  /** Visible reading to the right of the bar. */
  caption?: ReactNode;
}

export function ProgressBar({ value, min = 0, max = 100, tone = 'gold', width = '24', caption, className, ...rest }: ProgressBarProps) {
  const clamped = Math.min(Math.max(value, min), max);
  // An empty range (max <= min, e.g. max 0) shows an empty bar rather than dividing by zero.
  const pct = max > min ? ((clamped - min) / (max - min)) * 100 : 0;
  const bar = (
    <div
      className={cx(PROGRESS.track, PROGRESS.width[width], className)} {...rest}>
      <div className={cx(PROGRESS.fill, PROGRESS.tone[tone])} style={{ width: `${pct}%` }} />
    </div>
  );
  if (caption == null) return bar;
  return (
    <Row grow>
      {bar}
      <Caption numeric className="whitespace-nowrap shrink-0">{caption}</Caption>
    </Row>
  );
}
