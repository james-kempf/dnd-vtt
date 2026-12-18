import type { HTMLAttributes, ReactNode } from 'react';
import { cx } from './cx';
import { textClass, type TextStyle } from './Text';
import { SPACE, type Space } from './space';

// Vertical rhythm between items comes from the Space stack scale.
const LIST = {
  bulleted: 'list-disc pl-5',
} as const;

export interface ListProps extends Pick<TextStyle, 'size' | 'tone'>, HTMLAttributes<HTMLElement> {
  as?: 'ul' | 'ol';
  /** Space between items. Stacked lists only; use Grid for grid lists. */
  gap?: Space;
  /** Bullets and a left indent. */
  bulleted?: boolean;
  children?: ReactNode;
}

export function List({ as: Tag = 'ul', gap = 'none', bulleted = false, className, children, size, tone, ...rest }: ListProps) {
  return (
    <Tag className={cx(SPACE.stack[gap], bulleted && LIST.bulleted, textClass({ size, tone }), className)} {...rest}>{children}</Tag>
  );
}

export interface ListItemProps extends Pick<TextStyle, 'size' | 'tone'>, HTMLAttributes<HTMLLIElement> {
  /** Removes the bullet of a bulleted list (`list-none`). */
  unstyled?: boolean;
  children?: ReactNode;
}

export function ListItem({ unstyled = false, className, children, size, tone, ...rest }: ListItemProps) {
  return (
    <li className={cx(unstyled && 'list-none', textClass({ size, tone }), className)} {...rest}>{children}</li>
  );
}
