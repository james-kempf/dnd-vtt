import type { MouseEvent, ReactNode } from 'react';
import { keepSelection } from './modifierClick';
import { cx } from './cx';
import { Column } from './Flex';

// Tiles are controls, not cards: they keep p-2 padding rather than a double-outline card's 12px.
const STAT_TILE = {
  base: 'panel relative flex flex-col items-center p-2',
  button: 'card-hover',
  selected: 'border-gold',
} as const;

interface StatTileProps {
  /** Label or icon. */
  top: ReactNode;
  value?: ReactNode;
  /** Caption. Without one a short space keeps the value off the tile's edge. */
  bottom?: ReactNode;
  /** Makes the tile a button. */
  onClick?: (e: MouseEvent) => void;
  /** Whether a tile that toggles something is on. Leave it out on any other tile. */
  selected?: boolean;
}

/** Quick-info tile: label on top, value in the middle, caption at the bottom. It fills its grid cell. */
export function StatTile({ top, value, bottom, onClick, selected }: StatTileProps) {
  const body = (
    <Column grow gap="sm" justify="space-between" align="center">
      {top}
      {value}
      {bottom ?? <span className="h-2" />}
    </Column>
  );
  const look = cx(STAT_TILE.base, selected && STAT_TILE.selected);
  if (!onClick) return <div className={look}>{body}</div>;
  return <button type="button" aria-pressed={selected} onClick={onClick} onMouseDown={keepSelection} className={cx(look, STAT_TILE.button)}>{body}</button>;
}
