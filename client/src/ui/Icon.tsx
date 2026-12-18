import type { IconComponent, IconSize } from './icons';
import { cx } from './cx';

// Icon tone and placement. Icons take their colour from the text colour tokens.
const ICON = {
  tone: { default: '', muted: 'text-muted', gold: 'text-gold', enemy: 'text-enemy' },
  shrink: 'shrink-0',
} as const;

export interface IconProps {
  icon: IconComponent;
  size: IconSize;
  tone?: keyof typeof ICON.tone;
  /** Keeps the icon its size inside a flex row. */
  shrink?: boolean;
  'aria-label'?: string;
}

export function Icon({ icon: Glyph, size, tone = 'default', shrink = false, ...rest }: IconProps) {
  return <Glyph size={size} className={cx(ICON.tone[tone], shrink && ICON.shrink) || undefined} {...rest} />;
}
