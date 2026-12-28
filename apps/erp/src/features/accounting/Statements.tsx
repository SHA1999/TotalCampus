import type { AccountType, Ledger, LedgerAccount } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'

type Open = (code: string) => void
const closing = (row: LedgerAccount) => row.opening + row.debit - row.credit
const balance = (amount: number) =>
  amount ? `${exactMoney(Math.abs(amount))} ${amount > 0 ? 'Dr' : 'Cr'}` : '–'
const sum = (rows: LedgerAccount[], value: (row: LedgerAccount) => number) =>
  rows.reduce((total, row) => total + value(row), 0)

export function TrialBalance({ ledger, open }: { ledger: Ledger; open: Open }) {
  const rows = ledger.accounts.filter((row) => row.opening || row.debit || row.credit)
  if (!rows.length) return <p className="finance-empty">No balances in these dates.</p>
  return (
    <div className="table-wrap finance-table sticky-head">
      <table>
        <thead>
          <tr>
            <th>Account</th>
            <th className="amount">Opening</th>
            <th className="amount">Debit</th>
            <th className="amount">Credit</th>
            <th className="amount">Closing</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.code}>
              <td>
                <button className="text-action" onClick={() => open(row.code)}>
                  {row.code} {row.name}
                </button>
              </td>
              <td className="amount" data-label="Opening">
                {balance(row.opening)}
              </td>
              <td className="amount" data-label="Debit">
                {exactMoney(row.debit)}
              </td>
              <td className="amount" data-label="Credit">
                {exactMoney(row.credit)}
              </td>
              <td className="amount" data-label="Closing">
                {balance(closing(row))}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td className="amount" data-label="Opening">
              {balance(sum(rows, (row) => row.opening))}
            </td>
            <td className="amount" data-label="Debit">
              {exactMoney(sum(rows, (row) => row.debit))}
            </td>
            <td className="amount" data-label="Credit">
              {exactMoney(sum(rows, (row) => row.credit))}
            </td>
            <td className="amount" data-label="Closing">
              {balance(sum(rows, closing))}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function Group({
  title,
  total,
  rows,
  open,
}: {
  title: string
  total: string
  // A row with a code opens that account's entries.
  rows: { label: string; amount: number; code?: string }[]
  open: Open
}) {
  const shown = rows.filter((row) => row.amount)
  return (
    <section aria-label={title}>
      <h3>{title}</h3>
      <div className="finance-rows">
        {shown.map((row) => (
          <div key={row.label}>
            {row.code ? (
              <button className="text-action" onClick={() => open(row.code!)}>
                {row.label}
              </button>
            ) : (
              <span>{row.label}</span>
            )}
            <span>{exactMoney(row.amount)}</span>
          </div>
        ))}
        <div>
          <strong>{total}</strong>
          <strong>{exactMoney(rows.reduce((value, row) => value + row.amount, 0))}</strong>
        </div>
      </div>
    </section>
  )
}

// Income, liabilities and equity normally carry credit balances, so their sign is flipped for display.
const group = (
  ledger: Ledger,
  type: AccountType,
  value: (row: LedgerAccount) => number,
  sign: 1 | -1,
) =>
  ledger.accounts
    .filter((row) => row.type === type)
    .map((row) => ({ code: row.code, label: row.name, amount: value(row) * sign }))

export function IncomeStatement({ ledger, open }: { ledger: Ledger; open: Open }) {
  const income = group(ledger, 'Income', (row) => row.result, -1)
  const expense = group(ledger, 'Expense', (row) => row.result, 1)
  const total = (rows: { amount: number }[]) => rows.reduce((n, row) => n + row.amount, 0)
  const result = total(income) - total(expense)
  return (
    <>
      <div className="finance-heading">
        <h2>
          Income and expenditure, {pretty(ledger.from, true)} to {pretty(ledger.to, true)}
        </h2>
      </div>
      <div className="finance-statement">
        <Group title="Income" total="Total income" rows={income} open={open} />
        <Group title="Expenditure" total="Total expenditure" rows={expense} open={open} />
        <div className="finance-total finance-result">
          <strong>{result < 0 ? 'Deficit' : 'Surplus'}</strong>
          <strong>{exactMoney(Math.abs(result))}</strong>
        </div>
      </div>
    </>
  )
}

export function BalanceSheet({ ledger, open }: { ledger: Ledger; open: Open }) {
  const assets = group(ledger, 'Asset', closing, 1)
  const liabilities = group(ledger, 'Liability', closing, -1)
  const equity = group(ledger, 'Equity', closing, -1)
  // Income and expenses not yet moved by a year close still belong to the school.
  const unclosed = ledger.accounts.filter((row) => row.type === 'Income' || row.type === 'Expense')
  const funds = [...equity, { label: 'Result not yet closed', amount: -sum(unclosed, closing) }]
  const total = [...liabilities, ...funds].reduce((n, row) => n + row.amount, 0)
  const date = pretty(ledger.to < ledger.today ? ledger.to : ledger.today, true)
  return (
    <>
      <div className="finance-heading">
        <h2>Balance sheet at {date}</h2>
      </div>
      <div className="finance-statement">
        <Group title="Assets" total="Total assets" rows={assets} open={open} />
        <div>
          <Group title="Liabilities" total="Total liabilities" rows={liabilities} open={open} />
          <Group title="Funds" total="Total funds" rows={funds} open={open} />
        </div>
        <div className="finance-total finance-result">
          <strong>Liabilities and funds</strong>
          <strong>{exactMoney(total)}</strong>
        </div>
      </div>
    </>
  )
}
