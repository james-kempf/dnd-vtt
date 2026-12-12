import type { ButtonHTMLAttributes } from 'react';
import { cx } from './cx';

// Rounded well button for a roll inside a row of readouts. It owns its height and hover state.
const PILL = 'flex items-center gap-2 h-[26px] rounded-full border border-line-soft bg-well pl-2 pr-1 text-sm transition-colors hover:text-gold hover:border-gold-deep';

export function Pill({ className, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={cx(PILL, className)} {...rest} />;
}
