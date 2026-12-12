import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { textClass, type TextStyle } from './Text';

// Vertical rhythm between items. Literal classes so Tailwind scans them.
const LIST = {
  gap: { none: '', '1': 'space-y-1', '1.5': 'space-y-1.5', '2': 'space-y-2', '3': 'space-y-3', '4': 'space-y-4', '5': 'space-y-5', '6': 'space-y-6' },
  bulleted: 'list-disc pl-5',
} as const;

export type ListGap = keyof typeof LIST.gap;

export interface ListProps extends TextStyle, HTMLAttributes<HTMLElement> {
  as?: 'ul' | 'ol';
  /** Space between items. Stacked lists only; use Grid for grid lists. */
  gap?: ListGap;
  /** Bullets and a left indent. */
  bulleted?: boolean;
  children?: ReactNode;
}

export function List({ as: Tag = 'ul', gap = 'none', bulleted = false, children, mt, mb, measure, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline, ...rest }: ListProps) {
  return (
    <Tag className={cx(LIST.gap[gap], bulleted && LIST.bulleted, textClass({ mt, mb, measure, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline }))} {...rest}>{children}</Tag>
  );
}

export interface ListItemProps extends TextStyle, HTMLAttributes<HTMLLIElement> {
  /** Removes the bullet of a bulleted list (`list-none`). */
  unstyled?: boolean;
  children?: ReactNode;
}

export function ListItem({ unstyled = false, children, mt, mb, measure, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline, ...rest }: ListItemProps) {
  return (
    <li className={cx(unstyled && 'list-none', textClass({ mt, mb, measure, size, tone, font, leading, numeric, truncate, capitalize, uppercase, nowrap, center, block, underline }))} {...rest}>{children}</li>
  );
}
