import { useRef, type MouseEvent, type ReactNode } from 'react';
import { Card } from './Card';
import { ChevronRight } from './icons';
import { cx } from './cx';

const DISCLOSURE = {
  button: 'group flex flex-1 min-w-0 items-start gap-1.5 rounded-sm text-left',
  // The margin centres it on the first line of a title that wraps.
  chevron: 'mt-[3px] shrink-0 transition-transform motion-reduce:transition-none',
  open: 'rotate-90 text-gold',
  closed: 'text-muted group-hover:text-gold',
} as const;

/** Button that shows or hides a region: a chevron, a quarter turned while open, then the title. The caller renders the region. */
export function Disclosure({ open, onClick, children }: { open: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={open} className={DISCLOSURE.button} onClick={onClick}>
      <ChevronRight size="sm" className={cx(DISCLOSURE.chevron, open ? DISCLOSURE.open : DISCLOSURE.closed)} />
      {children}
    </button>
  );
}

// `.stepper`: the frame around a stepper's parts (index.css) belongs to the control.
const CONTROL = 'button, input, select, textarea, label, a, .stepper';
const OPEN_MENU = '[role="combobox"][aria-expanded="true"]';
const DRAG_PX = 4;

/** True for a press on a control of the card, disabled ones too, or on something it opened in a portal, whose events reach the card through React. */
function onControl(e: MouseEvent<HTMLElement>): boolean {
  const target = e.target as Element;
  return !e.currentTarget.contains(target) || target.closest(CONTROL) != null;
}

/**
 * List row that opens and closes on a click anywhere on it. It holds a Disclosure, which stays the one control for the keyboard and
 * screen readers, so the card has no role or tab stop of its own. A click on any control in the row does only that control's job.
 */
export function DisclosureCard({ onToggle, className, children }: { onToggle: () => void; className?: string; children: ReactNode }) {
  // Where the press that leads to a click began; null when it was meant for something else. One that starts on a control and ends beside
  // it still clicks the card, and one that dismisses an open menu has done its job (the menu is gone by the time of the click).
  const press = useRef<{ x: number; y: number } | null>(null);
  return (
    <Card as="li" className={cx('cursor-pointer', className)}
      onPointerDown={e => { press.current = onControl(e) || e.currentTarget.querySelector(OPEN_MENU) ? null : { x: e.clientX, y: e.clientY }; }}
      onClick={e => {
        const from = press.current;
        if (!from || onControl(e)) return;
        // A drag or Shift+click that selected text. A plain click on selected text still counts: the browser clears it only after the click.
        const dragged = Math.hypot(e.clientX - from.x, e.clientY - from.y) > DRAG_PX;
        if ((dragged || e.shiftKey) && window.getSelection()?.isCollapsed === false) return;
        onToggle();
      }}>
      {children}
    </Card>
  );
}
