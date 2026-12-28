import type { ReactNode } from 'react';

import { cn } from './cn.ts';

// One table on a desktop, one list of labelled rows on a phone. The two show the same columns, so a screen never needs
// a table narrower than its smallest column to fit 393 px.
export interface Column<Row> {
  key: string;
  header: string;
  cell: (row: Row) => ReactNode;
  /** Amounts: right-aligned, with equal-width figures. */
  numeric?: boolean | undefined;
  /** Leaves the column out of the phone list, for a row's own button that has its own name. */
  hideOnPhone?: boolean | undefined;
}

export interface DataTableProps<Row> {
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  caption?: string | undefined;
  /** Shown in place of the rows when there are none yet. */
  empty?: ReactNode;
  className?: string | undefined;
}

export function DataTable<Row>({ columns, rows, rowKey, caption, empty, className }: DataTableProps<Row>): ReactNode {
  const nothing = <span className="ct-body-default text-text-muted">{empty}</span>;
  return (
    <>
      <div className={cn('hidden md:block', className)}>
        <table className="w-full border-collapse text-left">
          {caption ? <caption className="ct-caption-default pb-2 text-left text-text-muted">{caption}</caption> : null}
          <thead>
            <tr className="border-b border-border-strong">
              {columns.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    'ct-caption-medium px-4 py-3 text-text-muted first:pl-0 last:pr-0',
                    column.numeric && 'text-right',
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-6 first:pl-0 last:pr-0">
                  {nothing}
                </td>
              </tr>
            ) : (
              rows.map((row) => (
                <tr key={rowKey(row)} className="border-b border-border-default last:border-0">
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={cn(
                        'px-4 py-3 first:pl-0 last:pr-0',
                        column.numeric ? 'ct-numeric-table text-right' : 'ct-body-default text-text-primary',
                      )}
                    >
                      {column.cell(row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <ul aria-label={caption} className={cn('flex flex-col gap-2 md:hidden', className)}>
        {rows.length === 0 ? (
          <li className="rounded-lg bg-surface-subtle p-4">{nothing}</li>
        ) : (
          rows.map((row) => (
            <li key={rowKey(row)} className="rounded-lg bg-surface-subtle p-4">
              <dl className="flex flex-col gap-2">
                {columns
                  .filter((column) => !column.hideOnPhone)
                  .map((column) => (
                    <div key={column.key} className="flex items-start justify-between gap-4">
                      <dt className="ct-caption-default text-text-muted">{column.header}</dt>
                      <dd
                        className={cn(
                          'text-right',
                          column.numeric ? 'ct-numeric-table text-text-primary' : 'ct-body-default text-text-primary',
                        )}
                      >
                        {column.cell(row)}
                      </dd>
                    </div>
                  ))}
              </dl>
            </li>
          ))
        )}
      </ul>
    </>
  );
}
