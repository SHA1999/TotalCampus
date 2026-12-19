import {
  courseLessonCommand,
  id as validId,
  lectureCommand,
  moveCommand,
  removeCommand,
  unitCommand,
  weekQuery,
  type ClassCard,
  type ClassDetail,
  type CourseLesson,
  type CourseUnit,
  type Teaching,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { workRows } from './classwork'
import {
  addDays,
  closedReason,
  lectureWeek,
  mondayOf,
  nextLecture,
  weekday,
  type SchoolWeek,
  type Slot,
  type WrittenLecture,
} from './lectures'
import { academicYear } from './timetable'

// Units and lessons are shared between sections, so changes to them take turns.
const lockContent = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(16,hashtext(campus.school_ctx()))`)

export async function schoolClock(tx: Tx) {
  const [clock] = (
    await tx.execute(sql`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today,
      to_char(now() AT TIME ZONE 'Asia/Kolkata','HH24:MI') AS now`)
  ).rows
  return { today: String(clock.today), now: String(clock.now) }
}

async function schoolWeek(tx: Tx): Promise<SchoolWeek> {
  const [week] = (await tx.execute(sql`SELECT days FROM campus.school_weeks`)).rows
  const { rows: periods } = await tx.execute(
    sql`SELECT number,to_char(starts,'HH24:MI') AS starts,to_char(ends,'HH24:MI') AS ends FROM campus.periods ORDER BY number`,
  )
  const { rows: holidays } = await tx.execute(
    sql`SELECT day::text,name FROM campus.holidays ORDER BY day`,
  )
  return { days: week.days, periods, holidays } as unknown as SchoolWeek
}

type StaffSlot = Slot & { login: string | null }
async function slotsFor(tx: Tx, year: number) {
  const { rows } =
    await tx.execute(sql`SELECT l.weekday,l.period,l.section_id AS "sectionId",s.grade,s.name AS section,
      l.subject_id AS "subjectId",u.name AS subject,l.teacher AS login,t.name AS teacher,r.name AS room
    FROM campus.timetable_lessons l JOIN campus.sections s ON (s.school_id,s.id)=(l.school_id,l.section_id)
    JOIN campus.subjects u ON (u.school_id,u.id)=(l.school_id,l.subject_id)
    LEFT JOIN campus.teachers() t ON t.login=l.teacher
    LEFT JOIN campus.rooms r ON (r.school_id,r.id)=(l.school_id,l.room_id)
    WHERE l.year=${year} ORDER BY s.grade,s.name,lower(u.name),l.weekday,l.period`)
  return rows as unknown as StaffSlot[]
}
const plain = (slots: StaffSlot[]): Slot[] => slots.map(({ login: _, ...slot }) => slot)

async function written(tx: Tx, from: string, to: string) {
  const { rows } =
    await tx.execute(sql`SELECT l.day::text,l.period,l.section_id AS "sectionId",s.grade,s.name AS section,
      l.subject_id AS "subjectId",u.name AS subject,l.topic,l.note,l.lesson_id AS "lessonId",l.version
    FROM campus.learning_lectures l JOIN campus.sections s ON (s.school_id,s.id)=(l.school_id,l.section_id)
    JOIN campus.subjects u ON (u.school_id,u.id)=(l.school_id,l.subject_id)
    WHERE l.day BETWEEN ${from} AND ${to}`)
  return rows as unknown as WrittenLecture[]
}

const classKey = (x: { sectionId: string; subjectId: string }) => x.sectionId + x.subjectId

async function classCards(
  tx: Tx,
  year: number,
  slots: StaffSlot[],
  login: string,
  clock: { today: string; now: string },
  week: SchoolWeek,
): Promise<ClassCard[]> {
  const groups = new Map<string, StaffSlot[]>()
  for (const slot of slots) {
    const group = groups.get(classKey(slot))
    if (group) group.push(slot)
    else groups.set(classKey(slot), [slot])
  }
  const { rows: sizes } = await tx.execute(sql`SELECT p.section_id AS id,count(*)::int AS students
    FROM campus.placements p JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(p.school_id,p.enrolment_id)
    WHERE a.active AND a.year=${year} GROUP BY p.section_id`)
  const { rows: courses } =
    await tx.execute(sql`SELECT u.grade,u.subject_id AS id,count(*)::int AS lessons
    FROM campus.learning_units u JOIN campus.learning_lessons l ON (l.school_id,l.unit_id)=(u.school_id,u.id)
    WHERE u.year=${year} AND l.published GROUP BY u.grade,u.subject_id`)
  return [...groups.values()].map((group) => {
    const { sectionId, grade, section, subjectId, subject } = group[0]
    const course = courses.find((x) => x.grade === grade && x.id === subjectId)
    return {
      sectionId,
      grade,
      section,
      subjectId,
      subject,
      teachers: [...new Set(group.flatMap((s) => s.teacher ?? []))],
      mine: group.some((s) => s.login === login),
      students: Number(sizes.find((x) => x.id === sectionId)?.students ?? 0),
      lessons: Number(course?.lessons ?? 0),
      next: nextLecture(clock.today, clock.now, week, group),
    }
  })
}

// Learning roles and school administrators see every class. A teacher sees their own.
async function visibleSlots(tx: Tx, year: number) {
  const { login, permissions: p } = await member(tx)
  if (!p.teach) throw denied()
  const slots = await slotsFor(tx, year)
  if (p.manageAcademics || p.lessons) return { login, slots }
  const mine = new Set(slots.filter((s) => s.login === login).map(classKey))
  return { login, slots: slots.filter((s) => mine.has(classKey(s))) }
}

export async function teaching(tx: Tx): Promise<Teaching> {
  const clock = await schoolClock(tx)
  const { today } = clock
  const year = academicYear(today)
  const { login, slots } = await visibleSlots(tx, year)
  const week = await schoolWeek(tx)
  const classes = await classCards(tx, year, slots, login, clock, week)
  const own = new Set(classes.map(classKey))
  const notes = (await written(tx, today, today)).filter((x) => own.has(classKey(x)))
  const { lectures } = lectureWeek(today, mondayOf(today), week, plain(slots), notes)
  return {
    today,
    closed: closedReason(today, week),
    lectures: lectures.filter((x) => x.day === today),
    classes,
    work: await workRows(tx, sql`s.year=${year}`),
  }
}

// Finds a class in this year's timetable, with what the signed-in person may do in it.
export async function classRights(tx: Tx, sectionKey: string, subjectKey: string) {
  await requireAccess(tx, 'teach')
  const sectionId = validId.parse(sectionKey).toLowerCase()
  const subjectId = validId.parse(subjectKey).toLowerCase()
  const { today } = await schoolClock(tx)
  const year = academicYear(today)
  const [row] = (
    await tx.execute(sql`SELECT s.grade,campus.teaches(s.id,${subjectId}::uuid) AS teach,
      campus.marks_class(s.id,${subjectId}::uuid) AS mark,
      campus.authors_course(s.year,s.grade,${subjectId}::uuid) AS author
      FROM campus.sections s WHERE s.id=${sectionId} AND s.year=${year} AND EXISTS(
       SELECT FROM campus.timetable_lessons l WHERE l.section_id=s.id AND l.subject_id=${subjectId})`)
  ).rows
  if (!row) throw missing()
  return {
    sectionId,
    subjectId,
    year,
    grade: Number(row.grade),
    teach: !!row.teach,
    mark: !!row.mark,
    author: !!row.author,
  }
}

async function courseUnits(tx: Tx, year: number, grade: number, subjectId: string) {
  const { rows: units } = await tx.execute(sql`SELECT id,title,version FROM campus.learning_units
    WHERE year=${year} AND grade=${grade} AND subject_id=${subjectId} ORDER BY position,id`)
  const { rows: lessons } =
    await tx.execute(sql`SELECT l.unit_id,l.id,l.title,l.body,l.link,l.published,l.version
    FROM campus.learning_lessons l JOIN campus.learning_units u ON (u.school_id,u.id)=(l.school_id,l.unit_id)
    WHERE u.year=${year} AND u.grade=${grade} AND u.subject_id=${subjectId} ORDER BY l.position,l.id`)
  return units.map((unit) => ({
    ...unit,
    lessons: lessons
      .filter((x) => x.unit_id === unit.id)
      .map(({ unit_id: _, ...lesson }) => lesson as unknown as CourseLesson),
  })) as CourseUnit[]
}

export async function classDetail(
  tx: Tx,
  sectionKey: string,
  subjectKey: string,
  query: unknown,
): Promise<ClassDetail> {
  const clock = await schoolClock(tx)
  const { week: chosen } = weekQuery.parse(query)
  const c = await classRights(tx, sectionKey, subjectKey)
  const { login, slots } = await visibleSlots(tx, c.year)
  const own = slots.filter((s) => classKey(s) === classKey(c))
  if (!own.length) throw missing()
  const week = await schoolWeek(tx)
  const monday = mondayOf(chosen ?? clock.today)
  const notes = (await written(tx, monday, addDays(monday, 6))).filter(
    (x) => x.sectionId === c.sectionId,
  )
  const [card] = await classCards(tx, c.year, own, login, clock, week)
  const dated = lectureWeek(clock.today, monday, week, plain(own), notes)
  const { rows: roster } = c.mark
    ? await tx.execute(sql`SELECT a.id AS "enrolmentId",t.name AS student,p.roll,
        (SELECT count(*)::int FROM campus.learning_progress g
          JOIN campus.learning_lessons l ON (l.school_id,l.id)=(g.school_id,g.lesson_id) AND l.published
          JOIN campus.learning_units u ON (u.school_id,u.id)=(l.school_id,l.unit_id)
          WHERE g.enrolment_id=a.id AND u.year=${c.year} AND u.grade=${c.grade} AND u.subject_id=${c.subjectId}) AS finished,
        w.submitted,w.percent::float8 AS percent
      FROM campus.placements p JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(p.school_id,p.enrolment_id)
      JOIN campus.students t ON (t.school_id,t.id)=(a.school_id,a.student_id)
      CROSS JOIN LATERAL (SELECT count(*)::int AS submitted,round(avg(x.marks*100/k.maximum),1) AS percent
        FROM campus.learning_submissions x JOIN campus.learning_work k ON (k.school_id,k.id)=(x.school_id,x.work_id)
        WHERE x.enrolment_id=a.id AND k.published AND k.section_id=${c.sectionId} AND k.subject_id=${c.subjectId}) w
      WHERE p.section_id=${c.sectionId} AND a.active ORDER BY p.roll`)
    : { rows: [] }
  return {
    ...card,
    week: { ...dated, lectures: dated.lectures.filter((x) => x.subjectId === c.subjectId) },
    teach: c.teach,
    author: c.author,
    mark: c.mark,
    units: await courseUnits(tx, c.year, c.grade, c.subjectId),
    work: await workRows(tx, sql`w.section_id=${c.sectionId} AND w.subject_id=${c.subjectId}`),
    roster: roster as unknown as ClassDetail['roster'],
  }
}

export async function saveUnit(tx: Tx, input: unknown) {
  const c = unitCommand.parse(input)
  const at = await classRights(tx, c.sectionId, c.subjectId)
  if (!at.author) throw denied()
  await lockContent(tx)
  const course = sql`year=${at.year} AND grade=${at.grade} AND subject_id=${at.subjectId}`
  const [old] = (
    await tx.execute(
      sql`SELECT title,version,(${course}) AS here FROM campus.learning_units WHERE id=${c.id}`,
    )
  ).rows
  if (old && !old.here) throw new Problem(409, 'This request ID is already in use.')
  if (old?.title === c.title && [c.version, c.version + 1].includes(Number(old.version)))
    return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (old)
    await tx.execute(
      sql`UPDATE campus.learning_units SET title=${c.title},version=version+1 WHERE id=${c.id}`,
    )
  else
    await tx.execute(sql`INSERT INTO campus.learning_units(school_id,id,year,grade,subject_id,title,position)
      SELECT campus.school_ctx(),${c.id}::uuid,${at.year}::int,${at.grade}::int,${at.subjectId}::uuid,${c.title},
        coalesce(max(position),0)+1 FROM campus.learning_units WHERE ${course}`)
  return { id: c.id }
}

async function authorUnit(tx: Tx, unit: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT campus.authors_unit(id) AS author FROM campus.learning_units WHERE id=${unit}`,
    )
  ).rows
  if (!row) throw missing()
  if (!row.author) throw denied()
}

export async function saveCourseLesson(tx: Tx, input: unknown) {
  await requireAccess(tx, 'teach')
  const c = courseLessonCommand.parse(input)
  await lockContent(tx)
  await authorUnit(tx, c.unitId)
  if (c.published && !c.body && !c.link)
    throw invalid('Add some text or a link before publishing the lesson.')
  const [old] = (
    await tx.execute(
      sql`SELECT unit_id,title,body,link,published,version FROM campus.learning_lessons WHERE id=${c.id}`,
    )
  ).rows
  if (old && old.unit_id !== c.unitId) throw new Problem(409, 'This request ID is already in use.')
  const same =
    old &&
    old.title === c.title &&
    old.body === c.body &&
    old.link === c.link &&
    old.published === c.published
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (old)
    await tx.execute(sql`UPDATE campus.learning_lessons SET title=${c.title},body=${c.body},link=${c.link},
      published=${c.published},actor=campus.user_ctx(),version=version+1 WHERE id=${c.id}`)
  else
    await tx.execute(sql`INSERT INTO campus.learning_lessons(school_id,id,unit_id,title,body,link,position,published,actor)
      SELECT campus.school_ctx(),${c.id}::uuid,${c.unitId}::uuid,${c.title},${c.body},${c.link},
        coalesce(max(position),0)+1,${c.published}::boolean,campus.user_ctx()
      FROM campus.learning_lessons WHERE unit_id=${c.unitId}`)
  return { id: c.id }
}

// Swaps a unit or lesson with its neighbour. At the end of the list there is nothing to swap.
export async function moveContent(tx: Tx, input: unknown) {
  await requireAccess(tx, 'teach')
  const c = moveCommand.parse(input)
  await lockContent(tx)
  const unit = c.kind === 'unit'
  const table = unit ? sql`campus.learning_units` : sql`campus.learning_lessons`
  const [row] = (
    await tx.execute(
      sql`SELECT ${unit ? sql`id` : sql`unit_id`} AS unit,position FROM ${table} WHERE id=${c.id}`,
    )
  ).rows
  if (!row) throw missing()
  await authorUnit(tx, String(row.unit))
  const siblings = unit
    ? sql`(x.year,x.grade,x.subject_id)=(SELECT y.year,y.grade,y.subject_id FROM ${table} y WHERE y.id=${c.id})`
    : sql`x.unit_id=${row.unit}`
  const beyond =
    c.direction === 'up'
      ? sql`x.position<${row.position} ORDER BY x.position DESC`
      : sql`x.position>${row.position} ORDER BY x.position`
  const [other] = (
    await tx.execute(
      sql`SELECT x.id,x.position FROM ${table} x WHERE ${siblings} AND ${beyond} LIMIT 1`,
    )
  ).rows
  if (!other) return { ok: true }
  // A lesson records who last changed it.
  const by = unit ? sql`` : sql`,actor=campus.user_ctx()`
  await tx.execute(sql`UPDATE ${table} SET position=${other.position}${by} WHERE id=${c.id}`)
  await tx.execute(sql`UPDATE ${table} SET position=${row.position}${by} WHERE id=${other.id}`)
  return { ok: true }
}

export async function removeContent(tx: Tx, input: unknown) {
  await requireAccess(tx, 'teach')
  const c = removeCommand.parse(input)
  await lockContent(tx)
  const { table, allowed, used, message } = {
    unit: {
      table: sql`campus.learning_units`,
      allowed: sql`campus.authors_unit(x.id)`,
      used: sql`SELECT 1 FROM campus.learning_lessons WHERE unit_id=${c.id} LIMIT 1`,
      message: 'Delete the lessons in this unit first.',
    },
    lesson: {
      table: sql`campus.learning_lessons`,
      allowed: sql`campus.authors_unit(x.unit_id)`,
      used: sql`SELECT 1 FROM campus.learning_progress WHERE lesson_id=${c.id}
        UNION ALL SELECT 1 FROM campus.learning_lectures WHERE lesson_id=${c.id} LIMIT 1`,
      message: 'A student or a lecture already uses this lesson. Unpublish it to hide it.',
    },
    work: {
      table: sql`campus.learning_work`,
      allowed: sql`campus.teaches(x.section_id,x.subject_id)`,
      used: sql`SELECT 1 FROM campus.learning_submissions WHERE work_id=${c.id} LIMIT 1`,
      message: 'Students have already answered this, so it cannot be deleted.',
    },
  }[c.kind]
  const [row] = (
    await tx.execute(sql`SELECT x.version,${allowed} AS allowed FROM ${table} x WHERE x.id=${c.id}`)
  ).rows
  // A repeated request finds it already gone.
  if (!row) return { ok: true }
  if (!row.allowed) throw denied()
  // Waits for an answer or progress that is being saved.
  await tx.execute(sql`SELECT 1 FROM ${table} WHERE id=${c.id} FOR UPDATE`)
  if (row.version !== c.version) throw conflict()
  if ((await tx.execute(used)).rowCount) throw new Problem(409, message)
  await tx.execute(sql`DELETE FROM ${table} WHERE id=${c.id}`)
  return { ok: true }
}

export async function saveLecture(tx: Tx, input: unknown) {
  const c = lectureCommand.parse(input)
  const at = await classRights(tx, c.sectionId, c.subjectId)
  if (!at.teach) throw denied()
  const slot = sql`section_id=${at.sectionId} AND day=${c.day} AND period=${c.period}`
  const [old] = (
    await tx.execute(
      sql`SELECT subject_id,lesson_id,topic,note,version FROM campus.learning_lectures WHERE ${slot}`,
    )
  ).rows
  if (old && old.subject_id !== at.subjectId)
    throw new Problem(409, 'Another subject is already recorded for this period.')
  if (!old) {
    if (academicYear(c.day) !== at.year) throw invalid('Choose a date in this academic year.')
    if (closedReason(c.day, await schoolWeek(tx)))
      throw new Problem(409, 'The school is closed on that date.')
    const planned = await tx.execute(sql`SELECT 1 FROM campus.timetable_lessons
      WHERE section_id=${at.sectionId} AND subject_id=${at.subjectId} AND weekday=${weekday(c.day)} AND period=${c.period}`)
    if (!planned.rowCount)
      throw new Problem(409, 'The timetable has no lecture for this class in that period.')
  }
  if (c.lessonId && c.lessonId !== old?.lesson_id) {
    const found = await tx.execute(sql`SELECT 1 FROM campus.learning_lessons l
      JOIN campus.learning_units u ON (u.school_id,u.id)=(l.school_id,l.unit_id)
      WHERE l.id=${c.lessonId} AND u.year=${at.year} AND u.grade=${at.grade} AND u.subject_id=${at.subjectId}`)
    if (!found.rowCount) throw invalid('Choose a lesson from this class.')
  }
  const same = old && old.lesson_id === c.lessonId && old.topic === c.topic && old.note === c.note
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { ok: true }
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.learning_lectures SET lesson_id=${c.lessonId},topic=${c.topic},note=${c.note},
        actor=campus.user_ctx(),version=version+1 WHERE ${slot} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.learning_lectures(school_id,section_id,day,period,subject_id,lesson_id,topic,note,actor)
        VALUES(campus.school_ctx(),${at.sectionId},${c.day},${c.period},${at.subjectId},${c.lessonId},${c.topic},${c.note},
          campus.user_ctx()) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { ok: true }
}
