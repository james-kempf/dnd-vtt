import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from './icons';
import { Button } from './Button';
import { cx } from './cx';
import type { Size } from './size';

const DIALOG = {
  overlay: 'fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4',
  frame: 'panel w-full max-h-[88vh] overflow-auto shadow-2xl enter outline-none',
  size: { md: 'max-w-md', lg: 'max-w-3xl' },
  header: 'flex items-center justify-between px-5 py-3 border-b border-line-soft',
  title: 'text-lg text-parch',
  body: 'p-5',
} as const;

const FOCUSABLE = 'input:not([type="hidden"]), select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])';

export type DialogSize = Extract<Size, keyof typeof DIALOG.size>;

/**
 * Modal dialog. A press on the backdrop or Escape closes it. On mount, focus moves to the first
 * focusable control in the frame (or the frame itself) without scrolling, so the header stays in view;
 * on unmount, focus returns to the element that had it before. Tab is not trapped.
 */
export function Dialog({ title, onClose, size = 'md', children }: {
  title: string; onClose: () => void; size?: DialogSize; children: ReactNode;
}) {
  const titleId = useId();
  const frameRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const frame = frameRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const body = frame?.querySelector<HTMLElement>('[data-dialog-body]');
    // preventScroll: focusing a control below the header would scroll the title and Close button out of view.
    (body?.querySelector<HTMLElement>(FOCUSABLE) ?? frame?.querySelector<HTMLElement>(FOCUSABLE) ?? frame)?.focus({ preventScroll: true });
    return () => previous?.focus();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className={DIALOG.overlay} onMouseDown={onClose}>
      <div ref={frameRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className={cx(DIALOG.frame, DIALOG.size[size])} onMouseDown={e => e.stopPropagation()}>
        <div className={DIALOG.header}>
          <h2 id={titleId} className={DIALOG.title}>{title}</h2>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Close"><X size="md" /></Button>
        </div>
        <div className={DIALOG.body} data-dialog-body>{children}</div>
      </div>
    </div>
  );
}
