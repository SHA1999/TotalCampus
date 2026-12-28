import { z } from 'zod'
import { branchId } from './branches'
import { contactEmail, contactPhone } from './crm'
import type { MaskedPayDetails } from './payDetails'
import type { StaffRecords } from './staffRecords'
import { paymentMethods } from './finance'
import type { LeaveStatus } from './schoolDay'
import { bloodGroups, genders } from './students'

export const staffStatuses = ['Present', 'Late', 'Absent', 'Half day', 'Leave'] as const
export type StaffStatus = (typeof staffStatuses)[number]

export const staffCategories = ['Teaching', 'Non-teaching'] as const
export const employmentTypes = [
  'Permanent',
  'Contract',
  'Part-time',
  'Visiting',
  'Trainee',
] as const
export const maritalStatuses = ['Single', 'Married', 'Widowed', 'Divorced'] as const

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const text = z.string().trim().min(2).max(60)
export const payMonth = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/)

// Version 0 creates the record.
export const employeeCommand = z.strictObject({
  id,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9/-]{0,19}$/),
  name: z.string().trim().min(2).max(80),
  designation: text,
  department: text,
  joined: z.iso.date(),
  left: z.iso.date().nullable(),
  login: z.string().min(1).max(80).nullable(),
  // Left out when they do not change. Null means not filled in, and for the branch the whole school.
  branchId: branchId.nullable().optional(),
  category: z.enum(staffCategories).nullable().optional(),
  employment: z.enum(employmentTypes).nullable().optional(),
  probationEnds: z.iso.date().nullable().optional(),
  confirmedOn: z.iso.date().nullable().optional(),
  managerId: id.nullable().optional(),
  workPhone: contactPhone.optional(),
  workEmail: contactEmail.optional(),
  version,
})
const address = z.string().trim().max(300)
// Private details. An empty value means not recorded, and version 0 adds them.
export const staffDetailsCommand = z.strictObject({
  born: z.iso.date().nullable(),
  gender: z.enum(['', ...genders]),
  bloodGroup: z.enum(['', ...bloodGroups]),
  maritalStatus: z.enum(['', ...maritalStatuses]),
  phone: contactPhone,
  email: contactEmail,
  currentAddress: address,
  permanentAddress: address,
  contacts: z
    .array(
      z.strictObject({
        name: z.string().trim().min(2).max(80),
        relationship: z.string().trim().min(2).max(40),
        phone: contactPhone.refine((x) => !!x, 'Enter a phone number for each emergency contact.'),
      }),
    )
    .max(2),
  version,
})
export const leaveTypeCommand = z.strictObject({
  id,
  name: text,
  paid: z.boolean(),
  days: z.number().int().min(0).max(366).nullable(),
  active: z.boolean(),
  version,
})
export const staffLeaveCommand = z.strictObject({
  id,
  employeeId: id,
  typeId: id,
  from: z.iso.date(),
  to: z.iso.date(),
  half: z.boolean(),
  reason: z.string().trim().min(3).max(200),
})
export const staffRegisterCommand = z.strictObject({
  version,
  marks: z
    .array(z.strictObject({ employeeId: id, status: z.enum(staffStatuses) }))
    .min(1)
    .max(2000),
})
export const salaryCommand = z.strictObject({
  employeeId: id,
  starts: payMonth,
  lines: z
    .array(
      z.strictObject({
        name: text,
        kind: z.enum(['Earning', 'Deduction']),
        amount: z.number().int().min(1).max(1_000_000_000),
      }),
    )
    .min(1)
    .max(20),
  version,
})
export const monthQuery = z.strictObject({ month: payMonth.optional() })
// The totals on screen, so a change since then is not finalised unseen.
export const payRunCommand = z.strictObject({
  id,
  month: payMonth,
  employees: z.number().int().positive(),
  net: z.number().int().nonnegative(),
})
export const payrollPosting = z.strictObject({ requestId: id, posted: z.iso.date() })
export const payrollPayment = payrollPosting.extend({ method: z.enum(paymentMethods) })

export type EmployeeCommand = z.input<typeof employeeCommand>
export type StaffDetailsCommand = z.input<typeof staffDetailsCommand>
export type LeaveTypeCommand = z.input<typeof leaveTypeCommand>
export type StaffLeaveCommand = z.input<typeof staffLeaveCommand>
export type StaffRegisterCommand = z.input<typeof staffRegisterCommand>
export type SalaryCommand = z.input<typeof salaryCommand>
export type PayRunCommand = z.input<typeof payRunCommand>
export type SalaryLine = SalaryCommand['lines'][number]

export type StaffMember = Required<EmployeeCommand> & {
  // The sign-in was turned off because the last day passed.
  accessEnded: boolean
}
export type StaffProfile = {
  today: string
  employee: StaffMember
  manager: string | null
  // People who report to this person.
  team: { id: string; name: string; designation: string }[]
  // Only HR managers and the person can read these. Null when nothing has been added.
  details: StaffDetailsCommand | null
  seesDetails: boolean
  pay: MaskedPayDetails | null
  records: StaffRecords
}
export type StaffDirectory = {
  today: string
  staff: StaffMember[]
  // Sign-ins that can be linked. Only HR managers receive them.
  logins: { login: string; name: string }[]
}
export type LeaveType = {
  id: string
  name: string
  paid: boolean
  days: number | null
  active: boolean
  version: number
}
export type StaffLeave = {
  id: string
  employeeId: string
  employee: string
  type: string
  from: string
  to: string
  half: boolean
  days: number
  reason: string
  status: LeaveStatus
  version: number
  mine: boolean
}
export type StaffLeaveList = {
  today: string
  year: number
  types: LeaveType[]
  staff: { id: string; name: string; code: string }[]
  // Working days used or requested this year, by person and type.
  used: { employeeId: string; typeId: string; days: number }[]
  requests: StaffLeave[]
}
export type StaffRegister = {
  today: string
  day: string
  closed: string | null
  version: number
  staff: {
    employeeId: string
    name: string
    code: string
    status: StaffStatus | null
    // Approved leave that day, such as "Casual leave, half day".
    leave: string | null
    fullLeave: boolean
  }[]
}
export type Payslip = {
  employeeId: string
  name: string
  code: string
  designation: string
  // As they were when the payslip was made. Payslips from before December 2026 have neither.
  department?: string
  branchId?: string | null
  month: string
  monthDays: number
  // Days paid, after unpaid days and any days before joining or after leaving.
  payDays: number
  unpaidDays: number
  lines: SalaryLine[]
  gross: number
  deductions: number
  net: number
}
export type Salary = { starts: string; lines: SalaryLine[]; version: number }
export type PayRunState = 'Ready to post' | 'Posted' | 'Paid'
export type Payroll = {
  month: string
  currentMonth: string
  // HR managers limited to some branches cannot finalise, because a payroll covers the whole school.
  wholeSchool: boolean
  run: { id: string; state: PayRunState } | null
  slips: Payslip[]
  // People working that month who have no salary yet.
  missing: { employeeId: string; name: string }[]
  // Past working days without an attendance mark, counted as worked.
  unmarked: number
  salaries: { employeeId: string; name: string; code: string; history: Salary[] }[]
}
export type PayRun = {
  id: string
  month: string
  employees: number
  gross: number
  deductions: number
  net: number
  // Null is for staff who work at every branch.
  branches: { branch: string | null; gross: number }[]
  state: PayRunState
  voucher: string | null
  paymentVoucher: string | null
}
export type PayRunList = { today: string; runs: PayRun[] }
export type MyStaffRecord = {
  today: string
  employee: StaffMember | null
  manager: string | null
  details: StaffDetailsCommand | null
  pay: MaskedPayDetails | null
  records: StaffRecords | null
  types: LeaveType[]
  used: { typeId: string; days: number }[]
  requests: StaffLeave[]
  attendance: { day: string; status: StaffStatus }[]
  payslips: Payslip[]
}
