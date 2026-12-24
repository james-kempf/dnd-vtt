import type { ButtonHTMLAttributes, HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { boxClass, type BoxStyle } from './Box';

// Padding is equal on all four sides and set by the outline: 8px inside one line, 12px inside a double line. Each card
// sets `--card-pad` for itself, so the parts below follow the card they are in, nested or not.
const CARD = {
  base: 'min-w-0 p-(--card-pad)',
  // A button card fills its row and reads left to right.
  button: 'w-full text-left',
  // A card with a CardButton in it takes the button's focus ring.
  holder: 'has-[>[data-card-button]]:relative has-[>[data-card-button]:focus-visible]:outline-2 has-[>[data-card-button]:focus-visible]:outline-gold',
  // Its ::after covers the card. A second line (a `block` child) makes the button a block, so what follows it starts a new line.
  cover: 'text-left outline-none after:absolute after:inset-0 has-[>.block]:block aria-disabled:cursor-not-allowed',
  footer: 'mt-auto shrink-0 pt-2 text-center label text-parch',
  // A rule cancels the card's padding along its length and keeps the same amount on both sides of it.
  divider: {
    horizontal: 'shrink-0 border-t border-line-soft -mx-(--card-pad) my-(--card-pad)',
    vertical: 'shrink-0 border-l border-line-soft mx-(--card-pad) -my-(--card-pad)',
  },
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

interface SurfaceStyle {
  frame: string;
  /** Exactly one of these joins the frame, so their border and ground never compete. */
  idle?: string;
  selected?: string;
  /** Hover and focus of an interactive card. */
  interactive: string;
}

// A double outline lights its brass rule on hover. A single outline stays one line, and draws the focus ring over the
// border instead of outside it.
const SURFACE = {
  // A framed card.
  raised: {
    frame: 'panel [--card-pad:0.75rem]',
    selected: 'border-gold-deep bg-panel-2',
    interactive: 'card-hover',
  },
  // A one-line card or panel, optionally with its own caller-added shadow.
  single: {
    frame: 'panel panel-plain [--card-pad:0.5rem]',
    interactive: 'transition-colors focus-visible:-outline-offset-2 hover:border-gold-deep',
  },
  // A nested well inside a card.
  inset: {
    frame: 'panel-2 [--card-pad:0.75rem]',
    interactive: 'card-hover',
  },
  // A block option inside a picker.
  choice: {
    frame: 'panel-2 [--card-pad:0.75rem] transition-colors',
    idle: 'hover:border-line',
    selected: 'border-gold-deep',
    interactive: 'card-hover outline-offset-2',
  },
  // A dense option in a list. Its line shows on hover and when selected; the space for it is always there.
  row: {
    frame: 'rounded-[var(--radius-soft)] border [--card-pad:0.5rem]',
    idle: 'border-transparent hover:border-line hover:bg-panel-3',
    selected: 'border-gold-deep bg-panel-3 hover:border-gold',
    interactive: 'transition-colors -outline-offset-2',
  },
} satisfies Record<string, SurfaceStyle>;

// The Box styles cards use. Add one here when a card needs it.
type CardBoxStyle = Pick<BoxStyle, 'column' | 'gap' | 'enter' | 'measure'>;

type CardProps = HTMLAttributes<HTMLElement> & CardBoxStyle & {
  as?: 'div' | 'section' | 'article' | 'li' | 'button' | 'label' | 'form';
  /** Lights the frame on hover. Default on for `as="button"` and cards with `onClick`. */
  interactive?: boolean;
  children: ReactNode;
} & (
  | {
    surface?: 'raised' | 'choice' | 'row';
    /** Lit as the active item or chosen option. */
    selected?: boolean;
  }
  | { surface: 'single' | 'inset'; selected?: never }
);

/** A framed surface. Layout and sizing props come from the Box styles in CardBoxStyle. */
export function Card({ surface = 'raised', selected = false, as: Tag = 'div', interactive, className, measure, enter, column, gap, ...rest }: CardProps) {
  const look: SurfaceStyle = SURFACE[surface];
  const button = Tag === 'button';
  const live = interactive ?? (button || rest.onClick != null);
  return (
    <Tag type={button ? 'button' : undefined}
      className={cx(CARD.base, CARD.holder, look.frame, selected ? look.selected : look.idle, live && look.interactive, button && CARD.button, boxClass({ measure, enter, column, gap }), className)} {...rest} />
  );
}

/**
 * The button of an `interactive` card that also holds a control of its own, such as an InfoTip: one cannot sit inside the
 * other. The whole card presses it; the other control follows it in the card and is positioned (`relative`), so it stays on top.
 */
export function CardButton(props: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type' | 'className'>) {
  return <button type="button" data-card-button className={CARD.cover} {...props} />;
}

/**
 * Rule between two sections of a card. It reaches the frame and brings the card's padding on each side, so the
 * parent adds no `gap` around it. Keep it at the card's full content width: inside a narrower or padded wrapper it stops
 * short of the frame. `vertical` is for sections side by side.
 */
export function CardDivider({ vertical = false }: { vertical?: boolean }) {
  return <div className={vertical ? CARD.divider.vertical : CARD.divider.horizontal} />;
}

/** Card section title, always the last child of a card. Sits in the footer, never at the top. */
export function CardFooter({ children }: { children: ReactNode }) {
  return <h2 className={CARD.footer}>{children}</h2>;
}
