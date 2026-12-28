import {
  dayQuery,
  employeeCommand,
  id as validId,
  leaveDecision,
  leaveTypeCommand,
  registerDay,
  staffLeaveCommand,
  staffDetailsCommand,
  staffRegisterCommand,
  type MyStaffRecord,
  type Payslip,
  type StaffDetailsCommand,
  type StaffDirectory,
  type StaffLeaveList,
  type StaffProfile,
  type StaffRegister,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { closedReason } from './attendance'
import { chosenBranch, listBranches } from './branches'
import { denied, invalid, member, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { maskedPayDetails } from './payDetails'
import { fiscalYear, schoolToday } from './ledger'
import { staffRecords } from './staffRecords'

// Staff, leave, attendance and payroll changes in one school happen one at a time.
export const lockStaff = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(14,hashtext(campus.school_ctx()))`)
const staffFields = sql`id,code,name,designation,department,joined::text,left_on::text AS left,login,version,
  branch_id AS "branchId",category,employment,probation_ends::text AS "probationEnds",confirmed_on::text AS "confirmedOn",
  manager_id AS "managerId",work_phone AS "workPhone",work_email AS "workEmail",access_ended AS "accessEnded"`
const detailFields = sql`born::text,gender,blood_group AS "bloodGroup",marital_status AS "maritalStatus",phone,email,
  current_address AS "currentAddress",permanent_address AS "permanentAddress",contacts,version`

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

async function readDetails(tx: Tx, employee: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT ${detailFields} FROM campus.employee_details WHERE employee_id=${employee}`,
    )
  ).rows
  return (row ?? null) as StaffDetailsCommand | null
}
async function managerName(tx: Tx, employee: string) {
  const [row] = (await tx.execute(sql`SELECT campus.manager_name(${employee}) AS name`)).rows
  return row.name as string | null
}

export async function staffProfile(tx: Tx, key: string): Promise<StaffProfile> {
  await requireAccess(tx, 'hrStaff')
  const { permissions: p } = await member(tx)
  const id = validId.parse(key).toLowerCase()
  const today = await schoolToday(tx)
  const [employee] = (
    await tx.execute(sql`SELECT ${staffFields} FROM campus.employees WHERE id=${id}`)
  ).rows
  if (!employee) throw missing()
  const { rows: team } = await tx.execute(sql`SELECT id,name,designation FROM campus.employees
    WHERE manager_id=${id} AND (left_on IS NULL OR left_on>=${today}) ORDER BY name,id`)
  return {
    today,
    employee,
    manager: await managerName(tx, id),
    team,
    details: p.hrManage ? await readDetails(tx, id) : null,
    pay: p.hrManage ? await maskedPayDetails(tx, id) : null,
    records: await staffRecords(
      tx,
      employee as unknown as StaffProfile['employee'],
      today,
      p.hrManage ? 'all' : 'none',
    ),
    seesDetails: p.hrManage,
  } as unknown as StaffProfile
}

export async function saveStaffDetails(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'hrManage')
  const id = validId.parse(key).toLowerCase()
  const c = staffDetailsCommand.parse(input)
  // Nobody younger than 14 may be employed, so this is a typing mistake.
  const latest = `${Number((await schoolToday(tx)).slice(0, 4)) - 14}-12-31`
  if (c.born && (c.born > latest || c.born < '1900-01-01'))
    throw invalid('Check the date of birth.')
  await lockStaff(tx)
  const known = await tx.execute(sql`SELECT 1 FROM campus.employees WHERE id=${id}`)
  if (!known.rowCount) throw missing()
  const old = await readDetails(tx, id)
  const shape = ({ contacts, version: _, ...rest }: StaffDetailsCommand) =>
    JSON.stringify([
      Object.entries(rest).sort(([x], [y]) => (x < y ? -1 : 1)),
      contacts.map((x) => [x.name, x.relationship, x.phone]),
    ])
  if (old && shape(old) === shape(c) && [c.version, c.version + 1].includes(old.version))
    return { id }
  if ((old?.version ?? 0) !== c.version) throw conflict()
  await tx.execute(sql`INSERT INTO campus.employee_details AS d(school_id,employee_id,born,gender,blood_group,marital_status,
      phone,email,current_address,permanent_address,contacts)
    VALUES(campus.school_ctx(),${id},${c.born},${c.gender},${c.bloodGroup},${c.maritalStatus},${c.phone},${c.email},
      ${c.currentAddress},${c.permanentAddress},${JSON.stringify(c.contacts)}::jsonb)
    ON CONFLICT(school_id,employee_id) DO UPDATE SET born=excluded.born,gender=excluded.gender,
      blood_group=excluded.blood_group,marital_status=excluded.marital_status,phone=excluded.phone,email=excluded.email,
      current_address=excluded.current_address,permanent_address=excluded.permanent_address,contacts=excluded.contacts,
      version=d.version+1`)
  return { id }
}

// The branch of a staff record. Null means the whole school, which only somebody without a limit can choose.
async function staffBranch(tx: Tx, wanted: string | null | undefined, old?: string | null) {
  if (wanted !== undefined && wanted === old) return wanted
  if (wanted === undefined && old !== undefined) return old
  const all = await listBranches(tx)
  if (all.length === 1) {
    if (wanted && wanted !== all[0].id) throw invalid('Choose a branch of this school.')
    return all[0].id
  }
  const branch = await chosenBranch(tx, wanted)
  if (!branch && all.some((b) => !b.mine))
    throw invalid('Choose the branch where this person works.')
  return branch?.id ?? null
}

// A word that is already used keeps its first spelling, so "maths" joins the Maths department.
async function knownWords(tx: Tx, designation: string, department: string) {
  const tidy = (text: string) => text.replace(/\s+/g, ' ')
  const [row] = (
    await tx.execute(sql`SELECT
      (SELECT designation FROM campus.employees WHERE lower(designation)=lower(${tidy(designation)}) GROUP BY 1 ORDER BY count(*) DESC,1 LIMIT 1) AS designation,
      (SELECT department FROM campus.employees WHERE lower(department)=lower(${tidy(department)}) GROUP BY 1 ORDER BY count(*) DESC,1 LIMIT 1) AS department`)
  ).rows
  return {
    designation: String(row.designation ?? tidy(designation)),
    department: String(row.department ?? tidy(department)),
  }
}

// A staff record in the shape that saveEmployee takes.
export async function employeeNow(tx: Tx, id: string) {
  const [row] = (await tx.execute(sql`SELECT ${staffFields} FROM campus.employees WHERE id=${id}`))
    .rows
  if (!row) return undefined
  const { accessEnded: _, ...employee } = row as unknown as StaffProfile['employee']
  return employee
}

export async function saveEmployee(tx: Tx, input: unknown) {
  await requireAccess(tx, 'hrManage')
  const given = employeeCommand.parse(input)
  await lockStaff(tx)
  const [old] = (
    await tx.execute(sql`SELECT ${staffFields} FROM campus.employees WHERE id=${given.id}`)
  ).rows as (StaffProfile['employee'] | undefined)[]
  const kept = <K extends keyof typeof given>(key: K, empty: (typeof given)[K]) =>
    given[key] === undefined ? ((old?.[key] as (typeof given)[K]) ?? empty) : given[key]
  const c = {
    ...given,
    branchId: await staffBranch(tx, given.branchId, old?.branchId),
    category: kept('category', null)!,
    employment: kept('employment', null)!,
    probationEnds: kept('probationEnds', null)!,
    confirmedOn: kept('confirmedOn', null)!,
    managerId: kept('managerId', null)!,
    workPhone: kept('workPhone', '')!,
    workEmail: kept('workEmail', '')!,
  }
  // Correcting the capitals of this person's own role or department is allowed.
  const words = await knownWords(tx, c.designation, c.department)
  if (c.designation.toLowerCase() !== old?.designation.toLowerCase())
    c.designation = words.designation
  if (c.department.toLowerCase() !== old?.department.toLowerCase()) c.department = words.department
  if (c.left && c.left < c.joined) throw invalid('The last day cannot be before the joining date.')
  if (c.probationEnds && c.probationEnds < c.joined)
    throw invalid('Probation cannot end before the joining date.')
  if (c.confirmedOn && c.confirmedOn < c.joined)
    throw invalid('The confirmation date cannot be before the joining date.')
  const keys = Object.keys(c).filter((key) => key !== 'version') as (keyof typeof c)[]
  const same = old && keys.every((key) => old[key as keyof typeof old] === c[key])
  if (same && [c.version, c.version + 1].includes(Number(old.version))) return { id: c.id }
  // Somebody of another branch, whom this person cannot see.
  const [{ taken }] = (
    await tx.execute(sql`SELECT campus.staff_taken(${c.id},${c.code},${c.login}) AS taken`)
  ).rows
  if (taken === 'id') throw missing()
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  if (c.login && c.login !== old?.login) {
    const known = await tx.execute(sql`SELECT 1 FROM campus.staff_logins() WHERE login=${c.login}`)
    if (!known.rowCount) throw invalid('Choose an active sign-in from this school.')
  }
  if (c.managerId && c.managerId !== old?.managerId) await checkManager(tx, c.id, c.managerId)
  if (taken)
    throw new Problem(
      409,
      taken === 'code'
        ? 'Another staff member has this staff number.'
        : 'This sign-in belongs to another staff member.',
    )
  if (old)
    await tx.execute(sql`UPDATE campus.employees SET code=${c.code},name=${c.name},designation=${c.designation},
      department=${c.department},joined=${c.joined},left_on=${c.left},login=${c.login},branch_id=${c.branchId},
      category=${c.category},employment=${c.employment},probation_ends=${c.probationEnds},confirmed_on=${c.confirmedOn},
      manager_id=${c.managerId},work_phone=${c.workPhone},work_email=${c.workEmail},
      access_ended=${old.accessEnded && old.left === c.left && old.login === c.login},version=version+1 WHERE id=${c.id}`)
  else
    await tx.execute(sql`INSERT INTO campus.employees(school_id,id,code,name,designation,department,joined,left_on,login,
        branch_id,category,employment,probation_ends,confirmed_on,manager_id,work_phone,work_email)
      VALUES(campus.school_ctx(),${c.id},${c.code},${c.name},${c.designation},${c.department},${c.joined},${c.left},${c.login},
        ${c.branchId},${c.category},${c.employment},${c.probationEnds},${c.confirmedOn},${c.managerId},${c.workPhone},${c.workEmail})`)
  // The worker does this every minute. Somebody who has already left loses access at once.
  await tx.execute(sql`SELECT campus.close_leavers()`)
  return { id: c.id }
}

async function checkManager(tx: Tx, person: string, manager: string) {
  if (person === manager) throw invalid('Someone cannot report to themselves.')
  const [found] = (
    await tx.execute(
      sql`SELECT left_on<${await schoolToday(tx)}::date AS gone FROM campus.employees WHERE id=${manager}`,
    )
  ).rows
  if (!found || found.gone) throw invalid('Choose a manager who works at the school.')
  const circle = await tx.execute(sql`WITH RECURSIVE above AS (
      SELECT id,manager_id FROM campus.employees WHERE id=${manager}
      UNION SELECT e.id,e.manager_id FROM campus.employees e JOIN above a ON e.id=a.manager_id
    ) SELECT 1 FROM above WHERE id=${person}`)
  if (circle.rowCount)
    throw invalid('This person already manages the one you chose, directly or through others.')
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
export async function leaveTypes(tx: Tx) {
  return (
    await tx.execute(
      sql`SELECT id,name,paid,days::int,active,version FROM campus.leave_types ORDER BY paid DESC,name`,
    )
  ).rows
}
export async function usedLeave(tx: Tx, year: number, employee: string | null = null) {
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

export async function registerFor(tx: Tx, day: string): Promise<StaffRegister> {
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

// Clerks of two branches can mark their own people on the same day. Only a change to the same people counts.
async function changedSince(
  tx: Tx,
  day: string,
  c: { version: number; marks: { employeeId: string }[] },
) {
  const mine = sql`${sql.param(c.marks.map((m) => m.employeeId))}::uuid[]`
  return !!(
    await tx.execute(sql`SELECT 1 FROM campus.staff_mark_revisions r CROSS JOIN jsonb_to_recordset(r.marks) x(id uuid)
      WHERE r.day=${day} AND r.version>${c.version} AND x.id=ANY(${mine}) LIMIT 1`)
  ).rowCount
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
  if (current < c.version || (await changedSince(tx, day, c))) throw conflict()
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
      manager: null,
      details: null,
      pay: null,
      records: null,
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
    manager: await managerName(tx, id),
    details: await readDetails(tx, id),
    pay: await maskedPayDetails(tx, id),
    records: await staffRecords(
      tx,
      employee as unknown as StaffProfile['employee'],
      today,
      'shared',
    ),
    types,
    used: await usedLeave(tx, fiscalYear(today), id),
    requests: await leaveRequests(tx, id),
    attendance,
    payslips: slips.map((row) => row.slip as Payslip),
  } as unknown as MyStaffRecord
}
