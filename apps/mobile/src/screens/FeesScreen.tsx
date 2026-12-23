import type { FamilyBill, FamilyInbox } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { count } from '@campus/workspace/lib/lectures'
import { usePayment } from '@campus/workspace/features/payments/usePayment'
import { daysBetween, firstName, shortDay, usePhone } from './phone'
import { useData } from './store'
import { Card, Done, Empty, Icon, Pill, Problem, Row, Screen, Sheet } from './ui'

const paidBy = (bill: FamilyBill) => {
  const last = bill.payments[bill.payments.length - 1]
  if (!last) return 'Nothing to pay'
  if (last.kind === 'Concession') return 'Concession on ' + pretty(last.posted)
  return `${last.method === 'Online' ? 'Paid online' : 'Paid by ' + (last.method ?? 'cash').toLowerCase()} on ${pretty(last.posted)}`
}

export function FeesScreen() {
  const { record, child, parent, today, refresh } = usePhone()
  const inbox = useData<FamilyInbox>('portal/notifications')
  // The receipt arrives as an alert, so the count on the profile button changes too.
  const pay = usePayment(record, child, async () => {
    await Promise.all([refresh(), inbox.reload()])
  })
  const { open, canPay, chosen, total, due, checkout, paid } = pay
  const settled = record.bills.filter((x) => !x.outstanding)
  const first = open.map((x) => x.due).sort()[0]
  const left = first ? daysBetween(today, first) : 0
  return (
    <Screen
      title="Fees"
      sub={
        (parent ? firstName(child.name) + ', ' : '') +
        (open.length ? count(open.length, 'bill') + ' to pay' : 'nothing to pay')
      }
    >
      {!record.bills.length && <Empty icon="fees">No fee bills yet.</Empty>}
      {open.length > 0 && (
        <Card label="To pay" className="m-due">
          <div>
            <small>{left < 0 ? `Was due ${shortDay(first)}` : `Due by ${shortDay(first)}`}</small>
            <Pill tone={left < 0 ? 'bad' : 'warn'}>
              {left < 0 ? 'Overdue' : left ? count(left, 'day') + ' left' : 'Due today'}
            </Pill>
          </div>
          <strong>{exactMoney(due)}</strong>
          <Problem>{pay.error}</Problem>
          {canPay ? (
            <button
              className="m-button"
              disabled={!chosen.length || pay.starting}
              onClick={() => void pay.start()}
            >
              {pay.starting ? 'Opening payment…' : `Pay ${exactMoney(total)}`}
            </button>
          ) : (
            <p className="m-note">
              {parent
                ? 'Pay at the school office.'
                : 'A parent pays the fees from their own phone.'}
            </p>
          )}
        </Card>
      )}
      {open.length > 0 && (
        <Card title="Bills to pay">
          <ul className="m-list">
            {open.map((bill) => (
              <li key={bill.id}>
                <label className="m-row m-bill">
                  {canPay && (
                    <input
                      type="checkbox"
                      checked={chosen.includes(bill)}
                      onChange={(event) => pay.choose(bill.id, event.target.checked)}
                    />
                  )}
                  <span className="m-row-text">
                    <strong>{bill.label}</strong>
                    <small>
                      {bill.due < today ? 'Was due ' : 'Due '}
                      {shortDay(bill.due)}
                      {bill.paid > 0 && `, ${exactMoney(bill.paid)} already paid`}
                    </small>
                  </span>
                  <b>{exactMoney(bill.outstanding)}</b>
                </label>
                <details className="m-details">
                  <summary>What is in this bill</summary>
                  {bill.items.map((item, i) => (
                    <p key={i}>
                      <span>{item.name}</span>
                      <span>{exactMoney(item.amount)}</span>
                    </p>
                  ))}
                  {bill.payments.map((x, i) => (
                    <p key={'paid' + i}>
                      <span>{x.kind === 'Payment' ? 'Paid' : 'Concession'}</span>
                      <span>−{exactMoney(x.amount)}</span>
                    </p>
                  ))}
                </details>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {settled.length > 0 && (
        <Card title="Paid">
          <ul className="m-list">
            {settled.map((bill) => (
              <Row
                key={bill.id}
                start={<Icon name="fees" />}
                title={bill.label}
                sub={paidBy(bill)}
                end={<b className="m-amount">{exactMoney(bill.amount)}</b>}
              />
            ))}
          </ul>
        </Card>
      )}
      {(checkout || paid !== undefined) && (
        <Sheet
          label={paid === undefined ? 'Payment' : 'Paid'}
          busy={checkout?.busy}
          close={() => {
            pay.setCheckout(undefined)
            pay.setPaid(undefined)
          }}
        >
          {(dismiss) =>
            checkout ? (
              <>
                <h2>Sandbox payment</h2>
                <p>
                  This school uses the payment sandbox. It copies Razorpay test mode, and no money
                  moves.
                </p>
                <strong className="m-sum">{exactMoney(checkout.order.amount)}</strong>
                <Problem>{checkout.error}</Problem>
                <button
                  className="m-button"
                  disabled={checkout.busy}
                  onClick={() => void pay.simulate('success')}
                >
                  {checkout.busy ? 'Paying…' : 'Pay (test)'}
                </button>
                <button
                  className="m-button soft"
                  disabled={checkout.busy}
                  onClick={() => void pay.simulate('failure')}
                >
                  Make it fail
                </button>
              </>
            ) : (
              <>
                <Done title={exactMoney(paid ?? 0) + ' paid'}>
                  Fees for {firstName(child.name)}. The receipt is in Alerts.
                </Done>
                <button className="m-button" onClick={dismiss}>
                  Done
                </button>
              </>
            )
          }
        </Sheet>
      )}
    </Screen>
  )
}
