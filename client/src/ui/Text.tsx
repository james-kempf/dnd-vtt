import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';

// Typography. Each component fixes one step of the type scale (size, face, leading, default tone); callers pick the
// component for the role, never a size. Every class is a literal so Tailwind scans it.

// Text colours. `inherit` adds no class (the parent's colour, e.g. on a parchment panel).
const TONE = {
  inherit: '',
  muted: 'text-muted',
  // Body copy on dark panels: parchment at 90%, a step quieter than headings.
  soft: 'text-parch/90',
  parch: 'text-parch',
  gold: 'text-gold',
  enemy: 'text-enemy',
  ally: 'text-ally',
  // Error and destructive text (form errors, fumbles).
  danger: 'text-wax-text',
} as const;

type Tone = keyof typeof TONE;

type TextTag = 'h1' | 'h2' | 'h3' | 'h4' | 'p' | 'span' | 'div';

interface TypeProps extends HTMLAttributes<HTMLElement> {
  /** Element to render. Defaults to the component's semantic tag; change it to fit the document outline. */
  as?: TextTag;
  tone?: Tone;
  /** Tabular figures for numbers. */
  numeric?: boolean;
  children?: ReactNode;
}

function typography(name: string, base: string, defaultTag: TextTag, defaultTone: Tone) {
  function Typography({ as: Tag = defaultTag, tone = defaultTone, numeric = false, className, ...rest }: TypeProps) {
    return <Tag className={cx(base, TONE[tone], numeric && 'stat-num', className)} {...rest} />;
  }
  Typography.displayName = name;
  return Typography;
}

/** Page hero title (the lobby). */
export const H1 = typography('H1', 'font-display text-5xl md:text-6xl leading-[1.02]', 'h1', 'parch');
/** Detail title: the selected spell, monster or homebrew entry. */
export const H2 = typography('H2', 'font-display text-xl', 'h2', 'parch');
/** Card title: a character, scene or campaign card. */
export const H3 = typography('H3', 'font-display text-lg', 'h3', 'parch');
/** Panel title and small display text (names in menus, plaques). */
export const H4 = typography('H4', 'font-display text-sm', 'h4', 'parch');

/** Body text (14px): paragraphs, descriptions, list details and inline runs inside them. */
export const P = typography('P', 'text-sm', 'p', 'inherit');
/** Caption, meta line and fine print (12px, muted). */
export const Caption = typography('Caption', 'text-xs', 'p', 'muted');

/** Caption token (small uppercase display text): field captions, tile captions and section eyebrows. */
export const Label = typography('Label', 'label', 'p', 'inherit');
