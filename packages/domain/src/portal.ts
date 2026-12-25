import {
  familyLeaveCancel,
  familyLeaveCommand,
  familyLeavesCommand,
  id as validId,
  loginQuery,
  waiting,
  type Family,
  type FamilyBill,
  type FamilyBills,
  type FamilyChild,
  type FamilyRecord,
  type FamilyToday,
  type LearnerWork,
  type PortalLogin,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { lockLeave } from './attendance'
import { finishAttempts } from './classwork'
import { denied, invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { mondayOf } from './lectures'
import { schoolToday } from './ledger'
import { academicYear } from './timetable'

// The database functions here return only students linked to this sign-in. The children who study here
// come first, the oldest at the top.
export async function familyChildren(tx: Tx) {
  const { rows } = await tx.execute(sql`SELECT c.id,c.name,c.relationship,c."admissionNo",
    c."enrolmentId",c.active,c.year,c.grade,c.section,c.roll,b.branch FROM campus.family_children() c
    LEFT JOIN campus.family_branches() b ON b.id=c.id ORDER BY c.active DESC,c.grade DESC,c.name,c.id`)
  return rows as unknown as FamilyChild[]
}

export async function family(tx: Tx): Promise<Family> {
  await requireAccess(tx, 'family')
  const { rows } = await tx.execute(sql`SELECT * FROM campus.family_notices()`)
  return {
    today: await schoolToday(tx),
    children: await familyChildren(tx),
    notices: rows as unknown as Family['notices'],
  }
}

// The share of marked days attended. A half day counts as half.
function percentOf(marks: FamilyRecord['attendance']) {
  const attended = marks.reduce(
    (sum, mark) =>
      sum + (mark.status === 'Half day' ? 0.5 : ['Present', 'Late'].includes(mark.status) ? 1 : 0),
    0,
  )
  return marks.length ? Math.round((attended / marks.length) * 1000) / 10 : null
}

export async function familyRecord(tx: Tx, key: string): Promise<FamilyRecord> {
  await requireAccess(tx, 'family')
  const id = validId.parse(key)
  const [row] = (await tx.execute(sql`SELECT campus.family_record(${id}) AS record`)).rows
  if (!row?.record) throw missing()
  const record = row.record as FamilyRecord
  return { ...record, percent: percentOf(record.attendance) }
}

// All children at once, for the home page. It reads the same records as the pages of each child.
export async function familyToday(tx: Tx): Promise<FamilyToday> {
  await requireAccess(tx, 'family')
  await finishAttempts(tx)
  const today = await schoolToday(tx)
  const { rows } = await tx.execute(sql`SELECT c.id,campus.family_record(c.id) AS record,
    campus.learner_record(c.id,${mondayOf(today)}::date)->'work' AS work
    FROM campus.family_children() c WHERE c.active`)
  const seen = new Map(rows.map((x) => [String(x.id), x]))
  const children = (await familyChildren(tx)).filter((x) => seen.has(x.id))
  return {
    today,
    children: children.map(({ id }) => {
      const row = seen.get(id)!
      const record = row.record as FamilyRecord
      const work = (row.work as LearnerWork[])
        .filter((x) => waiting(x, today))
        .sort((a, b) => a.due.localeCompare(b.due))
      const paper = record.papers[0]
      return {
        id,
        attendance: record.attendance.find((x) => x.day === today)?.status ?? null,
        percent: percentOf(record.attendance),
        waiting: work.length,
        work: work[0]
          ? {
              id: work[0].id,
              title: work[0].title,
              subject: work[0].subject,
              kind: work[0].kind,
              handIn: work[0].handIn,
              due: work[0].due,
            }
          : null,
        paper: paper
          ? { exam: paper.exam, subject: paper.subject, held: paper.held, starts: paper.starts }
          : null,
      }
    }),
  }
}

export async function familyBills(tx: Tx): Promise<FamilyBills> {
  await requireAccess(tx, 'family')
  const { rows } = await tx.execute(
    sql`SELECT c.id,campus.family_record(c.id)->'bills' AS bills FROM campus.family_children() c`,
  )
  const bills = new Map(rows.map((x) => [String(x.id), x.bills as FamilyBill[]]))
  return (await familyChildren(tx)).map(({ id }) => ({ id, bills: bills.get(id) ?? [] }))
}

export async function requestFamilyLeave(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'family')
  const id = validId.parse(key).toLowerCase()
  const c = familyLeaveCommand.parse(input)
  if (c.to < c.from) throw invalid('The last day cannot be before the first day.')
  await lockLeave(tx)
  const child = (await familyChildren(tx)).find((x) => x.id === id)
  if (!child) throw missing()
  if (!child.relationship) throw denied()
  const { leave } = await familyRecord(tx, id)
  const old = leave.find((x) => x.id === c.id)
  if (old) {
    if (old.from !== c.from || old.to !== c.to || old.reason !== c.reason || !old.mine)
      throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  if (!child.active || !child.section)
    throw new Problem(409, 'The school has not placed this student in a section yet.')
  if (academicYear(c.from) !== child.year || academicYear(c.to) !== child.year)
    throw invalid('Choose dates in the student’s current academic year.')
  if (
    leave.some(
      (x) => ['Pending', 'Approved'].includes(x.status) && x.from <= c.to && x.to >= c.from,
    )
  )
    throw new Problem(409, 'The student already has leave on some of these dates.')
  const saved =
    await tx.execute(sql`INSERT INTO campus.student_leave(school_id,id,enrolment_id,from_day,to_day,reason,requested_by)
      VALUES(campus.school_ctx(),${c.id},${child.enrolmentId},${c.from},${c.to},${c.reason},campus.user_ctx())
      ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw new Problem(409, 'This request ID is already in use.')
  return { id: c.id }
}

// The same leave for several children, such as for a family wedding. All are saved or none.
export async function requestFamilyLeaves(tx: Tx, input: unknown) {
  await requireAccess(tx, 'family')
  const { children, ...leave } = familyLeavesCommand.parse(input)
  const family = await familyChildren(tx)
  for (const { studentId, id } of children) {
    try {
      await requestFamilyLeave(tx, studentId, { ...leave, id })
    } catch (err) {
      const name = children.length > 1 && family.find((x) => x.id === studentId)?.name
      if (name && err instanceof Problem) throw new Problem(err.status, `${name}: ${err.message}`)
      throw err
    }
  }
  return { ids: children.map((x) => x.id) }
}

export async function cancelFamilyLeave(tx: Tx, key: string, leaveKey: string, input: unknown) {
  const id = validId.parse(leaveKey).toLowerCase()
  const { version } = familyLeaveCancel.parse(input)
  await lockLeave(tx)
  const leave = (await familyRecord(tx, key)).leave.find((x) => x.id === id)
  if (!leave?.mine) throw missing()
  if (leave.status === 'Cancelled' && leave.version === version + 1) return { id }
  if (leave.version !== version) throw conflict()
  if (leave.status !== 'Pending')
    throw new Problem(409, 'The school has already decided on this leave. Contact the school.')
  const [done] = (
    await tx.execute(sql`SELECT campus.cancel_family_leave(${id}::uuid,${version}::int) AS ok`)
  ).rows
  if (!done.ok) throw conflict()
  return { id }
}

// Sign-ins that are free to link, for the form.
export async function portalLogins(tx: Tx, input: unknown): Promise<PortalLogin[]> {
  await requireAccess(tx, 'manageAcademics')
  const f = loginQuery.parse(input)
  const { rows } =
    await tx.execute(sql`SELECT c.login,c.name,c.role FROM campus.portal_candidates() c
    WHERE c.role=${f.role} AND NOT EXISTS(SELECT FROM campus.portal_logins p WHERE p.login=c.login)
      AND strpos(lower(c.name||' '||c.login),${f.q.toLowerCase()})>0 ORDER BY c.name,c.login LIMIT 20`)
  return rows as unknown as PortalLogin[]
}
