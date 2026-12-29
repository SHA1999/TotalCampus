import type { HrToday } from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { denied, member } from './base'
import { schoolToday } from './ledger'
import { registerFor } from './staff'
import { endingDocuments } from './staffRecords'

const atWork = new Set<string>(['Present', 'Late', 'Half day'])

// What needs doing today, for the HRMS home page. Row security keeps each count to the person's own branches.
export async function hrToday(tx: Tx): Promise<HrToday> {
  const { permissions: p } = await member(tx)
  if (!p.apps.includes('HRMS')) throw denied()
  const today = await schoolToday(tx)
  const result: HrToday = { today }
  if (p.hrStaff || p.hrLeave) {
    const [row] = (
      await tx.execute(
        sql`SELECT count(*)::int AS waiting FROM campus.staff_leave WHERE status='Pending'`,
      )
    ).rows
    result.leave = Number(row.waiting)
    result.away = (
      await tx.execute(sql`SELECT e.name FROM campus.staff_leave l
        JOIN campus.employees e ON (e.school_id,e.id)=(l.school_id,l.employee_id)
        WHERE l.status='Approved' AND ${today}::date BETWEEN l.from_day AND l.to_day ORDER BY e.name,e.id`)
    ).rows.map((x) => String(x.name))
  }
  if (p.hrStaff) {
    const { closed, staff } = await registerFor(tx, today)
    result.working = staff.length
    result.closed = closed
    result.present = staff.filter((s) => atWork.has(s.status ?? '')).length
    result.unmarked = staff.filter((s) => !s.status).length
    result.marked = closed || !staff.length ? null : staff.every((s) => s.status)
    result.probation = (
      await tx.execute(sql`SELECT id,name,probation_ends::text AS ends FROM campus.employees
        WHERE probation_ends<=${today}::date+30 AND confirmed_on IS NULL AND (left_on IS NULL OR left_on>=${today})
        ORDER BY probation_ends,name,id`)
    ).rows as HrToday['probation']
  }
  if (p.hrManage) {
    const [run] = (
      await tx.execute(sql`SELECT to_char(r.month,'YYYY-MM') AS month,count(*)::int AS employees,
          sum((s.slip->>'gross')::bigint-(s.slip->>'deductions')::bigint)::float8 AS net
        FROM campus.pay_runs r JOIN campus.payslips s ON (s.school_id,s.run_id)=(r.school_id,r.id)
        WHERE r.status='Final' GROUP BY r.id,r.month ORDER BY r.month DESC LIMIT 1`)
    ).rows
    result.payroll = (run as HrToday['payroll']) ?? null
    result.ending = (
      await tx.execute(
        sql`SELECT e.id,e.name,d.kind,d.ends::text FROM ${endingDocuments(today)} ORDER BY d.ends,e.name,d.id`,
      )
    ).rows as HrToday['ending']
    const [row] = (
      await tx.execute(sql`SELECT
          count(*) FILTER(WHERE e.category IS NULL OR e.employment IS NULL OR d.born IS NULL OR d.phone='' OR d.contacts='[]')::int AS incomplete,
          count(*) FILTER(WHERE NOT EXISTS(SELECT FROM campus.salaries s WHERE (s.school_id,s.employee_id)=(e.school_id,e.id)))::int AS "noSalary",
          count(*) FILTER(WHERE EXISTS(SELECT FROM campus.salaries s WHERE (s.school_id,s.employee_id)=(e.school_id,e.id))
            AND NOT EXISTS(SELECT FROM campus.employee_pay_details p WHERE (p.school_id,p.employee_id)=(e.school_id,e.id) AND p.bank_mark IS NOT NULL))::int AS "noBank"
        FROM campus.employees e LEFT JOIN campus.employee_details d ON (d.school_id,d.employee_id)=(e.school_id,e.id)
        WHERE e.left_on IS NULL OR e.left_on>=${today}`)
    ).rows
    result.incomplete = Number(row.incomplete)
    result.noSalary = Number(row.noSalary)
    result.noBank = Number(row.noBank)
  }
  return result
}
