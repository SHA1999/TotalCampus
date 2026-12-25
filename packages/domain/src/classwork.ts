import {
  broughtCommand,
  id as validId,
  markCommand,
  workCommand,
  type QuizResults,
  type WorkDetail,
  type WorkRow,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { attach, sameFiles } from './files'
import { schoolToday } from './ledger'
import { classLesson, classRights } from './teaching'

// Timed quizzes that ran out are handed in before anyone reads the results.
export const finishAttempts = (tx: Tx) => tx.execute(sql`SELECT campus.finish_attempts()`)

// Row security leaves out the classes this person cannot mark.
export async function workRows(tx: Tx, where: ReturnType<typeof sql>) {
  const { rows } =
    await tx.execute(sql`SELECT w.id,w.section_id AS "sectionId",s.grade,campus.section_label(s.name,s.branch_id) AS section,w.subject_id AS "subjectId",
      u.name AS subject,w.kind,w.hand_in AS "handIn",w.title,w.due::text,w.maximum,w.minutes,w.published,w.version,w.lesson_id AS "lessonId",
      n.students,n.submitted,n."toMark",round(n.marks*100/w.maximum,1)::float8 AS average
    FROM campus.learning_work w JOIN campus.sections s ON (s.school_id,s.id)=(w.school_id,w.section_id)
    JOIN campus.subjects u ON (u.school_id,u.id)=(w.school_id,w.subject_id)
    CROSS JOIN LATERAL (SELECT count(*)::int AS students,count(x.work_id)::int AS submitted,
        count(*) FILTER(WHERE x.work_id IS NOT NULL AND x.marks IS NULL AND w.hand_in='App')::int AS "toMark",avg(x.marks) AS marks
      FROM campus.placements p JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(p.school_id,p.enrolment_id)
      LEFT JOIN campus.learning_submissions x ON (x.school_id,x.work_id,x.enrolment_id)=(w.school_id,w.id,a.id)
      WHERE (p.school_id,p.section_id)=(w.school_id,w.section_id) AND a.active) n
    WHERE ${where} ORDER BY w.due DESC,w.created DESC,w.id`)
  return rows as unknown as WorkRow[]
}

export async function workDetail(tx: Tx, key: string): Promise<WorkDetail> {
  await requireAccess(tx, 'teach')
  const id = validId.parse(key).toLowerCase()
  await finishAttempts(tx)
  const [row] = await workRows(tx, sql`w.id=${id}`)
  if (!row) throw missing()
  const [extra] = (
    await tx.execute(sql`SELECT instructions,questions,shuffle,reveal,
      (SELECT jsonb_build_object('id',l.id,'title',l.title) FROM campus.learning_lessons l
        WHERE (l.school_id,l.id)=(learning_work.school_id,learning_work.lesson_id)) AS lesson,campus.teaches(section_id,subject_id) AS teach,
      campus.attached(NULL,id,NULL,NULL,NULL,NULL) AS files,
      EXISTS(SELECT FROM campus.learning_attempts t WHERE t.work_id=learning_work.id) AS started
      FROM campus.learning_work WHERE id=${id}`)
  ).rows
  const { rows: roster } =
    await tx.execute(sql`SELECT a.id AS "enrolmentId",t.name AS student,p.roll,
      CASE WHEN x.work_id IS NOT NULL THEN jsonb_build_object('body',x.body,'link',x.link,'answers',x.answers,
        'files',campus.attached(NULL,x.work_id,x.enrolment_id,NULL,NULL,NULL),'submitted',x.submitted,'by',x.handed_in_by,'late',x.late,'marks',x.marks,'feedback',x.feedback,'version',x.version) END AS submission
    FROM campus.placements p JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(p.school_id,p.enrolment_id)
    JOIN campus.students t ON (t.school_id,t.id)=(a.school_id,a.student_id)
    LEFT JOIN campus.learning_submissions x ON (x.school_id,x.work_id,x.enrolment_id)=(a.school_id,${id}::uuid,a.id)
    WHERE p.section_id=${row.sectionId} AND a.active ORDER BY p.roll`)
  const work = { ...row, ...extra, roster } as unknown as WorkDetail
  return { ...work, results: quizResults(work) }
}

// Counts what each student chose. Nobody who left the class is on the roster, so they are not counted.
export function quizResults({
  kind,
  maximum,
  questions,
  roster,
}: Pick<WorkDetail, 'kind' | 'maximum' | 'questions' | 'roster'>): QuizResults | null {
  const taken = roster.flatMap((x) => x.submission ?? [])
  if (kind !== 'Quiz' || !taken.length) return null
  const percents = taken.map((x) => (Number(x.marks) * 100) / maximum)
  const spread = [0, 0, 0, 0, 0]
  for (const x of percents) spread[Math.min(4, Math.floor(x / 20))]++
  const round = (x: number) => Math.round(x * 10) / 10
  return {
    taken: taken.length,
    students: roster.length,
    average: round(percents.reduce((sum, x) => sum + x, 0) / taken.length),
    highest: round(Math.max(...percents)),
    lowest: round(Math.min(...percents)),
    spread,
    questions: questions.map((q, at) => {
      const chosen = q.options.map((_, n) => taken.filter((x) => x.answers[at] === n).length)
      const blank = taken.length - chosen.reduce((sum, x) => sum + x, 0)
      return { correct: chosen[q.answer], blank, chosen }
    }),
  }
}

export async function saveWork(tx: Tx, input: unknown) {
  const c = workCommand.parse(input)
  const at = await classRights(tx, c.sectionId, c.subjectId)
  if (!at.teach) throw denied()
  const quiz = c.kind === 'Quiz'
  if (quiz !== c.questions.length > 0)
    throw invalid(quiz ? 'Add at least one question.' : 'Only a quiz can have questions.')
  if (!quiz && (c.minutes !== null || c.shuffle))
    throw invalid('Only a quiz can have a time limit or a changing order.')
  if (!quiz && (c.lessonId || c.reveal))
    throw invalid('Only a quiz can belong to a lesson or show its answers.')
  if (quiz && c.handIn === 'School') throw invalid('A quiz is always answered in the app.')
  const maximum = quiz ? c.questions.reduce((sum, q) => sum + q.marks, 0) : c.maximum
  const questions = JSON.stringify(c.questions)
  // The lock waits for answers being saved, so marks always match the questions.
  const [old] = (
    await tx.execute(sql`SELECT section_id,subject_id,kind,hand_in,title,instructions,due::text,maximum,minutes,shuffle,
      lesson_id,reveal,published,version,
      questions=${questions}::jsonb AS "sameQuestions" FROM campus.learning_work WHERE id=${c.id} FOR UPDATE`)
  ).rows
  if (
    old &&
    (old.section_id !== at.sectionId || old.subject_id !== at.subjectId || old.kind !== c.kind)
  )
    throw new Problem(409, 'This request ID is already in use.')
  const sameMarks =
    old?.sameQuestions &&
    old.maximum === maximum &&
    old.minutes === c.minutes &&
    old.shuffle === c.shuffle &&
    old.hand_in === c.handIn &&
    old.lesson_id === c.lessonId
  const same =
    sameMarks &&
    old.title === c.title &&
    old.instructions === c.instructions &&
    old.due === c.due &&
    old.published === c.published &&
    old.reveal === c.reveal &&
    (await sameFiles(tx, { work: c.id }, c.files))
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (old?.due !== c.due && c.due < (await schoolToday(tx)))
    throw invalid('Choose a due date from today onwards.')
  if (c.lessonId && c.lessonId !== old?.lesson_id) {
    await classLesson(tx, at, c.lessonId)
    const other = await tx.execute(sql`SELECT 1 FROM campus.learning_work
      WHERE lesson_id=${c.lessonId} AND section_id=${at.sectionId} AND id<>${c.id}`)
    if (other.rowCount) throw new Problem(409, 'This lesson already has a quiz for this class.')
  }
  if (!old) {
    const added =
      await tx.execute(sql`INSERT INTO campus.learning_work(school_id,id,section_id,subject_id,kind,title,
        instructions,due,maximum,questions,minutes,shuffle,lesson_id,reveal,hand_in,published,actor)
      VALUES(campus.school_ctx(),${c.id},${at.sectionId},${at.subjectId},${c.kind},${c.title},${c.instructions},${c.due},
        ${maximum},${questions}::jsonb,${c.minutes},${c.shuffle},${c.lessonId},${c.reveal},${c.handIn},${c.published},campus.user_ctx()) ON CONFLICT DO NOTHING`)
    if (!added.rowCount) throw conflict()
    await attach(tx, { work: c.id }, c.files)
    return { id: c.id }
  }
  if (!sameMarks || (old.published && !c.published)) {
    const answered =
      await tx.execute(sql`SELECT 1 FROM campus.learning_submissions WHERE work_id=${c.id}
        UNION ALL SELECT 1 FROM campus.learning_attempts WHERE work_id=${c.id} LIMIT 1`)
    if (answered.rowCount)
      throw new Problem(
        409,
        'Students have already answered, so the questions, marks, lesson, place to hand in and publishing cannot change.',
      )
  }
  await tx.execute(sql`UPDATE campus.learning_work SET title=${c.title},instructions=${c.instructions},due=${c.due},
    maximum=${maximum},questions=${questions}::jsonb,minutes=${c.minutes},shuffle=${c.shuffle},lesson_id=${c.lessonId},reveal=${c.reveal},hand_in=${c.handIn},published=${c.published},version=version+1 WHERE id=${c.id}`)
  await attach(tx, { work: c.id }, c.files)
  return { id: c.id }
}

export async function markWork(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'teach')
  const id = validId.parse(key).toLowerCase()
  const c = markCommand.parse(input)
  const [work] = (await tx.execute(sql`SELECT maximum FROM campus.learning_work WHERE id=${id}`))
    .rows
  if (!work) throw missing()
  if (c.marks > Number(work.maximum)) throw invalid(`Marks cannot be more than ${work.maximum}.`)
  const row = sql`work_id=${id} AND enrolment_id=${c.enrolmentId}`
  const [old] = (
    await tx.execute(
      sql`SELECT marks::float8 AS marks,feedback,version FROM campus.learning_submissions WHERE ${row}`,
    )
  ).rows
  if (!old) throw missing()
  const same = old.marks === c.marks && old.feedback === c.feedback
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { ok: true }
  const saved =
    await tx.execute(sql`UPDATE campus.learning_submissions SET marks=${c.marks},feedback=${c.feedback},
    marked_by=campus.user_ctx(),version=version+1 WHERE ${row} AND version=${c.version}`)
  if (!saved.rowCount)
    throw new Problem(409, 'This answer changed. Open it again before saving marks.')
  return { ok: true }
}

// Ticks who brought homework to school. The database allows it only to teachers of the class, and
// only for students in it.
export async function tickWork(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'teach')
  const id = validId.parse(key).toLowerCase()
  const c = broughtCommand.parse(input)
  const [work] = (
    await tx.execute(sql`SELECT hand_in,published,campus.marks_work(id) AS mark
      FROM campus.learning_work WHERE id=${id}`)
  ).rows
  if (!work) throw missing()
  if (!work.mark) throw denied()
  if (work.hand_in !== 'School' || !work.published)
    throw new Problem(409, 'Only published homework for school can be ticked.')
  const students = sql`ANY(${`{${c.enrolmentIds.join()}}`}::uuid[])`
  if (!c.brought) {
    const marked = await tx.execute(sql`SELECT 1 FROM campus.learning_submissions
      WHERE work_id=${id} AND enrolment_id=${students} AND marks IS NOT NULL LIMIT 1`)
    if (marked.rowCount)
      throw new Problem(409, 'This homework already has marks, so the tick has to stay.')
    await tx.execute(
      sql`DELETE FROM campus.learning_submissions WHERE work_id=${id} AND enrolment_id=${students}`,
    )
    return { ok: true }
  }
  const { rowCount } = await tx.execute(sql`SELECT 1 FROM campus.annual_enrolments a
    WHERE a.id=${students} AND campus.checks_homework(${id}::uuid,a.id)`)
  if (rowCount !== new Set(c.enrolmentIds).size)
    throw new Problem(409, 'This class changed. Load the page again.')
  await tx.execute(sql`INSERT INTO campus.learning_submissions(school_id,work_id,enrolment_id,late,handed_in_by)
    SELECT campus.school_ctx(),${id}::uuid,x,false,'School' FROM unnest(${`{${c.enrolmentIds.join()}}`}::uuid[]) x
    ON CONFLICT DO NOTHING`)
  return { ok: true }
}
