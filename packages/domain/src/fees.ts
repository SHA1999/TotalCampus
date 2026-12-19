import { sql, type Tx } from '@campus/database'
import { id as validId } from '@campus/contracts'
import { event, requireAccess, missing } from './base'

export async function receipt(tx: Tx, student: string) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(student)
  const [row] = (
    await tx.execute(sql`SELECT e.id,e.enquiry_id FROM campus.annual_enrolments a
      JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      JOIN campus.enrolments e ON (e.school_id,e.id)=(s.school_id,s.origin_enrolment_id)
      WHERE a.id=${id}`)
  ).rows
  if (!row) throw missing()
  const record = await tx.execute(sql`INSERT INTO campus.receipts (school_id,enrolment_id,issued_by)
    VALUES(campus.school_ctx(),${row.id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (record.rowCount) await event(tx, String(row.enquiry_id), 'Demo payment recorded')
  return { id }
}
