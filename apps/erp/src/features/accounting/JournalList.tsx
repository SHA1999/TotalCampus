'use client'
import { useState } from 'react'
import type { Journal, JournalEntry, LedgerAccount } from '@campus/contracts'
import { Pagination } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useReport } from '@campus/workspace/features/forms/shared'

export function JournalList({
  year,
  account,
  clear,
  reverse,
}: {
  year: number
  account?: LedgerAccount
  clear: () => void
  reverse?: (entry: JournalEntry) => void
}) {
  const [page, setPage] = useState(0)
  const query = new URLSearchParams({
    year: String(year),
    page: String(page),
    ...(account ? { account: account.code } : {}),
  })
  const { data, error, reload } = useReport<Journal>('erp/journal?' + query)
  if (error)
    return (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    )
  if (!data) return <LoadingPanel label="journal" />
  return (
    <>
      {account && (
        <div className="finance-heading">
          <div>
            <h2>
              {account.code} {account.name}
            </h2>
            <p>Entries that include this account.</p>
          </div>
          <button className="text-action no-print" onClick={clear}>
            Show all entries
          </button>
        </div>
      )}
      {data.entries.length ? (
        <>
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Entry</th>
                  <th>Details</th>
                  <th>Accounts</th>
                  <th className="amount">Debit</th>
                  <th className="amount">Credit</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {data.entries.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <span>
                        <strong>{entry.voucher}</strong>
                        <small>{pretty(entry.posted, true)}</small>
                      </span>
                    </td>
                    <td className="wrap">
                      <span>
                        {entry.memo}
                        <small>
                          {entry.kind}
                          {entry.reversed && ' · Reversed'}
                        </small>
                      </span>
                    </td>
                    <td className="wrap">
                      <span>
                        {entry.lines.map((line, i) => (
                          <span key={i} style={{ display: 'block' }}>
                            {line.name}
                            {line.student && ' · ' + line.student}
                          </span>
                        ))}
                      </span>
                    </td>
                    {(['debit', 'credit'] as const).map((side) => (
                      <td
                        className="amount"
                        key={side}
                        data-label={side === 'debit' ? 'Debit' : 'Credit'}
                      >
                        <span>
                          {entry.lines.map((line, i) => (
                            <span key={i} style={{ display: 'block' }}>
                              {line[side] ? exactMoney(line[side]) : '–'}
                            </span>
                          ))}
                        </span>
                      </td>
                    ))}
                    <td>
                      {reverse && entry.kind === 'Journal' && !entry.reversed && (
                        <button
                          className="text-action no-print"
                          aria-label={'Reverse ' + entry.voucher}
                          onClick={() => reverse(entry)}
                        >
                          Reverse
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="no-print">
            <Pagination
              start={page * data.pageSize}
              count={data.pageSize}
              total={data.total}
              page={page}
              last={Math.max(0, Math.ceil(data.total / data.pageSize) - 1)}
              setPage={setPage}
            />
          </div>
        </>
      ) : (
        <p className="finance-empty">No entries in this financial year.</p>
      )}
    </>
  )
}
