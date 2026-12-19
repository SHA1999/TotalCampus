import { z } from 'zod'

export const accountTypes = ['Asset', 'Liability', 'Equity', 'Income', 'Expense'] as const
export const paymentMethods = ['Cash', 'UPI', 'Bank transfer', 'Cheque'] as const
export const billStatuses = ['Unpaid', 'Part paid', 'Paid', 'Overdue', 'Cancelled'] as const
export type AccountType = (typeof accountTypes)[number]
export type BillStatus = (typeof billStatuses)[number]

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
        .strictObject({ account: code, debit: side, credit: side })
        .refine((line) => (line.debit === 0) !== (line.credit === 0)),
    )
    .min(2)
    .max(40),
})
export const reversalCommand = z.strictObject({ requestId, reason })
export const closeYearCommand = z.strictObject({ requestId })
export const feePlanCommand = z.strictObject({
  id: requestId,
  year: z.number().int().min(2000).max(2100),
  grade: z.number().int().min(1).max(12),
  name,
  items: z
    .array(
      z.strictObject({ name, account: code, amount: z.number().int().min(1).max(100_000_000) }),
    )
    .min(1)
    .max(20),
})
export const feePlanStatus = z.strictObject({ active: z.boolean(), version })
export const issueBills = z.strictObject({
  requestId,
  label: z.string().trim().min(1).max(60),
  posted: z.iso.date(),
  due: z.iso.date(),
})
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
export const ledgerQuery = z.strictObject({ year: year.optional() })
export const journalQuery = z.strictObject({ year, account: code.optional(), page })

export type AccountCommand = z.input<typeof accountCommand>
export type JournalCommand = z.input<typeof journalCommand>
export type FeePlanCommand = z.input<typeof feePlanCommand>
export type IssueBills = z.input<typeof issueBills>
export type SettleBill = z.input<typeof settleBill>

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
  currentYear: number
  today: string
  years: { year: number; closed: boolean; entries: number }[]
  accounts: LedgerAccount[]
}
export type JournalEntry = {
  id: string
  voucher: string
  posted: string
  kind: string
  memo: string
  actor: string | null
  reversed: boolean
  reverses: string | null
  lines: { account: string; name: string; student: string | null; debit: number; credit: number }[]
}
export type Journal = { entries: JournalEntry[]; total: number; pageSize: number }

export type FeePlan = {
  id: string
  year: number
  grade: number
  name: string
  active: boolean
  version: number
  total: number
  students: number
  items: { name: string; account: string; amount: number }[]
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
export type Billing = {
  today: string
  plans: FeePlan[]
  accounts: { code: string; name: string }[]
  summary: { billed: number; paid: number; conceded: number; outstanding: number; overdue: number }
  ageing: { label: string; amount: number }[]
  bills: FeeBill[]
  total: number
  pageSize: number
}
export type FeePayment = {
  id: string
  voucher: string
  kind: 'Payment' | 'Concession'
  method: string | null
  reference: string
  posted: string
  amount: number
  reversed: boolean
}
export type BillDetail = FeeBill & {
  school: string
  today: string
  admission: boolean
  items: { name: string; amount: number }[]
  payments: FeePayment[]
}
