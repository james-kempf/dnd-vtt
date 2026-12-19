// Per-click roll mode for d20 roll controls. Ctrl (or Cmd, since Ctrl+click opens the context menu on macOS)
// forces disadvantage, Shift forces advantage, both together cancel to normal as advantage and disadvantage do
// in 5e. A plain click, or keyboard activation (Enter/Space fires click with detail 0), keeps the selected mode.
// The server still resolves the dice; this only picks the mode sent with roll:post.
import type { RollMode } from '../../../shared/dice';

type ModifierClick = { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; detail: number };

export function rollModeFromEvent(e: ModifierClick | undefined, selected: RollMode): RollMode {
  if (!e || e.detail === 0) return selected;
  const dis = e.ctrlKey || e.metaKey;
  const adv = e.shiftKey;
  if (adv && dis) return 'normal';
  if (adv) return 'advantage';
  if (dis) return 'disadvantage';
  return selected;
}
