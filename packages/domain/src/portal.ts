import {
  familyLeaveCancel,
  familyLeaveCommand,
  id as validId,
  loginQuery,
  type Family,
  type FamilyChild,
  type FamilyRecord,
  type PortalLogin,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { lockLeave } from './attendance'
import { denied, invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { schoolToday } from './ledger'
import { academicYear } from './timetable'

// The database functions here return only students linked to this sign-in.
export async function familyChildren(tx: Tx) {
  const { rows } = await tx.execute(sql`SELECT id,name,relationship,"admissionNo","enrolmentId",
    active,year,grade,section,roll FROM campus.family_children() ORDER BY grade DESC,name,id`)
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

export async function familyRecord(tx: Tx, key: string): Promise<FamilyRecord> {
  await requireAccess(tx, 'family')
  const id = validId.parse(key)
  const [row] = (await tx.execute(sql`SELECT campus.family_record(${id}) AS record`)).rows
  if (!row?.record) throw missing()
  const record = row.record as FamilyRecord
  const days = record.attendance.length
  const attended = record.attendance.reduce(
    (sum, mark) =>
      sum + (mark.status === 'Half day' ? 0.5 : ['Present', 'Late'].includes(mark.status) ? 1 : 0),
    0,
  )
  return { ...record, percent: days ? Math.round((attended / days) * 1000) / 10 : null }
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
