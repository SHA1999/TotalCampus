'use client'
import dynamic from 'next/dynamic'
import { useEffect, useState } from 'react'
import {
  CircleAlert,
  Clock,
  HandCoins,
  Plus,
  ReceiptText,
  Search,
  Upload,
  Wallet,
  X,
} from 'lucide-react'
import { classTitle, billStatuses, type Billing, type FeePlan } from '@campus/contracts'
import { Button, DatePicker, Pagination, Select, Tabs, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import {
  academicLabel,
  ActionDialog,
  useNotice,
  useReport,
} from '@campus/workspace/features/forms/shared'
import { StatusBadge } from './StatusBadge'

const loading = () => <LoadingOverlay />
const PlanDialog = dynamic(() => import('./PlanDialogs').then((m) => m.PlanDialog), { loading })
const IssueDialog = dynamic(() => import('./PlanDialogs').then((m) => m.IssueDialog), { loading })
const BillDialog = dynamic(() => import('./BillDialog').then((m) => m.BillDialog), { loading })
const PreviousDueDialog = dynamic(
  () => import('./PreviousDueDialog').then((m) => m.PreviousDueDialog),
  { loading },
)
const ImportDialog = dynamic(
  () => import('@campus/workspace/features/forms/ImportDialog').then((m) => m.ImportDialog),
  { loading },
)
const CollectDialog = dynamic(() => import('./CollectDialog').then((m) => m.CollectDialog), {
  loading,
})
const CollectionsPanel = dynamic(
  () => import('./CollectionsPanel').then((m) => m.CollectionsPanel),
  { loading: () => <LoadingPanel label="collections" /> },
)
const TermFeesPanel = dynamic(() => import('./TermFeesPanel').then((m) => m.TermFeesPanel), {
  loading: () => <LoadingPanel label="term fees" />,
})
const views = ['Bills', 'Term fees', 'Collections'] as const

export function BillingPage() {
  const { data: workspace, token, refresh } = useWorkspace()
  const canPost = workspace.permissions.payment
  const [q, setQ] = useState('')
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('All')
  const [page, setPage] = useState(0)
  // An admission case without a fee links here with the class it needs a plan for.
  const [wanted, setWanted] = useState(() => {
    const asked = new URLSearchParams(window.location.search)
    const name = asked.get('plan')
    return name && canPost
      ? {
          name,
          grade: asked.get('class') ?? undefined,
          year: asked.get('year') ?? undefined,
          branch: asked.get('branch') ?? undefined,
        }
      : undefined
  })
  const [creating, setCreating] = useState(!!wanted)
  const closePlan = () => {
    setCreating(false)
    if (!wanted) return
    setWanted(undefined)
    window.history.replaceState(null, '', window.location.pathname)
  }
  const [issuing, setIssuing] = useState<FeePlan>()
  const [billId, setBillId] = useState<string>()
  const { working, run } = useWork()
  const [planError, setPlanError] = useState('')
  const { several, name: branchName } = useBranches()
  const [view, setView] = useState<string>('Bills')
  const [collecting, setCollecting] = useState(false)
  const [charging, setCharging] = useState(false)
  const [previous, setPrevious] = useState<'one' | 'file'>()
  const { setNotice, toast } = useNotice()
  const query = new URLSearchParams({ q: search, status, page: String(page) })
  const { data, error, reload } = useReport<Billing>('erp/billing?' + query)

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(q.trim())
      setPage(0)
    }, 250)
    return () => clearTimeout(timer)
  }, [q])

  async function changed(message: string) {
    setNotice(message)
    await Promise.all([reload(), refresh()])
  }
  async function archive(plan: FeePlan) {
    await run(plan.id, async () => {
      setPlanError('')
      try {
        const body = { active: !plan.active, version: plan.version }
        await request('erp/fee-plans/' + plan.id, token, body)
        await changed(plan.active ? 'Fee plan archived' : 'Fee plan restored')
      } catch (err) {
        setPlanError((err as Error).message)
      }
    })
  }

  const summary = data?.summary
  const metrics = [
    { Icon: ReceiptText, label: 'Billed', value: summary?.billed },
    { Icon: HandCoins, label: 'Outstanding', value: summary?.outstanding },
    { Icon: CircleAlert, label: 'Overdue', value: summary?.overdue },
    { Icon: Wallet, label: 'Collected', value: summary?.paid },
  ]
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Fee billing</h1>
          <p>Bill a class from a fee plan, record what families pay and follow online payments.</p>
        </div>
        {canPost && (
          <div className="finance-actions">
            <Button variant="secondary" disabled={!data} onClick={() => setCharging(true)}>
              <Clock size={17} /> Apply late fees
            </Button>
            <Button variant="secondary" disabled={!data} onClick={() => setCollecting(true)}>
              <HandCoins size={17} /> Collect payment
            </Button>
            <Button disabled={!data} onClick={() => setCreating(true)}>
              <Plus size={17} /> New fee plan
            </Button>
          </div>
        )}
      </header>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data ? (
        !error && <LoadingPanel label="fee bills" />
      ) : (
        <>
          <div className="metrics">
            {metrics.map(({ Icon, label, value }, i) => (
              <div className={'metric m' + i} key={label}>
                <div>
                  <span className="metric-icon">
                    <Icon size={16} />
                  </span>
                  {label}
                </div>
                <div>
                  <b>{exactMoney(value ?? 0)}</b>
                </div>
              </div>
            ))}
          </div>

          <Tabs values={views} value={view} select={setView} />
          {view === 'Term fees' && (
            <TermFeesPanel
              plans={data.plans}
              openBill={setBillId}
              changed={(message) => void changed(message)}
            />
          )}
          {view === 'Collections' && (
            <CollectionsPanel today={data.today} changed={(message) => void changed(message)} />
          )}
          {view === 'Bills' && (
            <>
              <section className="panel" aria-labelledby="fee-plans-title">
                <div className="finance-heading">
                  <div>
                    <h2 id="fee-plans-title">Fee plans</h2>
                    <p>Each plan lists the charges for one class in an academic year.</p>
                  </div>
                </div>
                {planError && <div role="alert">{planError}</div>}
                {data.plans.length ? (
                  <div className="table-wrap finance-table">
                    <table>
                      <thead>
                        <tr>
                          <th>Plan</th>
                          <th>Class</th>
                          <th>Charges</th>
                          <th className="amount">Per student</th>
                          <th>Students</th>
                          <th aria-label="Actions" />
                        </tr>
                      </thead>
                      <tbody>
                        {data.plans.map((plan) => (
                          <tr key={plan.id}>
                            <td>
                              <strong>{plan.name}</strong>
                              {!plan.active && <small>Archived</small>}
                            </td>
                            <td data-label="Class">
                              {classTitle(plan.grade)} · {academicLabel(plan.year)}
                              {several && (
                                <small>
                                  {plan.branchId ? branchName(plan.branchId) : 'All branches'}
                                </small>
                              )}
                            </td>
                            <td data-label="Charges" className="wrap">
                              {plan.items.map((item) => item.name).join(', ')}
                              {plan.items.some((item) => item.goods.length > 0) && (
                                <small>
                                  Includes{' '}
                                  {plan.items
                                    .flatMap((item) => item.goods)
                                    .map((x) => `${x.quantity} × ${x.name}`)
                                    .join(', ')}
                                </small>
                              )}
                              {(plan.instalments.length > 0 || plan.lateFee) && (
                                <small>
                                  {plan.instalments.length > 0 &&
                                    `${plan.instalments.length} instalments`}
                                  {plan.instalments.length > 0 && plan.lateFee && ' · '}
                                  {plan.lateFee &&
                                    `${exactMoney(plan.lateFee)} late fee after ${plan.lateAfter} days`}
                                </small>
                              )}
                            </td>
                            <td className="amount" data-label="Per student">
                              {exactMoney(plan.total)}
                            </td>
                            <td data-label="Students">{plan.students}</td>
                            <td>
                              {canPost && (
                                <>
                                  {plan.active && (
                                    <button
                                      className="text-action"
                                      aria-label={`Issue bills for ${plan.name}`}
                                      onClick={() => setIssuing(plan)}
                                    >
                                      Issue bills
                                    </button>
                                  )}
                                  <button
                                    className="text-action"
                                    aria-label={`${plan.active ? 'Archive' : 'Restore'} ${plan.name}`}
                                    disabled={!!working}
                                    onClick={() => void archive(plan)}
                                  >
                                    {working === plan.id ? (
                                      <Working>Saving…</Working>
                                    ) : plan.active ? (
                                      'Archive'
                                    ) : (
                                      'Restore'
                                    )}
                                  </button>
                                </>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="finance-empty">
                    No fee plans yet.{canPost && ' Create one to bill a whole class.'}
                  </p>
                )}
              </section>

              <section className="panel" aria-labelledby="ageing-title">
                <div className="finance-heading">
                  <h2 id="ageing-title">Unpaid fees by age</h2>
                </div>
                <div className="finance-ageing">
                  {data.ageing.map(({ label, amount }) => (
                    <div key={label}>
                      <span>{label}</span>
                      <strong>{exactMoney(amount)}</strong>
                    </div>
                  ))}
                </div>
              </section>

              <section className="panel" aria-labelledby="bills-title">
                <div className="finance-heading">
                  <h2 id="bills-title">Bills</h2>
                  {canPost && (
                    <div className="finance-actions">
                      <Button variant="secondary" onClick={() => setPrevious('one')}>
                        <Plus size={16} /> Add previous dues
                      </Button>
                      <Button variant="secondary" onClick={() => setPrevious('file')}>
                        <Upload size={16} /> Import previous dues
                      </Button>
                    </div>
                  )}
                </div>
                <div className="toolbar">
                  <label className="search">
                    <Search size={17} />
                    <input
                      aria-label="Search"
                      placeholder="Search student, bill or term…"
                      maxLength={80}
                      value={q}
                      onChange={(event) => setQ(event.target.value)}
                    />
                    {q && (
                      <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
                        <X size={16} />
                      </button>
                    )}
                  </label>
                  <div className="tools">
                    <Select
                      label="Filter status"
                      value={status}
                      options={[
                        { value: 'All', label: 'All bills' },
                        { value: 'Open', label: 'With a balance' },
                        ...billStatuses,
                      ]}
                      onChange={(value) => {
                        setStatus(value)
                        setPage(0)
                      }}
                    />
                  </div>
                </div>
                {data.bills.length ? (
                  <>
                    <div className="table-wrap finance-table">
                      <table>
                        <thead>
                          <tr>
                            <th>Student</th>
                            <th>Bill</th>
                            <th>Due</th>
                            <th className="amount">Amount</th>
                            <th className="amount">Balance</th>
                            <th>Status</th>
                            <th aria-label="Actions" />
                          </tr>
                        </thead>
                        <tbody>
                          {data.bills.map((bill) => (
                            <tr key={bill.id}>
                              <td>
                                <span>
                                  <strong>{bill.student}</strong>
                                  <small>
                                    {bill.admissionNo} · {classTitle(bill.grade)}
                                  </small>
                                </span>
                              </td>
                              <td data-label="Bill">
                                <span>
                                  {bill.label}
                                  <small>{bill.voucher}</small>
                                </span>
                              </td>
                              <td data-label="Due">{pretty(bill.due, true)}</td>
                              <td className="amount" data-label="Amount">
                                {exactMoney(bill.amount)}
                              </td>
                              <td className="amount" data-label="Balance">
                                {exactMoney(bill.outstanding)}
                              </td>
                              <td data-label="Status">
                                <StatusBadge status={bill.status} />
                              </td>
                              <td>
                                <button
                                  className="text-action"
                                  aria-label={`Open bill ${bill.voucher}`}
                                  onClick={() => setBillId(bill.id)}
                                >
                                  Open bill
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <Pagination
                      start={page * data.pageSize}
                      count={data.pageSize}
                      total={data.total}
                      page={page}
                      last={Math.max(0, Math.ceil(data.total / data.pageSize) - 1)}
                      setPage={setPage}
                    />
                  </>
                ) : (
                  <p className="finance-empty">No bills match this search.</p>
                )}
              </section>
            </>
          )}
          {creating && (
            <PlanDialog
              accounts={data.accounts}
              products={data.products}
              today={data.today}
              start={wanted}
              close={closePlan}
              done={() => {
                closePlan()
                void changed('Fee plan created')
              }}
            />
          )}
          {issuing && (
            <IssueDialog
              plan={issuing}
              today={data.today}
              close={() => setIssuing(undefined)}
              done={(students) => {
                setIssuing(undefined)
                void changed(`${students} ${students === 1 ? 'bill' : 'bills'} issued`)
              }}
            />
          )}
          {collecting && (
            <CollectDialog
              today={data.today}
              close={() => setCollecting(false)}
              done={(bills) => {
                setCollecting(false)
                void changed(`Payment recorded against ${bills} ${bills === 1 ? 'bill' : 'bills'}`)
              }}
            />
          )}
          {previous === 'one' && (
            <PreviousDueDialog
              today={data.today}
              close={() => setPrevious(undefined)}
              done={() => {
                setPrevious(undefined)
                void changed('Previous dues added')
              }}
            />
          )}
          {previous === 'file' && (
            <ImportDialog
              kind="dues"
              today={data.today}
              close={() => setPrevious(undefined)}
              done={(saved) => {
                setPrevious(undefined)
                void changed(`Previous dues added for ${saved} ${saved === 1 ? 'row' : 'rows'}`)
              }}
            />
          )}
          {charging && (
            <LateFeeDialog
              today={data.today}
              close={() => setCharging(false)}
              done={(bills) => {
                setCharging(false)
                void changed(
                  bills
                    ? `${bills} late ${bills === 1 ? 'fee' : 'fees'} billed`
                    : 'No bills are due a late fee',
                )
              }}
            />
          )}
          {billId && (
            <BillDialog
              id={billId}
              close={() => setBillId(undefined)}
              changed={(message) => void changed(message)}
            />
          )}
        </>
      )}
      {toast}
    </div>
  )
}

function LateFeeDialog({
  today,
  close,
  done,
}: {
  today: string
  close: () => void
  done: (bills: number) => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="Apply late fees"
      action="Bill late fees"
      close={close}
      submit={async (form, requestId) => {
        const result = await request<{ bills: number }>('erp/late-fees', token, {
          requestId,
          posted: String(form.get('posted')),
        })
        done(result.bills)
      }}
    >
      <p className="full finance-copy">
        Each fee plan with a late fee bills it once for every bill still unpaid after its grace
        period. Bills that already have a late fee are skipped, so running this again is safe.
      </p>
      <DatePicker label="Bill date" name="posted" required today={today} defaultValue={today} />
    </ActionDialog>
  )
}
