import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cx } from './cx';
import { Card } from './Card';

// Portalled to <body> with fixed position, like Dropdown and ColorPicker, so nothing around the anchor clips it.
const POPOVER = {
  base: 'fixed z-30 shadow-2xl overflow-y-auto overscroll-contain outline-none',
  backdrop: 'fixed inset-0 z-30',
  width: { sm: 'w-60', md: 'w-80 max-w-[calc(100vw-1rem)]' },
} as const;

const GAP = 6;
const EDGE = 8;
const FOCUSABLE = 'button:not(:disabled), input:not(:disabled), a[href]';

/**
 * A floating panel of controls under the element that opened it. The caller renders it while open. It takes focus;
 * Escape, or Tab past either end, closes it and returns focus to the anchor; a press outside closes it. It stays inside
 * the window: it opens above the anchor when it does not fit below and there is more room above, and scrolls when taller than its room.
 * `below`: an element the panel must also clear, when more than the anchor reaches down there.
 * `backdrop`: a press outside only closes the panel and does nothing else, for an anchor among clickable things.
 */
export function Popover({ anchor, below, label, width = 'md', backdrop = false, onClose, children }: {
  anchor: HTMLElement; below?: HTMLElement | null; label: string; width?: keyof typeof POPOVER.width; backdrop?: boolean; onClose: () => void; children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({ left: 0, top: 0 });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useLayoutEffect(() => {
    const panel = panelRef.current?.firstElementChild as HTMLElement | null;
    if (!panel) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const left = Math.max(EDGE, Math.min(r.left + r.width / 2 - panel.offsetWidth / 2, window.innerWidth - panel.offsetWidth - EDGE));
      const top = Math.max(r.bottom, below?.getBoundingClientRect().bottom ?? 0) + GAP;
      const room = window.innerHeight - top - EDGE, roomAbove = r.top - GAP - EDGE;
      const height = panel.scrollHeight + panel.offsetHeight - panel.clientHeight;
      setPos(height > room && roomAbove > room
        ? { left, bottom: window.innerHeight - r.top + GAP, maxHeight: roomAbove }
        : { left, top, maxHeight: room });
    };
    place();
    panel.focus({ preventScroll: true });
    const ro = new ResizeObserver(place);
    ro.observe(anchor);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { ro.disconnect(); window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [anchor, below]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (t === backdropRef.current) return; // closes on click, so the click cannot reach what is under it
      if (!anchor.contains(t) && !panelRef.current?.contains(t)) closeRef.current();
    };
    // On the window: removing the focused row leaves focus on the page, and Escape must still close.
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      closeRef.current();
      anchor.focus();
    };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey, true); };
  }, [anchor]);

  const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab') return;
    const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (e.shiftKey ? at > 0 : at < items.length - 1) return;
    e.preventDefault();
    onClose();
    anchor.focus();
  };

  return createPortal(<>
    {backdrop && <div ref={backdropRef} className={POPOVER.backdrop} onClick={() => { onClose(); anchor.focus({ preventScroll: true }); }} />}
    <div ref={panelRef}>
      <Card surface="single" role="dialog" aria-label={label} tabIndex={-1} style={pos} onKeyDown={onKeyDown}
        className={cx(POPOVER.base, POPOVER.width[width])}>{children}</Card>
    </div>
  </>,
    document.body,
  );
}
