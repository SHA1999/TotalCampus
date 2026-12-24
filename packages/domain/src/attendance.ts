import {
  attendanceStatuses,
  dayQuery,
  findQuery,
  id as validId,
  leaveCommand,
  leaveDecision,
  leaveQuery,
  rangeQuery,
  registerCommand,
  registerDay,
  weekdays,
  type AttendanceCounts,
  type AttendanceDay,
  type AttendanceSummary,
  type LeaveList,
  type Register,
  type StudentOption,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { schoolToday } from './ledger'
import { academicYear } from './timetable'

// Class teachers can correct a recent register. Older ones need an administrator.
const teacherDays = 7
const statusCounts = sql`jsonb_build_object(${sql.join(
  attendanceStatuses.map((s) => sql`${s}::text,count(*) FILTER(WHERE m.status=${s})`),
  sql`,`,
)})`
const daysBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 86_400_000

export async function closedReason(tx: Tx, day: string, today: string) {
  if (day > today) return 'Attendance cannot be taken for a future date.'
  const weekday = new Date(day + 'T00:00:00Z').getUTCDay() || 7
  const [row] = (
    await tx.execute(sql`SELECT ${weekday}::int=ANY(days) AS open,
      (SELECT name FROM campus.holidays WHERE day=${day}) AS holiday FROM campus.school_weeks`)
  ).rows
  if (row.holiday) return `School holiday: ${row.holiday}.`
  return row.open ? null : `${weekdays[weekday - 1]} is not a school day.`
}

// The section, if this person is an administrator or its class teacher.
async function ownSection(tx: Tx, key: string) {
  await requireAccess(tx, 'roster')
  const id = validId.parse(key).toLowerCase()
  const [section] = (
    await tx.execute(
      sql`SELECT year,campus.runs_section(id) AS mine FROM campus.sections WHERE id=${id}`,
    )
  ).rows
  if (!section) throw missing()
  if (!section.mine) throw denied()
  return { id, year: Number(section.year) }
}

export async function attendanceDay(tx: Tx, input: unknown): Promise<AttendanceDay> {
  await requireAccess(tx, 'roster')
  const today = await schoolToday(tx)
  const { day = today } = dayQuery.parse(input)
  const { rows } =
    await tx.execute(sql`SELECT s.id,s.grade,campus.section_label(s.name,s.branch_id) AS name,r.day IS NOT NULL AS marked,
      (SELECT count(*)::int FROM campus.placements p JOIN campus.annual_enrolments a
        ON (a.school_id,a.id)=(p.school_id,p.enrolment_id) WHERE p.section_id=s.id AND a.active) AS students,
      (SELECT ${statusCounts} FROM campus.attendance_marks m WHERE m.section_id=s.id AND m.day=${day}) AS counts
    FROM campus.sections s LEFT JOIN campus.attendance_registers r ON (r.school_id,r.section_id)=(s.school_id,s.id) AND r.day=${day}
    WHERE s.year=${academicYear(day)} AND campus.runs_section(s.id) ORDER BY s.grade,s.name`)
  return {
    today,
    day,
    closed: await closedReason(tx, day, today),
    sections: rows as unknown as AttendanceDay['sections'],
  }
}

// Reading the class first keeps a register quick in a large school.
const inClass = (section: string, marks: ReturnType<typeof sql>) =>
  sql`a.id=ANY(ARRAY(SELECT enrolment_id FROM campus.placements WHERE section_id=${section}
    UNION SELECT m.enrolment_id FROM campus.attendance_marks m WHERE ${marks}))`

// Students already marked that day, plus those now in the section who had joined the school by then.
async function classList(tx: Tx, section: string, day: string) {
  const { rows } =
    await tx.execute(sql`SELECT a.id AS "enrolmentId",s.name AS student,p.roll,m.status,EXISTS(
        SELECT FROM campus.student_leave l WHERE l.enrolment_id=a.id AND l.status='Approved'
          AND ${day}::date BETWEEN l.from_day AND l.to_day) AS "onLeave"
      FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
      LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
      LEFT JOIN campus.attendance_marks m ON (m.school_id,m.enrolment_id)=(a.school_id,a.id)
        AND m.day=${day} AND m.section_id=${section}
      WHERE ${inClass(section, sql`m.section_id=${section} AND m.day=${day}`)} AND (m.day IS NOT NULL OR (a.active AND p.section_id=${section} AND x.enrolled::date<=${day}::date
        AND NOT campus.marked_elsewhere(a.id,${section}::uuid,${day}::date)))
      ORDER BY p.roll NULLS LAST,s.name,a.id`)
  return rows as unknown as Register['students']
}

async function savedRegister(tx: Tx, section: string, day: string) {
  const [row] = (
    await tx.execute(sql`SELECT version,updated,(SELECT name FROM campus.teachers() WHERE login=actor) AS actor
      FROM campus.attendance_registers WHERE section_id=${section} AND day=${day}`)
  ).rows
  return row as unknown as Pick<Register, 'version' | 'updated' | 'actor'> | undefined
}

async function registerClosed(tx: Tx, year: number, day: string) {
  if (academicYear(day) !== year) return 'This date is outside the section’s academic year.'
  const today = await schoolToday(tx)
  const reason = await closedReason(tx, day, today)
  if (reason) return reason
  const { permissions } = await member(tx)
  if (!permissions.manageAcademics && daysBetween(day, today) > teacherDays)
    return `Class teachers can change the last ${teacherDays} days. Ask an administrator.`
  return null
}

export async function readRegister(tx: Tx, key: string, input: unknown): Promise<Register> {
  const section = await ownSection(tx, key)
  const { day = await schoolToday(tx) } = dayQuery.parse(input)
  const saved = await savedRegister(tx, section.id, day)
  return {
    day,
    closed: await registerClosed(tx, section.year, day),
    ...(saved ?? { version: 0, updated: null, actor: null }),
    students: await classList(tx, section.id, day),
  }
}

export async function saveRegister(tx: Tx, key: string, date: string, input: unknown) {
  const day = registerDay.parse(date)
  const c = registerCommand.parse(input)
  // Placement changes and holidays wait for open registers. Other sections carry on.
  await tx.execute(sql`SELECT pg_advisory_xact_lock_shared(7,hashtext(campus.school_ctx()))`)
  const section = await ownSection(tx, key)
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(10,hashtext(campus.school_ctx()||${section.id + day}::text))`,
  )
  const closed = await registerClosed(tx, section.year, day)
  if (closed) throw invalid(closed)
  const students = await classList(tx, section.id, day)
  const marks = new Map(c.marks.map((mark) => [mark.enrolmentId, mark.status]))
  if (marks.size !== c.marks.length) throw invalid('Mark each student once.')
  if (marks.size !== students.length || students.some((s) => !marks.has(s.enrolmentId)))
    throw new Problem(409, 'The class list has changed. Refresh and mark it again.')
  const current = (await savedRegister(tx, section.id, day))?.version ?? 0
  const same = students.every((s) => s.status === marks.get(s.enrolmentId))
  if (same && (current === c.version || current === c.version + 1)) return { version: current }
  if (current !== c.version) throw conflict()
  const version = current + 1
  await tx.execute(sql`INSERT INTO campus.attendance_registers(school_id,section_id,day,version,actor)
    VALUES(campus.school_ctx(),${section.id},${day},${version},campus.user_ctx())
    ON CONFLICT(school_id,section_id,day) DO UPDATE SET version=excluded.version,actor=excluded.actor,updated=now()`)
  const rows = JSON.stringify(c.marks.map((m) => ({ id: m.enrolmentId, status: m.status })))
  await tx.execute(sql`INSERT INTO campus.attendance_marks(school_id,enrolment_id,day,section_id,status)
    SELECT campus.school_ctx(),x.id,${day}::date,${section.id}::uuid,x.status FROM jsonb_to_recordset(${rows}::jsonb) x(id uuid,status text)
    ON CONFLICT(school_id,enrolment_id,day) DO UPDATE SET status=excluded.status`)
  await tx.execute(sql`INSERT INTO campus.attendance_revisions(school_id,section_id,day,version,actor,marks)
    VALUES(campus.school_ctx(),${section.id},${day},${version},campus.user_ctx(),${rows}::jsonb)`)
  return { version }
}

export async function attendanceSummary(
  tx: Tx,
  key: string,
  input: unknown,
): Promise<AttendanceSummary> {
  const section = await ownSection(tx, key)
  const { from, to } = rangeQuery.parse(input)
  if (to < from || daysBetween(from, to) > 366)
    throw invalid('Choose an end date within a year of the start date.')
  const range = sql`m.section_id=${section.id} AND m.day BETWEEN ${from} AND ${to}`
  const { rows } = await tx.execute(sql`SELECT a.id AS "enrolmentId",s.name AS student,p.roll,
      count(m.day)::int AS days,${statusCounts} AS counts
    FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
    LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
    LEFT JOIN campus.attendance_marks m ON (m.school_id,m.enrolment_id)=(a.school_id,a.id) AND ${range}
    WHERE ${inClass(section.id, range)}
    GROUP BY a.id,s.name,p.roll,p.section_id,a.active
    HAVING count(m.day)>0 OR (a.active AND p.section_id=${section.id})
    ORDER BY p.roll NULLS LAST,s.name,a.id`)
  const [{ registers }] = (
    await tx.execute(
      sql`SELECT count(*)::int AS registers FROM campus.attendance_registers m WHERE ${range}`,
    )
  ).rows
  return {
    from,
    to,
    registers: Number(registers),
    students: rows.map((row) => {
      const counts = row.counts as AttendanceCounts
      const days = Number(row.days)
      const attended = counts.Present + counts.Late + counts['Half day'] / 2
      return { ...row, percent: days ? Math.round((attended / days) * 1000) / 10 : null }
    }) as unknown as AttendanceSummary['students'],
  }
}

// Students in the sections this person runs.
const pupils = sql`campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
  JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
  JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
  WHERE a.active AND p.section_id=ANY(ARRAY(SELECT id FROM campus.sections WHERE campus.runs_section(id)))`

export async function leaveList(tx: Tx, input: unknown): Promise<LeaveList> {
  await requireAccess(tx, 'roster')
  const f = leaveQuery.parse(input)
  const [counts] = (
    await tx.execute(sql`SELECT EXISTS(SELECT FROM ${pupils}) AS "canAdd",
      (SELECT count(*)::int FROM campus.student_leave) AS total`)
  ).rows
  const { rows: requests } =
    await tx.execute(sql`SELECT l.id,l.enrolment_id AS "enrolmentId",s.name AS student,a.grade,campus.section_label(c.name,c.branch_id) AS section,
        l.from_day::text AS "from",l.to_day::text AS "to",l.reason,l.status,l.version
      FROM campus.student_leave l JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(l.school_id,l.enrolment_id)
      JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
      LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
      LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
      ORDER BY l.status='Pending' DESC,l.from_day DESC,l.created DESC,l.id LIMIT ${f.size} OFFSET ${f.page * f.size}`)
  return { today: await schoolToday(tx), ...counts, requests } as unknown as LeaveList
}

export async function leavePupils(tx: Tx, input: unknown) {
  await requireAccess(tx, 'roster')
  const { q } = findQuery.parse(input)
  const { rows } =
    await tx.execute(sql`SELECT a.id,s.name,a.grade,campus.section_label(c.name,c.branch_id) AS section FROM ${pupils}
    AND strpos(lower(s.name),${q.toLowerCase()})>0 ORDER BY a.grade,c.name,s.name,a.id LIMIT 20`)
  return rows as unknown as StudentOption[]
}

export const lockLeave = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(11,hashtext(campus.school_ctx()))`)

export async function requestLeave(tx: Tx, input: unknown) {
  await requireAccess(tx, 'roster')
  const c = leaveCommand.parse(input)
  if (c.to < c.from) throw invalid('The last day cannot be before the first day.')
  await lockLeave(tx)
  const [old] = (
    await tx.execute(sql`SELECT enrolment_id,from_day::text AS f,to_day::text AS t,reason
      FROM campus.student_leave WHERE id=${c.id}`)
  ).rows
  if (old) {
    const same =
      old.enrolment_id === c.enrolmentId &&
      old.f === c.from &&
      old.t === c.to &&
      old.reason === c.reason
    if (!same) throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  const [pupil] = (
    await tx.execute(sql`SELECT a.year,a.active,campus.runs_enrolment(a.id) AS mine,p.section_id IS NOT NULL AS placed
      FROM campus.annual_enrolments a LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
      WHERE a.id=${c.enrolmentId}`)
  ).rows
  if (!pupil) throw missing()
  if (!pupil.mine) throw denied()
  if (!pupil.active || !pupil.placed)
    throw new Problem(409, 'Place the student in a section before recording leave.')
  if (academicYear(c.from) !== pupil.year || academicYear(c.to) !== pupil.year)
    throw invalid('Choose dates in the student’s current academic year.')
  const overlap =
    await tx.execute(sql`SELECT 1 FROM campus.student_leave WHERE enrolment_id=${c.enrolmentId}
    AND status IN ('Pending','Approved') AND from_day<=${c.to} AND to_day>=${c.from}`)
  if (overlap.rowCount)
    throw new Problem(409, 'The student already has leave on some of these dates.')
  await tx.execute(sql`INSERT INTO campus.student_leave(school_id,id,enrolment_id,from_day,to_day,reason,requested_by)
    VALUES(campus.school_ctx(),${c.id},${c.enrolmentId},${c.from},${c.to},${c.reason},campus.user_ctx())`)
  return { id: c.id }
}

export async function decideLeave(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'roster')
  const id = validId.parse(key).toLowerCase()
  const c = leaveDecision.parse(input)
  await lockLeave(tx)
  const [leave] = (
    await tx.execute(sql`SELECT status,version FROM campus.student_leave WHERE id=${id}`)
  ).rows
  if (!leave) throw missing()
  if (leave.status === c.status && leave.version === c.version + 1) return { id }
  if (leave.version !== c.version) throw conflict()
  if (leave.status !== 'Pending' && !(leave.status === 'Approved' && c.status === 'Cancelled'))
    throw new Problem(409, `This leave is already ${String(leave.status).toLowerCase()}.`)
  await tx.execute(sql`UPDATE campus.student_leave SET status=${c.status},decided_by=campus.user_ctx(),version=version+1
    WHERE id=${id}`)
  return { id }
}
