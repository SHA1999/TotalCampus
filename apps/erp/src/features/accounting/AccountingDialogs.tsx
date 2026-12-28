'use client'
import { useRef, useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  accountTypes,
  controlledAccounts,
  type AccountCommand,
  type JournalCommand,
  type LedgerAccount,
} from '@campus/contracts'
import { Button, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { costBranchOf, useCostBranches } from '@campus/workspace/features/branches/Branches'
import { exactMoney } from '@campus/workspace/lib/format'
import { ActionDialog, rupeeInput, toPaise } from '@campus/workspace/features/forms/shared'

type Row = { key: number; account: string; branch: string; debit: string; credit: string }

export function JournalDialog({
  accounts,
  today,
  close,
  done,
}: {
  accounts: LedgerAccount[]
  today: string
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  const next = useRef(2)
  const options = accounts
    .filter((row) => row.active && !controlledAccounts[row.code])
    .map((row) => ({ value: row.code, label: `${row.code} ${row.name}` }))
  const branches = useCostBranches()
  const blank = { account: '', branch: '', debit: '', credit: '' }
  const [rows, setRows] = useState<Row[]>([
    { key: 0, ...blank },
    { key: 1, ...blank },
  ])
  const change = (key: number, fields: Partial<Row>) =>
    setRows(rows.map((row) => (row.key === key ? { ...row, ...fields } : row)))
  // Most entries are for one branch, so the first choice fills the lines that have none.
  const chooseBranch = (key: number, branch: string) =>
    setRows(rows.map((row) => (row.key === key || !row.branch ? { ...row, branch } : row)))
  const total = (side: 'debit' | 'credit') =>
    rows.reduce((sum, row) => sum + (toPaise(row[side]) || 0), 0)
  const debit = total('debit')
  const credit = total('credit')
  return (
    <ActionDialog
      title="New journal entry"
      action="Post entry"
      size="wide"
      close={close}
      submit={async (form, requestId) => {
        if (rows.some((row) => !row.account)) throw Error('Choose an account for every line.')
        if (branches.length && rows.some((row) => !row.branch))
          throw Error('Choose a branch, or Shared, for every line.')
        if (rows.some((row) => !toPaise(row.debit) === !toPaise(row.credit)))
          throw Error('Enter either a debit or a credit on every line.')
        if (debit !== credit) throw Error('Total debits and credits must match.')
        const body = {
          requestId,
          posted: String(form.get('posted')),
          memo: String(form.get('memo')),
          lines: rows.map((row) => ({
            account: row.account,
            branchId: costBranchOf(row.branch),
            debit: toPaise(row.debit),
            credit: toPaise(row.credit),
          })),
        }
        await request('erp/journal', token, body satisfies JournalCommand)
        done()
      }}
    >
      <label>
        Description
        <input name="memo" required minLength={3} maxLength={200} placeholder="Electricity bill" />
      </label>
      <DatePicker label="Date" name="posted" required today={today} defaultValue={today} />
      <div className="full finance-lines">
        {rows.map((row, i) => (
          <div
            className={branches.length ? 'finance-line branched' : 'finance-line'}
            key={row.key}
            role="group"
            aria-label={`Line ${i + 1}`}
          >
            <label>
              Account
              <Select
                label="Account"
                placeholder="Select account"
                options={options}
                value={row.account}
                onChange={(account) => change(row.key, { account })}
              />
            </label>
            {branches.length > 0 && (
              <label>
                Branch
                <Select
                  label="Branch"
                  placeholder="Select branch"
                  options={branches}
                  value={row.branch}
                  onChange={(branch) => chooseBranch(row.key, branch)}
                />
              </label>
            )}
            <label>
              Debit (₹)
              <input
                {...rupeeInput}
                value={row.debit}
                onChange={(event) => change(row.key, { debit: event.target.value })}
              />
            </label>
            <label>
              Credit (₹)
              <input
                {...rupeeInput}
                value={row.credit}
                onChange={(event) => change(row.key, { credit: event.target.value })}
              />
            </label>
            <button
              type="button"
              className="icon"
              aria-label={`Remove line ${i + 1}`}
              disabled={rows.length === 2}
              onClick={() => setRows(rows.filter((x) => x.key !== row.key))}
            >
              <Trash2 size={16} />
            </button>
          </div>
        ))}
        <div>
          <Button
            type="button"
            variant="secondary"
            disabled={rows.length >= 40}
            onClick={() =>
              setRows([...rows, { key: next.current++, ...blank, branch: rows.at(-1)!.branch }])
            }
          >
            <Plus size={16} /> Add line
          </Button>
        </div>
      </div>
      <div className="full finance-total" aria-live="polite">
        <span>Debit {exactMoney(debit)}</span>
        <span>Credit {exactMoney(credit)}</span>
        <strong>
          {!debit && !credit
            ? 'Enter the amounts'
            : debit === credit
              ? 'Balanced'
              : `Difference ${exactMoney(Math.abs(debit - credit))}`}
        </strong>
      </div>
    </ActionDialog>
  )
}

export function AccountDialog({
  account,
  close,
  done,
}: {
  account?: LedgerAccount
  close: () => void
  done: () => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title={account ? 'Edit account ' + account.code : 'New account'}
      action="Save account"
      close={close}
      submit={async (form) => {
        const name = String(form.get('name'))
        const body: AccountCommand = account
          ? {
              action: 'update',
              code: account.code,
              name,
              version: account.version,
              active: account.system || form.get('status') === 'Active',
            }
          : {
              action: 'create',
              code: String(form.get('code')),
              name,
              type: accountTypes.find((type) => type === form.get('type')) ?? 'Expense',
            }
        await request('erp/accounts', token, body)
        done()
      }}
    >
      <label className="full">
        Account name
        <input name="name" required minLength={2} maxLength={80} defaultValue={account?.name} />
      </label>
      {account ? (
        !account.system && (
          <label>
            Status
            <Select
              name="status"
              label="Status"
              options={['Active', 'Inactive']}
              defaultValue={account.active ? 'Active' : 'Inactive'}
            />
          </label>
        )
      ) : (
        <>
          <label>
            Code
            <input
              name="code"
              required
              inputMode="numeric"
              pattern="\d{4}"
              data-pattern-message="Enter a four-digit code."
              placeholder="5040"
            />
            <small>Four digits.</small>
          </label>
          <label>
            Type
            <Select name="type" label="Type" options={accountTypes} defaultValue="Expense" />
          </label>
        </>
      )}
    </ActionDialog>
  )
}
