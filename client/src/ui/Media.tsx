import type { ChangeEvent, ReactNode } from 'react';
import { Upload } from './icons';
import { cx } from './cx';
import type { Size } from './size';

// Clipped box that shows an image cover-fitted, or a centred fallback when there is none.
const MEDIA = {
  base: 'grid place-items-center overflow-hidden shrink-0',
  frame: {
    avatar: 'rounded-full',
    upload: 'relative border border-gold-deep bg-panel-3 cursor-pointer group focus-within:outline-2 focus-within:outline-gold focus-within:outline-offset-2',
    // Fixed 16:9 so cards line up and nothing shifts while the image loads.
    thumbnail: 'w-32 aspect-video rounded-md border border-line-soft bg-panel-2',
  },
  image: 'h-full w-full object-cover',
} as const;

export type MediaFrameShape = keyof typeof MEDIA.frame;

/** `lazy` defers loading until the image nears the viewport. Children render after the image (overlays, inputs). */
export function MediaFrame({ frame, as: Tag = 'div', src, alt = '', lazy = false, onError, fallback, className, children }: {
  frame: MediaFrameShape; as?: 'div' | 'span' | 'label'; src?: string | null; alt?: string; lazy?: boolean;
  onError?: () => void; fallback?: ReactNode; className?: string; children?: ReactNode;
}) {
  return (
    <Tag className={cx(MEDIA.base, MEDIA.frame[frame], className)}>
      {src
        ? <img src={src} alt={alt} loading={lazy ? 'lazy' : undefined} decoding={lazy ? 'async' : undefined} onError={onError} className={MEDIA.image} />
        : fallback}
      {children}
    </Tag>
  );
}

// Circular avatar frame. Shows `src` when given, otherwise its children (an initial).
const AVATAR = {
  size: { sm: 'h-9 w-9', md: 'h-10 w-10', lg: 'h-14 w-14' },
  tone: { plain: 'bg-panel-3', line: 'bg-panel-2 border border-line', gold: 'bg-panel-3 border border-gold-deep' },
  text: { sm: 'text-sm font-display text-gold', md: 'font-display text-gold', lg: 'font-display text-xl text-gold' },
} as const;

export type AvatarSize = Extract<Size, keyof typeof AVATAR.size>;
export type AvatarTone = keyof typeof AVATAR.tone;

export function Avatar({ src, alt = '', size = 'md', tone = 'line', initial, as: Tag = 'span' }: { src?: string | null; alt?: string; size?: AvatarSize; tone?: AvatarTone; initial?: string; as?: 'div' | 'span' }) {
  return (
    <MediaFrame frame="avatar" as={Tag} src={src} alt={alt} className={cx(AVATAR.size[size], AVATAR.tone[tone])}
      fallback={initial !== undefined && <span className={AVATAR.text[size]}>{initial}</span>} />
  );
}

// Upload frame: a clickable portrait that picks an image file. The owner runs the upload and busy state.
const UPLOAD = {
  disabled: 'pointer-events-none',
  size: {
    sm: 'h-16 w-16 rounded-[var(--radius-soft)]',
    md: 'h-28 w-28 rounded-[var(--radius-soft)]',
    // Fills the parent's height (the parent must stretch it, e.g. a Row with align="stretch"); the image cover-crops.
    // A fixed width, not aspect-*: a stretched item's width is settled before its height, so aspect-ratio cannot widen it.
    // min-h keeps it at least square when the parent is short.
    auto: 'self-stretch w-20 min-h-20 rounded-[var(--radius-soft)]',
  },
  caption: { sm: 'text-[9px]', md: 'text-[10px]', auto: 'text-[10px]' },
  captionBase: 'absolute bottom-1 inset-x-1 text-center text-parch bg-black/50 rounded',
} as const;

export function ImageUpload({ src, size, disabled, busy, label, onFile }: {
  src: string | null; size: keyof typeof UPLOAD.size; disabled: boolean; busy: boolean; label: string;
  onFile: (file: File) => void;
}) {
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onFile(file);
    e.target.value = '';
  };
  return (
    <MediaFrame frame="upload" as="label" src={src} alt="Portrait" className={cx(UPLOAD.size[size], disabled && UPLOAD.disabled)}
      fallback={busy ? <span className="text-lg leading-none text-muted">…</span> : <Upload size="md" className="text-muted" />}>
      <input type="file" accept="image/*" className="sr-only" disabled={busy || disabled} onChange={onChange} />
      <span className={cx(UPLOAD.captionBase, UPLOAD.caption[size])}>{label}</span>
    </MediaFrame>
  );
}
