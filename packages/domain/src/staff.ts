import {
  dayQuery,
  employeeCommand,
  id as validId,
  leaveDecision,
  leaveTypeCommand,
  registerDay,
  staffLeaveCommand,
  staffRegisterCommand,
  type MyStaffRecord,
  type Payslip,
  type StaffDirectory,
  type StaffLeaveList,
  type StaffRegister,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { closedReason } from './attendance'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { fiscalYear, schoolToday } from './ledger'

// Staff, leave, attendance and payroll changes in one school happen one at a time.
export const lockStaff = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(14,hashtext(campus.school_ctx()))`)
const staffFields = sql`id,code,name,designation,department,joined::text,left_on::text AS left,login,version`

export async function staffDirectory(tx: Tx): Promise<StaffDirectory> {
  await requireAccess(tx, 'hrStaff')
  const { rows: staff } = await tx.execute(
    sql`SELECT ${staffFields} FROM campus.employees ORDER BY left_on IS NOT NULL,name,id`,
  )
  const { rows: logins } = await tx.execute(
    sql`SELECT login,name FROM campus.staff_logins() ORDER BY name,login`,
  )
  return { today: await schoolToday(tx), staff, logins } as unknown as StaffDirectory
}

export async function saveEmployee(tx: Tx, input: unknown) {
  await requireAccess(tx, 'hrManage')
  const c = employeeCommand.parse(input)
  if (c.left && c.left < c.joined) throw invalid('The last day cannot be before the joining date.')
  await lockStaff(tx)
  const [old] = (
    await tx.execute(sql`SELECT ${staffFields} FROM campus.employees WHERE id=${c.id}`)
  ).rows
  const shape = (x: Record<string, unknown>) =>
    JSON.stringify([x.code, x.name, x.designation, x.department, x.joined, x.left, x.login])
  if (old && shape(old) === shape(c) && [c.version, c.version + 1].includes(Number(old.version)))
    return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (c.login && c.login !== old?.login) {
    const known = await tx.execute(sql`SELECT 1 FROM campus.staff_logins() WHERE login=${c.login}`)
    if (!known.rowCount) throw invalid('Choose an active sign-in from this school.')
  }
  const [taken] = (
    await tx.execute(
      sql`SELECT code=${c.code} AS code FROM campus.employees WHERE id<>${c.id} AND (code=${c.code} OR login=${c.login}) LIMIT 1`,
    )
  ).rows
  if (taken)
    throw new Problem(
      409,
      taken.code
        ? 'Another staff member has this staff number.'
        : 'This sign-in belongs to another staff member.',
    )
  if (old)
    await tx.execute(sql`UPDATE campus.employees SET code=${c.code},name=${c.name},designation=${c.designation},
      department=${c.department},joined=${c.joined},left_on=${c.left},login=${c.login},version=version+1 WHERE id=${c.id}`)
  else
    await tx.execute(sql`INSERT INTO campus.employees(school_id,id,code,name,designation,department,joined,left_on,login)
      VALUES(campus.school_ctx(),${c.id},${c.code},${c.name},${c.designation},${c.department},${c.joined},${c.left},${c.login})`)
  return { id: c.id }
}

export async function saveLeaveType(tx: Tx, input: unknown) {
  await requireAccess(tx, 'hrManage')
  const c = leaveTypeCommand.parse(input)
  await lockStaff(tx)
  const [old] = (
    await tx.execute(
      sql`SELECT name,paid,days::int,active,version FROM campus.leave_types WHERE id=${c.id}`,
    )
  ).rows
  const shape = (x: Record<string, unknown>) => JSON.stringify([x.name, x.paid, x.days, x.active])
  if (old && shape(old) === shape(c) && [c.version, c.version + 1].includes(Number(old.version)))
    return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (old && old.paid !== c.paid)
    throw invalid('Add a new type of leave instead of changing whether this one is paid.')
  const same = await tx.execute(
    sql`SELECT 1 FROM campus.leave_types WHERE id<>${c.id} AND lower(name)=lower(${c.name})`,
  )
  if (same.rowCount) throw new Problem(409, 'Another type of leave has this name.')
  if (old)
    await tx.execute(
      sql`UPDATE campus.leave_types SET name=${c.name},days=${c.days},active=${c.active},version=version+1 WHERE id=${c.id}`,
    )
  else
    await tx.execute(sql`INSERT INTO campus.leave_types(school_id,id,name,paid,days,active)
      VALUES(campus.school_ctx(),${c.id},${c.name},${c.paid},${c.days},${c.active})`)
  return { id: c.id }
}

const leaveDays = sql`((SELECT count(*) FROM campus.work_days(l.from_day,l.to_day))*CASE WHEN l.half THEN 0.5 ELSE 1 END)`
async function leaveTypes(tx: Tx) {
  return (
    await tx.execute(
      sql`SELECT id,name,paid,days::int,active,version FROM campus.leave_types ORDER BY paid DESC,name`,
    )
  ).rows
}
async function usedLeave(tx: Tx, year: number, employee: string | null = null) {
  return (
    await tx.execute(sql`SELECT l.employee_id AS "employeeId",l.type_id AS "typeId",sum(${leaveDays})::float8 AS days
      FROM campus.staff_leave l WHERE l.status IN ('Pending','Approved') AND campus.fiscal_year(l.from_day)=${year}
        AND (${employee}::uuid IS NULL OR l.employee_id=${employee}) GROUP BY 1,2`)
  ).rows
}
async function leaveRequests(tx: Tx, employee: string | null = null) {
  return (
    await tx.execute(sql`SELECT l.id,l.employee_id AS "employeeId",e.name AS employee,t.name AS type,
        l.from_day::text AS "from",l.to_day::text AS "to",l.half,${leaveDays}::float8 AS days,l.reason,l.status,l.version,
        e.login IS NOT DISTINCT FROM campus.user_ctx() AS mine
      FROM campus.staff_leave l JOIN campus.employees e ON (e.school_id,e.id)=(l.school_id,l.employee_id)
      JOIN campus.leave_types t ON (t.school_id,t.id)=(l.school_id,l.type_id)
      WHERE ${employee}::uuid IS NULL OR l.employee_id=${employee}
      ORDER BY l.status='Pending' DESC,l.from_day DESC,l.created DESC,l.id LIMIT 200`)
  ).rows
}

export async function staffLeaveList(tx: Tx): Promise<StaffLeaveList> {
  const { permissions: p } = await member(tx)
  if (!p.hrStaff && !p.hrLeave) throw denied()
  const today = await schoolToday(tx)
  const year = fiscalYear(today)
  const { rows: staff } = await tx.execute(
    sql`SELECT id,name,code FROM campus.employees WHERE left_on IS NULL OR left_on>=${today} ORDER BY name,id`,
  )
  return {
    today,
    year,
    types: await leaveTypes(tx),
    staff,
    used: await usedLeave(tx, year),
    requests: await leaveRequests(tx),
  } as unknown as StaffLeaveList
}

export async function requestStaffLeave(tx: Tx, input: unknown) {
  const { permissions: p, login } = await member(tx)
  if (!p.hrStaff && !p.hrSelf) throw denied()
  const c = staffLeaveCommand.parse(input)
  if (c.to < c.from) throw invalid('The last day cannot be before the first day.')
  if (c.half && c.from !== c.to) throw invalid('A half day must start and end on the same date.')
  const year = fiscalYear(c.from)
  if (fiscalYear(c.to) !== year)
    throw invalid('Leave is counted from April to March. Record each year separately.')
  await lockStaff(tx)
  const [person] = (
    await tx.execute(
      sql`SELECT joined::text,left_on::text AS left,login FROM campus.employees WHERE id=${c.employeeId}`,
    )
  ).rows
  if (!person) throw missing()
  if (!p.hrStaff && person.login !== login) throw denied()
  const [old] = (
    await tx.execute(sql`SELECT employee_id,type_id,from_day::text,to_day::text,half,reason
      FROM campus.staff_leave WHERE id=${c.id}`)
  ).rows
  if (old) {
    const same =
      JSON.stringify(Object.values(old)) ===
      JSON.stringify([c.employeeId, c.typeId, c.from, c.to, c.half, c.reason])
    if (!same) throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  if (c.from < String(person.joined) || (person.left && c.to > String(person.left)))
    throw invalid('Choose dates while this person works at the school.')
  const type = (await leaveTypes(tx)).find((t) => t.id === c.typeId && t.active)
  if (!type) throw invalid('Choose an active type of leave.')
  const overlap =
    await tx.execute(sql`SELECT 1 FROM campus.staff_leave WHERE employee_id=${c.employeeId}
    AND status IN ('Pending','Approved') AND from_day<=${c.to} AND to_day>=${c.from}`)
  if (overlap.rowCount) throw new Problem(409, 'There is already leave on some of these dates.')
  const [{ working }] = (
    await tx.execute(
      sql`SELECT count(*)::int AS working FROM campus.work_days(${c.from}::date,${c.to}::date)`,
    )
  ).rows
  const days = Number(working) * (c.half ? 0.5 : 1)
  if (!days) throw invalid('These dates are not school days, so no leave is needed.')
  if (type.days !== null) {
    const used = (await usedLeave(tx, year, c.employeeId)).find((u) => u.typeId === c.typeId)
    const left = Number(type.days) - Number(used?.days ?? 0)
    if (days > left)
      throw new Problem(
        409,
        `This needs ${days} days but ${Math.max(0, left)} of ${type.name} are left this year.`,
      )
  }
  await tx.execute(sql`INSERT INTO campus.staff_leave(school_id,id,employee_id,type_id,from_day,to_day,half,reason,requested_by)
    VALUES(campus.school_ctx(),${c.id},${c.employeeId},${c.typeId},${c.from},${c.to},${c.half},${c.reason},campus.user_ctx())`)
  return { id: c.id }
}

export async function decideStaffLeave(tx: Tx, key: string, input: unknown) {
  const { permissions: p, login } = await member(tx)
  if (!p.hrLeave && !p.hrSelf) throw denied()
  const id = validId.parse(key).toLowerCase()
  const c = leaveDecision.parse(input)
  await lockStaff(tx)
  const [leave] = (
    await tx.execute(sql`SELECT l.status,l.version,e.login FROM campus.staff_leave l
      JOIN campus.employees e ON (e.school_id,e.id)=(l.school_id,l.employee_id) WHERE l.id=${id}`)
  ).rows
  if (!leave) throw missing()
  const mine = leave.login === login
  const withdrawing = mine && c.status === 'Cancelled' && (leave.status !== 'Approved' || p.hrLeave)
  if (!p.hrLeave && !withdrawing) throw denied()
  if (leave.status === c.status && leave.version === c.version + 1) return { id }
  if (leave.version !== c.version) throw conflict()
  if (leave.status !== 'Pending' && !(leave.status === 'Approved' && c.status === 'Cancelled'))
    throw new Problem(409, `This leave is already ${String(leave.status).toLowerCase()}.`)
  if (mine && !p.schoolAdmin && !(leave.status === 'Pending' && c.status === 'Cancelled'))
    throw new Problem(403, 'Ask another approver to decide your own leave.')
  await tx.execute(sql`UPDATE campus.staff_leave SET status=${c.status},decided_by=campus.user_ctx(),version=version+1
    WHERE id=${id}`)
  return { id }
}

async function registerFor(tx: Tx, day: string): Promise<StaffRegister> {
  const today = await schoolToday(tx)
  const [saved] = (
    await tx.execute(sql`SELECT version FROM campus.staff_registers WHERE day=${day}`)
  ).rows
  // Someone already marked stays listed if their dates are changed later.
  const { rows: staff } = await tx.execute(sql`SELECT e.id AS "employeeId",e.name,e.code,m.status,
      t.name||CASE WHEN l.half THEN ', half day' ELSE '' END AS leave,coalesce(NOT l.half,false) AS "fullLeave"
    FROM campus.employees e LEFT JOIN campus.staff_marks m ON (m.school_id,m.employee_id)=(e.school_id,e.id) AND m.day=${day}
    LEFT JOIN campus.staff_leave l ON (l.school_id,l.employee_id)=(e.school_id,e.id) AND l.status='Approved'
      AND ${day}::date BETWEEN l.from_day AND l.to_day
    LEFT JOIN campus.leave_types t ON (t.school_id,t.id)=(l.school_id,l.type_id)
    WHERE m.day IS NOT NULL OR (e.joined<=${day} AND (e.left_on IS NULL OR e.left_on>=${day})) ORDER BY e.name,e.id`)
  return {
    today,
    day,
    closed: await closedReason(tx, day, today),
    version: Number(saved?.version ?? 0),
    staff: staff as unknown as StaffRegister['staff'],
  }
}

export async function staffRegister(tx: Tx, input: unknown) {
  await requireAccess(tx, 'hrStaff')
  const { day = await schoolToday(tx) } = dayQuery.parse(input)
  return registerFor(tx, day)
}

export async function saveStaffRegister(tx: Tx, date: string, input: unknown) {
  await requireAccess(tx, 'hrStaff')
  const day = registerDay.parse(date)
  const c = staffRegisterCommand.parse(input)
  await lockStaff(tx)
  const { closed, staff, version: current } = await registerFor(tx, day)
  if (closed) throw invalid(closed)
  const marks = new Map(c.marks.map((m) => [m.employeeId, m.status]))
  if (marks.size !== c.marks.length) throw invalid('Mark each person once.')
  if (marks.size !== staff.length || staff.some((s) => !marks.has(s.employeeId)))
    throw new Problem(409, 'The staff list has changed. Refresh and mark it again.')
  const unapproved = staff.find((s) => marks.get(s.employeeId) === 'Leave' && !s.fullLeave)
  if (unapproved) throw invalid(`${unapproved.name} has no approved full-day leave on this date.`)
  const same = staff.every((s) => s.status === marks.get(s.employeeId))
  if (same && (current === c.version || current === c.version + 1)) return { version: current }
  if (current !== c.version) throw conflict()
  const version = current + 1
  const rows = JSON.stringify(c.marks.map((m) => ({ id: m.employeeId, status: m.status })))
  await tx.execute(sql`INSERT INTO campus.staff_registers(school_id,day,version,actor)
    VALUES(campus.school_ctx(),${day},${version},campus.user_ctx())
    ON CONFLICT(school_id,day) DO UPDATE SET version=excluded.version,actor=excluded.actor`)
  await tx.execute(sql`INSERT INTO campus.staff_marks(school_id,employee_id,day,status)
    SELECT campus.school_ctx(),x.id,${day}::date,x.status FROM jsonb_to_recordset(${rows}::jsonb) x(id uuid,status text)
    ON CONFLICT(school_id,employee_id,day) DO UPDATE SET status=excluded.status`)
  await tx.execute(sql`INSERT INTO campus.staff_mark_revisions(school_id,day,version,actor,marks)
    VALUES(campus.school_ctx(),${day},${version},campus.user_ctx(),${rows}::jsonb)`)
  return { version }
}

export async function myStaffRecord(tx: Tx): Promise<MyStaffRecord> {
  await requireAccess(tx, 'hrSelf')
  const today = await schoolToday(tx)
  const types = await leaveTypes(tx)
  const [employee] = (
    await tx.execute(sql`SELECT ${staffFields} FROM campus.employees WHERE login=campus.user_ctx()`)
  ).rows
  if (!employee)
    return {
      today,
      employee: null,
      types,
      used: [],
      requests: [],
      attendance: [],
      payslips: [],
    } as unknown as MyStaffRecord
  const id = String(employee.id)
  const { rows: attendance } = await tx.execute(
    sql`SELECT day::text,status FROM campus.staff_marks WHERE employee_id=${id} ORDER BY day DESC LIMIT 31`,
  )
  const { rows: slips } = await tx.execute(
    sql`SELECT slip FROM campus.payslips WHERE employee_id=${id} AND campus.live_run(run_id) ORDER BY slip->>'month' DESC LIMIT 24`,
  )
  return {
    today,
    employee,
    types,
    used: await usedLeave(tx, fiscalYear(today), id),
    requests: await leaveRequests(tx, id),
    attendance,
    payslips: slips.map((row) => row.slip as Payslip),
  } as unknown as MyStaffRecord
}
