import type { InputHTMLAttributes, KeyboardEvent, Ref, TextareaHTMLAttributes } from 'react';
import { Search } from './icons';
import { cx } from './cx';
import type { Size } from './size';

// `input` is the token class in index.css. Number fields hide native spin arrows globally.
const INPUT = {
  base: 'input',
  numeric: 'stat-num',
  align: { start: '', center: 'text-center' },
  grow: 'flex-1',
  width: {
    full: 'w-full',
    '20': 'w-20', '24': 'w-24', '28': 'w-28', '32': 'w-32', '36': 'w-36', '44': 'w-44',
  },
  size: { sm: 'py-1 text-sm', md: '', lg: 'text-base' },
  // Inline value fields on the character sheet: borderless title, and compact hit point and currency boxes.
  variant: {
    default: '',
    title: 'font-display text-xl w-full bg-transparent border-transparent px-0 focus:bg-ink focus:px-2',
    hpAmount: 'h-6 w-full px-1 py-0 text-center',
    hpValue: 'h-8 w-11 px-0 py-0 text-center',
    temp: 'w-12 h-8 px-1 text-center',
    currency: 'w-full text-center px-1',
  },
  leadingIcon: 'pl-9',
} as const;

const TEXTAREA = {
  base: 'input resize-y',
  size: { sm: 'min-h-14', md: '', lg: 'min-h-40 flex-1' },
} as const;

export type InputWidth = keyof typeof INPUT.width;
// Shared with Dropdown, so a dropdown trigger sizes like a text field.
export const INPUT_WIDTH = INPUT.width;
export const INPUT_GROW = INPUT.grow;
export const INPUT_SIZE = INPUT.size;
export type InputVariant = keyof typeof INPUT.variant;
export type InputSize = Extract<Size, keyof typeof INPUT.size>;

// `size` sets the field's text size and padding, not the native character-width attribute.
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Tabular figures, for values that are read as numbers. */
  numeric?: boolean;
  align?: keyof typeof INPUT.align;
  width?: InputWidth;
  /** Takes the remaining space in a flex row. */
  grow?: boolean;
  /** Text size and padding of the field. `sm` is a dense toolbar field. Default `md`. */
  size?: InputSize;
  variant?: InputVariant;
  /** Leaves room on the left for an icon placed before the field. */
  leadingIcon?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ numeric = false, align = 'start', width, grow = false, size = 'md', variant = 'default', leadingIcon = false, className, ...rest }: InputProps & { className?: string }) {
  return (
    <input
      className={cx(INPUT.base, INPUT.size[size], INPUT.variant[variant], numeric && INPUT.numeric, INPUT.align[align], width && INPUT.width[width], grow && INPUT.grow, leadingIcon && INPUT.leadingIcon, className)}
      {...rest}
    />
  );
}

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  /** `sm` is a short box; `lg` fills the space its parent gives it and holds a long note. Default `md`. */
  size?: Extract<Size, keyof typeof TEXTAREA.size>;
}

export function Textarea({ size = 'md', className, ...rest }: TextareaProps & { className?: string }) {
  return <textarea className={cx(TEXTAREA.base, TEXTAREA.size[size], className)} {...rest} />;
}

const SEARCH = { wrap: 'relative', icon: 'absolute left-3 top-1/2 -translate-y-1/2 text-muted' } as const;

/** Text field with a magnifier at its start. Takes every Input prop. Escape calls `onClear` while the field holds text. */
export function SearchInput({ onClear, onKeyDown, ...props }: InputProps & { onClear?: () => void }) {
  const keyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (onClear && e.key === 'Escape' && props.value) { e.preventDefault(); onClear(); }
  };
  return (
    <div className={SEARCH.wrap}>
      <Search size="md" className={SEARCH.icon} aria-hidden />
      <Input width="full" leadingIcon onKeyDown={keyDown} {...props} />
    </div>
  );
}
