import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from './Button';

// A held Enter clicks again on every key repeat; each step takes a press of its own. (Space clicks once, on release.)
const ignoreHeldEnter = (e: KeyboardEvent) => { if (e.repeat && e.key === 'Enter') e.preventDefault(); };

/**
 * Two-step action for anything destructive. The first press arms it and the button says what the
 * second press will do; Escape or moving focus away disarms it. There is no undo, so this is the guard.
 * Both need the focus on the button, and Safari does not focus a button on click: arming takes the focus.
 */
export function ConfirmButton({ variant, label, idle, armed, onConfirm }: {
  /** Look while idle; the armed button is always `danger`. */
  variant: 'ghost' | 'danger';
  /** Accessible name of an icon-only button while idle; leave out when idle has text. */
  label?: string;
  idle: ReactNode;
  armed: ReactNode;
  onConfirm: () => void;
}) {
  const [on, setOn] = useState(false);
  if (!on) {
    return <Button variant={variant} size="sm" aria-label={label}
      onKeyDown={ignoreHeldEnter}
      onClick={e => { e.currentTarget.focus(); setOn(true); }}>{idle}</Button>;
  }
  return (
    <Button variant="danger" size="sm"
      // Safari would take the focus away on the second press, disarming the button before its click.
      onMouseDown={e => e.preventDefault()}
      onClick={() => { setOn(false); onConfirm(); }}
      onBlur={() => setOn(false)}
      onKeyDown={e => { ignoreHeldEnter(e); if (e.key === 'Escape') { e.stopPropagation(); setOn(false); } }}>{armed}</Button>
  );
}
