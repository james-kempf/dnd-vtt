import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';
import type { Size } from './size';

// Variants and sizes map to the `btn*` token classes in index.css. Literal strings only, so Tailwind scans them.
const BUTTON = {
  base: 'btn',
  variant: {
    default: '',
    primary: 'btn-gold',
    ghost: 'btn-ghost',
    danger: 'btn-danger',
  },
  size: {
    md: '',
    sm: 'btn-sm',
  },
  // Square icon-only buttons, by size. Replace the size class. Pair with variant="ghost" for toolbars.
  icon: {
    md: 'h-9 w-9 p-0',
    sm: 'h-7 w-7 p-0',
  },
  block: 'w-full',
  // Toolbar tool that is currently active.
  selected: 'bg-gold-deep/30 text-gold border-gold-deep',
  grow: 'flex-1',
  // Text-only button inside a caption or a row: small, muted, underlined on hover.
  text: 'text-[11px] text-muted underline-offset-2 hover:text-gold hover:underline',
} as const;

export type ButtonVariant = keyof typeof BUTTON.variant;
export type ButtonSize = Extract<Size, keyof typeof BUTTON.size>;

export interface ButtonStyle {
  variant?: ButtonVariant;
  size?: ButtonSize;
  block?: boolean;
  /** Square icon-only button at `size`. */
  icon?: boolean;
  /** Shows the active tool look (gold border and text). */
  selected?: boolean;
  /** Takes the free width in a flex row. */
  grow?: boolean;
  /** Layout only (flex-1, justify-center). Visual variants belong in `variant`. */
  className?: string;
}

/** Class string for a button look. Use it on `<Link>` and other non-button elements that must look like a button. */
export function buttonClass({ variant = 'default', size = 'md', icon = false, block = false, selected = false, grow = false, className }: ButtonStyle = {}): string {
  return cx(BUTTON.base, BUTTON.variant[variant], icon ? BUTTON.icon[size] : BUTTON.size[size], block && BUTTON.block, selected && BUTTON.selected, grow && BUTTON.grow, className);
}

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & ButtonStyle & { ref?: Ref<HTMLButtonElement> };

export function Button({ variant, size, icon, block, selected, grow, className, ...rest }: ButtonProps) {
  return <button className={buttonClass({ variant, size, icon, block, selected, grow, className })} {...rest} />;
}

export interface LinkButtonProps extends ButtonStyle, Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'className'> {
  /** In-app route. Renders a router link. */
  to?: string;
  /** Plain URL, for a page outside the app. Renders an anchor. */
  href?: string;
  children?: ReactNode;
}

/** A link that looks like a button. Routes go through the router; `href` is for other pages. */
export function LinkButton({ to, href, variant, size, icon, block, selected, grow, className, children, ...rest }: LinkButtonProps) {
  const cls = buttonClass({ variant, size, icon, block, selected, grow, className });
  return to !== undefined
    ? <Link to={to} className={cls} {...rest}>{children}</Link>
    : <a href={href} className={cls} {...rest}>{children}</a>;
}

/** Small text button, for an action written inline in a caption line. */
export function TextButton({ className, ref, ...rest }: ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  return <button ref={ref} type="button" className={cx(BUTTON.text, className)} {...rest} />;
}
