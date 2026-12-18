import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

// Type scale and tones. Every class is a literal so Tailwind scans it; props select entries.
const TEXT = {
  size: {
    inherit: '',
    tile: 'text-[9px]',
    micro: 'text-[10px]',
    tiny: 'text-[11px]',
    xs: 'text-xs',
    sm: 'text-sm',
    lg: 'text-lg',
    xl: 'text-xl',
    '2xl': 'text-2xl',
    value: 'text-[1.7rem] leading-none',
    hero: 'text-5xl md:text-6xl',
  },
  tone: {
    default: '',
    muted: 'text-muted',
    // Body copy on dark panels: parchment at 90%, a step quieter than headings.
    soft: 'text-parch/90',
    parch: 'text-parch',
    gold: 'text-gold',
    enemy: 'text-enemy',
    ally: 'text-ally',
  },
  font: { body: '', display: 'font-display' },
  leading: {
    normal: '',
    none: 'leading-none',
    tight: 'leading-tight',
    snug: 'leading-snug',
    relaxed: 'leading-relaxed',
    title: 'leading-[1.02]',
  },
  flags: {
    numeric: 'stat-num',
    truncate: 'truncate',
    capitalize: 'capitalize',
    uppercase: 'uppercase',
    nowrap: 'whitespace-nowrap',
    center: 'text-center',
    block: 'block',
  },
  label: 'label',
} as const;

export type TextSize = keyof typeof TEXT.size;
export type TextTone = keyof typeof TEXT.tone;
export type TextLeading = keyof typeof TEXT.leading;

export interface TextStyle {
  /** Space above. Use a Column gap instead when the text sits in a stack. */
  mt?: Space;
  mb?: Space;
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
}

/** Class string for a text style. Pair with `label` for the caption token. */
export function textClass({ mt, mb, size = 'inherit', tone = 'default', font = 'body', leading = 'normal', numeric, truncate, capitalize, uppercase, nowrap, center, block }: TextStyle = {}, caption = false): string {
  return cx(
    caption && TEXT.label,
    mt !== undefined && SPACE.mt[mt],
    mb !== undefined && SPACE.mb[mb],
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
  );
}

export interface TextProps extends TextStyle, HTMLAttributes<HTMLElement> {
  as?: 'p' | 'span' | 'div';
  children?: ReactNode;
}

export function Text({ as: Tag = 'p', className, children, mt, mb, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, ...rest }: TextProps) {
  return <Tag className={cx(textClass({ mt, mb, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block }), className)} {...rest}>{children}</Tag>;
}

export interface LabelProps extends TextStyle, HTMLAttributes<HTMLElement> {
  as?: 'span' | 'p' | 'div' | 'label' | 'h3';
  htmlFor?: string;
  children?: ReactNode;
}

/** Caption token (small uppercase display text). Used for field captions, tile captions and section eyebrows. */
export function Label({ as: Tag = 'p', className, children, mt, mb, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, ...rest }: LabelProps) {
  return (
    <Tag className={cx(textClass({ mt, mb, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block }, true), className)} {...rest}>{children}</Tag>
  );
}

export interface HeadingProps extends TextStyle, HTMLAttributes<HTMLHeadingElement> {
  /** Heading level. The tag is h1 to h3 and matches the document outline. */
  level: 1 | 2 | 3;
  children?: ReactNode;
}

export function Heading({ level, className, mt, mb, size = 'inherit', tone = 'parch', font = 'display', leading, truncate, center, children, ...rest }: HeadingProps) {
  const Tag = `h${level}` as const;
  return <Tag className={cx(textClass({ mt, mb, size, tone, font, leading, truncate, center }), className)} {...rest}>{children}</Tag>;
}

/** Forced line break inside a caption. */
export function LineBreak() {
  return <br />;
}
