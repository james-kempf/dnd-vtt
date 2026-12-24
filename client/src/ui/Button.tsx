import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';
import { Link } from 'react-router-dom';
import { cx } from './cx';

// Variants and sizes map to the `btn*` token classes in index.css. Literal strings only, so Tailwind scans them.
const BUTTON = {
  base: 'btn',
  variant: {
    default: '',
    primary: 'btn-gold',
    ghost: 'btn-ghost',
    danger: 'btn-danger',
  },
  size: { md: '', sm: 'btn-sm' },
  // Square icon-only buttons. Replace the size class. Pair with variant="ghost" for toolbars.
  icon: { md: 'h-9 w-9 p-0', sm: 'h-7 w-7 p-0' },
  block: 'w-full',
  // Toolbar tool that is currently active.
  selected: 'bg-gold-deep/30 text-gold border-gold-deep',
} as const;

interface ButtonStyle {
  variant?: keyof typeof BUTTON.variant;
  size?: keyof typeof BUTTON.size;
  /** Full width. */
  block?: boolean;
  /** Square icon-only button at `size`. */
  icon?: boolean;
  /** Shows the active tool look (gold border and text). */
  selected?: boolean;
  /** Layout only (flex-1, shrink-0). Visual variants belong in `variant`. */
  className?: string;
}

/** Class string for a button look, for elements that must look like a button but are not one (a file input's label, a plain link). */
export function buttonClass({ variant = 'default', size = 'md', icon = false, block = false, selected = false, className }: ButtonStyle = {}): string {
  return cx(BUTTON.base, BUTTON.variant[variant], icon ? BUTTON.icon[size] : BUTTON.size[size], block && BUTTON.block, selected && BUTTON.selected, className);
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & ButtonStyle & { ref?: Ref<HTMLButtonElement> };

/** A button that does not submit its form unless it says `type="submit"`. */
export function Button({ variant, size, icon, block, selected, className, type = 'button', ...rest }: ButtonProps) {
  return <button type={type} className={buttonClass({ variant, size, icon, block, selected, className })} {...rest} />;
}

/** A link to a route of the app that looks like a button. */
export function LinkButton({ to, children, variant, size }: Pick<ButtonStyle, 'variant' | 'size'> & { to: string; children: ReactNode }) {
  return <Link to={to} className={buttonClass({ variant, size })}>{children}</Link>;
}
