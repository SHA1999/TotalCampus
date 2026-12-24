import { createPortal } from 'react-dom'
import { className, type BillDetail } from '@campus/contracts'
import { Letterhead } from '@campus/workspace/features/forms/Letterhead'
import { usePrint } from '@campus/workspace/features/forms/usePrint'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { exactMoney, pretty } from '@campus/workspace/lib/format'

// The bill as the family gets it. With GST in it, it is a tax invoice.
export function BillSheet({ bill, done }: { bill: BillDetail; done: () => void }) {
  usePrint(done)
  const { gstin } = useWorkspace().data.letterhead
  const tax = bill.items.reduce((sum, item) => sum + item.tax, 0)
  const fields = [
    ['Bill number', bill.voucher],
    ['Date', pretty(bill.issued, true)],
    ['Due', pretty(bill.due, true)],
    ['Student', `${bill.student} (${bill.admissionNo})`],
    ['Class', className(bill.grade)],
    ['For', bill.label],
    ...(gstin ? [['GST number', gstin]] : []),
  ]
  return createPortal(
    <section className="receipt-sheet" aria-label="Printable bill">
      <Letterhead />
      <h2>{tax ? 'Tax invoice' : 'Fee bill'}</h2>
      <dl>
        {fields.map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <table className="bill-sheet">
        <thead>
          <tr>
            <th>Charge</th>
            {tax > 0 && (
              <>
                <th>Before tax</th>
                <th>GST</th>
                <th>CGST</th>
                <th>SGST</th>
              </>
            )}
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {bill.items.map((item, i) => (
            <tr key={i}>
              <td>{item.name}</td>
              {tax > 0 && (
                <>
                  <td>{exactMoney(item.amount - item.tax)}</td>
                  <td>{item.gst}%</td>
                  <td>{exactMoney(item.tax / 2)}</td>
                  <td>{exactMoney(item.tax / 2)}</td>
                </>
              )}
              <td>{exactMoney(item.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th>Total</th>
            {tax > 0 && (
              <>
                <td>{exactMoney(bill.amount - tax)}</td>
                <td />
                <td>{exactMoney(tax / 2)}</td>
                <td>{exactMoney(tax / 2)}</td>
              </>
            )}
            <td>{exactMoney(bill.amount)}</td>
          </tr>
        </tfoot>
      </table>
      {bill.outstanding !== bill.amount && <p>Balance today: {exactMoney(bill.outstanding)}</p>}
    </section>,
    document.body,
  )
}
