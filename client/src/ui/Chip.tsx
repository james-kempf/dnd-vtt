import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import type { Size } from './size';

// A tag label. Button chips get a hover state unless they are selected or pressed.
const CHIP = {
  // `chip` in index.css keeps its width in a flex row.
  base: 'chip',
  tone: {
    plain: '',
    muted: 'text-muted',
    gold: 'text-gold border-gold-deep',
    ally: 'text-ally border-ally-line',
    enemy: 'text-enemy border-wax-deep',
  },
  // Replaces the tone class.
  selected: 'text-gold border-gold bg-panel-2',
  interactive: 'transition-colors hover:text-parch',
  size: { md: '', sm: 'py-1 transition-colors disabled:opacity-40', lg: 'py-1.5 px-3' },
  numeric: 'stat-num',
} as const;

export type ChipTone = keyof typeof CHIP.tone;

export interface ChipProps extends HTMLAttributes<HTMLElement> {
  type?: 'button' | 'submit' | 'reset';
  tone?: ChipTone;
  /** Lit as the chosen option. Replaces `tone`. */
  selected?: boolean;
  /** A toggle chip that is on in its own tone (no hover), without the selected look. */
  pressed?: boolean;
  disabled?: boolean;
  as?: 'span' | 'button';
  size?: Extract<Size, keyof typeof CHIP.size>;
  numeric?: boolean;
  children: ReactNode;
}

export function Chip({ tone = 'plain', selected = false, pressed = false, as: Tag = 'span', size = 'md', numeric = false, className, children, ...rest }: ChipProps & { className?: string }) {
  // A toggle chip that is on (selected, or pressed in its own tone) shows no hover.
  const on = selected || pressed;
  const interactive = (Tag === 'button' || rest.onClick != null) && !on;
  return (
    <Tag className={cx(CHIP.base, selected ? CHIP.selected : CHIP.tone[tone], interactive && CHIP.interactive, CHIP.size[size], numeric && CHIP.numeric, className)} {...rest}>{children}</Tag>
  );
}
