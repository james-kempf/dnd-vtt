import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { X } from './icons';
import { Button } from './Button';
import { NestedCards } from './Card';
import { cx } from './cx';
import type { Size } from './size';

const DIALOG = {
  overlay: 'fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4',
  frame: 'panel panel-float w-full max-h-[88vh] overflow-auto enter outline-none',
  size: { md: 'max-w-md', lg: 'max-w-3xl' },
  header: 'flex items-center justify-between px-5 py-3 border-b border-line-soft',
  title: 'text-lg text-parch',
  body: 'p-5',
} as const;

// Open dialogs, innermost last. Only the top one answers Escape, so a confirmation over a form dialog
// does not close the form too.
const openDialogs: symbol[] = [];

const FOCUSABLE = 'input:not([type="hidden"]), select, textarea, button, a[href], [tabindex]:not([tabindex="-1"])';

type DialogSize = Extract<Size, keyof typeof DIALOG.size>;

/**
 * Modal dialog. A press on the backdrop or Escape closes it. On mount, focus moves to the first
 * focusable control in the frame (or the frame itself) without scrolling, so the header stays in view;
 * on unmount, focus returns to the element that had it before. Tab is not trapped unless `trapFocus` is set, which
 * keeps it cycling inside the frame and marks the dialog as modal. With dialogs stacked, Escape closes only the top one.
 */
export function Dialog({ title, onClose, size = 'md', trapFocus = false, children }: {
  title: string; onClose: () => void; size?: DialogSize; trapFocus?: boolean; children: ReactNode;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const token = useRef(Symbol('dialog')).current;
  const titleId = useId();

  useEffect(() => {
    openDialogs.push(token);
    const frame = frameRef.current;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const body = frame?.querySelector<HTMLElement>('[data-dialog-body]');
    // preventScroll: focusing a control below the header would scroll the title and Close button out of view.
    (body?.querySelector<HTMLElement>(FOCUSABLE) ?? frame?.querySelector<HTMLElement>(FOCUSABLE) ?? frame)?.focus({ preventScroll: true });
    return () => {
      openDialogs.splice(openDialogs.indexOf(token), 1);
      previous?.focus();
    };
  }, [token]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && openDialogs.at(-1) === token) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, token]);

  const cycleTab = (e: ReactKeyboardEvent) => {
    if (e.key !== 'Tab') return;
    const items = [...frameRef.current!.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => !el.matches(':disabled'));
    const [from, to] = e.shiftKey ? [items[0], items.at(-1)] : [items.at(-1), items[0]];
    if (document.activeElement !== from && document.activeElement !== frameRef.current) return;
    e.preventDefault();
    to?.focus();
  };

  return (
    <div className={DIALOG.overlay} onMouseDown={onClose}>
      <div ref={frameRef} tabIndex={-1} role="dialog" aria-modal={trapFocus || undefined} aria-labelledby={titleId}
        onKeyDown={trapFocus ? cycleTab : undefined} className={cx(DIALOG.frame, DIALOG.size[size])} onMouseDown={e => e.stopPropagation()}>
        <div className={DIALOG.header}>
          <h2 id={titleId} className={DIALOG.title}>{title}</h2>
          <Button variant="ghost" size="sm" aria-label="Close" onClick={onClose}><X size="md" /></Button>
        </div>
        <div className={DIALOG.body} data-dialog-body><NestedCards>{children}</NestedCards></div>
      </div>
    </div>
  );
}
