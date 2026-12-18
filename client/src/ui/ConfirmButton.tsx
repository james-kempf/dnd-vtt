import { useState, type ReactNode } from 'react';
import { Button, type ButtonStyle } from './Button';

/**
 * Two-step action for anything destructive. The first press arms it and the button says what the
 * second press will do; Escape or moving focus away disarms it. There is no undo, so this is the guard.
 */
export function ConfirmButton({ label, idle, armed, onConfirm, ...style }: ButtonStyle & {
  label?: string; idle: ReactNode; armed: ReactNode; onConfirm: () => void;
}) {
  const [on, setOn] = useState(false);
  if (!on) {
    return <Button {...style} aria-label={label} onClick={() => setOn(true)}>{idle}</Button>;
  }
  return (
    <Button variant="danger" size={style.size} icon={style.icon} block={style.block} className={style.className} autoFocus aria-label={label && `Confirm: ${label}`}
      onClick={() => { setOn(false); onConfirm(); }}
      onBlur={() => setOn(false)}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOn(false); } }}>{armed}</Button>
  );
}
