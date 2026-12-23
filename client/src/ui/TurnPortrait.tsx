import type { ButtonHTMLAttributes } from 'react';
import { CircleDashed, EyeOff, Shield, Skull, Swords, Users, type IconComponent } from './icons';
import { cx } from './cx';
import { Avatar } from './Avatar';

// One turn in the turn tracker: a round token. The ring colour and the badge at its lower left both tell the side, so
// the side never rests on colour alone; the turn that is up is larger and gold.
const PORTRAIT = {
  base: 'relative block shrink-0 rounded-full border-2 bg-panel-3 transition-colors hover:border-gold',
  // The font size is for the initials.
  size: { rest: 'h-13 w-13 text-sm', current: 'h-18 w-18 text-lg' },
  side: { ally: 'border-ally', enemy: 'border-enemy', neutral: 'border-muted', mixed: 'border-muted' },
  current: 'border-gold ring-2 ring-gold/40',
  hidden: 'border-dashed',
  picture: 'absolute inset-0 rounded-full',
  down: 'grayscale opacity-45',
  skull: 'absolute inset-0 grid place-items-center text-parch',
  // Under the circle, which would cut the ends off a bar inside it.
  hp: 'absolute inset-x-0 -bottom-2 h-1.5 overflow-hidden rounded-full bg-well ring-1 ring-line',
  hpFill: 'h-full bg-enemy',
  count: 'absolute -top-1 -right-1 min-w-5 rounded border border-gold-deep bg-chip px-1 text-center text-[11px] leading-4 font-semibold text-gold stat-num',
  badge: 'absolute -bottom-0.5 -left-0.5 grid h-[18px] w-[18px] place-items-center rounded-full border bg-chip',
  badgeSide: { ally: 'border-ally text-ally', enemy: 'border-enemy text-enemy', neutral: 'border-muted text-muted', mixed: 'border-muted text-muted' },
  hiddenMark: 'absolute -top-0.5 -left-0.5 grid h-[18px] w-[18px] place-items-center rounded-full border border-line bg-chip text-muted',
} as const;

export type TurnSide = keyof typeof PORTRAIT.side;
export const TURN_SIDES: Record<TurnSide, { label: string; icon: IconComponent }> = {
  ally: { label: 'Ally', icon: Shield },
  enemy: { label: 'Enemy', icon: Swords },
  neutral: { label: 'Neutral', icon: CircleDashed },
  mixed: { label: 'Mixed sides', icon: Users },
};

export interface TurnPortraitProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'name' | 'children'> {
  name: string;
  src?: string | null;
  side: TurnSide;
  /** Creatures acting in this turn; shown from 2 up. */
  count?: number;
  /** Hit points left, 0 to 1. null: not known, no bar. */
  hp?: number | null;
  current?: boolean;
  /** Everyone in it is out of the fight. */
  down?: boolean;
  /** Players do not see any of it. */
  concealed?: boolean;
}

export function TurnPortrait({ name, src, side, count = 1, hp = null, current = false, down = false, concealed = false, className, ...rest }: TurnPortraitProps) {
  const Side = TURN_SIDES[side].icon;
  const step = current ? 'current' : 'rest';
  return (
    <button type="button" aria-current={current ? 'step' : undefined}
      className={cx(PORTRAIT.base, PORTRAIT.size[step], current ? PORTRAIT.current : PORTRAIT.side[side], concealed && PORTRAIT.hidden, className)} {...rest}>
      <span className={cx(PORTRAIT.picture, down && PORTRAIT.down)}>
        <Avatar size="fill" src={src} fallback={name.trim().slice(0, 2).toUpperCase() || '?'} />
      </span>
      {hp !== null && <span className={PORTRAIT.hp}><span className={cx('block', PORTRAIT.hpFill)} style={{ width: `${hp * 100}%` }} /></span>}
      {down && <span className={PORTRAIT.skull}><Skull size="md" /></span>}
      {count > 1 && <span className={PORTRAIT.count}>×{count}</span>}
      {concealed && <span className={PORTRAIT.hiddenMark}><EyeOff width={11} height={11} /></span>}
      <span className={cx(PORTRAIT.badge, PORTRAIT.badgeSide[side])}><Side width={11} height={11} /></span>
    </button>
  );
}
