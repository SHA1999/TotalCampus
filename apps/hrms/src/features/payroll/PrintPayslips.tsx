'use client'
import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import type { Payslip } from '@campus/contracts'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { exactMoney } from '@campus/workspace/lib/format'
import './payslips.css'

export const monthLabel = (month: string) =>
  new Date(month + '-01').toLocaleDateString('en-GB', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })

export function PrintPayslips({ slips, done }: { slips: Payslip[]; done: () => void }) {
  const { name: school } = useWorkspace().data
  useEffect(() => {
    window.addEventListener('afterprint', done, { once: true })
    window.print()
    return () => window.removeEventListener('afterprint', done)
  }, [])
  return createPortal(
    <section className="receipt-sheet" aria-label="Printable payslips">
      {slips.map((s) => (
        <article className="payslip" key={s.employeeId + s.month}>
          <h1>{school}</h1>
          <h2>Payslip for {monthLabel(s.month)} · Demo record</h2>
          <dl>
            <dt>Name</dt>
            <dd>{s.name}</dd>
            <dt>Staff number</dt>
            <dd>{s.code}</dd>
            <dt>Role</dt>
            <dd>{s.designation}</dd>
            <dt>Days paid</dt>
            <dd>
              {s.payDays} of {s.monthDays}
              {!!s.unpaidDays && `, ${s.unpaidDays} unpaid`}
            </dd>
          </dl>
          <table>
            <thead>
              <tr>
                <th>Item</th>
                <th>Earnings</th>
                <th>Deductions</th>
              </tr>
            </thead>
            <tbody>
              {s.lines.map((line) => (
                <tr key={line.name}>
                  <td>{line.name}</td>
                  <td>{line.kind === 'Earning' && exactMoney(line.amount)}</td>
                  <td>{line.kind === 'Deduction' && exactMoney(line.amount)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total</td>
                <td>{exactMoney(s.gross)}</td>
                <td>{exactMoney(s.deductions)}</td>
              </tr>
            </tfoot>
          </table>
          <p>
            <strong>Net pay {exactMoney(s.net)}</strong>
          </p>
        </article>
      ))}
    </section>,
    document.body,
  )
}
