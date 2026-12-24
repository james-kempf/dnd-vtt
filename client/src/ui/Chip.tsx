import type { HTMLAttributes, MouseEventHandler, ReactNode } from 'react';
import { cx } from './cx';

const CHIP = {
  // `chip` in index.css keeps its width in a flex row.
  base: 'chip stat-num',
  tone: {
    plain: '',
    muted: 'text-muted',
    gold: 'text-gold border-gold-deep',
    ally: 'text-ally border-ally-line',
    enemy: 'text-enemy border-wax-deep',
  },
  // Replaces the tone class.
  selected: 'text-gold border-gold bg-panel-2',
  button: 'py-1 transition-colors disabled:opacity-40',
  // Only while not selected, so the chosen option keeps its gold text.
  hover: 'hover:text-parch',
} as const;

type ChipProps = Omit<HTMLAttributes<HTMLElement>, 'onClick'> & {
  tone?: keyof typeof CHIP.tone;
  /** Lit as the chosen option. Replaces `tone`. Looks only: a chip that toggles also passes `aria-pressed`, a step `aria-current`. */
  selected?: boolean;
  children: ReactNode;
} & (
  | { onClick: MouseEventHandler<HTMLElement>; disabled?: boolean }
  | { onClick?: never; disabled?: never }
);

/** A small tag. With `onClick` it is a button: a toggle or one option of a set. */
export function Chip({ tone = 'plain', selected = false, onClick, disabled, className, ...rest }: ChipProps) {
  const look = cx(CHIP.base, selected ? CHIP.selected : CHIP.tone[tone]);
  if (!onClick) return <span className={cx(look, className)} {...rest} />;
  return <button type="button" onClick={onClick} disabled={disabled} className={cx(look, CHIP.button, !selected && CHIP.hover, className)} {...rest} />;
}
