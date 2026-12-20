'use client'
import { useState } from 'react'
import type {
  CheckoutOrder,
  FamilyBill,
  FamilyChild,
  FamilyPayments,
  FamilyRecord,
} from '@campus/contracts'
import { Button, Dialog } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { useReport } from '@campus/workspace/features/forms/shared'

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

type Checkout = { order: CheckoutOrder; error: string; busy: boolean }
type RazorpayWindow = Window & {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void }
}

// Razorpay's hosted checkout, loaded only when the school uses the live test gateway.
function loadRazorpay() {
  return new Promise<void>((resolve, reject) => {
    if ((window as RazorpayWindow).Razorpay) return resolve()
    const script = document.createElement('script')
    script.src = 'https://checkout.razorpay.com/v1/checkout.js'
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Could not open the payment page. Try again.'))
    document.body.appendChild(script)
  })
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
  const { token } = useWorkspace()
  const payments = useReport<FamilyPayments>('portal/payments')
  const open = record.bills.filter((bill) => bill.outstanding > 0)
  // Only a guardian pays. A student sign-in sees the same bills without the button.
  const canPay = !!child.relationship && child.active
  const [skipped, setSkipped] = useState<string[]>([])
  const chosen = open.filter((bill) => !skipped.includes(bill.id))
  const total = chosen.reduce((sum, bill) => sum + bill.outstanding, 0)
  const due = record.bills.reduce((sum, bill) => sum + bill.outstanding, 0)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [checkout, setCheckout] = useState<Checkout>()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)

  async function finish(order: CheckoutOrder, result: { payment: string; signature: string }) {
    await request(`portal/payments/${order.id}/confirm`, token, result)
    setCheckout(undefined)
    setRequestId(crypto.randomUUID())
    setMessage(`${exactMoney(order.amount)} paid. The payment shows on each bill below.`)
    await Promise.all([reload(), payments.reload()])
  }

  async function start() {
    if (starting) return
    setStarting(true)
    setError('')
    setMessage('')
    try {
      const order = await request<CheckoutOrder>('portal/payments', token, {
        requestId,
        bills: chosen.map((bill) => bill.id),
      })
      if (order.gateway === 'Sandbox') setCheckout({ order, error: '', busy: false })
      else {
        await loadRazorpay()
        const Razorpay = (window as RazorpayWindow).Razorpay!
        new Razorpay({
          key: order.keyId,
          order_id: order.gatewayOrder,
          amount: order.amount,
          currency: 'INR',
          name: order.school,
          description: chosen.map((bill) => bill.label).join(', '),
          handler: (r: { razorpay_payment_id: string; razorpay_signature: string }) =>
            void finish(order, {
              payment: r.razorpay_payment_id,
              signature: r.razorpay_signature,
            }).catch((err) => setError((err as Error).message)),
        }).open()
      }
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setStarting(false)
    }
  }

  async function simulate(outcome: 'success' | 'failure') {
    if (!checkout || checkout.busy) return
    const { order } = checkout
    setCheckout({ ...checkout, busy: true, error: '' })
    try {
      const result = await request<{ failed?: true; payment: string; signature: string }>(
        `portal/payments/${order.id}/sandbox`,
        token,
        { outcome },
      )
      if (result.failed) {
        setCheckout({ order, busy: false, error: 'The test payment failed. Nothing was charged.' })
        return
      }
      await finish(order, result)
    } catch (err) {
      setCheckout({ order, busy: false, error: (err as Error).message })
    }
  }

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
      {message && (
        <p className="portal-paid" role="status">
          {message}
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
                  checked={!skipped.includes(bill.id)}
                  aria-label={`Pay ${bill.label}`}
                  onChange={(event) => {
                    setSkipped(
                      event.target.checked
                        ? skipped.filter((id) => id !== bill.id)
                        : [...skipped, bill.id],
                    )
                    setRequestId(crypto.randomUUID())
                  }}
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
