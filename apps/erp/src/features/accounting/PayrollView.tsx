'use client'
import { useState } from 'react'
import { paymentMethods, type PayRun, type PayRunList } from '@campus/contracts'
import { DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { ActionDialog, ReasonDialog, useReport } from '@campus/workspace/features/forms/shared'
import { exactMoney } from '@campus/workspace/lib/format'

const monthLabel = (month: string) =>
  new Date(month + '-01').toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

const tone: Record<PayRun['state'], string> = { 'Ready to post': 's2', Posted: 's0', Paid: 's4' }

// What is left to do, as the heading of the list.
function waiting(runs: PayRun[]) {
  const post = runs.filter((x) => x.state === 'Ready to post')
  if (post.length)
    return post.length === 1
      ? `${monthLabel(post[0].month)} is waiting to be posted`
      : `${post.length} months are waiting to be posted`
  const due = runs.filter((x) => x.state === 'Posted' && x.net)
  if (due.length)
    return `${exactMoney(due.reduce((sum, x) => sum + x.net, 0))} in salaries is still to be paid`
  return runs.length ? 'Every month is posted and paid' : 'Payroll from HR'
}
// Salaries against the payroll before it. The newest month comes first.
function change(runs: PayRun[], i: number) {
  const before = runs[i + 1]
  if (!before) return ''
  const more = runs[i].gross - before.gross
  const month = monthLabel(before.month).split(' ')[0]
  return more
    ? `${exactMoney(Math.abs(more))} ${more > 0 ? 'more' : 'less'} than ${month}`
    : `Same as ${month}`
}

export function PayrollView({
  canPost,
  done,
}: {
  canPost: boolean
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const { several, limited, costName } = useBranches()
  const { data, error, reload } = useReport<PayRunList>('erp/payroll')
  const [acting, setActing] = useState<{ run: PayRun; step: 'post' | 'pay' | 'reverse' }>()
  function finished(message: string) {
    setActing(undefined)
    done(message)
    void reload()
  }
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="payroll" />
    )
  const run = acting?.run
  const button = (row: PayRun, step: 'post' | 'pay' | 'reverse', label: string) => (
    <button
      className="text-action"
      aria-label={`${label} for ${monthLabel(row.month)}`}
      onClick={() => setActing({ run: row, step })}
    >
      {label}
    </button>
  )
  return (
    <>
      <div className="finance-heading">
        <div>
          <h2>{waiting(data.runs)}</h2>
          <p>
            {limited
              ? 'The salaries of your part of the school. Someone who works at every branch posts them.'
              : 'Post each month’s salaries, then record the payment. Payslips stay with HR.'}
          </p>
        </div>
      </div>
      {error && <div role="alert">{error}</div>}
      {data.runs.length ? (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th>Status</th>
                <th className="amount">Salaries</th>
                <th className="amount">Deductions</th>
                <th className="amount">To pay</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.runs.map((row, i) => (
                <tr key={row.id}>
                  <td>
                    <strong>{monthLabel(row.month)}</strong>
                    <small>{row.employees} staff</small>
                  </td>
                  <td data-label="Status">
                    <div>
                      <span className={'badge ' + tone[row.state]}>{row.state}</span>
                      <small>{[row.voucher, row.paymentVoucher].filter(Boolean).join(', ')}</small>
                    </div>
                  </td>
                  <td className="amount" data-label="Salaries">
                    <span>
                      {exactMoney(row.gross)}
                      <small>{change(data.runs, i)}</small>
                      {several &&
                        row.branches.map((x) => (
                          <small key={x.branch}>
                            {costName(x.branch)} {exactMoney(x.gross)}
                          </small>
                        ))}
                    </span>
                  </td>
                  <td className="amount" data-label="Deductions">
                    {exactMoney(row.deductions)}
                  </td>
                  <td className="amount" data-label="To pay">
                    {exactMoney(row.net)}
                  </td>
                  <td>
                    {canPost && !limited && (
                      <>
                        {row.state === 'Ready to post' && button(row, 'post', 'Post')}
                        {row.state === 'Posted' &&
                          !!row.net &&
                          button(row, 'pay', 'Record payment')}
                        {row.state !== 'Ready to post' && button(row, 'reverse', 'Reverse')}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="finance-empty">HR has not finalised any payroll yet.</p>
      )}
      {run && (acting.step === 'post' || acting.step === 'pay') && (
        <ActionDialog
          title={`${acting.step === 'post' ? 'Post payroll' : 'Record salary payment'} for ${monthLabel(run.month)}`}
          action={acting.step === 'post' ? 'Post payroll' : 'Save payment'}
          close={() => setActing(undefined)}
          submit={async (form, requestId) => {
            const posted = String(form.get('posted'))
            const method = String(form.get('method'))
            const paying = acting.step === 'pay'
            const body = paying ? { requestId, posted, method } : { requestId, posted }
            await request(`erp/payroll/${run.id}/${acting.step}`, token, body)
            finished(paying ? 'Salary payment recorded' : 'Payroll posted')
          }}
        >
          <p className="full finance-copy">
            {acting.step === 'post'
              ? `This records ${exactMoney(run.gross)} as salaries, with ${exactMoney(run.deductions)} in statutory dues and ${exactMoney(run.net)} to pay.`
              : `This records ${exactMoney(run.net)} as paid. It does not send any money.`}
          </p>
          <DatePicker
            label="Date"
            name="posted"
            required
            today={data.today}
            defaultValue={data.today}
          />
          {acting.step === 'pay' && (
            <label>
              Method
              <Select
                name="method"
                label="Method"
                options={paymentMethods}
                defaultValue="Bank transfer"
              />
            </label>
          )}
        </ActionDialog>
      )}
      {run && acting.step === 'reverse' && (
        <ReasonDialog
          title={run.state === 'Paid' ? 'Reverse salary payment' : 'Reverse payroll'}
          action={run.state === 'Paid' ? 'Reverse payment' : 'Reverse payroll'}
          copy={`This posts the opposite of ${run.paymentVoucher ?? run.voucher} on today's date. The original stays in the journal.`}
          path={`erp/payroll/${run.id}/reverse`}
          close={() => setActing(undefined)}
          done={() => finished('Entry reversed')}
        />
      )}
    </>
  )
}
