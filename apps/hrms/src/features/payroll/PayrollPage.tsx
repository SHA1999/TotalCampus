'use client'
import dynamic from 'next/dynamic'
import { useState } from 'react'
import type { Payroll, PayRunCommand, Payslip } from '@campus/contracts'
import { Button, Select, Tabs, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { exactMoney } from '@campus/workspace/lib/format'
import { monthsBefore } from './months'
import { monthLabel, PrintPayslips } from './PrintPayslips'

const SalaryDialog = dynamic(() => import('./SalaryDialog').then((m) => m.SalaryDialog), {
  loading: () => <LoadingOverlay />,
})

export function PayrollPage() {
  const { token } = useWorkspace()
  const [month, setMonth] = useState<string>()
  const { data, error, reload } = useReport<Payroll>(
    'hrms/payroll' + (month ? '?month=' + month : ''),
  )
  const [view, setView] = useState('Payslips')
  const [editing, setEditing] = useState<string>()
  const [printing, setPrinting] = useState<Payslip[]>()
  // Reused on a retry, so a lost response cannot finalise twice.
  const [runId, setRunId] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  const { ask, confirmation } = useConfirmation()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="payroll" />
    )
  const { run, slips } = data
  const payable = slips.filter((s) => s.gross)
  const sum = (key: 'gross' | 'deductions' | 'net') => slips.reduce((t, s) => t + s[key], 0)
  const label = monthLabel(data.month)
  const person = data.salaries.find((s) => s.employeeId === editing)

  async function change(finalise: boolean) {
    if (!data) return
    const unfinished = data.month === data.currentMonth
    const sure = await ask({
      title: finalise ? `Finalise payroll for ${label}?` : `Cancel payroll for ${label}?`,
      description: finalise
        ? `This fixes ${payable.length} payslips and passes the totals to accounts.${unfinished ? ' The month is not over, so the remaining days count as worked.' : ''}`
        : 'The payslips are withdrawn and you can finalise the month again.',
      action: finalise ? 'Finalise payroll' : 'Cancel payroll',
      destructive: !finalise,
    })
    if (!sure) return
    setBusy(true)
    setProblem('')
    try {
      if (finalise) {
        const body = {
          id: runId,
          month: data.month,
          employees: payable.length,
          net: sum('net'),
        } satisfies PayRunCommand
        await request('hrms/payroll', token, body)
        setRunId(crypto.randomUUID())
      } else await request(`hrms/payroll/${run?.id}/cancel`, token, {})
      setNotice(finalise ? 'Payroll finalised' : 'Payroll cancelled')
    } catch (err) {
      setProblem((err as Error).message)
    }
    await reload()
    setBusy(false)
  }
  return (
    <div className="finance-page">
      <header className="heading">
        <div>
          <h1>Payroll</h1>
          <p>
            {label} · {run ? run.state : 'Draft'}
          </p>
        </div>
        <div className="finance-actions">
          {run?.state === 'Ready to post' && data.wholeSchool && (
            <Button variant="secondary" disabled={busy} onClick={() => void change(false)}>
              Cancel payroll
            </Button>
          )}
          {run && (
            <Button variant="secondary" onClick={() => setPrinting(slips)}>
              Print payslips
            </Button>
          )}
          {!run && data.wholeSchool && (
            <Button disabled={busy || !payable.length} onClick={() => void change(true)}>
              Finalise payroll
            </Button>
          )}
        </div>
      </header>
      {(problem || error) && <div role="alert">{problem || error}</div>}
      {!data.wholeSchool && (
        <p className="finance-copy">
          You see the staff of your own branches. An HR manager of the whole school finalises
          payroll.
        </p>
      )}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={['Payslips', 'Salaries']} value={view} select={setView} />
          <div className="tools payroll-month">
            <Select
              label="Month"
              value={data.month}
              options={monthsBefore(data.currentMonth, 13).map((m) => ({
                value: m,
                label: monthLabel(m),
              }))}
              onChange={setMonth}
            />
          </div>
        </div>
        {view === 'Payslips' && (
          <>
            {!run && (!!data.missing.length || !!data.unmarked) && (
              <div className="finance-heading">
                <p>
                  {!!data.missing.length &&
                    `No salary yet, so not included: ${data.missing.map((p) => p.name).join(', ')}. `}
                  {!!data.unmarked &&
                    `${data.unmarked} unmarked attendance ${data.unmarked === 1 ? 'day counts' : 'days count'} as worked.`}
                </p>
              </div>
            )}
            {slips.length ? (
              <div className="table-wrap finance-table">
                <table>
                  <thead>
                    <tr>
                      <th>Name</th>
                      <th>Days paid</th>
                      <th className="amount">Earnings</th>
                      <th className="amount">Deductions</th>
                      <th className="amount">Net pay</th>
                      <th aria-label="Actions" />
                    </tr>
                  </thead>
                  <tbody>
                    {slips.map((s) => (
                      <tr key={s.employeeId}>
                        <td>
                          <strong>{s.name}</strong>
                          <small>{s.code}</small>
                        </td>
                        <td data-label="Days paid">
                          {s.payDays} of {s.monthDays}
                          {!!s.unpaidDays && <small>{s.unpaidDays} unpaid</small>}
                        </td>
                        <td className="amount" data-label="Earnings">
                          {exactMoney(s.gross)}
                        </td>
                        <td className="amount" data-label="Deductions">
                          {exactMoney(s.deductions)}
                        </td>
                        <td className="amount" data-label="Net pay">
                          {exactMoney(s.net)}
                        </td>
                        <td>
                          {run && (
                            <button
                              className="text-action"
                              aria-label={'Print payslip for ' + s.name}
                              onClick={() => setPrinting([s])}
                            >
                              Print
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      <td />
                      <td className="amount" data-label="Earnings">
                        {exactMoney(sum('gross'))}
                      </td>
                      <td className="amount" data-label="Deductions">
                        {exactMoney(sum('deductions'))}
                      </td>
                      <td className="amount" data-label="Net pay">
                        {exactMoney(sum('net'))}
                      </td>
                      <td />
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : (
              <p className="finance-empty">
                Nobody has a salary for {label}. Add one under Salaries.
              </p>
            )}
          </>
        )}
        {view === 'Salaries' &&
          (data.salaries.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Name</th>
                    <th>Latest salary</th>
                    <th>From</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.salaries.map((s) => {
                    const latest = s.history[0]
                    return (
                      <tr key={s.employeeId}>
                        <td>
                          <strong>{s.name}</strong>
                          <small>{s.code}</small>
                        </td>
                        <td data-label="Latest salary">
                          {latest
                            ? exactMoney(
                                latest.lines.reduce(
                                  (t, l) => t + (l.kind === 'Earning' ? l.amount : 0),
                                  0,
                                ),
                              ) + ' a month'
                            : 'Not set'}
                        </td>
                        <td data-label="From">{latest ? monthLabel(latest.starts) : '–'}</td>
                        <td>
                          <button
                            className="text-action"
                            aria-label={'Set salary for ' + s.name}
                            onClick={() => setEditing(s.employeeId)}
                          >
                            Set salary
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">Add staff records first.</p>
          ))}
      </section>
      {person && (
        <SalaryDialog
          person={person}
          months={monthsBefore(data.currentMonth, 13)}
          month={data.month}
          close={() => setEditing(undefined)}
          done={() => {
            setEditing(undefined)
            setNotice('Salary saved')
            void reload()
          }}
        />
      )}
      {printing && <PrintPayslips slips={printing} done={() => setPrinting(undefined)} />}
      {confirmation}
      {toast}
    </div>
  )
}
