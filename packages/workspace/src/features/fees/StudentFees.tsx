'use client'
import type { StudentFees as Fees } from '@campus/contracts'
import { useQuery } from '../../lib/useQuery'
import { exactMoney, pretty } from '../../lib/format'
import { PaperButton } from './PaperButton'

// Every fee bill of one student with what is still to pay, for the student record.
export function StudentFees({ studentId }: { studentId: string }) {
  const { data, error } = useQuery<Fees>(`erp/students/${studentId}/fees`)
  const due = data?.bills.reduce((sum, bill) => sum + bill.outstanding, 0) ?? 0
  return (
    <section aria-label="Fees">
      <small className="record-link-count">Fees</small>
      {error ? (
        <div role="alert">{error}</div>
      ) : !data ? (
        <p className="record-section-copy">Loading fees…</p>
      ) : !data.bills.length ? (
        <p className="record-section-copy">No fee bills yet.</p>
      ) : (
        <>
          <p className="record-section-copy">
            {due ? exactMoney(due) + ' to pay' : 'Everything is paid'}
          </p>
          <div className="finance-rows">
            {data.bills.map((bill) => (
              <div key={bill.id}>
                <span>
                  {bill.label} · {exactMoney(bill.amount)}
                  <small>
                    {bill.outstanding
                      ? `${bill.status}, ${exactMoney(bill.outstanding)} due ${pretty(bill.due, true)}`
                      : 'Paid'}
                  </small>
                </span>
                <PaperButton kind="bill" id={bill.id} name={bill.voucher}>
                  Download
                </PaperButton>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  )
}
