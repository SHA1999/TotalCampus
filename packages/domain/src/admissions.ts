import { sql, type Tx } from '@campus/database'
import {
  createEnquiry,
  changeEnquiry,
  id as validId,
  type Edit,
  type Draft,
} from '@campus/contracts'
import { Problem, event, writable, missing } from './base'

export async function create(tx: Tx, input: Draft) {
  await writable(tx, false)
  const e = createEnquiry.parse(input)
  const result = await tx.execute(sql`INSERT INTO campus.enquiries
 (school_id,id,student,guardian,grade,source,phone,follow_up,note)
 VALUES(campus.school_ctx(),${e.id},${e.student},${e.guardian},${e.grade},${e.source},${e.phone},${e.followUp},${e.note})
 ON CONFLICT(school_id,id) DO NOTHING RETURNING id`)
  if (result.rowCount) await event(tx, e.id, 'Enquiry created')
  else {
    const existing = await tx.execute(sql`SELECT 1 FROM campus.enquiries WHERE id=${e.id}
    AND student=${e.student} AND guardian=${e.guardian} AND grade=${e.grade}
    AND source=${e.source} AND phone=${e.phone} AND follow_up IS NOT DISTINCT FROM ${e.followUp}::date AND note=${e.note}`)
    if (!existing.rowCount) throw new Problem(409, 'This request ID is already in use.')
  }
  return { id: e.id }
}
export async function edit(tx: Tx, key: string, input: Edit) {
  await writable(tx, false)
  const id = validId.parse(key),
    e = changeEnquiry.parse(input)
  const [old] = (
    await tx.execute(sql`SELECT stage,version FROM campus.enquiries WHERE id=${id} FOR UPDATE`)
  ).rows
  if (!old) throw missing()
  if (old.version !== e.version)
    throw new Problem(409, 'Record updated elsewhere. Refresh before editing.')
  if (old.stage === 'Admitted') throw new Problem(409, 'An admitted enquiry is locked.')
  const admitting = e.stage === 'Admitted'
  await tx.execute(sql`UPDATE campus.enquiries SET student=${e.student},guardian=${e.guardian},phone=${e.phone},grade=${e.grade},
 source=${e.source},follow_up=${admitting ? null : e.followUp},note=${e.note},stage=${e.stage},version=version+1,updated=now()
 WHERE id=${id}`)
  if (admitting) {
    // Demo policy: admission grants the class course and raises one INR 2,500 invoice.
    const [student] = (
      await tx.execute(sql`INSERT INTO campus.enrolments(school_id,enquiry_id,grade)
      VALUES(campus.school_ctx(),${id},${e.grade}) RETURNING id`)
    ).rows
    await tx.execute(
      sql`INSERT INTO campus.invoices VALUES(campus.school_ctx(),${student.id},250000)`,
    )
  }
  await event(tx, id, old.stage === e.stage ? 'Enquiry updated' : 'Stage changed to ' + e.stage)
  return { id }
}
export async function timeline(tx: Tx, key: string) {
  const id = validId.parse(key)
  const result = await tx.execute(sql`SELECT a.summary,e.created FROM campus.activity a
 JOIN campus.events e ON (a.school_id,a.event_id)=(e.school_id,e.id)
 WHERE e.enquiry_id=${id} ORDER BY e.created DESC LIMIT 20`)
  return result.rows
}
