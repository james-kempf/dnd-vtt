import { useState } from 'react';
import { ImageOff } from './icons';

const THUMBNAIL = {
  // Fixed 16:9 so cards line up and nothing shifts while the image loads.
  frame: 'grid place-items-center overflow-hidden shrink-0 w-32 aspect-video rounded-md border border-line-soft bg-panel-2',
  image: 'h-full w-full object-cover',
} as const;

/** Map thumbnail; a placeholder fills it when there is no image or it fails to load. Key it by `src` so a new image gets a fresh attempt. */
export function Thumbnail({ src, alt }: { src: string | null; alt: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className={THUMBNAIL.frame}>
      {src && !failed
        ? <img src={src} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} className={THUMBNAIL.image} />
        : <ImageOff size="md" className="text-muted" />}
    </div>
  );
}
