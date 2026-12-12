import type { KeyboardEvent } from 'react';

// Roving focus for a row of options: arrows and Home/End move focus among the items matching `selector`
// inside the event's container, wrapping at the ends. The item reached is activated, so selection follows focus.
export function rovingKeyDown(e: KeyboardEvent<HTMLElement>, selector: string): void {
  const items = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(selector));
  const current = items.indexOf(document.activeElement as HTMLElement);
  if (current < 0) return;
  const forward = (current + 1) % items.length;
  const back = (current - 1 + items.length) % items.length;
  const target: Record<string, number> = {
    ArrowRight: forward, ArrowDown: forward, ArrowLeft: back, ArrowUp: back,
    Home: 0, End: items.length - 1,
  };
  const next = target[e.key];
  if (next === undefined) return;
  e.preventDefault();
  items[next].focus();
  items[next].click();
}
