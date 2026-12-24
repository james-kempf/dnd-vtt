import type { InputHTMLAttributes, KeyboardEvent, Ref, TextareaHTMLAttributes } from 'react';
import { Search } from './icons';
import { cx } from './cx';

// Shared with Dropdown, so a dropdown trigger is as wide as a text field.
export const INPUT_WIDTH = { full: 'w-full', sm: 'w-20', md: 'w-36', lg: 'w-44' } as const;

// `input` is the token class in index.css. Number fields hide native spin arrows globally.
const INPUT = {
  base: 'input',
  size: { sm: 'py-1 text-sm', md: '' },
  numeric: 'stat-num',
  center: 'text-center',
  grow: 'flex-1',
} as const;

// `size` sets the field's text size and padding, not the native character-width attribute.
interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  /** Default `full`. Set a fixed width here: a `w-*` class loses to the default. */
  width?: keyof typeof INPUT_WIDTH;
  /** Takes the remaining space in a flex row. */
  grow?: boolean;
  /** `sm` is a dense field for a table or toolbar. Default `md`. */
  size?: keyof typeof INPUT.size;
  /** Tabular figures, for values that are read as numbers. */
  numeric?: boolean;
  /** Centres the text. */
  center?: boolean;
  ref?: Ref<HTMLInputElement>;
}

export function Input({ width = 'full', grow = false, size = 'md', numeric = false, center = false, className, ...rest }: InputProps) {
  return (
    <input
      className={cx(INPUT.base, INPUT.size[size], INPUT_WIDTH[width], grow && INPUT.grow, numeric && INPUT.numeric, center && INPUT.center, className)}
      {...rest}
    />
  );
}

/** Several lines of text. Set `rows`, or a minimum height in `className`. */
export function Textarea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx('input resize-y', className)} {...rest} />;
}

const SEARCH = {
  wrap: 'relative',
  icon: 'absolute left-3 top-1/2 -translate-y-1/2 text-muted',
  // Leaves room for the icon.
  input: 'pl-9',
} as const;

/** Text field with a magnifier at its start. Escape calls `onClear` while the field holds text. */
export function SearchInput({ onClear, ...props }: Omit<InputHTMLAttributes<HTMLInputElement>, 'size' | 'width' | 'className' | 'onKeyDown'> & { onClear: () => void }) {
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape' && props.value) { e.preventDefault(); onClear(); }
  };
  return (
    <div className={SEARCH.wrap}>
      <Search size="md" className={SEARCH.icon} />
      <Input {...props} className={SEARCH.input} onKeyDown={onKeyDown} />
    </div>
  );
}
