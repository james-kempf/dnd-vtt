import type { ReactNode } from 'react';
import { cx } from './cx';

// Quick-info tile: label or icon on top, value in the middle, caption at the bottom. Fixed widths keep the rows aligned.
// Tiles are controls, not cards: they keep their own fixed widths and py-2.5 padding rather than the card INSET token.
const STAT_TILE = {
  base: 'panel relative flex flex-col items-center h-[95px] shrink-0 px-1 py-2.5',
  width: {
    ability: 'w-[81px]',
    wide: 'w-[94px]',
    narrow: 'w-[72px]',
    combat: 'w-[90px]',
  },
  captioned: 'justify-between',
  interactive: 'card-hover',
  pressed: 'border-gold',
} as const;

export type StatTileWidth = keyof typeof STAT_TILE.width;

export interface StatTileProps {
  width: StatTileWidth;
  top?: ReactNode;
  value?: ReactNode;
  bottom?: ReactNode;
  badge?: ReactNode;
  onClick?: () => void;
  pressed?: boolean;
  ariaLabel?: string;
  className?: string;
}

export function StatTile({ width, top, value, bottom, badge, onClick, pressed, ariaLabel, className }: StatTileProps) {
  const body = (
    <>
      {top}
      {value}
      {bottom}
      {badge}
    </>
  );
  const tone = cx(
    STAT_TILE.width[width],
    bottom ? STAT_TILE.captioned : undefined,
    pressed && STAT_TILE.pressed,
    className,
  );
  if (!onClick) return <div className={cx(STAT_TILE.base, tone)}>{body}</div>;
  return (
    <button type="button" onClick={onClick} aria-pressed={pressed} aria-label={ariaLabel}
      className={cx(STAT_TILE.base, STAT_TILE.interactive, tone)}>{body}</button>
  );
}
