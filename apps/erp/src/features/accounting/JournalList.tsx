'use client'
import { useState } from 'react'
import { Search, X } from 'lucide-react'
import type { Journal, JournalEntry, LedgerAccount } from '@campus/contracts'
import { Pagination, Select } from '@campus/ui'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'

export function JournalList({
  year,
  from,
  to,
  accounts,
  account,
  setAccount,
  branch,
  version,
  reverse,
}: {
  year: number
  from: string
  to: string
  accounts: LedgerAccount[]
  account?: string
  setAccount: (code?: string) => void
  // Empty for every branch.
  branch: string
  // Changes after a posting, so the list loads the new entry and keeps its filters.
  version: number
  reverse?: (entry: JournalEntry) => void
}) {
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const search = useSettled(q)
  const { several, costName } = useBranches()
  // An entry names its branch once, unless its lines have different ones.
  const split = (entry: JournalEntry) =>
    entry.lines.some((line) => line.branch !== entry.lines[0].branch)
  // Somebody limited to branches may see only some lines, and those cannot be reversed alone.
  const whole = (entry: JournalEntry) =>
    entry.lines.reduce((sum, line) => sum + line.debit - line.credit, 0) === 0
  const query = new URLSearchParams({
    year: String(year),
    page: String(page),
    ...(account ? { account } : {}),
    ...(branch ? { branch } : {}),
    ...(search ? { q: search } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
  })
  const { data, error, reload } = useQuery<Journal>('erp/journal?' + query, version)
  const filtered = !!(account || branch || search || from || to)
  return (
    <>
      <div className="toolbar finance-filters no-print">
        <label className="search">
          <Search size={17} />
          <input
            aria-label="Search"
            placeholder="Search entry number or details…"
            maxLength={80}
            value={q}
            onChange={(event) => {
              setQ(event.target.value)
              setPage(0)
            }}
          />
          {q && (
            <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
              <X size={16} />
            </button>
          )}
        </label>
        <Select
          label="Filter account"
          value={account ?? 'All'}
          options={[
            { value: 'All', label: 'All accounts' },
            ...accounts.map((row) => ({ value: row.code, label: `${row.code} ${row.name}` })),
          ]}
          onChange={(code) => {
            setAccount(code === 'All' ? undefined : code)
            setPage(0)
          }}
        />
      </div>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data ? (
        !error && <LoadingPanel label="journal" />
      ) : data.entries.length ? (
        <>
          <div className="table-wrap finance-table sticky-head">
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
                          {several && !split(entry) && ' · ' + costName(entry.lines[0].branch)}
                          {entry.actor && ` · By ${entry.actor}`}
                        </small>
                      </span>
                    </td>
                    <td className="wrap">
                      <span>
                        {entry.lines.map((line, i) => (
                          <span key={i} style={{ display: 'block' }}>
                            {line.name}
                            {line.student && ' · ' + line.student}
                            {several && split(entry) && ' · ' + costName(line.branch)}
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
                      {reverse && entry.kind === 'Journal' && !entry.reversed && whole(entry) && (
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
        <p className="finance-empty">
          {filtered ? 'No entries match these filters.' : 'No entries in this financial year.'}
        </p>
      )}
    </>
  )
}
