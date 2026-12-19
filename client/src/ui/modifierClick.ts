import type { MouseEvent } from 'react';

/** onMouseDown for roll controls: Shift/Ctrl/Cmd+click picks the roll mode, so stop it selecting page text. */
export function keepSelection(e: MouseEvent) {
  if (e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
}
