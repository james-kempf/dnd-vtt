import type { HTMLAttributes, LiHTMLAttributes } from 'react';
import { cx } from './cx';
import { SPACE, type Space } from './space';

/** A stacked list. Use `<Grid as="ul">` for a list laid out in columns. */
export function List({ gap = 'none', className, ...rest }: HTMLAttributes<HTMLUListElement> & { gap?: Space }) {
  return <ul className={cx(SPACE.stack[gap], className)} {...rest} />;
}

export function ListItem(props: LiHTMLAttributes<HTMLLIElement>) {
  return <li {...props} />;
}
