import { z } from 'zod'
import { contactPhone, login } from './crm'
import { schoolCode, schoolId } from './schools'

// The company that runs CampusWeave is a tenant of its own with this ID. No school may use it.
export const platformSchool = 'platform'
export const platformRoles = ['Owner', 'Manager', 'Viewer'] as const
export type PlatformRole = (typeof platformRoles)[number]
export const accountStates = ['Trial', 'Active', 'Paused', 'Closed'] as const
export type AccountState = (typeof accountStates)[number]
export const invoiceMonths = [1, 3, 6, 12] as const
export const invoiceMethods = ['Bank transfer', 'UPI', 'Cheque', 'Card', 'Cash'] as const

const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n]*$/)
const title = line(120).min(2)
const version = z.number().int().positive()
const paise = (max: number) => z.number().int().min(0).max(max)
const phone = z.union([z.literal(''), contactPhone])
const email = z.union([z.literal(''), z.email('Enter a full email address.').max(200)])

export const newSchool = z.strictObject({
  id: schoolId.refine((x) => x !== platformSchool, 'Choose another ID for this school.'),
  name: title,
  code: schoolCode,
  admin: title,
  city: line(80),
  phone,
  email,
  planId: z.uuid().nullable(),
  // Nothing means no trial: the school goes straight to its own server and gets no sign-in here.
  trialDays: z.number().int().min(1).max(180).nullable(),
})
// The password is shown once. Nobody can read it again. Without a trial there is no account here.
export type SchoolAdded = {
  school: string
  account: { login: string; password: string } | null
}
export const schoolAccountCommand = z.strictObject({
  version,
  planId: z.uuid().nullable(),
  discount: z.number().int().min(0).max(100),
  trialEnds: z.iso.date().nullable(),
  manager: login.nullable(),
  contact: line(120),
  phone,
  email,
  city: line(80),
  note: z.string().trim().max(1000),
})
export const accountStateCommand = z.strictObject({
  version,
  status: z.enum(['Active', 'Paused', 'Closed']),
  reason: z.string().trim().max(300),
})
export const planCommand = z.strictObject({
  id: z.uuid(),
  // 0 for a new plan.
  version: z.number().int().min(0),
  name: line(40).min(2),
  about: line(160),
  base: paise(100000000),
  perStudent: paise(1000000),
  studentLimit: z.number().int().min(1).max(100000).nullable(),
  active: z.boolean(),
})
export const invoiceCommand = z.strictObject({
  id: z.uuid(),
  school: schoolId,
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),
  months: z.union([z.literal(1), z.literal(3), z.literal(6), z.literal(12)]),
})
export const invoicePaid = z.strictObject({
  paid: z.iso.date(),
  method: z.enum(invoiceMethods),
  reference: line(80),
})
export const activityQuery = z.coerce.number().int().positive().optional().catch(undefined)
export const operatorCommand = z.strictObject({
  login,
  name: line(80).min(2),
  role: z.enum(platformRoles),
  active: z.boolean(),
  // Empty keeps the password of someone who has one.
  password: z.union([z.literal(''), z.string().min(12).max(128)]),
})
export const platformSettingsCommand = z.strictObject({
  version,
  company: line(120),
  address: line(300),
  gstin: line(15)
    .toUpperCase()
    .regex(
      /^(\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z])?$/,
      'Check the GSTIN. It has 15 characters.',
    ),
  gst: z.number().int().min(0).max(28),
  trialDays: z.number().int().min(1).max(180),
  dueDays: z.number().int().min(0).max(90),
})

export type PlatformSettings = z.infer<typeof platformSettingsCommand>
export type PlatformPlan = z.infer<typeof planCommand> & { schools: number }
// Counts only. The company never sees who a school's students, parents or staff are.
export type SchoolAccount = {
  school: string
  name: string
  codes: string[]
  status: AccountState
  reason: string
  plan: { id: string; name: string; studentLimit: number | null } | null
  discount: number
  // What the school pays a month at its size today, in paise and before GST.
  monthly: number
  trialEnds: string | null
  // Added without a trial. Its people and records are on its own server, so the counts below stay at 0.
  ownServer: boolean
  // Whether it has a place on a server under Deployments yet.
  placed: boolean
  manager: string | null
  managerName: string | null
  contact: string
  phone: string
  email: string
  city: string
  note: string
  joined: string | null
  version: number
  students: number
  staff: number
  families: number
  leads: number
  branches: number
  bytes: number
  activeWeek: number
  activeMonth: number
  seen: string | null
}
export type Growth = {
  joined: { month: string; count: number }[]
  signIns: { day: string; count: number }[]
}
export type PlatformInvoice = {
  id: string
  number: string
  school: string
  schoolName: string
  month: string
  months: number
  plan: string
  students: number
  base: number
  perStudent: number
  discount: number
  amount: number
  gst: number
  tax: number
  total: number
  issued: string
  due: string
  overdue: boolean
  status: 'Issued' | 'Paid' | 'Cancelled'
  paid: string | null
  method: string | null
  reference: string
}
export type PlatformLogEntry = {
  id: number
  at: string
  actor: string
  school: string | null
  schoolName: string | null
  action: string
}
export type PlatformOverview = {
  role: PlatformRole
  schools: SchoolAccount[]
  growth: Growth
  activity: PlatformLogEntry[]
  unpaid: { count: number; amount: number; overdue: number }
  // The day in India, so trials and due dates read the same for everyone.
  today: string
}
export type SchoolDetail = {
  account: SchoolAccount
  growth: Growth
  // Which optional services are set up. Never the keys.
  connected: { name: string; provider: string | null }[]
  // The server it runs on, once someone has said so on the Deployments page.
  server: { name: string; release: string | null } | null
  invoices: PlatformInvoice[]
  activity: PlatformLogEntry[]
}
export type PlatformOperator = {
  login: string
  name: string
  role: PlatformRole
  active: boolean
  twoStep: boolean
  seen: string | null
  schools: number
}
