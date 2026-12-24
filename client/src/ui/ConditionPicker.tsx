import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Row } from './Flex';

const CONDITION_PICKER = {
  trigger: 'text-[11px] text-muted underline-offset-2 hover:text-gold hover:underline',
  // Portalled to <body> with fixed position (like Dropdown and ColorPicker): it floats over the page without
  // lengthening it, so opening it never adds a scrollbar or reflows the sheet.
  panel: 'fixed z-[70] w-72 max-h-64 overflow-y-auto panel-2 p-3 shadow-2xl',
} as const;

// Pixels between the button and the panel, and between the panel and the window's edge.
const GAP = 4;
const EDGE = 8;

/**
 * Condition picker: a text button with a constant label that toggles a floating panel of option chips. The panel opens
 * under the button, right-aligned to it (above when there is no room below), and follows it on scroll and resize.
 * Escape closes it and returns focus to the button; a press outside closes it.
 */
export function ConditionPicker({ label, children }: { label: string; children: ReactNode }) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      const panel = panelRef.current;
      if (!r || !panel) return;
      const w = panel.offsetWidth, h = panel.offsetHeight;
      const left = Math.min(Math.max(EDGE, r.right - w), window.innerWidth - w - EDGE);
      const down = r.bottom + GAP + h <= window.innerHeight - EDGE || r.top < window.innerHeight - r.bottom;
      setPos(down ? { left, top: r.bottom + GAP } : { left, bottom: window.innerHeight - r.top + GAP });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); triggerRef.current?.focus(); } };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!triggerRef.current?.contains(t) && !panelRef.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onDown); };
  }, [open]);

  return (
    <>
      <button ref={triggerRef} type="button" aria-expanded={open} className={CONDITION_PICKER.trigger}
        onClick={() => { if (!open) setPos({ visibility: 'hidden' }); setOpen(o => !o); }}>{label}</button>
      {open && createPortal(
        <div ref={panelRef} className={CONDITION_PICKER.panel} style={pos}>
          <Row wrap gap="xs">{children}</Row>
        </div>,
        document.body,
      )}
    </>
  );
}
