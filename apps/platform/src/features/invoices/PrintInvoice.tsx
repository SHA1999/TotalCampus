import { createPortal } from 'react-dom'
import type { PlatformInvoice, PlatformSettings } from '@campus/contracts'
import { usePrint } from '@campus/workspace/features/forms/usePrint'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { count, plural } from '../shared/Shared'
import { periodOf } from './period'

export function PrintInvoice({
  invoice: x,
  settings: s,
  done,
}: {
  invoice: PlatformInvoice
  settings: PlatformSettings
  done: () => void
}) {
  usePrint(done)
  const full = x.base + x.perStudent * x.students
  return createPortal(
    <section className="receipt-sheet owner-sheet" aria-label="Printable invoice">
      <header>
        <h1>{s.company}</h1>
        <p>{s.address}</p>
        {s.gstin && <p>GSTIN {s.gstin}</p>}
      </header>
      <h2>{x.tax ? 'Tax invoice' : 'Invoice'}</h2>
      <dl>
        <dt>Invoice number</dt>
        <dd>{x.number}</dd>
        <dt>Date</dt>
        <dd>{pretty(x.issued, true)}</dd>
        <dt>Due</dt>
        <dd>{pretty(x.due, true)}</dd>
        <dt>To</dt>
        <dd>{x.schoolName}</dd>
        <dt>For</dt>
        <dd>
          CampusWeave, {x.plan} plan, {periodOf(x)}
        </dd>
      </dl>
      <table className="bill-sheet">
        <thead>
          <tr>
            <th>Item</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {x.base > 0 && (
            <tr>
              <td>
                {exactMoney(x.base)} a month for {plural(x.months, 'month')}
              </td>
              <td>{exactMoney(x.base * x.months)}</td>
            </tr>
          )}
          {x.perStudent > 0 && (
            <tr>
              <td>
                {count(x.students)} students at {exactMoney(x.perStudent)} a month for{' '}
                {plural(x.months, 'month')}
              </td>
              <td>{exactMoney(x.perStudent * x.students * x.months)}</td>
            </tr>
          )}
          {x.discount > 0 && (
            <tr>
              <td>Discount of {x.discount}%</td>
              <td>−{exactMoney(full * x.months - x.amount)}</td>
            </tr>
          )}
          {x.tax > 0 && (
            <tr>
              <td>GST at {x.gst}%</td>
              <td>{exactMoney(x.tax)}</td>
            </tr>
          )}
        </tbody>
        <tfoot>
          <tr>
            <td>Total</td>
            <td>{exactMoney(x.total)}</td>
          </tr>
        </tfoot>
      </table>
      {x.status === 'Paid' && (
        <p>
          Paid on {pretty(x.paid!, true)} by {x.method!.toLowerCase()}
          {x.reference && `, reference ${x.reference}`}.
        </p>
      )}
      {x.status === 'Cancelled' && <p>This invoice is cancelled.</p>}
    </section>,
    document.body,
  )
}
