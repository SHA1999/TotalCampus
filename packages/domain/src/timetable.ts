import {
  classTitle,
  classTeacherCommand,
  holidayCommand,
  id as validId,
  lessonCommand,
  roomCommand,
  subjectCommand,
  weekCommand,
  weekdays,
  yearQuery,
  type SchoolDay,
  type TimetableLesson,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { lockAcademics } from './academics'
import { invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { fiscalYear, schoolToday } from './ledger'
import { schoolProfile } from './schoolProfile'

type Query = ReturnType<typeof sql>
// Schools here start the academic year in April, like the financial year.
export const academicYear = fiscalYear

export async function schoolDay(tx: Tx): Promise<SchoolDay> {
  await requireAccess(tx, 'roster')
  const today = await schoolToday(tx)
  const list = async (query: Query) => (await tx.execute(query)).rows
  const [week] = await list(sql`SELECT days,version FROM campus.school_weeks`)
  return {
    today,
    year: academicYear(today),
    ...week,
    periods: await list(
      sql`SELECT number,to_char(starts,'HH24:MI') AS starts,to_char(ends,'HH24:MI') AS ends FROM campus.periods ORDER BY number`,
    ),
    holidays: await list(sql`SELECT day::text,name FROM campus.holidays ORDER BY day`),
    subjects: await list(
      sql`SELECT id,name,active,version FROM campus.subjects ORDER BY active DESC,lower(name)`,
    ),
    rooms: await list(
      sql`SELECT id,name,capacity,active,version FROM campus.rooms ORDER BY active DESC,lower(name)`,
    ),
    teachers: await list(
      sql`SELECT login,name,eligible FROM campus.teachers() ORDER BY lower(name),login`,
    ),
    classTeachers: await list(
      sql`SELECT section_id AS "sectionId",teacher,version FROM campus.section_teachers`,
    ),
  } as unknown as SchoolDay
}

async function saveItem(
  tx: Tx,
  kind: string,
  c: { id: string; name: string; active: boolean; version: number; capacity?: number },
  table: Query,
  insert: Query,
  fields: Query,
) {
  if (!c.version) {
    if (!c.active) throw invalid(`A new ${kind} starts active.`)
    if ((await tx.execute(insert)).rowCount) return { id: c.id }
  }
  const [old] = (await tx.execute(sql`SELECT * FROM ${table} WHERE id=${c.id}`)).rows
  if (!old) {
    if (c.version) throw missing()
    throw new Problem(409, `There is already a ${kind} with that name.`)
  }
  const same =
    old.name === c.name && old.active === c.active && (old.capacity ?? c.capacity) === c.capacity
  if (same && Number(old.version) === c.version + 1) return { id: c.id }
  if (!c.version) throw new Problem(409, 'This request ID is already in use.')
  const used = await tx.execute(
    sql`SELECT 1 FROM ${table} WHERE lower(name)=lower(${c.name}) AND id<>${c.id}`,
  )
  if (used.rowCount) throw new Problem(409, `There is already a ${kind} with that name.`)
  const saved = await tx.execute(
    sql`UPDATE ${table} SET ${fields},active=${c.active},version=version+1 WHERE id=${c.id} AND version=${c.version}`,
  )
  if (!saved.rowCount) throw conflict()
  return { id: c.id }
}

export async function saveSubject(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = subjectCommand.parse(input)
  return saveItem(
    tx,
    'subject',
    c,
    sql`campus.subjects`,
    sql`INSERT INTO campus.subjects(school_id,id,name) VALUES(campus.school_ctx(),${c.id},${c.name}) ON CONFLICT DO NOTHING`,
    sql`name=${c.name}`,
  )
}

export async function saveRoom(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = roomCommand.parse(input)
  return saveItem(
    tx,
    'room',
    c,
    sql`campus.rooms`,
    sql`INSERT INTO campus.rooms(school_id,id,name,capacity) VALUES(campus.school_ctx(),${c.id},${c.name},${c.capacity}) ON CONFLICT DO NOTHING`,
    sql`name=${c.name},capacity=${c.capacity}`,
  )
}

export async function saveWeek(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = weekCommand.parse(input)
  const days = [...c.days].sort((a, b) => a - b)
  for (const [i, p] of c.periods.entries())
    if (p.ends <= p.starts || (i && p.starts < c.periods[i - 1].ends))
      throw invalid(`Period ${i + 1} must start after the period before it and end later.`)
  await lockAcademics(tx)
  const now = await schoolDay(tx)
  const shape = (week: number[], periods: { starts: string; ends: string }[]) =>
    JSON.stringify([week, periods.map(({ starts, ends }) => [starts, ends])])
  const same = shape(now.days, now.periods) === shape(days, c.periods)
  if (same && (now.version === c.version || now.version === c.version + 1)) return { ok: true }
  if (now.version !== c.version) throw conflict()
  const dropped = weekdays.map((_, i) => i + 1).filter((day) => !days.includes(day))
  const [lesson] = (
    await tx.execute(sql`SELECT weekday,period FROM campus.timetable_lessons
      WHERE period>${c.periods.length} OR weekday=ANY(${sql.param(dropped)}::int[]) LIMIT 1`)
  ).rows
  if (lesson)
    throw new Problem(
      409,
      `The timetable has a lesson on ${weekdays[Number(lesson.weekday) - 1]}, period ${lesson.period}. Clear it first.`,
    )
  await tx.execute(
    sql`UPDATE campus.school_weeks SET days=${sql.param(days)}::smallint[],version=version+1`,
  )
  await tx.execute(sql`DELETE FROM campus.periods WHERE number>${c.periods.length}`)
  const rows = JSON.stringify(c.periods.map((p, i) => ({ ...p, number: i + 1 })))
  await tx.execute(sql`INSERT INTO campus.periods(school_id,number,starts,ends)
    SELECT campus.school_ctx(),x.number,x.starts,x.ends
    FROM jsonb_to_recordset(${rows}::jsonb) x(number smallint,starts time,ends time)
    ON CONFLICT(school_id,number) DO UPDATE SET starts=excluded.starts,ends=excluded.ends`)
  return { ok: true }
}

export async function changeHoliday(tx: Tx, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const c = holidayCommand.parse(input)
  await lockAcademics(tx)
  if (c.action === 'remove') {
    await tx.execute(sql`DELETE FROM campus.holidays WHERE day=${c.day}`)
    return { ok: true }
  }
  const [old] = (await tx.execute(sql`SELECT name FROM campus.holidays WHERE day=${c.day}`)).rows
  if (old?.name === c.name) return { ok: true }
  if (old) throw new Problem(409, `That date is already a holiday: ${old.name}.`)
  const marked = await tx.execute(
    sql`SELECT 1 FROM campus.attendance_registers WHERE day=${c.day} LIMIT 1`,
  )
  if (marked.rowCount) throw new Problem(409, 'Attendance is already recorded on that date.')
  await tx.execute(
    sql`INSERT INTO campus.holidays(school_id,day,name) VALUES(campus.school_ctx(),${c.day},${c.name})`,
  )
  return { ok: true }
}

async function checkTeacher(tx: Tx, login: string) {
  const found = await tx.execute(
    sql`SELECT 1 FROM campus.teachers() WHERE login=${login} AND eligible`,
  )
  if (!found.rowCount) throw invalid('Choose an active staff member with a school role.')
}

async function sectionYear(tx: Tx, id: string) {
  const [section] = (await tx.execute(sql`SELECT year FROM campus.sections WHERE id=${id}`)).rows
  if (!section) throw missing()
  return Number(section.year)
}

export async function setClassTeacher(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const id = validId.parse(key).toLowerCase()
  const c = classTeacherCommand.parse(input)
  await sectionYear(tx, id)
  await lockAcademics(tx)
  const [old] = (
    await tx.execute(
      sql`SELECT teacher,version FROM campus.section_teachers WHERE section_id=${id}`,
    )
  ).rows
  const current = Number(old?.version ?? 0)
  if ((old?.teacher ?? null) === c.teacher && (current === c.version || current === c.version + 1))
    return { ok: true }
  if (current !== c.version) throw conflict()
  if (c.teacher) {
    await checkTeacher(tx, c.teacher)
    const { sharedClassTeachers } = await schoolProfile(tx)
    const [other] = sharedClassTeachers
      ? []
      : (
          await tx.execute(sql`SELECT s.grade,campus.section_label(s.name,s.branch_id) AS name FROM campus.section_teachers t
            JOIN campus.sections s ON (s.school_id,s.id)=(t.school_id,t.section_id)
            WHERE t.teacher=${c.teacher} AND s.id<>${id}
              AND s.year=(SELECT year FROM campus.sections WHERE id=${id}) LIMIT 1`)
        ).rows
    if (other)
      throw new Problem(
        409,
        `This teacher is already the class teacher of ${classTitle(Number(other.grade))} · ${other.name}. A school admin can allow several sections under School profile.`,
      )
  }
  await tx.execute(sql`INSERT INTO campus.section_teachers AS t(school_id,section_id,teacher)
    VALUES(campus.school_ctx(),${id},${c.teacher})
    ON CONFLICT(school_id,section_id) DO UPDATE SET teacher=excluded.teacher,version=t.version+1`)
  return { ok: true }
}

const lessonFields = sql`section_id AS "sectionId",weekday,period,subject_id AS "subjectId",teacher,room_id AS "roomId",stamp`
export async function timetable(tx: Tx, input: unknown) {
  await requireAccess(tx, 'roster')
  const { year } = yearQuery.parse(input)
  const { rows } = await tx.execute(
    sql`SELECT ${lessonFields} FROM campus.timetable_lessons WHERE year=${year} ORDER BY weekday,period`,
  )
  return { lessons: rows as unknown as TimetableLesson[] }
}

export async function changeLesson(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'manageAcademics')
  const section = validId.parse(key).toLowerCase()
  const c = lessonCommand.parse(input)
  const year = await sectionYear(tx, section)
  await lockAcademics(tx)
  const slot = sql`section_id=${section} AND weekday=${c.weekday} AND period=${c.period}`
  const [old] = (
    await tx.execute(sql`SELECT ${lessonFields} FROM campus.timetable_lessons WHERE ${slot}`)
  ).rows
  const want = c.lesson
  // A repeated request finds the slot already as asked.
  const same = want
    ? old?.subjectId === want.subjectId &&
      old.teacher === want.teacher &&
      old.roomId === want.roomId
    : !old
  if (same) return { ok: true }
  if ((old?.stamp ?? null) !== c.stamp) throw conflict()
  if (!want) {
    await tx.execute(sql`DELETE FROM campus.timetable_lessons WHERE ${slot}`)
    return { ok: true }
  }
  const [check] = (
    await tx.execute(sql`SELECT
      EXISTS(SELECT FROM campus.school_weeks WHERE ${c.weekday}::int=ANY(days)) AND
        EXISTS(SELECT FROM campus.periods WHERE number=${c.period}) AS open,
      EXISTS(SELECT FROM campus.subjects WHERE id=${want.subjectId} AND active) AS subject,
      ${want.roomId}::uuid IS NULL OR EXISTS(SELECT FROM campus.rooms WHERE id=${want.roomId} AND active) AS room`)
  ).rows
  if (!check.open) throw invalid('Choose a working day and an existing period.')
  if (!check.subject) throw invalid('Choose an active subject.')
  if (!check.room) throw invalid('Choose an active room.')
  if (want.teacher) await checkTeacher(tx, want.teacher)
  const [clash] = (
    await tx.execute(sql`SELECT s.grade,campus.section_label(s.name,s.branch_id) AS name,coalesce(l.teacher=${want.teacher}::text,false) AS teacher
      FROM campus.timetable_lessons l JOIN campus.sections s ON (s.school_id,s.id)=(l.school_id,l.section_id)
      WHERE l.year=${year} AND l.weekday=${c.weekday} AND l.period=${c.period} AND l.section_id<>${section}
        AND (l.teacher=${want.teacher}::text OR l.room_id=${want.roomId}::uuid) LIMIT 1`)
  ).rows
  if (clash)
    throw new Problem(
      409,
      `This ${clash.teacher ? 'teacher' : 'room'} is already with ${classTitle(Number(clash.grade))} · ${clash.name} in that period.`,
    )
  await tx.execute(sql`INSERT INTO campus.timetable_lessons(school_id,section_id,year,weekday,period,subject_id,teacher,room_id)
    VALUES(campus.school_ctx(),${section},${year},${c.weekday},${c.period},${want.subjectId},${want.teacher},${want.roomId})
    ON CONFLICT(school_id,section_id,weekday,period) DO UPDATE SET subject_id=excluded.subject_id,
      teacher=excluded.teacher,room_id=excluded.room_id,stamp=gen_random_uuid()`)
  return { ok: true }
}
