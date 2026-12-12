import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { boxClass, type BoxStyle } from './Box';

// `raised` is a framed card; `inset` is a nested well inside a card; `row` and `rowSelected` are list items.
// `raisedSelected` is a raised card lit as the active item of a list.
const CARD = {
  base: 'min-w-0',
  tone: {
    raised: 'panel',
    raisedSelected: 'panel border-gold-deep bg-panel-2',
    inset: 'panel-2',
    row: 'rounded-[var(--radius-soft)] border border-transparent',
    rowSelected: 'rounded-[var(--radius-soft)] border border-gold-deep bg-panel-3',
    // A block option inside a picker: idle with a hover edge, or chosen with the gold edge.
    choice: 'panel-2 transition-colors hover:border-line',
    choiceOn: 'panel-2 transition-colors border-gold-deep',
  },
  interactive: 'card-hover',
  footer: 'mt-auto shrink-0 pt-2 text-center label text-parch',
} as const;

export type CardTone = keyof typeof CARD.tone;

export interface CardProps extends HTMLAttributes<HTMLElement>, BoxStyle {
  tone?: CardTone;
  /** Lights the frame in gold on hover. Use on clickable cards. */
  interactive?: boolean;
  as?: 'div' | 'section' | 'article' | 'li' | 'button' | 'label' | 'form';
  /** Only with `as="button"`. Omitted means the browser default (submit inside a form). */
  type?: 'button' | 'submit' | 'reset';
  children: ReactNode;
}

/** A framed surface. Padding, flex column and sizing come from the Box props; the frame comes from `tone`. */
export function Card({ tone = 'raised', interactive = false, as: Tag = 'div', className, children, pad, padX, padY, padTop, padRight, fill, block, minWidth0, centered, relative, scroll, maxHeight, measure, enter, height, mt, mb, width, column, gap, textLeft, textRight, textCenter, ...rest }: CardProps) {
  return (
    <Tag className={cx(CARD.base, CARD.tone[tone], interactive && CARD.interactive, boxClass({ pad, padX, padY, padTop, padRight, fill, block, minWidth0, centered, relative, scroll, maxHeight, measure, enter, height, mt, mb, width, column, gap, textLeft, textRight, textCenter }), className)} {...rest}>{children}</Tag>
  );
}

/** Card section title, always the last child of a card. Sits in the footer, never at the top. */
export function CardFooter({ children }: { children: ReactNode }) {
  return <h2 className={CARD.footer}>{children}</h2>;
}
