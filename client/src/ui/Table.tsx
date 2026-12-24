import type { ReactNode } from 'react';
import { cx } from './cx';

// Table skeleton with native semantics. Column widths go on the header cells; text styles go on the cells' contents.
const TABLE = {
  table: 'w-full text-sm border-collapse',
  headRow: 'text-left',
  bodyRow: 'border-t border-line-soft',
  headerCell: 'label font-normal pb-1',
  cell: 'py-2',
  // Space between columns, so none after the last one.
  pad: 'pr-2 last:pr-0',
  center: 'text-center',
} as const;

export function Table({ children }: { children: ReactNode }) {
  return <table className={TABLE.table}>{children}</table>;
}

/** The header row. Its children are TableHeaderCells. */
export function TableHead({ children }: { children: ReactNode }) {
  return <thead><tr className={TABLE.headRow}>{children}</tr></thead>;
}

export function TableBody({ children }: { children: ReactNode }) {
  return <tbody>{children}</tbody>;
}

/** A ruled body row. */
export function TableRow({ children }: { children: ReactNode }) {
  return <tr className={TABLE.bodyRow}>{children}</tr>;
}

export function TableHeaderCell({ center, className, children }: { center?: boolean; className?: string; children: ReactNode }) {
  return <th className={cx(TABLE.headerCell, TABLE.pad, center && TABLE.center, className)}>{children}</th>;
}

export function TableCell({ center, children }: { center?: boolean; children: ReactNode }) {
  return <td className={cx(TABLE.cell, TABLE.pad, center && TABLE.center)}>{children}</td>;
}
