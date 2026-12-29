import { useState } from 'react'
import type { AccountType, Ledger, LedgerAccount } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { academicLabel } from '@campus/workspace/features/forms/shared'

// Income, funds and debts grow on the credit side. They are shown as plain positive amounts.
const groups: { type: AccountType; title: string; sign: 1 | -1; flow?: boolean }[] = [
  { type: 'Asset', title: 'What the school has', sign: 1 },
  { type: 'Liability', title: 'What the school owes', sign: -1 },
  { type: 'Equity', title: 'Funds', sign: -1 },
  { type: 'Income', title: 'Income', sign: -1, flow: true },
  { type: 'Expense', title: 'Expenses', sign: 1, flow: true },
]

const unused = (row: LedgerAccount) => !row.opening && !row.debit && !row.credit

// Every account with what is in it, grouped the way the balance sheet and the income statement read.
export function ChartOfAccounts({
  ledger,
  amounts,
  open,
  edit,
}: {
  ledger: Ledger
  // Someone limited to some branches cannot see balances of the whole school.
  amounts: boolean
  open: (code: string) => void
  edit?: (row: LedgerAccount) => void
}) {
  const [all, setAll] = useState(false)
  // Accounts that hold nothing step aside, except one that was added while this page is open.
  const [known] = useState(() => new Set(ledger.accounts.map((row) => row.code)))
  const empty = ledger.accounts.filter((row) => unused(row) && known.has(row.code))
  const idle = amounts && empty.length < ledger.accounts.length ? empty : []
  const until = ledger.to < ledger.today ? ledger.to : ledger.today
  return (
    <div className="table-wrap finance-table account-chart">
      <table>
        <thead>
          <tr>
            <th>Account</th>
            {amounts && <th className="amount">Amount</th>}
            <th aria-label="Actions" />
          </tr>
        </thead>
        {groups.map(({ type, title, sign, flow }) => {
          const rows = ledger.accounts.filter(
            (row) => row.type === type && (all || !idle.includes(row)),
          )
          if (!rows.length) return null
          const value = (row: LedgerAccount) =>
            sign * (flow ? row.result : row.opening + row.debit - row.credit) || 0
          const most = Math.max(1, ...rows.map(value))
          return (
            <tbody key={type}>
              <tr className="account-group">
                <td>
                  <strong>{title}</strong>
                  <small>
                    {flow ? `In ${academicLabel(ledger.year)}` : `On ${pretty(until, true)}`}
                  </small>
                </td>
                {amounts && (
                  <td className="amount">
                    {exactMoney(rows.reduce((sum, row) => sum + value(row), 0))}
                  </td>
                )}
                <td />
              </tr>
              {rows.map((row) => {
                return (
                  <tr key={row.code} data-unused={(amounts && unused(row)) || undefined}>
                    <td>
                      <button className="text-action" onClick={() => open(row.code)}>
                        {row.code} {row.name}
                      </button>
                      {!row.active && <span className="badge s1">Turned off</span>}
                    </td>
                    {amounts && (
                      <td className="amount">
                        {unused(row) ? (
                          'No entries'
                        ) : (
                          <span
                            className="account-share"
                            style={
                              {
                                '--share': Math.max(0, value(row)) / most,
                              } as React.CSSProperties
                            }
                          >
                            {exactMoney(value(row))}
                          </span>
                        )}
                      </td>
                    )}
                    <td>
                      {edit && (
                        <button
                          className="text-action"
                          aria-label={'Edit ' + row.name}
                          onClick={() => edit(row)}
                        >
                          Edit
                        </button>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          )
        })}
      </table>
      {idle.length > 0 && (
        <p className="account-idle">
          <button className="text-action" onClick={() => setAll(!all)}>
            {all
              ? 'Hide accounts without entries'
              : `Show ${idle.length} more ${idle.length === 1 ? 'account' : 'accounts'} without entries`}
          </button>
        </p>
      )}
    </div>
  )
}
