import {
  id as validId,
  learnerPostCommand,
  onlineRoomCommand,
  postCommand,
  type Discussion,
  type OpenQuestion,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { ownRecord } from './learner'
import { classRights } from './teaching'

// The usual online link of a class, and whether its students may post.
export async function saveOnlineRoom(tx: Tx, input: unknown) {
  const c = onlineRoomCommand.parse(input)
  const at = await classRights(tx, c.sectionId, c.subjectId)
  if (!at.teach) throw denied()
  const room = sql`section_id=${at.sectionId} AND subject_id=${at.subjectId}`
  const [old] = (
    await tx.execute(
      sql`SELECT meeting,discussion,version FROM campus.learning_rooms WHERE ${room}`,
    )
  ).rows
  const same = old && old.meeting === c.meeting && old.discussion === c.discussion
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { ok: true }
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.learning_rooms SET meeting=${c.meeting},discussion=${c.discussion},
        actor=campus.user_ctx(),version=version+1 WHERE ${room} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.learning_rooms(school_id,section_id,subject_id,meeting,discussion,actor)
        VALUES(campus.school_ctx(),${at.sectionId},${at.subjectId},${c.meeting},${c.discussion},campus.user_ctx())
        ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { ok: true }
}

export async function classPosts(tx: Tx, section: string, subject: string): Promise<Discussion> {
  const at = await classRights(tx, section, subject)
  if (!at.teach) throw denied()
  const { rows } =
    await tx.execute(sql`SELECT p.id,p.parent_id AS "parentId",p.announcement,coalesce(s.name,t.name) AS author,
      p.enrolment_id IS NULL AS staff,p.actor=campus.user_ctx() AS mine,CASE WHEN p.removed THEN '' ELSE p.body END AS body,
      p.created,p.removed
    FROM campus.learning_posts p LEFT JOIN campus.teachers() t ON t.login=p.actor
    LEFT JOIN campus.annual_enrolments e ON (e.school_id,e.id)=(p.school_id,p.enrolment_id)
    LEFT JOIN campus.students s ON (s.school_id,s.id)=(e.school_id,e.student_id)
    WHERE p.section_id=${at.sectionId} AND p.subject_id=${at.subjectId} ORDER BY p.created,p.id`)
  return { post: true, posts: rows as unknown as Discussion['posts'] }
}

export async function savePost(tx: Tx, input: unknown) {
  const c = postCommand.parse(input)
  const at = await classRights(tx, c.sectionId, c.subjectId)
  if (!at.teach) throw denied()
  if (c.announcement && c.parentId) throw invalid('A reply cannot be an announcement.')
  if (c.parentId) {
    const parent =
      await tx.execute(sql`SELECT 1 FROM campus.learning_posts WHERE id=${c.parentId} AND parent_id IS NULL
      AND section_id=${at.sectionId} AND subject_id=${at.subjectId} AND NOT removed`)
    if (!parent.rowCount) throw missing()
  }
  const added =
    await tx.execute(sql`INSERT INTO campus.learning_posts(school_id,id,section_id,subject_id,parent_id,announcement,body,actor)
    VALUES(campus.school_ctx(),${c.id},${at.sectionId},${at.subjectId},${c.parentId},${c.announcement},${c.body},campus.user_ctx())
    ON CONFLICT DO NOTHING`)
  if (!added.rowCount) {
    // A repeated request finds its own post.
    const same = await tx.execute(
      sql`SELECT 1 FROM campus.learning_posts WHERE id=${c.id} AND actor=campus.user_ctx() AND body=${c.body}`,
    )
    if (!same.rowCount) throw conflict()
  }
  return { id: c.id }
}

// The post stays in the database without being shown, so a school can still look into a complaint.
export async function removePost(tx: Tx, key: string) {
  await requireAccess(tx, 'teach')
  const removed = await tx.execute(
    sql`UPDATE campus.learning_posts SET removed=true WHERE id=${validId.parse(key)}`,
  )
  if (!removed.rowCount) throw missing()
  return { ok: true }
}

// Questions from students that no teacher has answered yet. Row security keeps this to the person's own classes.
export async function openQuestions(tx: Tx, year: number) {
  const { rows } =
    await tx.execute(sql`SELECT p.id,p.section_id AS "sectionId",c.grade,campus.section_label(c.name,c.branch_id) AS section,p.subject_id AS "subjectId",
      u.name AS subject,s.name AS student,p.body,p.created
    FROM campus.learning_posts p JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
    JOIN campus.subjects u ON (u.school_id,u.id)=(p.school_id,p.subject_id)
    JOIN campus.annual_enrolments e ON (e.school_id,e.id)=(p.school_id,p.enrolment_id)
    JOIN campus.students s ON (s.school_id,s.id)=(e.school_id,e.student_id)
    WHERE c.year=${year} AND p.parent_id IS NULL AND NOT p.removed AND NOT EXISTS(
      SELECT FROM campus.learning_posts r WHERE r.parent_id=p.id AND r.enrolment_id IS NULL AND NOT r.removed)
    ORDER BY p.created DESC LIMIT 20`)
  return rows as unknown as OpenQuestion[]
}

export async function learnerPosts(tx: Tx, key: string, subjectKey: string) {
  await requireAccess(tx, 'family')
  const [id, subject] = [validId.parse(key), validId.parse(subjectKey)]
  const [row] = (
    await tx.execute(sql`SELECT campus.learner_posts(${id}::uuid,${subject}::uuid) AS posts`)
  ).rows
  if (!row?.posts) throw missing()
  return row.posts as Discussion
}
const refusals: Record<string, () => Problem> = {
  Missing: missing,
  Changed: conflict,
  Off: () => new Problem(409, 'Your teacher has turned off the discussion in this class.'),
  Limit: () => new Problem(429, 'You have posted a lot in the last hour. Try again later.'),
}
export async function saveLearnerPost(tx: Tx, key: string, subjectKey: string, input: unknown) {
  const id = await ownRecord(tx, key)
  const subject = validId.parse(subjectKey)
  const c = learnerPostCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.add_post(${id}::uuid,${subject}::uuid,${c.id}::uuid,${c.parentId}::uuid,
      ${c.body}::text) AS result`)
  ).rows
  const refusal = refusals[String(row.result)]
  if (refusal) throw refusal()
  return { id: c.id }
}
export async function removeLearnerPost(tx: Tx, key: string, post: string) {
  const id = await ownRecord(tx, key)
  const [row] = (
    await tx.execute(sql`SELECT campus.remove_post(${id}::uuid,${validId.parse(post)}::uuid) AS ok`)
  ).rows
  if (!row.ok) throw missing()
  return { ok: true }
}
