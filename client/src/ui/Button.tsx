import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';

// Variants and sizes map to the `btn*` token classes in index.css. Literal strings only, so Tailwind scans them.
const BUTTON = {
  base: 'btn',
  variant: {
    default: '',
    gold: 'btn-gold',
    ghost: 'btn-ghost',
    danger: 'btn-danger',
  },
  size: {
    md: '',
    sm: 'btn-sm',
    // Small button with no side padding, for an icon inside a tight row.
    'sm-tight': 'btn-sm px-1',
    // Square icon-only buttons. Pair with variant="ghost" for toolbars.
    icon: 'h-9 w-9 p-0',
    'icon-sm': 'h-7 w-7 p-0',
  },
  block: 'w-full',
  // Toolbar tool that is currently active.
  pressed: 'bg-gold-deep/30 text-gold border-gold-deep',
  selfEnd: 'justify-self-end',
  fill: 'flex-1',
  // Text-only button inside a caption or a row: small, muted, underlined on hover.
  text: 'text-[11px] text-muted underline-offset-2 hover:text-gold hover:underline',
} as const;

export type ButtonVariant = keyof typeof BUTTON.variant;
export type ButtonSize = keyof typeof BUTTON.size;

export interface ButtonStyle {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  /** Shows the active tool look (gold border and text). */
  pressed?: boolean;
  /** Aligns the button to the end of its grid cell. */
  selfEnd?: boolean;
  /** Takes the free width in a flex row. */
  fill?: boolean;
  /** Layout only (flex-1, justify-center). Visual variants belong in `variant`. */
  className?: string;
}

/** Class string for a button look. Use it on `<Link>` and other non-button elements that must look like a button. */
export function buttonClass({ variant = 'default', size = 'md', block = false, pressed = false, selfEnd = false, fill = false, className }: ButtonStyle = {}): string {
  return cx(BUTTON.base, BUTTON.variant[variant], BUTTON.size[size], block && BUTTON.block, pressed && BUTTON.pressed, selfEnd && BUTTON.selfEnd, fill && BUTTON.fill, className);
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & ButtonStyle;

export function Button({ variant, size, block, pressed, selfEnd, fill, className, ...rest }: ButtonProps) {
  return <button className={buttonClass({ variant, size, block, pressed, selfEnd, fill, className })} {...rest} />;
}

export interface LinkButtonProps extends ButtonStyle, Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'className'> {
  /** In-app route. Renders a router link. */
  to?: string;
  /** Plain URL, for a page outside the app. Renders an anchor. */
  href?: string;
  children?: ReactNode;
}

/** A link that looks like a button. Routes go through the router; `href` is for other pages. */
export function LinkButton({ to, href, variant, size, block, pressed, selfEnd, fill, className, children, ...rest }: LinkButtonProps) {
  const cls = buttonClass({ variant, size, block, pressed, selfEnd, fill, className });
  return to !== undefined
    ? <Link to={to} className={cls} {...rest}>{children}</Link>
    : <a href={href} className={cls} {...rest}>{children}</a>;
}

/** Small text button, for an action written inline in a caption line. */
export function TextButton({ className, ref, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  return <button ref={ref} type="button" className={cx(BUTTON.text, className)} {...rest} />;
}
