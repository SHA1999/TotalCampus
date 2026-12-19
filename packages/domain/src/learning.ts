import { assignedLesson } from './lessons'
import { sql, type Tx } from '@campus/database'
import { id as validId } from '@campus/contracts'
import { event, requireAccess, missing } from './base'
import { lockAcademics } from './academics'

async function requireLesson(tx: Tx, key: string) {
  const assigned = await assignedLesson(tx, validId.parse(key))
  if (!assigned) throw missing()
  return assigned
}
export async function previewLesson(tx: Tx, id: string) {
  await requireAccess(tx, 'lessons')
  return (await requireLesson(tx, id)).lesson
}
export async function submitLesson(tx: Tx, id: string, input: unknown) {
  await requireAccess(tx, 'grade')
  await lockAcademics(tx)
  const exercise = await requireLesson(tx, id)
  if (!exercise.matches(input)) return { correct: false }
  const result =
    await tx.execute(sql`INSERT INTO campus.lesson_completions(school_id,enrolment_id,recorded_by)
    VALUES(campus.school_ctx(),${id},campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (result.rowCount) await event(tx, exercise.enquiryId, 'Demo lesson completed')
  return { correct: true }
}
