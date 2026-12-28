import Link from 'next/link'
import type { ReportTable as Table } from '@campus/contracts'
import { personPath } from '../staff/paths'
import { shownCell } from './cells'

export function ReportTable({ table }: { table: Table }) {
  const { columns, rows, total } = table
  // A month of days or many salary lines stay a table on a phone and scroll sideways.
  const broad = columns.length > 9
  const right = (i: number) => ['number', 'money'].includes(columns[i].kind ?? '')
  const style = (i: number) =>
    columns[i].kind === 'mark' ? 'staff-day-mark' : right(i) ? 'amount' : undefined
  return (
    <section className="panel" aria-label={table.title}>
      <div className="finance-heading">
        <h2>{table.title}</h2>
      </div>
      {rows.length ? (
        <div
          className={broad ? 'staff-broad' : 'table-wrap finance-table'}
          // The keyboard can scroll it too.
          {...(broad ? { tabIndex: 0, role: 'group', 'aria-label': table.title + ' table' } : {})}
        >
          <table>
            <thead>
              <tr>
                {columns.map((column, i) => (
                  <th key={i} className={style(i)}>
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={row.person ?? r}>
                  {row.cells.map((cell, i) =>
                    i ? (
                      <td
                        key={i}
                        className={style(i)}
                        data-label={columns[i].label}
                        data-mark={columns[i].kind === 'mark' ? cell : undefined}
                      >
                        {shownCell(cell, columns[i].kind)}
                      </td>
                    ) : (
                      <td key={i}>
                        <div>
                          {row.person ? (
                            <Link className="staff-name" href={personPath(row.person)}>
                              {cell}
                            </Link>
                          ) : (
                            <strong>{cell}</strong>
                          )}
                          {row.note && <small>{row.note}</small>}
                        </div>
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
            {total && (
              <tfoot>
                <tr>
                  {total.map((cell, i) => (
                    <td key={i} className={style(i)} data-label={i ? columns[i].label : undefined}>
                      {cell === null ? '' : shownCell(cell, columns[i].kind)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      ) : (
        <p className="finance-empty">{table.empty}</p>
      )}
    </section>
  )
}
