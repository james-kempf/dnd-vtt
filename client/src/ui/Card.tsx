import { createContext, useContext, type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from 'react';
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

interface FrameStyle {
  frame: string;
  selected: string;
  /** Hover and focus of an interactive card. */
  interactive: string;
  /** Hover of an interactive card that is not selected, so its border never competes with the selected one. */
  idle?: string;
}

// The outline follows the nesting: a double one (border plus inset brass rule) on a card that stands on the page, one line
// on a card inside another. A double outline lights its brass rule on hover. A single one lights its line, and draws the
// focus ring over the border instead of outside it, where a scroll region would clip it.
const SINGLE = {
  selected: 'border-gold-deep bg-panel-3 bg-none hover:border-gold',
  interactive: 'transition-colors -outline-offset-2',
  idle: 'hover:border-gold-deep',
} as const;

const FRAME = {
  double: {
    frame: 'panel [--card-pad:0.75rem]',
    selected: 'border-gold-deep bg-panel-2',
    interactive: 'card-hover outline-offset-2',
  },
  nested: { frame: 'panel-nested [--card-pad:0.5rem]', ...SINGLE },
  toolbar: { frame: 'panel panel-plain [--card-pad:0.5rem]', ...SINGLE },
  floating: {
    frame: 'panel panel-float [--card-pad:0.75rem]',
    selected: 'border-gold-deep bg-panel-2',
    interactive: 'card-hover outline-offset-2',
  },
} satisfies Record<string, FrameStyle>;

/**
 * True inside a card. Card, Dialog and Popover set it for their content; it follows the rendered tree, so a component
 * need not know whether its caller put it in a card.
 */
const Nested = createContext(false);

/** Marks its content as inside a card, for a library frame that is not a Card (Dialog). */
export function NestedCards({ children }: { children: ReactNode }) {
  return <Nested value={true}>{children}</Nested>;
}

/** The outline a card draws where it is rendered, for a library part that sets its own padding (EmptyState). */
export function useCardFrame(): string {
  return FRAME[useContext(Nested) ? 'nested' : 'double'].frame;
}

// The Box styles cards use. Add one here when a card needs it.
type CardBoxStyle = Pick<BoxStyle, 'column' | 'gap' | 'enter' | 'measure'>;

type CardProps = HTMLAttributes<HTMLElement> & CardBoxStyle & {
  as?: 'div' | 'section' | 'article' | 'li' | 'button' | 'label' | 'form';
  /** Lights the frame on hover. Default on for `as="button"` and cards with `onClick`. */
  interactive?: boolean;
  /** Lit as the active item or chosen option. */
  selected?: boolean;
  /**
   * Leave it out for a card: double outline, or a single one inside another card.
   * `toolbar`: a strip of tools over the map, always a single outline. `floating`: a panel over the page (menu, popover),
   * always a double outline, with a deeper drop shadow.
   */
  surface?: 'toolbar' | 'floating';
  children: ReactNode;
};

/** A framed surface that picks its outline from where it is rendered. Layout and sizing props come from the Box styles in CardBoxStyle. */
export function Card({ surface, selected = false, as: Tag = 'div', interactive, className, measure, enter, column, gap, children, ...rest }: CardProps) {
  const nested = useContext(Nested);
  const look: FrameStyle = FRAME[surface ?? (nested ? 'nested' : 'double')];
  const button = Tag === 'button';
  const live = interactive ?? (button || rest.onClick != null);
  return (
    <Tag type={button ? 'button' : undefined}
      className={cx(CARD.base, CARD.holder, look.frame, selected ? look.selected : live && look.idle, live && look.interactive, button && CARD.button, boxClass({ measure, enter, column, gap }), className)} {...rest}>
      <NestedCards>{children}</NestedCards>
    </Tag>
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
