'use client'
import { Fragment } from 'react'
import type { FamilyBill, FamilyChild, FamilyPayments } from '@campus/contracts'
import { Button, Dialog, Working } from '@campus/ui'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { firstName } from '@campus/workspace/lib/child'
import { PaperButton } from '@campus/workspace/features/fees/PaperButton'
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

type Group = { child: FamilyChild; bills: FamilyBill[] }

// The bills of one child, or of every child with one payment for all of them.
export function FeesView({
  groups,
  today,
  reload,
}: {
  groups: Group[]
  today: string
  reload: () => Promise<void>
}) {
  const several = groups.length > 1
  const bills = groups.flatMap((x) => x.bills)
  // Only a guardian pays. A student sign-in sees the same bills without the button.
  const paying = groups.filter((x) => x.child.relationship && x.child.active)
  const mayPay = (bill: FamilyBill) => paying.some((x) => x.bills.includes(bill))
  const canPay = paying.length > 0
  const {
    payments,
    online,
    open,
    chosen,
    total,
    due,
    choose,
    start,
    starting,
    confirming,
    ...payment
  } = usePayment(bills, mayPay, reload)
  const { checkout, setCheckout, simulate, paid, error } = payment
  return (
    <section className="panel" aria-label="Fees">
      <div className="finance-heading">
        <div>
          <h2>{due ? exactMoney(due) + ' to pay' : 'Nothing to pay'}</h2>
          <p>
            {canPay && online
              ? 'Choose the bills to pay online, or pay at the school office.'
              : 'Pay at the school office. Payments show here once the school records them.'}
          </p>
        </div>
        {online && open.some(mayPay) && (
          <Button disabled={!chosen.length || starting} onClick={() => void start()}>
            {confirming ? (
              <Working>Checking the payment…</Working>
            ) : starting ? (
              <Working>Opening payment…</Working>
            ) : (
              `Pay ${exactMoney(total)} online`
            )}
          </Button>
        )}
      </div>
      {paid !== undefined && (
        <p className="portal-paid" role="status">
          {exactMoney(paid)} paid. The payment shows on each bill below.
        </p>
      )}
      {error && <div role="alert">{error}</div>}
      {!bills.length && <p className="finance-empty">No fee bills yet.</p>}
      {groups.map((group) => (
        <Fragment key={group.child.id}>
          {several && group.bills.length > 0 && (
            <h3 className="portal-bills-of">
              {group.child.name}
              {!group.child.active && <small>Left the school. Pay at the school office.</small>}
            </h3>
          )}
          {group.bills.map((bill) => (
            <Bill
              key={bill.id}
              bill={bill}
              today={today}
              name={several ? `${bill.label} for ${firstName(group.child.name)}` : bill.label}
              chosen={
                online && mayPay(bill) && bill.outstanding > 0 ? chosen.includes(bill) : undefined
              }
              choose={(on) => choose(bill.id, on)}
            />
          ))}
        </Fragment>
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
                  {order.gateway === 'Sandbox' && ' · practice'}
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
          title="Practice payment"
          close={() => {
            if (!checkout.busy) setCheckout(undefined)
          }}
        >
          <div className="portal-sandbox">
            <p>This school is practising with online payments. No money moves.</p>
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

function Bill({
  bill,
  today,
  name,
  chosen,
  choose,
}: {
  bill: FamilyBill
  today: string
  name: string
  // Undefined when there is nothing this person can pay.
  chosen?: boolean
  choose: (on: boolean) => void
}) {
  return (
    <article className="portal-bill" aria-label={name}>
      <div className="portal-bill-title">
        {chosen !== undefined ? (
          <label className="check">
            <input
              type="checkbox"
              checked={chosen}
              aria-label={'Pay ' + name}
              onChange={(event) => choose(event.target.checked)}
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
              {x.kind === 'Payment' && (
                <PaperButton
                  kind="receipt"
                  id={x.id}
                  name={`for ${name}, ${exactMoney(x.amount)}`}
                />
              )}
            </span>
            <span>−{exactMoney(x.amount)}</span>
          </div>
        ))}
        <div>
          <strong>Balance</strong>
          <strong>{exactMoney(bill.outstanding)}</strong>
        </div>
      </div>
      <div className="finance-links">
        <PaperButton kind="bill" id={bill.id} name={name} />
      </div>
    </article>
  )
}
