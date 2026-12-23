import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { boxClass, type BoxStyle } from './Box';

// Card padding, equal on all four sides, set by the outline the card draws: 8px inside one line, 12px inside a double
// line. Each card sets `--card-pad` for itself, so the parts below follow the card they are in, nested or not.
const CARD_PAD = {
  base: 'p-(--card-pad)',
  single: '[--card-pad:0.5rem]',
  double: '[--card-pad:0.75rem]',
} as const;

/** Regions that reach a card's frame, for the library's own card parts. Each is a direct child of its card. */
export const CARD_EDGE = {
  // Side to side. Its content stays on the card's inset.
  sides: '-mx-(--card-pad) px-(--card-pad)',
  // The last child, out to the sides and the bottom: a scroll region, clipped to the frame's bottom corners.
  fill: '-mx-(--card-pad) -mb-(--card-pad) p-(--card-pad) rounded-b-[var(--radius-soft)]',
  // A block under a `sides` bar: the card's padding between them.
  below: 'mt-(--card-pad)',
} as const;

// A rule cancels the card's padding along its length and keeps the same amount on both sides of it.
const CARD_DIVIDER = {
  horizontal: 'shrink-0 border-t border-line-soft -mx-(--card-pad) my-(--card-pad)',
  split: 'shrink-0 border-l border-line-soft mx-(--card-pad) -my-(--card-pad)',
} as const;

// `raised` is a framed card; `single` is a one-line card or panel, optionally with its own caller-added shadow;
// `inset` is a nested well inside a card; `row` is a list item;
// `choice` is a block option inside a picker, idle with a hover edge.
const CARD = {
  base: 'min-w-0',
  surface: {
    raised: 'panel',
    single: 'panel panel-plain',
    inset: 'panel-2',
    row: 'rounded-[var(--radius-soft)] border border-transparent',
    choice: 'panel-2 transition-colors hover:border-line',
  },
  // The lines each surface draws at rest. A row's line shows when it is selected; the space for it is always there.
  outline: { raised: 'double', single: 'single', inset: 'double', row: 'single', choice: 'double' },
  // The surface lit as the active item of a list or the chosen option. Replaces the surface class; inset and single have
  // none.
  selected: {
    raised: 'panel border-gold-deep bg-panel-2',
    row: 'rounded-[var(--radius-soft)] border border-gold-deep bg-panel-3',
    choice: 'panel-2 transition-colors border-gold-deep',
  },
  // Hover and focus of an interactive card. A double outline lights its brass rule. A single outline stays one line:
  // hover shows a quieter line than the selected gold, and the focus ring is drawn over the border, not outside it.
  interactive: {
    double: 'card-hover',
    single: 'transition-colors focus-visible:-outline-offset-2',
  },
  singleHover: {
    single: 'hover:border-gold-deep',
    row: 'hover:border-line hover:bg-panel-3',
    rowSelected: 'hover:border-gold',
  },
  // A button card fills its row and reads left to right.
  button: 'w-full text-left',
  footer: 'mt-auto shrink-0 pt-2 text-center label text-parch',
} as const;

export type CardSurface = keyof typeof CARD.surface;

// The Box styles cards use. Add one here when a card needs it.
type CardBoxStyle = Pick<BoxStyle, 'column' | 'gap' | 'enter' | 'height' | 'measure' | 'mt' | 'textCenter'>;

export interface CardProps extends HTMLAttributes<HTMLElement>, CardBoxStyle {
  surface?: CardSurface;
  /** Lit as the active item or chosen option. No effect on `inset` or `single`. */
  selected?: boolean;
  /** Lights the frame on hover. Default on for `as="button"` and cards with `onClick`. */
  interactive?: boolean;
  as?: 'div' | 'section' | 'article' | 'li' | 'button' | 'label' | 'form';
  /** Only with `as="button"`. Default `button`. */
  type?: 'button' | 'submit' | 'reset';
  /** Full width with left-aligned text. Default on for `as="button"`. */
  block?: boolean;
  children: ReactNode;
}

function singleHover(surface: CardSurface, selected: boolean) {
  if (surface === 'row') return selected ? CARD.singleHover.rowSelected : CARD.singleHover.row;
  return surface === 'single' && CARD.singleHover.single;
}

/** A framed surface. Layout and sizing props come from the Box styles in CardBoxStyle. */
export function Card({ surface = 'raised', selected = false, interactive, as: Tag = 'div', type, block = Tag === 'button', className, children, measure, enter, height, mt, column, gap, textCenter, ...rest }: CardProps) {
  const lit = selected && surface !== 'inset' && surface !== 'single' ? CARD.selected[surface] : CARD.surface[surface];
  const outline = CARD.outline[surface];
  const live = interactive ?? (Tag === 'button' || rest.onClick != null);
  return (
    <Tag type={Tag === 'button' ? (type ?? 'button') : type} className={cx(CARD.base, CARD_PAD.base, CARD_PAD[outline], lit, live && CARD.interactive[outline], live && singleHover(surface, selected), block && CARD.button, boxClass({ measure, enter, height, mt, column, gap, textCenter }), className)} {...rest}>{children}</Tag>
  );
}

/**
 * Rule between two sections of a card. It reaches the frame and brings the card's padding on each side, so the
 * parent adds no `gap` around it. Keep it at the card's full content width: inside a narrower or padded wrapper it stops
 * short of the frame. `split` turns it upright when the card lays its sections side by side.
 */
export function CardDivider({ split = false }: { split?: boolean }) {
  return <div className={split ? CARD_DIVIDER.split : CARD_DIVIDER.horizontal} />;
}

/** Card section title, always the last child of a card. Sits in the footer, never at the top. */
export function CardFooter({ children }: { children: ReactNode }) {
  return <h2 className={CARD.footer}>{children}</h2>;
}
