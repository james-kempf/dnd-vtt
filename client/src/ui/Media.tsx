import type { ChangeEvent } from 'react';
import { Upload } from 'lucide-react';
import { cx } from './cx';

// Circular avatar frame. Shows `src` when given, otherwise its children (an initial).
const AVATAR = {
  base: 'grid place-items-center overflow-hidden rounded-full shrink-0',
  size: { sm: 'h-9 w-9', md: 'h-10 w-10', lg: 'h-14 w-14' },
  tone: { plain: 'bg-panel-3', line: 'bg-panel-2 border border-line', gold: 'bg-panel-3 border border-gold-deep' },
  text: { sm: 'text-sm font-display text-gold', md: 'font-display text-gold', lg: 'font-display text-xl text-gold' },
  image: 'h-full w-full object-cover',
} as const;

export type AvatarSize = keyof typeof AVATAR.size;
export type AvatarTone = keyof typeof AVATAR.tone;

export function Avatar({ src, alt = '', size, tone, initial, as: Tag = 'div' }: { src?: string | null; alt?: string; size: AvatarSize; tone: AvatarTone; initial?: string; as?: 'div' | 'span' }) {
  return (
    <Tag className={cx(AVATAR.base, AVATAR.size[size], AVATAR.tone[tone])}>
      {src ? <img src={src} alt={alt} className={AVATAR.image} /> : initial !== undefined && <span className={AVATAR.text[size]}>{initial}</span>}
    </Tag>
  );
}

// Upload frame: a clickable portrait that picks an image file. The owner runs the upload and busy state.
const UPLOAD = {
  base: 'relative shrink-0 overflow-hidden border border-gold-deep bg-panel-3 grid place-items-center cursor-pointer group focus-within:outline-2 focus-within:outline-gold focus-within:outline-offset-2',
  disabled: 'pointer-events-none',
  size: { sm: 'h-16 w-16 rounded-[var(--radius-soft)]', md: 'h-28 w-28 rounded-[var(--radius-soft)]' },
  caption: { sm: 'text-[9px]', md: 'text-[10px]' },
  captionBase: 'absolute bottom-1 inset-x-1 text-center text-parch bg-black/50 rounded',
} as const;

export function ImageUpload({ url, size, disabled, busy, label, onFile }: {
  url: string | null; size: keyof typeof UPLOAD.size; disabled: boolean; busy: boolean; label: string;
  onFile: (file: File) => void;
}) {
  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onFile(file);
    e.target.value = '';
  };
  return (
    <label className={cx(UPLOAD.base, UPLOAD.size[size], disabled && UPLOAD.disabled)}>
      {url ? <img src={url} alt="Portrait" className={AVATAR.image} />
        : busy ? <span className="text-lg leading-none text-muted" aria-hidden>…</span>
        : <Upload size={20} className="text-muted" />}
      <input type="file" accept="image/*" className="sr-only" disabled={busy || disabled} onChange={onChange} />
      <span className={cx(UPLOAD.captionBase, UPLOAD.caption[size])}>{label}</span>
    </label>
  );
}
