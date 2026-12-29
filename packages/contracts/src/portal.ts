import { z } from 'zod'
import type { PaymentGateway } from './payments'
import type { Notice } from './services'
import type { ReportCard } from './exams'
import type { LearnerWork } from './learning'
import { registerDay } from './schoolDay'

export const familyLeaveCommand = z.strictObject({
  id: z.uuid().toLowerCase(),
  from: registerDay,
  to: registerDay,
  reason: z.string().trim().min(3).max(200),
})
// One request for several children. Each child gets a leave of their own, and all are saved or none.
export const familyLeavesCommand = familyLeaveCommand.omit({ id: true }).extend({
  children: z
    .array(z.strictObject({ studentId: z.uuid().toLowerCase(), id: z.uuid().toLowerCase() }))
    .min(1)
    .max(20)
    .refine(
      (all) =>
        new Set(all.map((x) => x.studentId)).size === all.length &&
        new Set(all.map((x) => x.id)).size === all.length,
      'Choose each child once.',
    ),
})
export type FamilyLeavesCommand = z.input<typeof familyLeavesCommand>
export const familyLeaveCancel = z.strictObject({ version: z.number().int().positive() })
export type FamilyLeaveCommand = z.input<typeof familyLeaveCommand>

// Sign-ins with a family role, for linking to a guardian or student.
export type PortalLogin = {
  login: string
  name: string
  role: 'Parent' | 'Student'
}

export type FamilyChild = {
  id: string
  name: string
  // Null when students open their own record.
  relationship: string | null
  admissionNo: string
  enrolmentId: string
  // False once the student has left. The latest year is shown.
  active: boolean
  year: number | null
  grade: number
  section: string | null
  roll: number | null
  // Named only when the children of a family study at different branches.
  branch: string | null
}
export type Family = { today: string; children: FamilyChild[]; notices: Notice[] }

type AttendanceMark = 'Present' | 'Absent' | 'Late' | 'Half day' | 'Leave'
export type FamilyLeave = {
  id: string
  from: string
  to: string
  reason: string
  status: 'Pending' | 'Approved' | 'Rejected' | 'Cancelled'
  version: number
  mine: boolean
}
export type FamilyBill = {
  id: string
  label: string
  issued: string
  due: string
  // All amounts are in paise.
  amount: number
  paid: number
  conceded: number
  outstanding: number
  items: { name: string; amount: number }[]
  payments: {
    id: string
    kind: 'Payment' | 'Concession'
    method: string | null
    reference: string
    posted: string
    amount: number
  }[]
}
// What a parent wants to know about each child today. Children who left are not in it.
export type ChildToday = {
  id: string
  attendance: AttendanceMark | null
  percent: number | null
  // Homework and quizzes that are not handed in yet, and the one that is due first.
  waiting: number
  work: Pick<LearnerWork, 'id' | 'title' | 'subject' | 'kind' | 'handIn' | 'due'> | null
  paper: { exam: string; subject: string; held: string; starts: string } | null
}
export type FamilyToday = { today: string; children: ChildToday[] }
// The bills of every child of the family, in the order of the children.
export type FamilyBills = { id: string; bills: FamilyBill[] }[]
export type FamilyRecord = {
  attendance: { day: string; status: AttendanceMark }[]
  // Share of marked days attended. A half day counts as half.
  percent: number | null
  leave: FamilyLeave[]
  holidays: { day: string; name: string }[]
  days: number[]
  lessons: {
    weekday: number
    period: number
    starts: string
    ends: string
    subject: string
    teacher: string | null
    room: string | null
  }[]
  papers: {
    exam: string
    subject: string
    held: string
    starts: string
    ends: string
    maximum: number
  }[]
  reports: {
    examId: string
    exam: string
    year: number
    grade: number
    issue: number
    card: ReportCard
  }[]
  bills: FamilyBill[]
  services: {
    kind: 'Transport' | 'Hostel'
    name: string
    place: string
    contact: string
    phone: string
    starts: string
    stop: { name: string; pickup: string; drop: string } | null
  }[]
}

export type FamilyOrder = {
  id: string
  gateway: PaymentGateway
  amount: number
  status: 'Created' | 'Paid' | 'Failed' | 'Review' | 'Refunded'
  created: string
  paid: string | null
  refunded: number
  bills: { bill: string; amount: number }[]
}
// No gateway means that the school takes fees only at its office.
export type FamilyPayments = { gateway: PaymentGateway | null; orders: FamilyOrder[] }
// What the browser needs to open checkout for one order.
export type CheckoutOrder = {
  id: string
  gateway: PaymentGateway
  keyId: string
  // Cashfree's payment page opens with this.
  session: string | null
  live: boolean
  gatewayOrder: string
  amount: number
  school: string
}
