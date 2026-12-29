import { z } from 'zod'
import type { PaymentGateway } from './payments'
import { branchId, costBranchId, sharedBranch } from './branches'
import { gradeNumber } from './classes'

export const accountTypes = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'] as const
export const paymentMethods = ['Cash', 'UPI', 'Bank transfer', 'Cheque'] as const
export const billStatuses = ['Unpaid', 'Part paid', 'Paid', 'Overdue', 'Cancelled'] as const
export type AccountType = (typeof accountTypes)[number]
export type BillStatus = (typeof billStatuses)[number]

// The rates a school meets. 0 also covers what is exempt, such as tuition.
export const gstRates = [0, 5, 18] as const
export const gstRate = z.number().int().min(0).max(40).default(0)
// The GST inside an amount that includes it. CGST and SGST are half each, so it is an even number of paise.
export const gstInside = (amount: number, rate: number) =>
  2 * Math.round((amount * rate) / (2 * (100 + rate)))

const requestId = z.uuid().toLowerCase()
const code = z.string().regex(/^\d{4}$/)
const name = z.string().trim().min(2).max(80)
const reason = z.string().trim().min(3).max(200)
const version = z.number().int().positive()
const side = z.number().int().min(0).max(100_000_000_000)

export const accountCommand = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), code, name, type: z.enum(accountTypes) }),
  z.strictObject({ action: z.literal('update'), code, name, active: z.boolean(), version }),
])
export const journalCommand = z.strictObject({
  requestId,
  posted: z.iso.date(),
  memo: z.string().trim().min(3).max(200),
  lines: z
    .array(
      z
        .strictObject({ account: code, debit: side, credit: side, branchId: costBranchId })
        .refine((line) => (line.debit === 0) !== (line.credit === 0)),
    )
    .min(2)
    .max(40),
})
export const reversalCommand = z.strictObject({ requestId, reason })
export const closeYearCommand = z.strictObject({ requestId })
const instalment = z.strictObject({
  label: z.string().trim().min(1).max(60),
  due: z.iso.date(),
  // Basis points of the plan total. The shares add up to 10000.
  share: z.number().int().min(1).max(10_000),
})
export const feePlanCommand = z.strictObject({
  id: requestId,
  year: z.number().int().min(2000).max(2100),
  grade: gradeNumber,
  // One branch, or every branch when empty.
  branchId: z.uuid().toLowerCase().nullable().default(null),
  name,
  items: z
    .array(
      z.strictObject({
        name,
        account: code,
        amount: z.number().int().min(1).max(100_000_000),
        gst: gstRate,
        // Uniforms or books that each student collects for this charge.
        goods: z
          .array(
            z.strictObject({
              productId: z.uuid().toLowerCase(),
              quantity: z.number().int().min(1).max(100),
            }),
          )
          .max(20)
          .default([])
          .refine((list) => new Set(list.map((x) => x.productId)).size === list.length, {
            message: 'List each uniform or book once in a charge.',
          }),
      }),
    )
    .min(1)
    .max(20),
  instalments: z
    .array(instalment)
    .max(12)
    .default([])
    .refine((list) => !list.length || list.reduce((sum, x) => sum + x.share, 0) === 10_000, {
      message: 'Instalment shares must add up to 100%.',
    }),
  lateFee: z.number().int().min(1).max(10_000_000).nullable().default(null),
  lateAfter: z.number().int().min(0).max(365).default(0),
})
export const feePlanStatus = z.strictObject({ active: z.boolean(), version })
export const issueBills = z.strictObject({
  requestId,
  label: z.string().trim().min(1).max(60),
  posted: z.iso.date(),
  due: z.iso.date(),
  // Bill one instalment of the plan. Its label and due date replace the ones above.
  instalment: z.number().int().min(1).max(12).optional(),
  // Bill every instalment at once, each with its own name and due date.
  all: z.literal(true).optional(),
})
// Shares that differ by no more than their rounding stand for equal parts.
export const equalShares = (shares: number[]) =>
  shares.length > 1 && Math.max(...shares) - Math.min(...shares) <= 1
// The terms that students pay in, in place of what they are billed for a plan now.
export const mostTerms = 12
export const termsCommand = z.strictObject({
  requestId,
  // The amount is what the person saw. It is refused when the student's bills changed meanwhile.
  students: z
    .array(
      z.strictObject({
        enrolmentId: z.uuid().toLowerCase(),
        amount: z.number().int().min(1).max(100_000_000_000),
      }),
    )
    .min(1)
    .max(200)
    .refine((list) => new Set(list.map((x) => x.enrolmentId)).size === list.length),
  terms: z
    .array(
      z.strictObject({
        label: z.string().trim().min(1).max(60),
        due: z.iso.date(),
        // Each term takes its part of the sum of the weights: basis points for a class, paise for one student.
        weight: z.number().int().min(1).max(100_000_000_000),
      }),
    )
    .min(1)
    .max(mostTerms),
})
export const feeReminderCommand = z.strictObject({
  bills: z.array(z.uuid().toLowerCase()).min(1).max(2000),
})
export const feePaperKinds = ['bill', 'receipt'] as const
export type FeePaperKind = (typeof feePaperKinds)[number]
// What a student owed before the school started here. It is not income of this year.
export const previousDuesLabel = 'Previous dues'
export const previousDueCommand = z.strictObject({
  requestId,
  studentId: z.uuid().toLowerCase(),
  label: z.string().trim().min(1).max(60),
  amount: z.number().int().min(1).max(10_000_000_000),
  posted: z.iso.date(),
  due: z.iso.date(),
})
export const lateFeeCommand = z.strictObject({ requestId, posted: z.iso.date() })
export const receiptCommand = z
  .strictObject({
    requestId,
    posted: z.iso.date(),
    method: z.enum(paymentMethods),
    reference: z.string().trim().max(80),
    amount: z.number().int().min(1).max(2_000_000_000),
    allocations: z
      .array(z.strictObject({ bill: z.uuid().toLowerCase(), amount: z.number().int().min(1) }))
      .min(1)
      .max(20),
  })
  .refine((c) => c.allocations.reduce((sum, x) => sum + x.amount, 0) === c.amount, {
    message: 'The amounts for each bill must add up to the amount received.',
  })
  .refine((c) => new Set(c.allocations.map((x) => x.bill)).size === c.allocations.length)
export const refundCommand = z.strictObject({
  requestId,
  scope: z.enum(['Full', 'Advance']),
  reason,
})
export const familyPayCommand = z.strictObject({
  requestId,
  bills: z.array(z.uuid().toLowerCase()).min(1).max(60),
})
export const checkoutResult = z.strictObject({
  // Razorpay gives the browser both. For Cashfree the server asks the provider instead.
  payment: z
    .string()
    .regex(/^pay_[A-Za-z0-9]{6,40}$/)
    .optional(),
  signature: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
})
export const sandboxOutcome = z.strictObject({ outcome: z.enum(['success', 'failure']) })
export const feeReportQuery = z.strictObject({
  from: z.iso.date(),
  to: z.iso.date(),
})
export const studentBillsQuery = z.strictObject({ q: z.string().trim().min(2).max(80) })
const settlement = {
  requestId,
  posted: z.iso.date(),
  amount: z.number().int().min(1).max(2_000_000_000),
}
export const settleBill = z.discriminatedUnion('kind', [
  z.strictObject({
    ...settlement,
    kind: z.literal('Payment'),
    method: z.enum(paymentMethods),
    reference: z.string().trim().max(80),
  }),
  z.strictObject({ ...settlement, kind: z.literal('Concession'), reason }),
])
const page = z.coerce.number().int().min(0).max(100_000).default(0)
const year = z.coerce.number().int().min(2000).max(2100)
export const billQuery = z.strictObject({
  q: z.string().trim().max(80).default(''),
  status: z.enum(['All', 'Open', ...billStatuses]).default('All'),
  page,
})
// Days inside the financial year. Without them, the whole year counts.
const period = { from: z.iso.date().optional(), to: z.iso.date().optional() }
export const ledgerQuery = z.strictObject({ year: year.optional(), ...period })
export const journalQuery = z.strictObject({
  year,
  account: code.optional(),
  branch: z.union([z.literal(sharedBranch), branchId]).optional(),
  q: z.string().trim().max(80).default(''),
  ...period,
  page,
})

export type AccountCommand = z.input<typeof accountCommand>
export type JournalCommand = z.input<typeof journalCommand>
export type FeePlanCommand = z.input<typeof feePlanCommand>
export type IssueBills = z.input<typeof issueBills>
export type TermsCommand = z.input<typeof termsCommand>
export type FeeReminderCommand = z.input<typeof feeReminderCommand>
export type PreviousDueCommand = z.input<typeof previousDueCommand>
export type SettleBill = z.input<typeof settleBill>
export type ReceiptCommand = z.input<typeof receiptCommand>
export type RefundCommand = z.input<typeof refundCommand>

export type LedgerAccount = {
  code: string
  name: string
  type: AccountType
  system: boolean
  active: boolean
  version: number
  opening: number
  debit: number
  credit: number
  // Movement in the year before any closing entry, for income and expenditure.
  result: number
}
export type Ledger = {
  year: number
  // The days that the amounts cover.
  from: string
  to: string
  currentYear: number
  today: string
  years: { year: number; closed: boolean; entries: number }[]
  accounts: LedgerAccount[]
  // Income as a plus and expenses as a minus, by branch. Null is shared. Empty with one branch.
  results: { account: string; branch: string | null; amount: number }[]
}
export type JournalEntry = {
  id: string
  voucher: string
  posted: string
  kind: string
  memo: string
  // Who posted it.
  actor: string | null
  reversed: boolean
  reverses: string | null
  lines: {
    account: string
    name: string
    student: string | null
    // Null is shared by the whole school.
    branch: string | null
    debit: number
    credit: number
  }[]
}
export type Journal = { entries: JournalEntry[]; total: number; pageSize: number }

export type FeePlan = {
  id: string
  year: number
  grade: number
  // Null is for every branch.
  branchId: string | null
  name: string
  active: boolean
  version: number
  total: number
  students: number
  items: {
    name: string
    account: string
    amount: number
    gst: number
    goods: { productId: string; name: string; quantity: number }[]
  }[]
  instalments: { line: number; label: string; due: string; share: number }[]
  lateFee: number | null
  lateAfter: number
}
export type FeeBill = {
  id: string
  voucher: string
  student: string
  admissionNo: string
  grade: number
  label: string
  issued: string
  due: string
  amount: number
  paid: number
  conceded: number
  outstanding: number
  status: BillStatus
}
// What one student is billed for a plan, and what of it can still be put in other terms.
export type TermStudent = {
  enrolmentId: string
  studentId: string
  student: string
  admissionNo: string
  section: string | null
  bills: (Pick<
    FeeBill,
    'id' | 'voucher' | 'label' | 'due' | 'amount' | 'paid' | 'conceded' | 'outstanding' | 'status'
  > & { lateFee: boolean })[]
  // Nothing of the plan is billed yet.
  unbilled: boolean
  // The unpaid bills, or the plan itself before it is billed. 0 when all is paid or part paid.
  open: number
  // The names of bills that stay as they are, which a new term cannot use again.
  kept: string[]
  reminded: string | null
}
export type TermFees = {
  today: string
  plan: Pick<FeePlan, 'id' | 'name' | 'year' | 'grade' | 'active' | 'total' | 'instalments'>
  students: TermStudent[]
}
// How many families a reminder went to, had one today already, or cannot be reached by any alert.
export type FeeReminders = { sent: number; already: number; unreachable: number }
export type StudentFees = { today: string; bills: FeeBill[] }
export type Billing = {
  today: string
  plans: FeePlan[]
  accounts: { code: string; name: string }[]
  // Uniforms and books that a new plan can include.
  products: { id: string; name: string }[]
  summary: { billed: number; paid: number; conceded: number; outstanding: number; overdue: number }
  ageing: { label: string; amount: number }[]
  bills: FeeBill[]
  total: number
  pageSize: number
}
export type FeePayment = {
  id: string
  voucher: string
  // Set when one receipt settled several bills.
  receipt: string | null
  kind: 'Payment' | 'Concession'
  method: string | null
  reference: string
  posted: string
  amount: number
  reversed: boolean
}
// Uniforms or books on a bill, with the sizes to choose from and those already handed over.
export type BillGoods = {
  id: string
  name: string
  quantity: number
  handed: number
  itemId: string | null
  sizes: { id: string; size: string; quantity: number; active: boolean; out: number }[]
}
export type BillDetail = FeeBill & {
  school: string
  today: string
  admission: boolean
  // The tax is part of the amount.
  items: { name: string; amount: number; gst: number; tax: number }[]
  goods: BillGoods[]
  payments: FeePayment[]
}

export type OpenBill = {
  id: string
  voucher: string
  student: string
  studentId: string
  admissionNo: string
  label: string
  due: string
  outstanding: number
}
export type PaymentOrder = {
  id: string
  gateway: PaymentGateway
  gatewayOrder: string
  gatewayPayment: string | null
  amount: number
  status: 'Created' | 'Paid' | 'Failed' | 'Review' | 'Refunded'
  note: string
  createdBy: string
  created: string
  receipt: string | null
  advance: number
  advanceRefunded: number
  bills: { bill: string; label: string; student: string; amount: number }[]
  refunds: { scope: 'Full' | 'Advance'; amount: number; status: string; created: string }[]
}
export type FeeReport = {
  from: string
  to: string
  days: { day: string; method: string; receipts: number; amount: number }[]
  receipts: {
    voucher: string
    // Names the receipt for its PDF. An admission fee has none until the student has a bill.
    payment: string | null
    posted: string
    method: string
    reference: string
    amount: number
    students: string
  }[]
  refunds: number
  // Bills issued in these dates that carry GST, by rate. Cancelled bills are left out.
  gst: { rate: number; bills: number; amount: number; tax: number }[]
  defaulters: {
    studentId: string
    student: string
    admissionNo: string
    grade: number
    guardian: string
    phone: string
    bills: number
    overdue: number
    oldestDue: string
    days: number
    billIds: string[]
  }[]
  orders: PaymentOrder[]
}
