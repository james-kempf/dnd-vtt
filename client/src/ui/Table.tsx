import type { HTMLAttributes, ReactNode, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cx } from './cx';
import { textClass, type TextSize, type TextTone } from './Text';

// Table skeleton. Native table semantics are kept: thead, tbody, tr, th (column headers) and td (cells).
const TABLE = {
  table: 'w-full text-sm border-collapse',
  row: { head: 'text-left', body: 'border-t border-line-soft' },
  headerCell: 'label font-normal pb-1',
  cell: 'py-2',
  width: { xs: 'w-16', sm: 'w-20', md: 'w-28', lg: 'w-32' },
  pad: { end: 'pr-2', none: '' },
  center: 'text-center',
} as const;

export type TableWidth = keyof typeof TABLE.width;

export function Table({ children, ...rest }: HTMLAttributes<HTMLTableElement> & { children: ReactNode }) {
  return <table className={TABLE.table} {...rest}>{children}</table>;
}

export function TableHead({ children }: { children: ReactNode }) {
  return <thead>{children}</thead>;
}

export function TableBody({ children }: { children: ReactNode }) {
  return <tbody>{children}</tbody>;
}

/** `head` sits in the thead and aligns its text left; `body` is a ruled row. */
export function TableRow({ variant = 'body', children, ...rest }: HTMLAttributes<HTMLTableRowElement> & { variant?: keyof typeof TABLE.row; children: ReactNode }) {
  return <tr className={TABLE.row[variant]} {...rest}>{children}</tr>;
}

export interface TableHeaderCellProps extends ThHTMLAttributes<HTMLTableCellElement> {
  width?: TableWidth;
  center?: boolean;
  /** The last column in a row has no right padding. */
  last?: boolean;
  children?: ReactNode;
}

export function TableHeaderCell({ width, center = false, last = false, children, ...rest }: TableHeaderCellProps) {
  return (
    <th className={cx(TABLE.headerCell, last ? TABLE.pad.none : TABLE.pad.end, width && TABLE.width[width], center && TABLE.center)} {...rest}>{children}</th>
  );
}

export interface TableCellProps extends TdHTMLAttributes<HTMLTableCellElement> {
  size?: TextSize;
  tone?: TextTone;
  numeric?: boolean;
  center?: boolean;
  last?: boolean;
  children?: ReactNode;
}

export function TableCell({ size = 'inherit', tone = 'default', numeric = false, center = false, last = false, children, ...rest }: TableCellProps) {
  return (
    <td className={cx(TABLE.cell, last ? TABLE.pad.none : TABLE.pad.end, center && TABLE.center, textClass({ size, tone, numeric }))} {...rest}>{children}</td>
  );
}
