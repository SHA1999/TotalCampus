import { z } from 'zod'
import { branchId } from './branches'
import { payMonth } from './staff'

// Each report with the choice it offers. Some are for HR managers only.
export const staffReports = {
  strength: { title: 'Staff strength', period: null, managers: false },
  register: { title: 'Attendance register', period: 'month', managers: false },
  absence: { title: 'Absence and lateness', period: 'month', managers: false },
  leave: { title: 'Leave balances', period: 'year', managers: false },
  movement: { title: 'Joiners and leavers', period: 'year', managers: false },
  probation: { title: 'Probation', period: null, managers: false },
  workload: { title: 'Teacher workload', period: null, managers: false },
  documents: { title: 'Contracts and documents', period: null, managers: true },
  salaries: { title: 'Salary register', period: 'month', managers: true },
  comparison: { title: 'Payroll comparison', period: 'month', managers: true },
  cost: { title: 'Salary cost', period: 'month', managers: true },
} as const satisfies Record<
  string,
  { title: string; period: 'month' | 'year' | null; managers: boolean }
>
export type StaffReportName = keyof typeof staffReports
export const staffReportQuery = z.strictObject({
  report: z.enum(Object.keys(staffReports) as [StaffReportName, ...StaffReportName[]]),
  // A month for some reports, and for others the year that starts in April.
  month: payMonth.optional(),
  year: z.coerce.number().int().min(2000).max(2100).optional(),
  branch: branchId.optional(),
})
export type StaffReportQuery = z.input<typeof staffReportQuery>

export type ReportColumn = {
  label: string
  // How a cell is shown. Money is in paise, and a mark is a letter in the attendance register.
  kind?: 'number' | 'money' | 'date' | 'mark'
}
export type ReportCell = string | number | null
export type ReportTable = {
  title: string
  columns: ReportColumn[]
  // The staff record behind each row, when there is one.
  rows: { person?: string; note?: string; cells: ReportCell[] }[]
  total?: ReportCell[]
  // Shown when there are no rows.
  empty: string
}
export type StaffReport = {
  report: StaffReportName
  today: string
  month: string
  year: number
  figures: { label: string; value: string; note?: string }[]
  tables: ReportTable[]
  // What the reader needs to know to trust the figures.
  notes: string[]
}
// What waits for HR today, for the HRMS home page. Each part follows the person's own access.
export type HrToday = {
  today: string
  working?: number
  // Null on a day without a register.
  marked?: boolean | null
  // Why there is no register today, such as a holiday.
  closed?: string | null
  // People marked as at work today, and people still to mark.
  present?: number
  unmarked?: number
  leave?: number
  // The newest final payroll, for HR managers. Null before the first.
  payroll?: { month: string; employees: number; net: number } | null
  away?: string[]
  probation?: { id: string; name: string; ends: string }[]
  // Contracts and documents that ended or end soon.
  ending?: { id: string; name: string; kind: string; ends: string }[]
  incomplete?: number
  noSalary?: number
  // People with a salary and no bank account.
  noBank?: number
}
