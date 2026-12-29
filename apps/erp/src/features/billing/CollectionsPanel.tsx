'use client'
import { useState } from 'react'
import { Bell } from 'lucide-react'
import {
  classTitle,
  type FeeReport,
  type PaymentOrder,
  type RefundCommand,
} from '@campus/contracts'
import { Button, DatePicker } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { PaperButton } from '@campus/workspace/features/fees/PaperButton'
import { ReminderDialog, type Reminder } from './ReminderDialog'
import { useGst } from './GstSelect'

const daysBefore = (day: string, n: number) =>
  new Date(Date.parse(day) - n * 86_400_000).toISOString().slice(0, 10)

const orderTones: Record<PaymentOrder['status'], string> = {
  Created: 's0',
  Paid: 's4',
  Failed: 's2',
  Review: 's1',
  Refunded: 's0',
}

const reminderFor = (list: FeeReport['defaulters']): Reminder => ({
  bills: list.flatMap((x) => x.billIds),
  amount: list.reduce((sum, x) => sum + x.overdue, 0),
  students: list.map((x) => x.student),
})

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
  const taxed = useGst()
  const [from, setFrom] = useState(() => daysBefore(today, 6))
  const [to, setTo] = useState(today)
  const [refund, setRefund] = useState<Refund>()
  const [reminder, setReminder] = useState<Reminder>()
  const { data, error, reload } = useQuery<FeeReport>(
    from > to ? undefined : 'erp/fee-reports?' + new URLSearchParams({ from, to }),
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
          <div className="grid inline-dates">
            <DatePicker
              label="From"
              name="from"
              defaultValue={from}
              today={today}
              onChange={setFrom}
            />
            <DatePicker label="To" name="to" defaultValue={to} today={today} onChange={setTo} />
          </div>
        </div>
        {from > to && <div role="alert">Choose a first day on or before the last day.</div>}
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
                      <th aria-label="Actions" />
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
                        <td>
                          {row.payment && (
                            <PaperButton kind="receipt" id={row.payment} name={row.voucher}>
                              Download
                            </PaperButton>
                          )}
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

      {data && (taxed || data.gst.length > 0) && (
        <section className="panel" aria-labelledby="gst-title">
          <div className="finance-heading">
            <div>
              <h2 id="gst-title">GST on bills</h2>
              <p>
                Bills issued in the dates above. Cancelled bills are left out, and concessions do
                not lower the tax.
              </p>
            </div>
          </div>
          {data.gst.length ? (
            <div className="table-wrap finance-table">
              <table>
                <thead>
                  <tr>
                    <th>Rate</th>
                    <th className="amount">Bills</th>
                    <th className="amount">Before tax</th>
                    <th className="amount">CGST</th>
                    <th className="amount">SGST</th>
                    <th className="amount">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.gst.map((row) => (
                    <tr key={row.rate}>
                      <td>
                        <strong>{row.rate}%</strong>
                      </td>
                      <td className="amount" data-label="Bills">
                        {row.bills}
                      </td>
                      <td className="amount" data-label="Before tax">
                        {exactMoney(row.amount - row.tax)}
                      </td>
                      <td className="amount" data-label="CGST">
                        {exactMoney(row.tax / 2)}
                      </td>
                      <td className="amount" data-label="SGST">
                        {exactMoney(row.tax / 2)}
                      </td>
                      <td className="amount" data-label="Total">
                        {exactMoney(row.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="finance-empty">No bill in these dates has GST in it.</p>
          )}
        </section>
      )}

      {data && (
        <section className="panel" aria-labelledby="online-title">
          <div className="finance-heading">
            <div>
              <h2 id="online-title">Online payments</h2>
              <p>
                The latest payments families started in the portal.
                {data.orders.some((o) => o.gateway === 'Sandbox') &&
                  ' Practice payments move no money.'}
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
                    // Closed by the system because it was replaced, paid at the office or left too long.
                    const closed = order.note === 'Order expired'
                    return (
                      <tr key={order.id}>
                        <td>
                          <span>
                            <strong>{order.gatewayPayment ?? order.gatewayOrder}</strong>
                            <small>
                              {order.gateway === 'Sandbox' ? 'Practice' : order.gateway} ·{' '}
                              {pretty(order.created.slice(0, 10), true)}
                              {order.receipt && ' · ' + order.receipt}
                            </small>
                          </span>
                        </td>
                        <td data-label="Bills" className="wrap">
                          {order.bills
                            .map((b) => [b.student, b.label].filter(Boolean).join(' · '))
                            .join(', ')}
                          {order.note && !closed && <small>{order.note}</small>}
                        </td>
                        <td className="amount" data-label="Amount">
                          {exactMoney(order.amount)}
                          {advance > 0 && <small>{exactMoney(advance)} advance</small>}
                        </td>
                        <td data-label="Status">
                          <span className={'badge ' + (closed ? 's0' : orderTones[order.status])}>
                            <i />
                            {closed
                              ? 'Closed, not paid'
                              : order.status === 'Created'
                                ? 'Not paid'
                                : order.status}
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
            {canPost && data.defaulters.length > 0 && (
              <Button variant="secondary" onClick={() => setReminder(reminderFor(data.defaulters))}>
                <Bell size={16} /> Remind all
              </Button>
            )}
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
                    <th aria-label="Actions" />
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
                            {row.grade ? ' · ' + classTitle(row.grade) : ''}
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
                      <td>
                        {canPost && (
                          <button
                            className="text-action"
                            aria-label={`Remind the family of ${row.student}`}
                            onClick={() => setReminder(reminderFor([row]))}
                          >
                            Remind
                          </button>
                        )}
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

      {reminder && (
        <ReminderDialog
          {...reminder}
          close={() => setReminder(undefined)}
          done={(message) => {
            setReminder(undefined)
            changed(message)
          }}
        />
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
          ? `${exactMoney(amount)} goes back to the family through ${order.gateway === 'Sandbox' ? 'the practice checkout (no real money)' : order.gateway}. The bills it paid open again. This cannot be undone.`
          : `${exactMoney(amount)} received above the bills goes back to the family. The bills stay paid. This cannot be undone.`}
      </p>
      <label className="full">
        Reason
        <input name="reason" required minLength={3} maxLength={200} />
      </label>
    </ActionDialog>
  )
}
