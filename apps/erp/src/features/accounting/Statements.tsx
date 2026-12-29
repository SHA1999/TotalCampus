import { sharedBranch, type AccountType, type Ledger, type LedgerAccount } from '@campus/contracts'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { exactMoney, pretty } from '@campus/workspace/lib/format'

// Opens the entries of an account, of one branch when that is given.
type Open = (code: string, branch?: string) => void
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

export function IncomeStatement({
  ledger,
  branch,
  open,
}: {
  ledger: Ledger
  // Empty for every branch.
  branch: string
  open: Open
}) {
  const { mine, limited, several, costName } = useBranches()
  const sides = several && !branch && (!limited || mine.length > 1)
  const of = branch === sharedBranch ? null : branch
  const amount = (row: LedgerAccount) =>
    branch
      ? -ledger.results
          .filter((x) => x.account === row.code && x.branch === of)
          .reduce((n, x) => n + x.amount, 0)
      : row.result
  const income = group(ledger, 'Income', amount, -1)
  const expense = group(ledger, 'Expense', amount, 1)
  const total = (rows: { amount: number }[]) => rows.reduce((n, row) => n + row.amount, 0)
  const result = total(income) - total(expense)
  return (
    <>
      <div className="finance-heading">
        <h2>
          Income and expenditure, {pretty(ledger.from, true)} to {pretty(ledger.to, true)}
          {branch && `, ${costName(of)}`}
        </h2>
      </div>
      {sides ? (
        <BranchResults ledger={ledger} open={open} />
      ) : (
        <div className="finance-statement">
          <Group title="Income" total="Total income" rows={income} open={open} />
          <Group title="Expenditure" total="Total expenditure" rows={expense} open={open} />
          <div className="finance-total finance-result">
            <strong>{result < 0 ? 'Deficit' : 'Surplus'}</strong>
            <strong>{exactMoney(Math.abs(result))}</strong>
          </div>
        </div>
      )}
    </>
  )
}

// The branches side by side. What no branch owns has its own column, so the columns add up to the school.
function BranchResults({ ledger, open }: { ledger: Ledger; open: Open }) {
  const { mine, limited } = useBranches()
  const used = (id: string | null) => ledger.results.some((x) => x.branch === id && x.amount)
  const columns = [
    ...mine
      .filter((b) => b.active || used(b.id))
      .map((b) => ({ id: b.id as string | null, name: b.name })),
    ...(limited ? [] : [{ id: null, name: 'Shared' }]),
  ]
  const accounts = (type: AccountType) =>
    ledger.accounts.filter(
      (row) => row.type === type && ledger.results.some((x) => x.account === row.code && x.amount),
    )
  const total = (rows: LedgerAccount[], id?: string | null) =>
    ledger.results
      .filter(
        (x) => (id === undefined || x.branch === id) && rows.some((r) => r.code === x.account),
      )
      .reduce((n, x) => n + x.amount, 0)
  const income = accounts('Income')
  const expense = accounts('Expense')
  const all = limited ? 'Total' : 'School'
  const cells = (rows: LedgerAccount[], sign: 1 | -1) => (
    <>
      {columns.map(({ id, name }) => (
        <td className="amount" data-label={name} key={name}>
          {exactMoney(total(rows, id) * sign || 0)}
        </td>
      ))}
      <td className="amount total" data-label={all}>
        {exactMoney(total(rows) * sign || 0)}
      </td>
    </>
  )
  if (!income.length && !expense.length)
    return <p className="finance-empty">No income or expenditure in these dates.</p>
  return (
    <div className="table-wrap finance-table finance-branches">
      <table>
        <thead>
          <tr>
            <th>Account</th>
            {columns.map(({ name }) => (
              <th className="amount" key={name}>
                {name}
              </th>
            ))}
            <th className="amount">{all}</th>
          </tr>
        </thead>
        {(
          [
            ['Income', 'Total income', income, 1],
            ['Expenditure', 'Total expenditure', expense, -1],
          ] as const
        ).map(([title, sum, rows, sign]) => (
          <tbody key={title}>
            <tr className="part">
              <th scope="rowgroup" colSpan={columns.length + 2}>
                {title}
              </th>
            </tr>
            {rows.map((row) => (
              <tr key={row.code}>
                <td>
                  <button className="text-action" onClick={() => open(row.code)}>
                    {row.name}
                  </button>
                </td>
                {cells([row], sign)}
              </tr>
            ))}
            <tr className="sum">
              <td>{sum}</td>
              {cells(rows, sign)}
            </tr>
          </tbody>
        ))}
        <tfoot>
          <tr>
            <td>Surplus or deficit</td>
            {cells([...income, ...expense], 1)}
          </tr>
        </tfoot>
      </table>
    </div>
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
