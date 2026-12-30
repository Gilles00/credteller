import type { ReactNode } from 'react';

import { cn } from './cn.ts';
import { List, type ListItem } from './list.tsx';

// One table from 1024 px, one list of rows below it, as Figma draws them (Loan book, step 1). The phone's row is written
// for a phone: a name, one quiet line and a tag, never a table squeezed into 393 px.
export interface Column<Row> {
  key: string;
  header: string;
  /** The header is only for a screen reader, as above a row of buttons. */
  quiet?: boolean | undefined;
  cell: (row: Row) => ReactNode;
  /** Amounts: equal-width figures. */
  numeric?: boolean | undefined;
}

export interface DataTableProps<Row> {
  /** Names the table and the list for a screen reader: "Loans". */
  label: string;
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** The same row on a phone. */
  phoneRow: (row: Row) => ListItem;
  /** Shown in place of the table and the list when there are no rows: an EmptyList. */
  empty?: ReactNode;
  className?: string | undefined;
}

// 24 px at both ends and 16 px between two columns.
const CELL = 'px-2 first:pl-6 last:pr-6';

export function DataTable<Row>({
  label,
  columns,
  rows,
  rowKey,
  phoneRow,
  empty,
  className,
}: DataTableProps<Row>): ReactNode {
  if (rows.length === 0) return empty;
  return (
    <div className={className}>
      <div className="hidden rounded-lg border border-border-default bg-surface-card lg:block">
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">{label}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    CELL,
                    'ct-caption-medium bg-surface-subtle py-3 text-text-secondary first:rounded-tl-lg last:rounded-tr-lg',
                  )}
                >
                  {column.quiet ? <span className="sr-only">{column.header}</span> : column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-b border-border-default last:border-0">
                {columns.map((column) => (
                  <td
                    key={column.key}
                    className={cn(
                      CELL,
                      'py-4 text-text-primary',
                      column.numeric ? 'ct-numeric-table' : 'ct-body-default',
                    )}
                  >
                    {column.cell(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <List label={label} items={rows.map((row) => ({ key: rowKey(row), ...phoneRow(row) }))} className="lg:hidden" />
    </div>
  );
}
