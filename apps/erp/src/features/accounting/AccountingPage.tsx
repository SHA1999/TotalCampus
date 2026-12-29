'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import { Plus, Printer } from 'lucide-react'
import type { JournalEntry, Ledger, LedgerAccount } from '@campus/contracts'
import { Button, DatePicker, Select, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import {
  allBranches,
  BranchFilter,
  useBranches,
} from '@campus/workspace/features/branches/Branches'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { pretty } from '@campus/workspace/lib/format'
import {
  academicLabel,
  ActionDialog,
  ReasonDialog,
  useNotice,
  useReport,
} from '@campus/workspace/features/forms/shared'
import { JournalList } from './JournalList'
import { PayrollView } from './PayrollView'
import { BalanceSheet, IncomeStatement, TrialBalance } from './Statements'

const loading = () => <LoadingOverlay />
const JournalDialog = dynamic(() => import('./AccountingDialogs').then((m) => m.JournalDialog), {
  loading,
})
const AccountDialog = dynamic(() => import('./AccountingDialogs').then((m) => m.AccountDialog), {
  loading,
})
const views = [
  'Journal',
  'Trial balance',
  'Income and expenditure',
  'Balance sheet',
  'Accounts',
  'Payroll',
] as const

export function AccountingPage() {
  const { data: workspace, token } = useWorkspace()
  const canPost = workspace.permissions.payment
  const [year, setYear] = useState<number>()
  // Days inside the year, for the journal and the reports. Empty means the whole year.
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [view, setView] = useState<string>('Journal')
  const [account, setAccount] = useState<string>()
  // A branch, what is shared, or nothing for the whole school.
  const [branch, setBranch] = useState('')
  const { mine, limited } = useBranches()
  // Bumped after a posting so the journal list loads the new entry.
  const [revision, setRevision] = useState(0)
  const [writing, setWriting] = useState(false)
  const [editing, setEditing] = useState<LedgerAccount | 'new'>()
  const [reversing, setReversing] = useState<JournalEntry>()
  const [closing, setClosing] = useState(false)
  const { setNotice, toast } = useNotice()
  const { data, error, reload } = useReport<Ledger>(
    'erp/ledger?' +
      new URLSearchParams({
        ...(year ? { year: String(year) } : {}),
        ...(from ? { from } : {}),
        ...(to ? { to } : {}),
      }),
  )

  function done(message: string) {
    setWriting(false)
    setEditing(undefined)
    setReversing(undefined)
    setClosing(false)
    setNotice(message)
    setRevision((n) => n + 1)
    void reload()
  }
  function openAccount(code: string, of?: string) {
    if (of !== undefined) setBranch(of)
    setAccount(code)
    setView('Journal')
  }
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="accounts" />
    )
  const years = [...new Set([data.currentYear, ...data.years.map((y) => y.year)])].sort(
    (a, b) => b - a,
  )
  const closed = data.years.some((y) => y.year === data.year && y.closed)
  const canClose = canPost && !limited && !closed && data.year < data.currentYear
  const label = academicLabel(data.year)
  const dated = view !== 'Accounts' && view !== 'Payroll'
  // One set of books: a branch has its own income and expenses, but no balance sheet of its own.
  const byBranch = view === 'Journal' || view === 'Income and expenditure'
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Accounting</h1>
          <p>
            Financial year {label}, {pretty(data.from, true)} to {pretty(data.to, true)}
            {closed && ' · Closed'}
            {limited && ' · ' + mine.map((b) => b.name).join(', ')}
          </p>
        </div>
        {canPost && (
          <div className="finance-actions no-print">
            {canClose && (
              <Button variant="secondary" onClick={() => setClosing(true)}>
                Close year
              </Button>
            )}
            <Button onClick={() => setWriting(true)}>
              <Plus size={17} /> New journal entry
            </Button>
          </div>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar no-print">
          <Tabs
            values={views}
            value={view}
            select={(next) => {
              setAccount(undefined)
              setView(next)
            }}
          />
          <div className="tools">
            <Select
              label="Financial year"
              value={String(data.year)}
              options={years.map((y) => ({ value: String(y), label: academicLabel(y) }))}
              onChange={(value) => {
                setYear(Number(value))
                setFrom('')
                setTo('')
              }}
            />
            {byBranch && (
              <BranchFilter
                shared
                value={branch || allBranches}
                onChange={(value) => setBranch(value === allBranches ? '' : value)}
              />
            )}
            {dated && (
              // A new year starts with empty dates.
              <div className="finance-period" key={data.year}>
                <DatePicker
                  label="From"
                  name="from"
                  today={data.today}
                  defaultValue={from}
                  onEdit={setFrom}
                />
                <DatePicker
                  label="To"
                  name="to"
                  today={data.today}
                  defaultValue={to}
                  onEdit={setTo}
                />
              </div>
            )}
            <Button variant="secondary" onClick={() => window.print()}>
              <Printer size={16} /> Print
            </Button>
          </div>
        </div>
        {view === 'Journal' && (
          <JournalList
            key={`${data.year}-${from}-${to}-${branch}`}
            year={data.year}
            from={from}
            to={to}
            accounts={data.accounts}
            account={account}
            branch={branch}
            setAccount={setAccount}
            version={revision}
            reverse={canPost ? setReversing : undefined}
          />
        )}
        {(view === 'Trial balance' || view === 'Balance sheet') && limited && (
          <p className="finance-empty">
            This report covers the whole school. Someone who works at every branch can open it.
          </p>
        )}
        {view === 'Trial balance' && !limited && <TrialBalance ledger={data} open={openAccount} />}
        {view === 'Income and expenditure' && (
          <IncomeStatement ledger={data} branch={branch} open={openAccount} />
        )}
        {view === 'Balance sheet' && !limited && <BalanceSheet ledger={data} open={openAccount} />}
        {view === 'Payroll' && <PayrollView canPost={canPost} done={done} />}
        {view === 'Accounts' && (
          <>
            <div className="finance-heading">
              <div>
                <h2>Chart of accounts</h2>
                <p>Accounts that CampusWeave posts to can be renamed but not turned off.</p>
              </div>
              {canPost && (
                <Button variant="secondary" onClick={() => setEditing('new')}>
                  <Plus size={16} /> New account
                </Button>
              )}
            </div>
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Account</th>
                    <th>Type</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.accounts.map((row) => (
                    <tr key={row.code}>
                      <td>
                        <button className="text-action" onClick={() => openAccount(row.code)}>
                          {row.code} {row.name}
                        </button>
                      </td>
                      <td data-label="Type">{row.type}</td>
                      <td data-label="Status">{row.active ? 'Active' : 'Inactive'}</td>
                      <td>
                        {canPost && (
                          <button
                            className="text-action"
                            aria-label={'Edit ' + row.name}
                            onClick={() => setEditing(row)}
                          >
                            Edit
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      {writing && (
        <JournalDialog
          accounts={data.accounts}
          today={data.today}
          close={() => setWriting(false)}
          done={() => done('Journal entry posted')}
        />
      )}
      {editing && (
        <AccountDialog
          account={editing === 'new' ? undefined : editing}
          close={() => setEditing(undefined)}
          done={() => done('Account saved')}
        />
      )}
      {reversing && (
        <ReasonDialog
          title="Reverse journal entry"
          action="Reverse entry"
          copy={`This posts the opposite of ${reversing.voucher} on today's date. The original stays in the journal.`}
          path={`erp/journal/${reversing.id}/reverse`}
          close={() => setReversing(undefined)}
          done={() => done('Journal entry reversed')}
        />
      )}
      {closing && (
        <ActionDialog
          title={'Close ' + label}
          action="Close financial year"
          destructive
          close={() => setClosing(false)}
          submit={async (_, requestId) => {
            await request(`erp/fiscal-years/${data.year}/close`, token, { requestId })
            done('Financial year closed')
          }}
        >
          <p className="full finance-copy">
            This moves the year’s income and expenditure into the General fund and stops any further
            entries dated in {label}. A closed year cannot be reopened.
          </p>
        </ActionDialog>
      )}
      {toast}
    </div>
  )
}
