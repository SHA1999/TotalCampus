import { sql, type Tx } from '@campus/database'
import type { ErpToday } from '@campus/contracts'
import { denied, member } from './base'
import { attendanceDay } from './attendance'
import { schoolToday } from './ledger'
import { messageThreads } from './notifications'
import { goodsToHandOver } from './shop'
import { stock } from './stock'
import { studentSummary } from './studentLists'
import { supplierTotals } from './purchasing'

async function attendance(tx: Tx): Promise<ErpToday['attendance']> {
  const { sections, closed } = await attendanceDay(tx, {})
  // A section with nobody in it needs no register.
  const used = sections.filter((s) => s.students || s.marked)
  const total = (statuses: string[]) =>
    used.reduce(
      (sum, s) =>
        sum + statuses.reduce((n, x) => n + (s.counts[x as keyof typeof s.counts] ?? 0), 0),
      0,
    )
  const present = total(['Present', 'Late', 'Half day'])
  return {
    closed,
    sections: used.length,
    unmarked: used.filter((s) => !s.marked).map(({ id, grade, name }) => ({ id, grade, name })),
    marked: present + total(['Absent', 'Leave']),
    present,
  }
}

async function money(tx: Tx, today: string): Promise<ErpToday['money']> {
  const [fees] = (
    await tx.execute(sql`SELECT
        coalesce((SELECT sum(amount) FROM campus.fee_payments
          WHERE kind='Payment' AND reversal_entry IS NULL AND posted=${today}),0)::float8 AS collected,
        coalesce(sum(outstanding),0)::float8 AS outstanding,
        coalesce(sum(outstanding) FILTER(WHERE due<${today}::date),0)::float8 AS overdue
      FROM campus.fee_balances WHERE NOT cancelled`)
  ).rows
  return {
    ...(fees as { collected: number; outstanding: number; overdue: number }),
    lowStock: (await stock(tx)).items.filter((item) => item.low).length,
    handOver: await goodsToHandOver(tx),
    supplierOverdue: (await supplierTotals(tx, today)).overdue,
  }
}

// What needs doing today, for the ERP home page. Each part follows the person's own access.
export async function erpToday(tx: Tx): Promise<ErpToday> {
  const { permissions: p } = await member(tx)
  if (!p.apps.includes('ERP')) throw denied()
  const today = await schoolToday(tx)
  const result: ErpToday = { today }
  if (p.roster) {
    result.attendance = await attendance(tx)
    const [{ leave }] = (
      await tx.execute(
        sql`SELECT count(*)::int AS leave FROM campus.student_leave WHERE status='Pending'`,
      )
    ).rows
    result.leave = Number(leave)
    result.messages = (await messageThreads(tx)).unread
    result.papers = (
      await tx.execute(sql`SELECT p.id,e.name AS exam,s.name AS subject,e.grade,p.held::text,
          to_char(p.starts,'HH24:MI') AS starts
        FROM campus.exam_papers p JOIN campus.exams e ON (e.school_id,e.id)=(p.school_id,p.exam_id)
        JOIN campus.subjects s ON (s.school_id,s.id)=(p.school_id,p.subject_id)
        WHERE p.held BETWEEN ${today}::date AND ${today}::date+14
        ORDER BY p.held,p.starts,e.grade,p.id LIMIT 5`)
    ).rows as ErpToday['papers']
  }
  if (p.manageAcademics) {
    const { students, placed } = await studentSummary(tx)
    result.unplaced = students - placed
  }
  if (p.fees) result.money = await money(tx, today)
  return result
}
