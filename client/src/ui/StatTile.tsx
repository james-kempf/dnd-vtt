import type { MouseEvent, ReactNode } from 'react';
import { keepSelection } from './modifierClick';
import { cx } from './cx';
import { Column } from './Flex';

// Quick-info tile: label or icon on top, value in the middle, caption at the bottom. The tile fills its grid cell.
// Tiles are controls, not cards: they keep p-2 padding rather than a double-outline card's 12px.
const STAT_TILE = {
  base: 'panel relative flex flex-col items-center p-2',
  captioned: 'justify-between',
  interactive: 'card-hover',
  selected: 'border-gold',
} as const;

export interface StatTileProps {
  top?: ReactNode;
  value?: ReactNode;
  bottom?: ReactNode;
  badge?: ReactNode;
  onClick?: (e: MouseEvent) => void;
  selected?: boolean;
  className?: string;
  /** Share of its row's free space the tile takes when it sits in a flex row (`flex-grow`). Omit for no grow. */
  grow?: number;
}

export function StatTile({ top, value, bottom, badge, onClick, selected, className, grow }: StatTileProps) {
  const body = (
    <Column grow gap="sm" justify="space-between" align="center">
      {top}
      {value}
      {bottom || <span className="h-2"></span>}
      {badge}
    </Column>
  );
  const growing = grow !== undefined && grow > 0;
  const style = growing ? { flexGrow: grow } : undefined;
  const tone = cx(
    bottom ? STAT_TILE.captioned : undefined,
    selected && STAT_TILE.selected,
    className,
  );
  if (!onClick) return <div className={cx(STAT_TILE.base, tone)} style={style}>{body}</div>;
  return (
    <button type="button" onClick={onClick} onMouseDown={keepSelection}
      className={cx(STAT_TILE.base, STAT_TILE.interactive, tone)} style={style}>{body}</button>
  );
}
