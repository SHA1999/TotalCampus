import { z } from 'zod'
import { costBranchId } from './branches'
import { billStatuses, paymentMethods, type BillStatus } from './finance'

export const purchaseKinds = ['Stock', 'Asset', 'Expense'] as const
export type PurchaseKind = (typeof purchaseKinds)[number]
// Accounts that mirror other records, so a manual journal cannot use them.
export const controlledAccounts: Record<string, string> = {
  '1200': 'Fees receivable changes through fee bills and payments.',
  '1300': 'Stock in hand changes through supplier bills and stock entries.',
  '1500': 'Furniture and equipment changes through supplier bills and the asset register.',
  '1590': 'Accumulated depreciation changes through the asset register.',
  '2000': 'Accounts payable changes through supplier bills and payments.',
  '2200': 'Salaries payable changes through payroll.',
}

const id = z.uuid().toLowerCase()
const version = z.number().int().nonnegative()
const name = z.string().trim().min(2).max(80)
const reason = z.string().trim().min(3).max(200)
const date = z.iso.date()
const account = z.string().regex(/^\d{4}$/)
const quantity = z.number().int().min(1).max(1_000_000)
// Prices include GST, because it is part of what the school pays.
const rate = z.number().int().min(1).max(1_000_000_000)
const money = z.number().int().max(100_000_000_000)
const month = z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/)

// Version 0 creates the record.
export const supplierCommand = z.strictObject({
  id,
  name,
  phone: z.string().trim().max(20),
  email: z.union([z.literal(''), z.email().max(120)]),
  active: z.boolean(),
  version,
})
export const stockItemCommand = z.strictObject({
  id,
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9/-]{0,19}$/),
  name,
  unit: z.string().trim().min(1).max(20),
  reorderAt: z.number().int().min(0).max(1_000_000),
  active: z.boolean(),
  version,
})
const line = { quantity, rate }
const purchaseLine = z.discriminatedUnion('kind', [
  z.strictObject({ ...line, kind: z.literal('Stock'), itemId: id }),
  z.strictObject({ ...line, kind: z.literal('Asset'), name }),
  z.strictObject({ ...line, kind: z.literal('Expense'), name, account }),
])
export const orderCommand = z.strictObject({
  id,
  supplierId: id,
  ordered: date,
  expected: date.nullable(),
  branchId: costBranchId,
  lines: z.array(purchaseLine).min(1).max(20),
})
export const supplierBillCommand = z.strictObject({
  id,
  supplierId: id,
  orderId: id.nullable(),
  // A bill takes the branch of its order, when that has one.
  branchId: costBranchId,
  billNo: z.string().trim().min(1).max(40),
  posted: date,
  due: date,
  lines: z
    .array(
      z.union([
        // Takes the item or account from the order.
        z.strictObject({ ...line, orderLine: z.number().int().min(1).max(20) }),
        purchaseLine,
      ]),
    )
    .min(1)
    .max(20),
})
// A bill from before the school started here. Its goods are already in the accounts, if anywhere.
export const previousBillCommand = z.strictObject({
  id,
  supplierId: id,
  billNo: z.string().trim().min(1).max(40),
  amount: money.min(1),
  posted: date,
  due: date,
  branchId: costBranchId,
})
export const supplierPaymentCommand = z.strictObject({
  id,
  posted: date,
  amount: money.min(1),
  method: z.enum(paymentMethods),
  reference: z.string().trim().max(80),
})
export const supplierBillQuery = z.strictObject({
  q: z.string().trim().max(80).default(''),
  status: z.enum(['All', 'Open', ...billStatuses]).default('Open'),
  page: z.coerce.number().int().min(0).max(100_000).default(0),
})
export const stockIssueCommand = z.strictObject({
  id,
  posted: date,
  quantity,
  to: name,
  account,
  branchId: costBranchId,
})
export const stockCountCommand = z.strictObject({
  id,
  posted: date,
  // The quantity on screen, so a change since then is not overwritten.
  expected: z.number().int().min(0),
  counted: z.number().int().min(0).max(1_000_000),
  // The cost of one, needed when there is no stock to take an average from.
  rate: rate.nullable(),
  note: reason,
  branchId: costBranchId,
})
export const assetCommand = z.strictObject({
  id,
  name,
  location: z.string().trim().max(80),
  acquired: date,
  posted: date,
  cost: money.min(1),
  // Depreciation charged before the asset was entered here.
  opening: money.min(0),
  branchId: costBranchId,
  salvage: money.min(0),
  life: z.number().int().min(1).max(600).nullable(),
})
export const assetDetails = z.strictObject({
  // Left out, the asset stays where it is.
  branchId: costBranchId,
  name,
  location: z.string().trim().max(80),
  salvage: money.min(0),
  life: z.number().int().min(1).max(600).nullable(),
  version: z.number().int().positive(),
})
export const disposalCommand = z.discriminatedUnion('how', [
  z.strictObject({ id, how: z.literal('Scrapped'), posted: date, version }),
  z.strictObject({
    id,
    how: z.literal('Sold'),
    posted: date,
    proceeds: money.min(1),
    method: z.enum(paymentMethods),
    version,
  }),
])
export const assetQuery = z.strictObject({ month: month.optional() })
// The figures on screen, so a change since then is not posted unseen.
export const depreciationCommand = z.strictObject({
  id,
  month,
  assets: z.number().int().positive(),
  total: money.min(1),
})

export type SupplierCommand = z.input<typeof supplierCommand>
export type StockItemCommand = z.input<typeof stockItemCommand>
export type PurchaseLine = z.input<typeof purchaseLine>
export type OrderCommand = z.input<typeof orderCommand>
export type SupplierBillCommand = z.input<typeof supplierBillCommand>
export type PreviousBillCommand = z.input<typeof previousBillCommand>
export type SupplierPaymentCommand = z.input<typeof supplierPaymentCommand>
export type StockIssueCommand = z.input<typeof stockIssueCommand>
export type StockCountCommand = z.input<typeof stockCountCommand>
export type AssetCommand = z.input<typeof assetCommand>
export type AssetDetails = z.input<typeof assetDetails>
export type DisposalCommand = z.input<typeof disposalCommand>
export type DepreciationCommand = z.input<typeof depreciationCommand>

export type Supplier = SupplierCommand & { outstanding: number }
export type OrderState = 'Ordered' | 'Part received' | 'Received' | 'Closed' | 'Cancelled'
export type PurchaseOrder = {
  id: string
  voucher: string
  supplierId: string
  supplier: string
  ordered: string
  expected: string | null
  branch: string | null
  state: OrderState
  total: number
  lines: {
    line: number
    kind: PurchaseKind
    name: string
    unit: string | null
    quantity: number
    received: number
    rate: number
  }[]
}
export type SupplierBill = {
  id: string
  voucher: string
  supplier: string
  billNo: string
  posted: string
  due: string
  amount: number
  paid: number
  outstanding: number
  status: BillStatus
  // Null is shared by the whole school.
  branch: string | null
}
export type Purchasing = {
  today: string
  suppliers: Supplier[]
  items: { id: string; code: string; name: string; unit: string }[]
  accounts: { code: string; name: string }[]
  orders: PurchaseOrder[]
  bills: SupplierBill[]
  summary: { outstanding: number; overdue: number; orders: number }
  total: number
  pageSize: number
}
export type SupplierBillDetail = SupplierBill & {
  today: string
  order: string | null
  // Owed from before the school started here.
  previous: boolean
  lines: {
    kind: PurchaseKind | 'Previous'
    name: string
    unit: string | null
    quantity: number
    rate: number
  }[]
  payments: {
    id: string
    voucher: string
    method: string
    reference: string
    posted: string
    amount: number
    reversed: boolean
  }[]
}
export type StockItem = StockItemCommand & {
  quantity: number
  value: number
  low: boolean
  // Set for uniforms and books, which are edited where they are sold.
  sold: boolean
}
export type Stock = {
  today: string
  items: StockItem[]
  accounts: { code: string; name: string }[]
}
export type StockMovement = {
  id: string
  kind: 'Opening' | 'Purchase' | 'Issue' | 'Count' | 'Reversal' | 'Sale' | 'Return'
  posted: string
  quantity: number
  value: number
  balance: number
  note: string
  voucher: string | null
  // Who recorded it.
  actor: string | null
  reversed: boolean
  // True for the newest entry, when it can be undone from stock.
  undoable: boolean
}
export type SchoolAsset = {
  id: string
  code: string
  name: string
  location: string
  acquired: string
  cost: number
  salvage: number
  life: number | null
  depreciated: number
  // Depreciation posted here fixes the life and end value.
  posted: boolean
  status: 'In use' | 'Sold' | 'Scrapped'
  disposed: string | null
  proceeds: number | null
  supplier: string | null
  branch: string | null
  version: number
}
export type AssetRegister = {
  today: string
  month: string
  assets: SchoolAsset[]
  due: { id: string; code: string; name: string; amount: number }[]
  runs: {
    id: string
    month: string
    assets: number
    total: number
    voucher: string
    undoable: boolean
  }[]
}
