import type { FamilyBill, FamilyRecord } from '@campus/contracts'
import { exactMoney, pretty } from '@campus/workspace/lib/format'

const state = (bill: FamilyBill, today: string) =>
  !bill.outstanding
    ? 'Paid'
    : (bill.due < today ? 'Overdue since ' : 'Due ') + pretty(bill.due, true)

export function FeesView({ record, today }: { record: FamilyRecord; today: string }) {
  const due = record.bills.reduce((sum, bill) => sum + bill.outstanding, 0)
  return (
    <section className="panel" aria-label="Fees">
      <div className="finance-heading">
        <div>
          <h2>{due ? exactMoney(due) + ' to pay' : 'Nothing to pay'}</h2>
          <p>Pay at the school office. Payments show here once the school records them.</p>
        </div>
      </div>
      {!record.bills.length && <p className="finance-empty">No fee bills yet.</p>}
      {record.bills.map((bill) => (
        <article className="portal-bill" key={bill.id} aria-label={bill.label}>
          <div className="portal-bill-title">
            <h3>{bill.label}</h3>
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
                  {x.kind === 'Payment' ? `Paid by ${x.method}` : 'Concession'}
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
    </section>
  )
}
