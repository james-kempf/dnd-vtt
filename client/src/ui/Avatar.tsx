import type { ChangeEvent } from 'react';
import { Upload } from './icons';
import { cx } from './cx';

const PICTURE = {
  base: 'grid place-items-center overflow-hidden shrink-0',
  ring: 'border border-line bg-panel-2',
  circle: 'rounded-full',
  size: { sm: 'h-9 w-9', md: 'h-10 w-10', lg: 'h-14 w-14', fill: 'h-full w-full' },
  image: 'h-full w-full object-cover',
  text: { sm: 'text-sm font-display text-gold', md: 'font-display text-gold', lg: 'font-display text-xl text-gold', fill: 'font-display text-parch' },
} as const;

// A picture that is also the label of a file input.
const PICKER = {
  ...PICTURE,
  control: 'relative cursor-pointer has-disabled:cursor-not-allowed group focus-within:outline-2 focus-within:outline-gold focus-within:outline-offset-2',
  disabled: 'pointer-events-none',
  shape: {
    token: `${PICTURE.circle} h-20 w-20`,
    square: 'h-16 w-16 rounded-[var(--radius-soft)]',
  },
  caption: {
    // A band across the foot of the circle, tall enough that the text sits where the circle is wide.
    token: 'bottom-0 inset-x-0 h-6 pt-1 bg-black/75 text-[9px] leading-none',
    square: 'bottom-1 inset-x-1 rounded bg-black/50 text-[9px]',
  },
  // Over token art the caption waits for hover or focus; touch screens have no hover, so they keep it.
  captionOnHover: 'opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100',
  captionBase: 'absolute text-center text-parch',
} as const;

type ImageProps = { src?: string | null; alt?: string };
type NoPickerProps = { onFile?: never; shape?: never; label?: never; busy?: never; disabled?: never };

type PictureProps = ImageProps & NoPickerProps & {
  /** Short text shown when there is no picture. */
  fallback?: string;
  /** `fill` fills a round parent that owns the ring, size, ground and font size. */
  size?: 'sm' | 'md' | 'lg' | 'fill';
};

type PickerProps = ImageProps & {
  /** Makes the avatar a file picker. The owner runs the upload and the busy state. */
  onFile: (file: File) => void;
  shape: 'token' | 'square';
  /** Caption over the picture; it also names the control. */
  label: string;
  busy?: boolean;
  disabled?: boolean;
  size?: never; fallback?: never;
};

/** A round picture of a creature or entry, or its `fallback` text. With `onFile` it picks an image file instead. */
export function Avatar(props: PictureProps | PickerProps) {
  return props.onFile ? <Picker {...props} /> : <Picture {...props} />;
}

function Picture({ src, alt = '', size = 'md', fallback }: PictureProps) {
  return (
    <span className={cx(PICTURE.base, PICTURE.circle, PICTURE.size[size], size !== 'fill' && PICTURE.ring)}>
      {src
        ? <img src={src} alt={alt} className={PICTURE.image} />
        : fallback !== undefined && <span className={PICTURE.text[size]}>{fallback}</span>}
    </span>
  );
}

function Picker({ src, alt = '', shape, label, busy = false, disabled = false, onFile }: PickerProps) {
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onFile(file);
    // Lets the same file be picked again.
    e.target.value = '';
  };
  return (
    <label className={cx(PICKER.base, PICKER.ring, PICKER.control, PICKER.shape[shape], disabled && PICKER.disabled)}>
      {src
        ? <img src={src} alt={alt} className={PICKER.image} />
        : busy ? <span className="text-lg leading-none text-muted">…</span> : <Upload size="md" className="text-muted" />}
      <input type="file" accept="image/*" className="sr-only" disabled={busy || disabled} onChange={onChange} />
      <span className={cx(PICKER.captionBase, PICKER.caption[shape], shape === 'token' && src && !busy && PICKER.captionOnHover)}>{label}</span>
    </label>
  );
}
