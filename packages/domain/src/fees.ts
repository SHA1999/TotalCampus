import { sql, type Tx } from '@campus/database'
import { id as validId } from '@campus/contracts'
import { event, requireAccess, missing } from './base'

export async function receipt(tx: Tx, student: string) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(student)
  const [row] = (await tx.execute(sql`SELECT enquiry_id FROM campus.enrolments WHERE id=${id}`))
    .rows
  if (!row) throw missing()
  const record = await tx.execute(sql`INSERT INTO campus.receipts (school_id,enrolment_id,issued_by)
    VALUES(campus.school_ctx(),${id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (record.rowCount) await event(tx, String(row.enquiry_id), 'Demo payment recorded')
  return { id }
}
