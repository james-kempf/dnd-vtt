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
    '14': 'w-14', '20': 'w-20', '24': 'w-24', '28': 'w-28', '32': 'w-32', '36': 'w-36', '44': 'w-44',
  },
  size: { sm: 'py-1 text-sm', md: '', lg: 'text-base' },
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
export type InputSize = Extract<Size, keyof typeof INPUT.size>;

// `size` sets the field's text size and padding, not the native character-width attribute.
export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Tabular figures, for values that are read as numbers. */
  numeric?: boolean;
  align?: keyof typeof INPUT.align;
  /** Default `full`. Set a fixed width here: a `w-*` class loses to the default. */
  width?: InputWidth;
  /** Takes the remaining space in a flex row. */
  grow?: boolean;
  /** Text size and padding of the field. `sm` is a dense toolbar field. Default `md`. */
  size?: InputSize;
  /** Leaves room on the left for an icon placed before the field. */
  leadingIcon?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ numeric = false, align = 'start', width = 'full', grow = false, size = 'md', leadingIcon = false, className, ...rest }: InputProps & { className?: string }) {
  return (
    <input
      className={cx(INPUT.base, INPUT.size[size], numeric && INPUT.numeric, INPUT.align[align], width && INPUT.width[width], grow && INPUT.grow, leadingIcon && INPUT.leadingIcon, className)}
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
      <Search size="md" className={SEARCH.icon} />
      <Input width="full" leadingIcon onKeyDown={keyDown} {...props} />
    </div>
  );
}
