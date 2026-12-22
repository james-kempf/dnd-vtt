import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Info } from './icons';
import { Caption } from './Text';

// A small info glyph that pops a text panel on hover, focus or tap. Safe inside a button or card: clicks on the glyph
// toggle the panel and never reach the parent. The panel is portalled with fixed positioning so the dialog it sits in
// cannot clip it, and it is clamped to the viewport (flipped above the glyph near the bottom).
const TIP = {
  wrap: 'inline-flex align-middle text-muted hover:text-gold focus:text-gold outline-none cursor-pointer',
  panel: 'fixed z-[100] w-72 max-w-[calc(100vw-1rem)] rounded-md border border-line bg-panel-2 p-2 text-left font-normal shadow-2xl whitespace-normal pointer-events-none',
} as const;

const W = 288; // w-72
const M = 8;

export function InfoTip({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null);
  const [pinned, setPinned] = useState(false);

  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const left = Math.max(M, Math.min(r.left, window.innerWidth - Math.min(W, window.innerWidth - 2 * M) - M));
    setPos(r.bottom > window.innerHeight * 0.6 ? { left, bottom: window.innerHeight - r.top + 4 } : { left, top: r.bottom + 4 });
  };
  const hide = () => { setPos(null); setPinned(false); };

  // A tapped (pinned) tip closes on the next press anywhere else.
  useEffect(() => {
    if (!pinned) return;
    const close = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) hide(); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [pinned]);

  return (
    <span ref={ref} className={TIP.wrap} tabIndex={0}
      onMouseEnter={show} onMouseLeave={() => { if (!pinned) setPos(null); }}
      onFocus={show} onBlur={hide}
      onPointerDown={e => e.stopPropagation()}
      onClick={e => { e.stopPropagation(); e.preventDefault(); if (pinned) hide(); else { show(); setPinned(true); } }}>
      <Info size="sm" />
      {pos && createPortal(<span className={TIP.panel} style={pos}><Caption as="span" tone="soft">{children}</Caption></span>, document.body)}
    </span>
  );
}
