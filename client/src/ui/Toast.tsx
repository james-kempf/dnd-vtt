import type { ReactNode } from 'react';
import { cx } from './cx';

// Floating status line at the bottom of the screen. The tone only changes the border and text colour.
const TOAST = {
  base: 'fixed bottom-4 left-1/2 -translate-x-1/2 z-[60] panel px-4 py-2.5 text-sm enter',
  tone: {
    info: 'text-parch',
    error: 'border-wax-deep text-wax-text',
  },
} as const;

export function Toast({ tone = 'info', children }: { tone?: keyof typeof TOAST.tone; children: ReactNode }) {
  return <div className={cx(TOAST.base, TOAST.tone[tone])}>{children}</div>;
}
