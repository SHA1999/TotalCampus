import {
  staffReportQuery,
  staffReports,
  type StaffReport,
  type StaffReportName,
} from '@campus/contracts'
import type { Tx } from '@campus/database'
import { invalid, requireAccess } from '../base'
import { checkBranch } from '../branches'
import { logDownload } from '../downloads'
import { fiscalLabel, fiscalYear, schoolToday } from '../ledger'
import { monthName } from '../payroll'
import { comparison, cost, salaries } from './pay'
import {
  absence,
  documents,
  leave,
  movement,
  probation,
  register,
  strength,
  workload,
  type Body,
  type Scope,
} from './people'

const makers: Record<StaffReportName, (tx: Tx, scope: Scope) => Promise<Body>> = {
  strength,
  register,
  absence,
  leave,
  movement,
  probation,
  workload,
  documents,
  salaries,
  comparison,
  cost,
}

export async function staffReport(tx: Tx, input: unknown): Promise<StaffReport> {
  await requireAccess(tx, 'hrStaff')
  const q = staffReportQuery.parse(input)
  if (staffReports[q.report].managers) await requireAccess(tx, 'hrManage')
  if (q.branch) await checkBranch(tx, q.branch)
  const today = await schoolToday(tx)
  const month = q.month ?? today.slice(0, 7)
  const year = q.year ?? fiscalYear(today)
  if (month > today.slice(0, 7) || year > fiscalYear(today))
    throw invalid('Choose a period that has started.')
  const body = await makers[q.report](tx, { today, month, year, branch: q.branch ?? null })
  return { report: q.report, today, month, year, ...body }
}

// Only administrators take staff data out of the app, and every time is in the audit log.
export async function downloadStaffReport(tx: Tx, input: unknown, address: string) {
  await requireAccess(tx, 'schoolAdmin')
  const report = await staffReport(tx, input)
  const { title, period } = staffReports[report.report]
  const when =
    period === 'month' ? monthName(report.month) : period === 'year' ? fiscalLabel(report.year) : ''
  const rows = report.tables.reduce((total, table) => total + table.rows.length, 0)
  const { branch } = staffReportQuery.parse(input)
  await logDownload(
    tx,
    'Staff report',
    rows,
    [title, when, branch && `branch ${branch}`].filter(Boolean).join(', '),
    address,
  )
  return report
}
