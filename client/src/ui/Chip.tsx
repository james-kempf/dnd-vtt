import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

// A tag label. `interactive` adds a hover state for chips that are buttons.
const CHIP = {
  base: 'chip',
  tone: {
    plain: '',
    muted: 'text-muted',
    gold: 'text-gold border-gold-deep',
    selected: 'text-gold border-gold bg-panel-2',
    ally: 'text-ally border-ally-line',
    enemy: 'text-enemy border-wax-deep',
  },
  interactive: 'transition-colors hover:text-parch',
  size: { md: '', sm: 'py-1 transition-colors disabled:opacity-40', lg: 'py-1.5 px-3' },
  numeric: 'stat-num',
  capitalize: 'capitalize',
  spaced: 'ml-2',
} as const;

export type ChipTone = keyof typeof CHIP.tone;

export interface ChipProps extends HTMLAttributes<HTMLElement> {
  type?: 'button' | 'submit' | 'reset';
  tone?: ChipTone;
  interactive?: boolean;
  disabled?: boolean;
  as?: 'span' | 'button';
  size?: keyof typeof CHIP.size;
  numeric?: boolean;
  capitalize?: boolean;
  /** Space before the chip, when it follows text on the same line. */
  spaced?: boolean;
  children: ReactNode;
}

export function Chip({ tone = 'plain', interactive = false, as: Tag = 'span', size = 'md', numeric = false, capitalize = false, spaced = false, className, children, ...rest }: ChipProps & { className?: string }) {
  return (
    <Tag className={cx(CHIP.base, CHIP.tone[tone], interactive && CHIP.interactive, CHIP.size[size], numeric && CHIP.numeric, capitalize && CHIP.capitalize, spaced && CHIP.spaced, className)} {...rest}>{children}</Tag>
  );
}
