'use client'
import type { FamilyBill, FamilyChild, FamilyPayments, FamilyRecord } from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { usePayment } from '@campus/workspace/features/payments/usePayment'

const state = (bill: FamilyBill, today: string) =>
  !bill.outstanding
    ? 'Paid'
    : (bill.due < today ? 'Overdue since ' : 'Due ') + pretty(bill.due, true)
const orderStatus: Record<FamilyPayments['orders'][number]['status'], string> = {
  Created: 'Not completed',
  Paid: 'Paid',
  Failed: 'Failed',
  Review: 'Being checked by the school',
  Refunded: 'Refunded',
}

export function FeesView({
  record,
  child,
  today,
  reload,
}: {
  record: FamilyRecord
  child: FamilyChild
  today: string
  reload: () => Promise<void>
}) {
  const { payments, open, canPay, chosen, total, due, choose, start, starting, ...payment } =
    usePayment(record, child, reload)
  const { checkout, setCheckout, simulate, paid, error } = payment
  return (
    <section className="panel" aria-label="Fees">
      <div className="finance-heading">
        <div>
          <h2>{due ? exactMoney(due) + ' to pay' : 'Nothing to pay'}</h2>
          <p>
            {canPay
              ? 'Choose the bills to pay online, or pay at the school office.'
              : 'Pay at the school office. Payments show here once the school records them.'}
          </p>
        </div>
        {canPay && open.length > 0 && (
          <Button disabled={!chosen.length || starting} onClick={() => void start()}>
            {starting ? 'Opening payment…' : `Pay ${exactMoney(total)} online`}
          </Button>
        )}
      </div>
      {paid !== undefined && (
        <p className="portal-paid" role="status">
          {exactMoney(paid)} paid. The payment shows on each bill below.
        </p>
      )}
      {error && <div role="alert">{error}</div>}
      {!record.bills.length && <p className="finance-empty">No fee bills yet.</p>}
      {record.bills.map((bill) => (
        <article className="portal-bill" key={bill.id} aria-label={bill.label}>
          <div className="portal-bill-title">
            {canPay && bill.outstanding > 0 ? (
              <label className="check">
                <input
                  type="checkbox"
                  checked={chosen.includes(bill)}
                  aria-label={`Pay ${bill.label}`}
                  onChange={(event) => choose(bill.id, event.target.checked)}
                />
                <h3>{bill.label}</h3>
              </label>
            ) : (
              <h3>{bill.label}</h3>
            )}
            <small>{state(bill, today)}</small>
          </div>
          <div className="finance-rows">
            {bill.items.map((item, i) => (
              <div key={i}>
                <span>{item.name}</span>
                <span>{exactMoney(item.amount)}</span>
              </div>
            ))}
            {bill.payments.map((x, i) => (
              <div key={'paid' + i}>
                <span>
                  {x.kind === 'Payment'
                    ? x.method === 'Online'
                      ? 'Paid online'
                      : `Paid by ${x.method}`
                    : 'Concession'}
                  <small>
                    {pretty(x.posted, true)}
                    {x.reference && ' · ' + x.reference}
                  </small>
                </span>
                <span>−{exactMoney(x.amount)}</span>
              </div>
            ))}
            <div>
              <strong>Balance</strong>
              <strong>{exactMoney(bill.outstanding)}</strong>
            </div>
          </div>
        </article>
      ))}
      {payments.data && payments.data.orders.length > 0 && (
        <div className="portal-orders">
          <h3>Online payments</h3>
          {payments.data.orders.map((order) => (
            <div key={order.id}>
              <span>
                {pretty(order.created.slice(0, 10), true)}
                <small>
                  {order.bills.length} {order.bills.length === 1 ? 'bill' : 'bills'}
                  {order.gateway === 'Sandbox' && ' · sandbox test'}
                  {order.refunded > 0 && ` · ${exactMoney(order.refunded)} refunded`}
                </small>
              </span>
              <span>
                {exactMoney(order.amount)}
                <small>{orderStatus[order.status]}</small>
              </span>
            </div>
          ))}
        </div>
      )}
      {checkout && (
        <Dialog
          title="Sandbox payment"
          close={() => {
            if (!checkout.busy) setCheckout(undefined)
          }}
        >
          <div className="portal-sandbox">
            <p>
              This school uses the payment sandbox. It simulates Razorpay test mode, and no money
              moves.
            </p>
            <strong>{exactMoney(checkout.order.amount)}</strong>
            <span>{checkout.order.school}</span>
            {checkout.error && <div role="alert">{checkout.error}</div>}
            <div className="finance-actions">
              <Button disabled={checkout.busy} onClick={() => void simulate('success')}>
                {checkout.busy ? 'Paying…' : 'Pay (test)'}
              </Button>
              <Button
                variant="secondary"
                disabled={checkout.busy}
                onClick={() => void simulate('failure')}
              >
                Make it fail
              </Button>
            </div>
          </div>
        </Dialog>
      )}
    </section>
  )
}
