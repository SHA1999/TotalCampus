'use client'
import { useState } from 'react'
import type { FeeReport, PaymentOrder, RefundCommand } from '@campus/contracts'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { ActionDialog, useReport } from '@campus/workspace/features/forms/shared'

const daysBefore = (day: string, n: number) =>
  new Date(Date.parse(day) - n * 86_400_000).toISOString().slice(0, 10)

const orderTones: Record<PaymentOrder['status'], string> = {
  Created: 's0',
  Paid: 's4',
  Failed: 's2',
  Review: 's1',
  Refunded: 's0',
}

type Refund = { order: PaymentOrder; scope: RefundCommand['scope'] }

// Daily collection, online payments with refunds, and families with overdue fees.
export function CollectionsPanel({
  today,
  changed,
}: {
  today: string
  changed: (message: string) => void
}) {
  const canPost = useWorkspace().data.permissions.payment
  const [from, setFrom] = useState(() => daysBefore(today, 6))
  const [to, setTo] = useState(today)
  const [refund, setRefund] = useState<Refund>()
  const { data, error, reload } = useReport<FeeReport>(
    'erp/fee-reports?' + new URLSearchParams({ from, to }),
  )
  const total = data?.days.reduce((sum, day) => sum + day.amount, 0) ?? 0
  const byMethod = new Map<string, number>()
  for (const day of data?.days ?? [])
    byMethod.set(day.method, (byMethod.get(day.method) ?? 0) + day.amount)

  return (
    <>
      <section className="panel" aria-labelledby="collection-title">
        <div className="finance-heading">
          <div>
            <h2 id="collection-title">Daily collection</h2>
            <p>Money received by date and method. Reversed payments are left out.</p>
          </div>
          <div className="finance-actions">
            <label className="finance-date">
              From
              <input
                type="date"
                value={from}
                max={to}
                onChange={(e) => e.target.value && setFrom(e.target.value)}
              />
            </label>
            <label className="finance-date">
              To
              <input
                type="date"
                value={to}
                min={from}
                max={today}
                onChange={(e) => e.target.value && setTo(e.target.value)}
              />
            </label>
          </div>
        </div>
        {error && (
          <div role="alert">
            {error} <button onClick={() => void reload()}>Try again</button>
          </div>
        )}
        {!data ? (
          !error && <LoadingPanel label="collections" />
        ) : (
          <>
            <div className="finance-ageing">
              <div>
                <span>Total received</span>
                <strong>{exactMoney(total)}</strong>
              </div>
              {[...byMethod].map(([method, amount]) => (
                <div key={method}>
                  <span>{method}</span>
                  <strong>{exactMoney(amount)}</strong>
                </div>
              ))}
              <div>
                <span>Refunded online</span>
                <strong>{exactMoney(data.refunds)}</strong>
              </div>
            </div>
            {data.receipts.length ? (
              <div className="table-wrap finance-table">
                <table>
                  <thead>
                    <tr>
                      <th>Receipt</th>
                      <th>Date</th>
                      <th>Method</th>
                      <th>Students</th>
                      <th className="amount">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.receipts.map((row) => (
                      <tr key={row.voucher}>
                        <td>
                          <span>
                            <strong>{row.voucher}</strong>
                            {row.reference && <small>{row.reference}</small>}
                          </span>
                        </td>
                        <td data-label="Date">{pretty(row.posted, true)}</td>
                        <td data-label="Method">{row.method}</td>
                        <td data-label="Students" className="wrap">
                          {row.students || 'Advance only'}
                        </td>
                        <td className="amount" data-label="Amount">
                          {exactMoney(row.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="finance-empty">Nothing was received in these dates.</p>
            )}
          </>
        )}
      </section>

      {data && (
        <section className="panel" aria-labelledby="online-title">
          <div className="finance-heading">
            <div>
              <h2 id="online-title">Online payments</h2>
              <p>
                The latest payments families started in the portal.
                {data.orders.some((o) => o.gateway === 'Sandbox') &&
                  ' Sandbox payments are simulated and move no money.'}
              </p>
            </div>
          </div>
          {data.orders.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Payment</th>
                    <th>Bills</th>
                    <th className="amount">Amount</th>
                    <th>Status</th>
                    <th aria-label="Actions" />
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((order) => {
                    const advance = order.advance - order.advanceRefunded
                    return (
                      <tr key={order.id}>
                        <td>
                          <span>
                            <strong>{order.gatewayPayment ?? order.gatewayOrder}</strong>
                            <small>
                              {order.gateway === 'Sandbox' ? 'Sandbox' : 'Razorpay'} ·{' '}
                              {pretty(order.created.slice(0, 10), true)}
                              {order.receipt && ' · ' + order.receipt}
                            </small>
                          </span>
                        </td>
                        <td data-label="Bills" className="wrap">
                          {order.bills.map((b) => `${b.student} · ${b.label}`).join(', ')}
                          {order.note && <small>{order.note}</small>}
                        </td>
                        <td className="amount" data-label="Amount">
                          {exactMoney(order.amount)}
                          {advance > 0 && <small>{exactMoney(advance)} advance</small>}
                        </td>
                        <td data-label="Status">
                          <span className={'badge ' + orderTones[order.status]}>
                            <i />
                            {order.status === 'Created' ? 'Not paid' : order.status}
                          </span>
                        </td>
                        <td>
                          {canPost && order.status === 'Paid' && (
                            <>
                              {advance > 0 && (
                                <button
                                  className="text-action"
                                  onClick={() => setRefund({ order, scope: 'Advance' })}
                                >
                                  Refund advance
                                </button>
                              )}
                              <button
                                className="text-action"
                                onClick={() => setRefund({ order, scope: 'Full' })}
                              >
                                Refund in full
                              </button>
                            </>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">No online payments yet.</p>
          )}
        </section>
      )}

      {data && (
        <section className="panel" aria-labelledby="defaulters-title">
          <div className="finance-heading">
            <div>
              <h2 id="defaulters-title">Overdue fees by student</h2>
              <p>Students with a bill past its due date, largest balance first.</p>
            </div>
          </div>
          {data.defaulters.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Guardian</th>
                    <th>Oldest due</th>
                    <th className="amount">Overdue</th>
                  </tr>
                </thead>
                <tbody>
                  {data.defaulters.map((row) => (
                    <tr key={row.studentId}>
                      <td>
                        <span>
                          <strong>{row.student}</strong>
                          <small>
                            {row.admissionNo}
                            {row.grade ? ' · Class ' + row.grade : ''}
                          </small>
                        </span>
                      </td>
                      <td data-label="Guardian">
                        <span>
                          {row.guardian || 'No guardian on record'}
                          {row.phone && <small>{row.phone}</small>}
                        </span>
                      </td>
                      <td data-label="Oldest due">
                        <span>
                          {pretty(row.oldestDue, true)}
                          <small>
                            {row.days} {row.days === 1 ? 'day' : 'days'} late · {row.bills}{' '}
                            {row.bills === 1 ? 'bill' : 'bills'}
                          </small>
                        </span>
                      </td>
                      <td className="amount" data-label="Overdue">
                        {exactMoney(row.overdue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">No overdue fees.</p>
          )}
        </section>
      )}

      {refund && (
        <RefundDialog
          {...refund}
          close={() => setRefund(undefined)}
          done={() => {
            setRefund(undefined)
            void reload()
            changed(refund.scope === 'Full' ? 'Payment refunded' : 'Advance refunded')
          }}
        />
      )}
    </>
  )
}

function RefundDialog({
  order,
  scope,
  close,
  done,
}: Refund & { close: () => void; done: () => void }) {
  const { token } = useWorkspace()
  const advance = order.advance - order.advanceRefunded
  // A full refund returns whatever is still held: the order less any advance already refunded.
  const amount = scope === 'Advance' ? advance : order.amount - order.advanceRefunded
  return (
    <ActionDialog
      title={scope === 'Full' ? 'Refund this payment' : 'Refund the advance'}
      action={`Refund ${exactMoney(amount)}`}
      close={close}
      destructive
      submit={async (form, requestId) => {
        const body = { requestId, scope, reason: String(form.get('reason')) }
        await request(`erp/payment-orders/${order.id}/refund`, token, body satisfies RefundCommand)
        done()
      }}
    >
      <p className="full finance-copy">
        {scope === 'Full'
          ? `${exactMoney(amount)} goes back to the family through ${order.gateway === 'Sandbox' ? 'the sandbox (no real money)' : 'Razorpay'}. The bills it paid open again. This cannot be undone.`
          : `${exactMoney(amount)} received above the bills goes back to the family. The bills stay paid. This cannot be undone.`}
      </p>
      <label className="full">
        Reason
        <input name="reason" required minLength={3} maxLength={200} />
      </label>
    </ActionDialog>
  )
}
