import { randomUUID } from 'node:crypto'
import { sql, type Tx } from '@campus/database'
import { id as validId } from '@campus/contracts'
import { event, requireAccess, missing } from './base'
import { bank, lockLedger, post, receivable, schoolToday } from './ledger'

// Settle the remaining admission charge in cash. A retry finds no balance and changes nothing.
export async function receipt(tx: Tx, student: string) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(student)
  await lockLedger(tx)
  const [row] = (
    await tx.execute(sql`SELECT e.id,e.enquiry_id,s.id AS student,b.bill_id,b.branch_id,b.outstanding::float8
      FROM campus.annual_enrolments a
      JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      JOIN campus.enrolments e ON (e.school_id,e.id)=(s.school_id,s.origin_enrolment_id)
      CROSS JOIN LATERAL (SELECT bill_id,branch_id,outstanding FROM campus.fee_balances f
        WHERE (f.school_id,f.admission_id)=(e.school_id,e.id) OFFSET 0) b
      WHERE a.id=${id}`)
  ).rows
  if (!row) throw missing()
  const amount = Number(row.outstanding)
  if (!amount) return { id }
  // The first receipt posts through a database trigger. After a reversal, post the new payment here.
  const first = await tx.execute(sql`INSERT INTO campus.receipts (school_id,enrolment_id,issued_by)
    VALUES(campus.school_ctx(),${row.id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!first.rowCount) {
    const posted = await schoolToday(tx)
    const entry = await post(tx, {
      kind: 'Fee payment',
      posted,
      memo: 'Admission fee received',
      branch: row.branch_id as string | null,
      lines: [
        { account: bank.Cash, debit: amount },
        { account: receivable, credit: amount, student: String(row.student) },
      ],
    })
    await tx.execute(sql`INSERT INTO campus.fee_payments(school_id,id,bill_id,kind,method,reference,posted,amount,entry_id)
      VALUES(campus.school_ctx(),${randomUUID()},${row.bill_id},'Payment','Cash','',${posted},${amount},${entry})`)
  }
  await event(tx, String(row.enquiry_id), 'Demo payment recorded')
  return { id }
}
