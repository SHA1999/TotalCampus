import {
  answersCommand,
  id as validId,
  progressCommand,
  submitCommand,
  weekQuery,
  type LearnerCourse,
  type Learners,
  type LearnerSubject,
  type LearnerWork,
  type LearnerWorkDetail,
  type Learning,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, missing, Problem, requireAccess } from './base'
import { finishAttempts } from './classwork'
import {
  lectureWeek,
  mondayOf,
  nextLecture,
  type OnlineRoom,
  type SchoolWeek,
  type Slot,
  type WrittenLecture,
} from './lectures'
import { familyChildren } from './portal'
import { schoolClock } from './teaching'

// The database functions here return only students linked to this sign-in.
export async function learners(tx: Tx): Promise<Learners> {
  await requireAccess(tx, 'family')
  const { today } = await schoolClock(tx)
  return { today, children: await familyChildren(tx) }
}

type LearnerRecord = SchoolWeek & {
  // The student's own sign-in, rather than a parent's.
  own: boolean
  rooms: OnlineRoom[]
  announcements: Learning['announcements']
  slots: Slot[]
  lectures: WrittenLecture[]
  subjects: Pick<LearnerSubject, 'subjectId' | 'subject' | 'lessons' | 'finished'>[]
  work: LearnerWork[]
}
export async function learning(tx: Tx, key: string, query: unknown): Promise<Learning> {
  await requireAccess(tx, 'family')
  const id = validId.parse(key)
  const { today, now } = await schoolClock(tx)
  const monday = mondayOf(weekQuery.parse(query).week ?? today)
  await finishAttempts(tx)
  const [row] = (
    await tx.execute(sql`SELECT campus.learner_record(${id}::uuid,${monday}::date) AS record`)
  ).rows
  if (!row?.record) throw missing()
  const record = row.record as LearnerRecord
  const { rooms, slots, lectures } = record
  const week = lectureWeek(today, monday, record, slots, lectures, rooms)
  return {
    week: {
      ...week,
      lectures: week.lectures.map((x) => ({
        ...x,
        meeting: '',
        join: record.own && x.day === today ? x.join : '',
      })),
    },
    announcements: record.announcements,
    subjects: record.subjects.map((subject) => {
      const slots = record.slots.filter((s) => s.subjectId === subject.subjectId)
      return {
        ...subject,
        teachers: [...new Set(slots.flatMap((s) => s.teacher ?? []))],
        next: nextLecture(today, now, record, slots),
      }
    }),
    work: record.work,
  }
}

export async function learnerCourse(tx: Tx, key: string, subjectKey: string) {
  await requireAccess(tx, 'family')
  const [id, subject] = [validId.parse(key), validId.parse(subjectKey)]
  const [row] = (
    await tx.execute(sql`SELECT campus.learner_course(${id}::uuid,${subject}::uuid) AS course`)
  ).rows
  if (!row?.course) throw missing()
  return row.course as LearnerCourse
}

export async function learnerWork(tx: Tx, key: string, workKey: string) {
  await requireAccess(tx, 'family')
  const [id, work] = [validId.parse(key), validId.parse(workKey)]
  await finishAttempts(tx)
  const [row] = (
    await tx.execute(sql`SELECT campus.learner_work(${id}::uuid,${work}::uuid) AS work`)
  ).rows
  if (!row?.work) throw missing()
  return row.work as LearnerWorkDetail
}

// For everything that shows what the student did or knows. A parent reads the same pages.
export async function ownRecord(tx: Tx, key: string) {
  const child = await openRecord(tx, key)
  if (child.relationship) throw denied()
  return child.id
}
async function openRecord(tx: Tx, key: string) {
  await requireAccess(tx, 'family')
  const id = validId.parse(key).toLowerCase()
  const child = (await familyChildren(tx)).find((x) => x.id === id)
  if (!child) throw missing()
  if (!child.active) throw new Problem(409, 'This school record is closed.')
  return child
}

export async function finishLesson(tx: Tx, key: string, lessonKey: string, input: unknown) {
  const id = await ownRecord(tx, key)
  const lesson = validId.parse(lessonKey)
  const { done } = progressCommand.parse(input)
  const [row] = (
    await tx.execute(
      sql`SELECT campus.finish_lesson(${id}::uuid,${lesson}::uuid,${done}::boolean) AS ok`,
    )
  ).rows
  if (!row.ok) {
    const [why] = (
      await tx.execute(sql`SELECT campus.finish_reason(${id}::uuid,${lesson}::uuid) AS reason`)
    ).rows
    const message = unfinished[String(why?.reason)]
    throw message ? new Problem(409, message) : missing()
  }
  return { ok: true }
}
// What a course still asks for before a lesson counts as finished.
const unfinished: Record<string, string> = {
  Locked: 'Finish the lessons before this one first.',
  Questions: 'Answer every question in this lesson first.',
  Watch: 'Go through the whole lesson first.',
}

// The database decides whether a parent may hand in for this child.
const refusals: Record<string, () => Problem> = {
  Missing: missing,
  Denied: denied,
  School: () => new Problem(409, 'This homework goes to school. The teacher ticks it there.'),
  Invalid: () => invalid('Write an answer, or add a file or link, before submitting.'),
  Answered: () => new Problem(409, 'You have already answered this quiz.'),
  Closed: () => new Problem(409, 'This quiz closed after its due date.'),
  Time: () => new Problem(409, 'The time ran out. Your saved answers were handed in.'),
  Files: () => invalid('A file did not finish uploading. Remove it and add it again.'),
  Marked: () => new Problem(409, 'Your teacher has already marked this.'),
  Changed: () => new Problem(409, 'This work changed. Open it again and retry.'),
}
export async function submitWork(tx: Tx, key: string, workKey: string, input: unknown) {
  const { id } = await openRecord(tx, key)
  const work = validId.parse(workKey)
  const c = submitCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.submit_work(${id}::uuid,${work}::uuid,${c.body}::text,${c.link}::text,
      ${JSON.stringify(c.answers)}::jsonb,${`{${c.files.join()}}`}::uuid[],${c.version}::int) AS result`)
  ).rows
  const refusal = refusals[String(row.result)]
  if (refusal) throw refusal()
  return { ok: true }
}

export async function startWork(tx: Tx, key: string, workKey: string) {
  const id = await ownRecord(tx, key)
  const [row] = (
    await tx.execute(
      sql`SELECT campus.start_work(${id}::uuid,${validId.parse(workKey)}::uuid) AS result`,
    )
  ).rows
  const refusal = refusals[String(row.result)]
  if (refusal) throw refusal()
  return { ok: true }
}
// Keeps the choices made so far in a timed quiz.
export async function keepAnswers(tx: Tx, key: string, workKey: string, input: unknown) {
  const id = await ownRecord(tx, key)
  const { answers } = answersCommand.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT campus.save_answers(${id}::uuid,${validId.parse(workKey)}::uuid,
      ${JSON.stringify(answers)}::jsonb) AS ok`)
  ).rows
  if (!row.ok) throw refusals.Time()
  return { ok: true }
}
