import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

// Type scale and tones. Every class is a literal so Tailwind scans it; props select entries.
const TEXT = {
  size: {
    inherit: '',
    tile: 'text-[9px]',
    micro: 'text-[10px]',
    tiny: 'text-[11px]',
    xs: 'text-xs',
    sm: 'text-sm',
    base: 'text-base',
    lg: 'text-lg',
    xl: 'text-xl',
    '2xl': 'text-2xl',
    value: 'text-[1.7rem] leading-none',
    hero: 'text-5xl md:text-6xl',
  },
  tone: {
    default: '',
    parch: 'text-parch',
    parch90: 'text-parch/90',
    parch85: 'text-parch/85',
    muted: 'text-muted',
    faint: 'text-muted/80',
    gold: 'text-gold',
    enemy: 'text-enemy',
    wax: 'text-wax-text',
  },
  font: { body: '', display: 'font-display' },
  leading: {
    normal: '',
    none: 'leading-none',
    tight: 'leading-tight',
    snug: 'leading-snug',
    relaxed: 'leading-relaxed',
    title: 'leading-[1.02]',
    '11': 'leading-[11px]',
  },
  space: {
    mt: { '0.5': 'mt-0.5', '1': 'mt-1', '2': 'mt-2', '3': 'mt-3', '4': 'mt-4', '5': 'mt-5', '8': 'mt-8' },
    mb: { '1': 'mb-1', '2': 'mb-2', '3': 'mb-3', '4': 'mb-4' },
  },
  flags: {
    measure: 'max-w-md',
    mr: 'mr-1',
    numeric: 'stat-num',
    truncate: 'truncate',
    capitalize: 'capitalize',
    uppercase: 'uppercase',
    nowrap: 'whitespace-nowrap',
    center: 'text-center',
    block: 'block',
    underline: 'underline underline-offset-2',
  },
  label: 'label',
} as const;

export type TextSize = keyof typeof TEXT.size;
export type TextTone = keyof typeof TEXT.tone;
export type TextLeading = keyof typeof TEXT.leading;

export type TextSpaceTop = keyof typeof TEXT.space.mt;
export type TextSpaceBottom = keyof typeof TEXT.space.mb;

export interface TextStyle {
  /** Space above, in the 4px scale. Use a Column gap instead when the text sits in a stack. */
  mt?: TextSpaceTop;
  mb?: TextSpaceBottom;
  /** Caps the line length at 28rem (`max-w-md`) for prose. */
  measure?: boolean;
  /** Space after, one step (4px). */
  mr?: boolean;
  size?: TextSize;
  tone?: TextTone;
  font?: keyof typeof TEXT.font;
  leading?: TextLeading;
  numeric?: boolean;
  truncate?: boolean;
  capitalize?: boolean;
  uppercase?: boolean;
  nowrap?: boolean;
  center?: boolean;
  block?: boolean;
  underline?: boolean;
}

/** Class string for a text style. Pair with `label` for the caption token. */
export function textClass({ mt, mb, measure, mr, size = 'inherit', tone = 'default', font = 'body', leading = 'normal', numeric, truncate, capitalize, uppercase, nowrap, center, block, underline }: TextStyle = {}, caption = false): string {
  return cx(
    caption && TEXT.label,
    mt !== undefined && TEXT.space.mt[mt],
    mb !== undefined && TEXT.space.mb[mb],
    measure && TEXT.flags.measure,
    mr && TEXT.flags.mr,
    TEXT.size[size],
    TEXT.tone[tone],
    TEXT.font[font],
    TEXT.leading[leading],
    numeric && TEXT.flags.numeric,
    truncate && TEXT.flags.truncate,
    capitalize && TEXT.flags.capitalize,
    uppercase && TEXT.flags.uppercase,
    nowrap && TEXT.flags.nowrap,
    center && TEXT.flags.center,
    block && TEXT.flags.block,
    underline && TEXT.flags.underline,
  );
}

export interface TextProps extends TextStyle, HTMLAttributes<HTMLElement> {
  as?: 'p' | 'span' | 'div';
  children?: ReactNode;
}

export function Text({ as: Tag = 'p', children, mt, mb, measure, mr, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline, ...rest }: TextProps) {
  return <Tag className={textClass({ mt, mb, measure, mr, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline })} {...rest}>{children}</Tag>;
}

export interface LabelProps extends TextStyle, HTMLAttributes<HTMLElement> {
  as?: 'span' | 'p' | 'div' | 'label' | 'h3';
  htmlFor?: string;
  children?: ReactNode;
}

/** Caption token (small uppercase display text). Used for field captions, tile captions and section eyebrows. */
export function Label({ as: Tag = 'span', children, mt, mb, measure, mr, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline, ...rest }: LabelProps) {
  return (
    <Tag className={textClass({ mt, mb, measure, mr, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline }, true)} {...rest}>{children}</Tag>
  );
}

export interface HeadingProps extends TextStyle, HTMLAttributes<HTMLHeadingElement> {
  /** Heading level. The tag is h1 to h3 and matches the document outline. */
  level: 1 | 2 | 3;
  children?: ReactNode;
}

export function Heading({ level, mt, mb, size = 'base', tone = 'parch', font = 'body', leading, truncate, center, children, ...rest }: HeadingProps) {
  const Tag = `h${level}` as const;
  return <Tag className={textClass({ mt, mb, size, tone, font, leading, truncate, center })} {...rest}>{children}</Tag>;
}

/** Forced line break inside a caption. */
export function LineBreak() {
  return <br />;
}
