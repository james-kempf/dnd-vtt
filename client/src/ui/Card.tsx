import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { boxClass, type BoxStyle } from './Box';
import { SPACE, type Space } from './space';

// `raised` is a framed card; `inset` is a nested well inside a card; `row` is a list item;
// `choice` is a block option inside a picker, idle with a hover edge.
const CARD = {
  base: 'min-w-0',
  surface: {
    raised: 'panel',
    inset: 'panel-2',
    row: 'rounded-[var(--radius-soft)] border border-transparent',
    choice: 'panel-2 transition-colors hover:border-line',
  },
  // The surface lit as the active item of a list or the chosen option. Replaces the surface class; inset has none.
  selected: {
    raised: 'panel border-gold-deep bg-panel-2',
    row: 'rounded-[var(--radius-soft)] border border-gold-deep bg-panel-3',
    choice: 'panel-2 transition-colors border-gold-deep',
  },
  interactive: 'card-hover',
  // A button card fills its row and reads left to right.
  button: 'w-full text-left',
  footer: 'mt-auto shrink-0 pt-2 text-center label text-parch',
} as const;

export type CardSurface = keyof typeof CARD.surface;

// The Box styles cards use. Add one here when a card needs it.
type CardBoxStyle = Pick<BoxStyle, 'column' | 'gap' | 'enter' | 'height' | 'measure' | 'mt' | 'textCenter'>;

export interface CardProps extends HTMLAttributes<HTMLElement>, CardBoxStyle {
  surface?: CardSurface;
  /** Inner padding. Default `md` (12px). */
  pad?: Space;
  /** Lit as the active item or chosen option. No effect on `inset`. */
  selected?: boolean;
  /** Lights the frame in gold on hover. Default on for `as="button"` and cards with `onClick`. */
  interactive?: boolean;
  as?: 'div' | 'section' | 'article' | 'li' | 'button' | 'label' | 'form';
  /** Only with `as="button"`. Default `button`. */
  type?: 'button' | 'submit' | 'reset';
  /** Full width with left-aligned text. Default on for `as="button"`. */
  block?: boolean;
  children: ReactNode;
}

/** A framed surface. Layout and sizing props come from the Box styles in CardBoxStyle. */
export function Card({ surface = 'raised', pad = 'md', selected = false, interactive, as: Tag = 'div', type, block = Tag === 'button', className, children, measure, enter, height, mt, column, gap, textCenter, ...rest }: CardProps) {
  const lit = selected && surface !== 'inset' ? CARD.selected[surface] : CARD.surface[surface];
  const hover = interactive ?? (Tag === 'button' || rest.onClick != null);
  return (
    <Tag type={Tag === 'button' ? (type ?? 'button') : type} className={cx(CARD.base, SPACE.pad[pad], lit, hover && CARD.interactive, block && CARD.button, boxClass({ measure, enter, height, mt, column, gap, textCenter }), className)} {...rest}>{children}</Tag>
  );
}

/** Card section title, always the last child of a card. Sits in the footer, never at the top. */
export function CardFooter({ children }: { children: ReactNode }) {
  return <h2 className={CARD.footer}>{children}</h2>;
}
