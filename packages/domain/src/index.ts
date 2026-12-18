import { assignedLesson } from './lessons'
import { scoped, sql, type Actor, type DB, type Tx } from '@campus/database'
import {
  createEnquiry,
  changeEnquiry,
  id as validId,
  type Workspace,
  type Edit,
  type Draft,
} from '@campus/contracts'

import { Problem, event, writable, missing } from './base'
import { dashboard } from './crm'
import { dispatch } from './delivery'
export * from './base'
export * from './crm'
export * from './media'
export * from './delivery'
export * from './providers'

export function asStaff<T>(db: DB, actor: Actor, op: (tx: Tx) => Promise<T>) {
  return scoped(db, actor, async (tx) => {
    const result = await tx.execute(sql`SELECT revision FROM campus.memberships`)
    if (
      result.rows.length !== 1 ||
      ('revision' in actor && result.rows[0].revision !== actor.revision)
    )
      throw new Problem(403, 'Your school membership is inactive.')
    return op(tx)
  })
}
export async function workspace(tx: Tx): Promise<Workspace> {
  const [meta] = (
    await tx.execute(sql`SELECT s.id AS school,s.name,m.display_name AS operator
     FROM campus.schools s JOIN campus.memberships m ON m.school_id=s.id`)
  ).rows
  const enquiries = (
    await tx.execute(sql`SELECT id,student,guardian,phone,grade,source,follow_up::text AS "followUp",note,stage,version,created,updated
     FROM campus.enquiries ORDER BY updated DESC,id`)
  ).rows
  const crm = await dashboard(tx, String(meta.school))
  const students =
    crm.role !== 'Admin'
      ? []
      : (
          await tx.execute(sql`SELECT x.id, x.enquiry_id AS "enquiryId", e.student, x.grade, x.enrolled::text,
    'TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0') AS "admissionNo",
    c.title AS course, i.amount, r.issued IS NOT NULL AS paid, l.completed_at IS NOT NULL AS "lessonComplete"
    FROM campus.enrolments x JOIN campus.enquiries e ON (e.school_id,e.id)=(x.school_id,x.enquiry_id)
    JOIN campus.courses c ON (c.school_id,c.grade)=(x.school_id,x.grade)
    JOIN campus.invoices i ON (i.school_id,i.enrolment_id)=(x.school_id,x.id)
    LEFT JOIN campus.receipts r ON (r.school_id,r.enrolment_id)=(x.school_id,x.id)
    LEFT JOIN campus.lesson_completions l ON (l.school_id,l.enrolment_id)=(x.school_id,x.id)
    ORDER BY x.admission_no DESC`)
        ).rows
  return {
    ...meta,
    enquiries,
    students,
    crm,
  } as unknown as Workspace
}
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
export async function receipt(tx: Tx, student: string) {
  await writable(tx, true)
  const id = validId.parse(student)
  const [row] = (await tx.execute(sql`SELECT enquiry_id FROM campus.enrolments WHERE id=${id}`))
    .rows
  if (!row) throw missing()
  const record = await tx.execute(sql`INSERT INTO campus.receipts (school_id,enrolment_id,issued_by)
    VALUES(campus.school_ctx(),${id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (record.rowCount) await event(tx, String(row.enquiry_id), 'Demo payment recorded')
  return { id }
}
export async function timeline(tx: Tx, key: string) {
  const id = validId.parse(key)
  const result = await tx.execute(sql`SELECT a.summary,e.created FROM campus.activity a
 JOIN campus.events e ON (a.school_id,a.event_id)=(e.school_id,e.id)
 WHERE e.enquiry_id=${id} ORDER BY e.created DESC LIMIT 20`)
  return result.rows
}
export async function processEvents(db: DB) {
  const schools = (await db.execute(sql`SELECT id FROM campus.schools ORDER BY id`)).rows
  for (const { id } of schools) {
    await dispatch(db, String(id))
    await scoped(db, { school: String(id), user: 'worker' }, async (tx) => {
      await tx.execute(sql`DELETE FROM campus.media WHERE expires<=now()`)
      await tx.execute(sql`WITH batch AS (
     SELECT school_id,id FROM campus.events WHERE processed IS NULL ORDER BY created LIMIT 50 FOR UPDATE SKIP LOCKED
   ), claimed AS (
     UPDATE campus.events e SET processed=now() FROM batch b WHERE (e.school_id,e.id)=(b.school_id,b.id)
     RETURNING e.school_id,e.id,e.action
   ) INSERT INTO campus.activity SELECT school_id,id,action FROM claimed ON CONFLICT DO NOTHING`)
    })
  }
}

async function requireLesson(tx: Tx, key: string) {
  const assigned = await assignedLesson(tx, validId.parse(key))
  if (!assigned) throw missing()
  return assigned
}
export async function previewLesson(tx: Tx, id: string) {
  return (await requireLesson(tx, id)).lesson
}
export async function submitLesson(tx: Tx, id: string, input: unknown) {
  await writable(tx, true)
  const exercise = await requireLesson(tx, id)
  if (!exercise.matches(input)) return { correct: false }
  const result =
    await tx.execute(sql`INSERT INTO campus.lesson_completions(school_id,enrolment_id,recorded_by)
    VALUES(campus.school_ctx(),${id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (result.rowCount) await event(tx, exercise.enquiryId, 'Demo lesson completed')
  return { correct: true }
}
