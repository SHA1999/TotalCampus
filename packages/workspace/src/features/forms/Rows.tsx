import type { ReactNode } from 'react'

// A table that becomes labelled cards on a phone. The first column names the row.
export function Rows({
  columns,
  rows,
  empty,
}: {
  columns: string[]
  rows: { key: string | number; cells: ReactNode[] }[]
  empty: string
}) {
  if (!rows.length) return <p className="finance-empty">{empty}</p>
  return (
    <div className="table-wrap finance-table">
      <table>
        <thead>
          <tr>
            {columns.map((name) => (
              <th key={name} aria-label={name || 'Actions'}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ key, cells }) => (
            <tr key={key}>
              {cells.map((cell, i) => (
                <td
                  key={i}
                  data-label={i && columns[i] ? columns[i] : undefined}
                  className={columns[i] === 'Reason' ? 'wrap' : undefined}
                >
                  {i ? cell : <strong>{cell}</strong>}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
