import type { ReactNode } from 'react';
import { cx } from './cx';

// Quick-info tile: label or icon on top, value in the middle, caption at the bottom. The fixed height keeps rows aligned.
// Tiles are controls, not cards: they keep py-2.5 padding rather than the card INSET token.
const STAT_TILE = {
  // Every tile is 85px wide, wherever it sits: three tiles and two 12px gaps (279px) fit the 280px ability track.
  // The width is fixed and the tile never shrinks, so a row lines its tiles up instead of stretching them; never use
  // `w-full shrink-0` here (a tile that claims the whole row pushes its siblings over one another).
  base: 'panel relative flex flex-col items-center w-[85px] shrink-0 h-[95px] px-1 py-2.5',
  captioned: 'justify-between',
  interactive: 'card-hover',
  selected: 'border-gold',
} as const;

export interface StatTileProps {
  top?: ReactNode;
  value?: ReactNode;
  bottom?: ReactNode;
  badge?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  'aria-label'?: string;
  className?: string;
}

export function StatTile({ top, value, bottom, badge, onClick, selected, 'aria-label': label, className }: StatTileProps) {
  const body = (
    <>
      {top}
      {value}
      {bottom}
      {badge}
    </>
  );
  const tone = cx(
    bottom ? STAT_TILE.captioned : undefined,
    selected && STAT_TILE.selected,
    className,
  );
  if (!onClick) return <div className={cx(STAT_TILE.base, tone)}>{body}</div>;
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} aria-label={label}
      className={cx(STAT_TILE.base, STAT_TILE.interactive, tone)}>{body}</button>
  );
}
