import { randomUUID } from 'node:crypto'
import {
  id as validId,
  orderCommand,
  previousBillCommand,
  reversalCommand,
  supplierBillCommand,
  supplierBillQuery,
  supplierCommand,
  supplierPaymentCommand,
  type PurchaseKind,
  type PurchaseLine,
  type Purchasing,
  type SupplierBillDetail,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { costBranch, listBranches } from './branches'
import { conflict } from './conflict'
import {
  bank,
  checkPostingDate,
  digest,
  equipment,
  generalFund,
  lockLedger,
  payable,
  post,
  replayed,
  reserveNumbers,
  reverse,
  schoolToday,
  spendAccounts,
  stockInHand,
} from './ledger'
import { oddDueDate } from './previousDues'
import { move, undoMove } from './stock'

type Line = {
  kind: PurchaseKind
  itemId: string | null
  account: string
  name: string
  quantity: number
  rate: number
  orderLine: number | null
}
const key = (value: string) => validId.parse(value).toLowerCase()
const total = (lines: { quantity: number; rate: number }[]) =>
  lines.reduce((sum, line) => sum + line.quantity * line.rate, 0)

const billRows = (
  today: string,
) => sql`SELECT b.id,e.voucher,e.number,s.name AS supplier,b.bill_no AS "billNo",
    b.posted::text,b.due::text,b.amount::float8,x.paid::float8,x.outstanding::float8,b.entry_id,b.order_id,b.previous,b.branch_id AS branch,
    CASE WHEN x.cancelled THEN 'Cancelled' WHEN x.outstanding=0 THEN 'Paid' WHEN b.due<${today}::date THEN 'Overdue'
      WHEN x.paid>0 THEN 'Part paid' ELSE 'Unpaid' END AS status
  FROM campus.supplier_bills b JOIN campus.suppliers s ON (s.school_id,s.id)=(b.school_id,b.supplier_id)
  JOIN campus.supplier_balances x ON (x.school_id,x.bill_id)=(b.school_id,b.id)
  JOIN campus.journal_entries e ON (e.school_id,e.id)=(b.school_id,b.entry_id)`

// What has arrived against an order line, on bills that still stand.
const received = sql`coalesce((SELECT sum(x.quantity) FROM campus.supplier_bill_lines x
  JOIN campus.supplier_bills b ON (b.school_id,b.id)=(x.school_id,x.bill_id)
  WHERE (x.school_id,x.order_id,x.order_line)=(p.school_id,p.order_id,p.line) AND b.cancel_entry IS NULL),0)::int`

// Owed to suppliers, and the part that is past its due date.
export async function supplierTotals(tx: Tx, today: string) {
  const [row] = (
    await tx.execute(sql`SELECT coalesce(sum(x.outstanding),0)::float8 AS outstanding,
      coalesce(sum(x.outstanding) FILTER(WHERE b.due<${today}::date),0)::float8 AS overdue
      FROM campus.supplier_balances x JOIN campus.supplier_bills b ON (b.school_id,b.id)=(x.school_id,x.bill_id)`)
  ).rows
  return row as { outstanding: number; overdue: number }
}

export async function purchasing(tx: Tx, input: unknown): Promise<Purchasing> {
  await requireAccess(tx, 'fees')
  const { q, status, page } = supplierBillQuery.parse(input)
  const today = await schoolToday(tx)
  const pageSize = 12
  const { rows: suppliers } =
    await tx.execute(sql`SELECT s.id,s.name,s.phone,s.email,s.active,s.version,
      coalesce((SELECT sum(x.outstanding) FROM campus.supplier_balances x JOIN campus.supplier_bills b
        ON (b.school_id,b.id)=(x.school_id,x.bill_id) WHERE (b.school_id,b.supplier_id)=(s.school_id,s.id)),0)::float8 AS outstanding
    FROM campus.suppliers s ORDER BY s.active DESC,s.name,s.id`)
  const { rows: items } = await tx.execute(
    sql`SELECT id,code,name,unit FROM campus.stock_items WHERE active ORDER BY name,id`,
  )
  const { rows: orders } =
    await tx.execute(sql`SELECT o.id,o.voucher,o.supplier_id AS "supplierId",s.name AS supplier,o.branch_id AS branch,
      o.ordered::text,o.expected::text,l.lines,l.total::float8,
      CASE WHEN l.complete THEN 'Received' WHEN o.status<>'Open' THEN o.status
        WHEN l.started THEN 'Part received' ELSE 'Ordered' END AS state
    FROM campus.purchase_orders o JOIN campus.suppliers s ON (s.school_id,s.id)=(o.school_id,o.supplier_id)
    CROSS JOIN LATERAL (SELECT bool_and(r.received>=p.quantity) AS complete,bool_or(r.received>0) AS started,
        sum(p.quantity*p.rate) AS total,
        jsonb_agg(jsonb_build_object('line',p.line,'kind',p.kind,'name',p.name,'unit',i.unit,'quantity',p.quantity,
          'received',r.received,'rate',p.rate) ORDER BY p.line) AS lines
      FROM campus.purchase_order_lines p LEFT JOIN campus.stock_items i ON (i.school_id,i.id)=(p.school_id,p.item_id)
      CROSS JOIN LATERAL (SELECT ${received} AS received) r
      WHERE (p.school_id,p.order_id)=(o.school_id,o.id)) l
    ORDER BY (o.status='Open' AND NOT l.complete) DESC,o.ordered DESC,o.year DESC,o.number DESC LIMIT 200`)
  const summary = await supplierTotals(tx, today)
  const matches = sql`FROM (${billRows(today)}) b
    WHERE (${status}::text='All' OR b.status=${status} OR (${status}='Open' AND b.outstanding>0))
      AND strpos(lower(b.supplier||' '||b."billNo"||' '||b.voucher),lower(${q}))>0`
  const [{ total: count }] = (await tx.execute(sql`SELECT count(*)::int AS total ${matches}`)).rows
  const { rows: bills } =
    await tx.execute(sql`SELECT id,voucher,supplier,"billNo",posted,due,amount,paid,outstanding,status,branch ${matches}
      ORDER BY posted DESC,number DESC,id LIMIT ${pageSize} OFFSET ${page * pageSize}`)
  return {
    today,
    suppliers,
    items,
    accounts: await spendAccounts(tx),
    orders,
    bills,
    summary: {
      ...summary,
      orders: orders.filter((o) => ['Ordered', 'Part received'].includes(String(o.state))).length,
    },
    total: count,
    pageSize,
  } as unknown as Purchasing
}

export async function saveSupplier(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = supplierCommand.parse(input)
  await lockLedger(tx)
  const same =
    await tx.execute(sql`SELECT 1 FROM campus.suppliers WHERE id=${c.id} AND name=${c.name} AND phone=${c.phone}
    AND email=${c.email} AND active=${c.active} AND version IN (${c.version},${c.version + 1})`)
  if (same.rowCount) return { id: c.id }
  const taken = await tx.execute(
    sql`SELECT 1 FROM campus.suppliers WHERE lower(name)=lower(${c.name}) AND id<>${c.id}`,
  )
  if (taken.rowCount) throw new Problem(409, 'A supplier already uses this name.')
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.suppliers SET name=${c.name},phone=${c.phone},email=${c.email},active=${c.active},
        version=version+1 WHERE id=${c.id} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.suppliers(school_id,id,name,phone,email,active)
        VALUES(campus.school_ctx(),${c.id},${c.name},${c.phone},${c.email},${c.active}) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { id: c.id }
}

async function activeSupplier(tx: Tx, id: string) {
  const [row] = (await tx.execute(sql`SELECT name,active FROM campus.suppliers WHERE id=${id}`))
    .rows
  if (!row) throw missing()
  if (!row.active) throw invalid('This supplier is inactive. Choose an active supplier.')
  return String(row.name)
}

// Looks up each line's item and account, so a request cannot choose a controlled account.
async function readLines(tx: Tx, lines: PurchaseLine[]): Promise<Line[]> {
  const accounts = new Set((await spendAccounts(tx)).map((a) => a.code))
  const { rows } = await tx.execute(sql`SELECT id,name FROM campus.stock_items WHERE active`)
  const items = new Map(rows.map((row) => [String(row.id), String(row.name)]))
  return lines.map((line) => {
    const common = { quantity: line.quantity, rate: line.rate, orderLine: null }
    if (line.kind === 'Stock') {
      const name = items.get(line.itemId)
      if (!name) throw invalid('Choose an active stock item for every stock line.')
      return { ...common, kind: line.kind, itemId: line.itemId, account: stockInHand, name }
    }
    if (line.kind === 'Asset')
      return { ...common, kind: line.kind, itemId: null, account: equipment, name: line.name }
    if (!accounts.has(line.account)) throw invalid('Choose an active expense account.')
    return { ...common, kind: line.kind, itemId: null, account: line.account, name: line.name }
  })
}
function checkLines(lines: Line[]) {
  const items = lines.flatMap((line) => line.itemId ?? [])
  if (new Set(items).size !== items.length) throw invalid('Use each stock item once.')
  if (total(lines) > 100_000_000_000) throw invalid('The total is too large.')
  if (lines.reduce((sum, l) => sum + (l.kind === 'Asset' ? l.quantity : 0), 0) > 200)
    throw invalid('Add up to 200 assets at a time.')
}

export async function placeOrder(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = orderCommand.parse(input)
  const hash = digest('order', c)
  await lockLedger(tx)
  const [old] = (
    await tx.execute(sql`SELECT payload_hash FROM campus.purchase_orders WHERE id=${c.id}`)
  ).rows
  if (old) {
    if (old.payload_hash !== hash) throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  await activeSupplier(tx, c.supplierId)
  await checkPostingDate(tx, c.ordered)
  if (c.expected && c.expected < c.ordered)
    throw invalid('Choose a delivery date on or after the order date.')
  const lines = await readLines(tx, c.lines)
  checkLines(lines)
  const branch = await costBranch(tx, c.branchId)
  const n = await reserveNumbers(tx, 'Purchase order', c.ordered)
  await tx.execute(sql`INSERT INTO campus.purchase_orders(school_id,id,supplier_id,year,number,ordered,expected,actor,payload_hash,branch_id)
    VALUES(campus.school_ctx(),${c.id},${c.supplierId},${n.year},${n.first},${c.ordered},${c.expected},campus.user_ctx(),${hash},${branch})`)
  await tx.execute(sql`INSERT INTO campus.purchase_order_lines(school_id,order_id,line,kind,item_id,account,name,quantity,rate)
    SELECT campus.school_ctx(),${c.id}::uuid,x.n,x.l->>'kind',(x.l->>'itemId')::uuid,x.l->>'account',x.l->>'name',
      (x.l->>'quantity')::int,(x.l->>'rate')::bigint
    FROM jsonb_array_elements(${JSON.stringify(lines)}::jsonb) WITH ORDINALITY x(l,n)`)
  return { id: c.id }
}

async function orderLines(tx: Tx, order: string) {
  const { rows } =
    await tx.execute(sql`SELECT p.line,p.kind,p.item_id AS "itemId",p.account,p.name,p.quantity,${received} AS received
      FROM campus.purchase_order_lines p WHERE p.order_id=${order} ORDER BY p.line`)
  return rows as unknown as (Omit<Line, 'orderLine' | 'rate'> & {
    line: number
    received: number
  })[]
}

// Cancels an order that never arrived, or closes one that will not be completed.
export async function closeOrder(tx: Tx, value: string) {
  await requireAccess(tx, 'payment')
  const id = key(value)
  await lockLedger(tx)
  const [order] = (await tx.execute(sql`SELECT status FROM campus.purchase_orders WHERE id=${id}`))
    .rows
  if (!order) throw missing()
  if (order.status !== 'Open') return { ok: true }
  const lines = await orderLines(tx, id)
  if (lines.every((line) => line.received >= line.quantity))
    throw new Problem(409, 'Everything on this order has arrived.')
  const status = lines.some((line) => line.received) ? 'Closed' : 'Cancelled'
  await tx.execute(sql`UPDATE campus.purchase_orders SET status=${status} WHERE id=${id}`)
  return { ok: true }
}

async function billLines(
  tx: Tx,
  c: { orderId: string | null; supplierId: string; posted: string },
  input: (PurchaseLine | { orderLine: number; quantity: number; rate: number })[],
) {
  const waiting = new Map<number, Awaited<ReturnType<typeof orderLines>>[number]>()
  if (c.orderId) {
    const [order] = (
      await tx.execute(
        sql`SELECT status,supplier_id,ordered::text FROM campus.purchase_orders WHERE id=${c.orderId}`,
      )
    ).rows
    if (!order) throw missing()
    if (order.supplier_id !== c.supplierId) throw invalid('This order is from another supplier.')
    if (order.status !== 'Open') throw new Problem(409, 'This order is closed.')
    if (c.posted < String(order.ordered)) throw invalid('Choose a bill date on or after the order.')
    for (const line of await orderLines(tx, c.orderId)) waiting.set(line.line, line)
  }
  const lines: Line[] = []
  for (const line of input) {
    if ('kind' in line) {
      lines.push(...(await readLines(tx, [line])))
      continue
    }
    const from = waiting.get(line.orderLine)
    if (!from) throw invalid('Choose each line of this order once.')
    waiting.delete(line.orderLine)
    const left = from.quantity - from.received
    if (line.quantity > left)
      throw new Problem(409, `This order has ${left} of ${from.name} left to receive.`)
    const { kind, itemId, account, name } = from
    lines.push({ ...line, kind, itemId, account, name })
  }
  checkLines(lines)
  return lines
}

async function newBillNumber(tx: Tx, supplierId: string, billNo: string) {
  const [{ twice }] = (
    await tx.execute(sql`SELECT campus.supplier_bill_entered(${supplierId},${billNo}) AS twice`)
  ).rows
  if (twice) throw new Problem(409, 'This supplier’s bill number is already entered.')
}

// What the school already owed a supplier when it started here. It adds no stock, asset or expense.
export async function addPreviousBill(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = previousBillCommand.parse(input)
  const request = { id: c.id, hash: digest('previous supplier bill', c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id: c.id }
  const supplier = await activeSupplier(tx, c.supplierId)
  await checkPostingDate(tx, c.posted)
  if (oddDueDate(c.due, c.posted)) throw invalid('Check the year of the due date.')
  await newBillNumber(tx, c.supplierId, c.billNo)
  const branch = await costBranch(tx, c.branchId)
  const entry = await post(tx, {
    kind: 'Supplier bill',
    posted: c.posted,
    branch,
    memo: `${supplier}, bill ${c.billNo}, owed before the school started here`,
    lines: [
      { account: generalFund, debit: c.amount },
      { account: payable, credit: c.amount },
    ],
    request,
  })
  await tx.execute(sql`INSERT INTO campus.supplier_bills(school_id,id,supplier_id,bill_no,posted,due,amount,entry_id,previous,branch_id)
    VALUES(campus.school_ctx(),${c.id},${c.supplierId},${c.billNo},${c.posted},${c.due},${c.amount},${entry},true,${branch})`)
  await tx.execute(sql`INSERT INTO campus.supplier_bill_lines(school_id,bill_id,line,kind,account,name,quantity,rate)
    VALUES(campus.school_ctx(),${c.id},1,'Previous',${generalFund},'Balance from before',1,${c.amount})`)
  return { id: c.id }
}

// A bill follows its order. An order for the whole school can still arrive at one branch.
async function billBranch(
  tx: Tx,
  c: { orderId: string | null; branchId?: string | null },
): Promise<string | null> {
  const [order] = (
    await tx.execute(
      sql`SELECT branch_id AS branch FROM campus.purchase_orders WHERE id=${c.orderId}`,
    )
  ).rows
  if (!order?.branch) return costBranch(tx, order && c.branchId === undefined ? null : c.branchId)
  const branch = String(order.branch)
  if (c.branchId !== undefined && c.branchId !== branch) {
    const name = (await listBranches(tx)).find((b) => b.id === branch)?.name
    throw invalid(`This order is for ${name}, so its bill is too.`)
  }
  return branch
}

export async function addSupplierBill(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = supplierBillCommand.parse(input)
  const request = { id: c.id, hash: digest('supplier bill', c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id: c.id }
  const supplier = await activeSupplier(tx, c.supplierId)
  await checkPostingDate(tx, c.posted)
  if (c.due < c.posted) throw invalid('Choose a due date on or after the bill date.')
  const lines = await billLines(tx, c, c.lines)
  await newBillNumber(tx, c.supplierId, c.billNo)
  const amount = total(lines)
  const memo = `${supplier}, bill ${c.billNo}`
  const branch = await billBranch(tx, c)
  const entry = await post(tx, {
    kind: 'Supplier bill',
    posted: c.posted,
    memo,
    branch,
    lines: [
      ...lines.map((line) => ({ account: line.account, debit: line.quantity * line.rate })),
      { account: payable, credit: amount },
    ],
    request,
  })
  await tx.execute(sql`INSERT INTO campus.supplier_bills(school_id,id,supplier_id,order_id,bill_no,posted,due,amount,entry_id,branch_id)
    VALUES(campus.school_ctx(),${c.id},${c.supplierId},${c.orderId},${c.billNo},${c.posted},${c.due},${amount},${entry},${branch})`)
  await tx.execute(sql`INSERT INTO campus.supplier_bill_lines(school_id,bill_id,line,order_id,order_line,kind,item_id,account,name,quantity,rate)
    SELECT campus.school_ctx(),${c.id}::uuid,x.n,CASE WHEN x.l->>'orderLine' IS NOT NULL THEN ${c.orderId}::uuid END,
      (x.l->>'orderLine')::smallint,x.l->>'kind',(x.l->>'itemId')::uuid,x.l->>'account',x.l->>'name',
      (x.l->>'quantity')::int,(x.l->>'rate')::bigint
    FROM jsonb_array_elements(${JSON.stringify(lines)}::jsonb) WITH ORDINALITY x(l,n)`)
  for (const line of lines)
    if (line.itemId)
      await move(tx, {
        id: randomUUID(),
        itemId: line.itemId,
        kind: 'Purchase',
        posted: c.posted,
        quantity: line.quantity,
        value: line.quantity * line.rate,
        note: memo,
        billId: c.id,
        entry,
      })
  // One register entry for each unit. Its location and useful life are added later.
  await tx.execute(sql`INSERT INTO campus.assets(school_id,id,number,name,acquired,cost,bill_id,branch_id)
    SELECT campus.school_ctx(),gen_random_uuid(),
      campus.last_asset_number()+row_number() OVER (ORDER BY l.line,g),l.name,${c.posted}::date,l.rate,l.bill_id,${branch}::uuid
    FROM campus.supplier_bill_lines l CROSS JOIN LATERAL generate_series(1,l.quantity) g
    WHERE l.bill_id=${c.id} AND l.kind='Asset'`)
  return { id: c.id }
}

async function readBill(tx: Tx, id: string) {
  const [bill] = (
    await tx.execute(sql`SELECT * FROM (${billRows(await schoolToday(tx))}) b WHERE b.id=${id}`)
  ).rows
  if (!bill) throw missing()
  return bill
}

export async function supplierBill(tx: Tx, value: string): Promise<SupplierBillDetail> {
  await requireAccess(tx, 'fees')
  const id = key(value)
  const { entry_id, order_id, number, ...bill } = await readBill(tx, id)
  const { rows: lines } =
    await tx.execute(sql`SELECT l.kind,l.name,i.unit,l.quantity,l.rate::float8 FROM campus.supplier_bill_lines l
      LEFT JOIN campus.stock_items i ON (i.school_id,i.id)=(l.school_id,l.item_id) WHERE l.bill_id=${id} ORDER BY l.line`)
  const { rows: payments } =
    await tx.execute(sql`SELECT p.id,e.voucher,p.method,p.reference,p.posted::text,p.amount::float8,
      p.reversal_entry IS NOT NULL AS reversed FROM campus.supplier_payments p
      JOIN campus.journal_entries e ON (e.school_id,e.id)=(p.school_id,p.entry_id)
      WHERE p.bill_id=${id} ORDER BY p.posted,e.created,e.number`)
  const order = await tx.execute(
    sql`SELECT voucher FROM campus.purchase_orders WHERE id=${(order_id as string) ?? null}`,
  )
  return {
    ...bill,
    today: await schoolToday(tx),
    order: order.rows[0]?.voucher ?? null,
    lines,
    payments,
  } as unknown as SupplierBillDetail
}

export async function paySupplier(tx: Tx, value: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = key(value)
  const c = supplierPaymentCommand.parse(input)
  const request = { id: c.id, hash: digest('supplier payment', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id: c.id }
  const bill = await readBill(tx, id)
  if (bill.status === 'Cancelled') throw new Problem(409, 'This bill is cancelled.')
  if (c.amount > Number(bill.outstanding))
    throw new Problem(409, 'This is more than the school still owes on this bill.')
  await checkPostingDate(tx, c.posted)
  if (c.posted < String(bill.posted)) throw invalid('Choose a date on or after the bill date.')
  const entry = await post(tx, {
    kind: 'Supplier payment',
    posted: c.posted,
    memo: `Paid ${bill.supplier} by ${c.method}, bill ${bill.billNo}`,
    branch: bill.branch as string | null,
    lines: [
      { account: payable, debit: c.amount },
      { account: bank[c.method], credit: c.amount },
    ],
    request,
  })
  await tx.execute(sql`INSERT INTO campus.supplier_payments(school_id,id,bill_id,method,reference,posted,amount,entry_id)
    VALUES(campus.school_ctx(),${c.id},${id},${c.method},${c.reference},${c.posted},${c.amount},${entry})`)
  return { id: c.id }
}

export async function reverseSupplierPayment(tx: Tx, value: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = key(value)
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('reverse supplier payment', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const [payment] = (
    await tx.execute(
      sql`SELECT entry_id,reversal_entry FROM campus.supplier_payments WHERE id=${id}`,
    )
  ).rows
  if (!payment) throw missing()
  if (payment.reversal_entry) throw new Problem(409, 'This payment is already reversed.')
  const entry = await reverse(tx, String(payment.entry_id), c.reason, request)
  await tx.execute(sql`UPDATE campus.supplier_payments SET reversal_entry=${entry} WHERE id=${id}`)
  return { ok: true }
}

export async function cancelSupplierBill(tx: Tx, value: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = key(value)
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('cancel supplier bill', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const bill = await readBill(tx, id)
  if (bill.status === 'Cancelled') throw new Problem(409, 'This bill is already cancelled.')
  if (bill.paid) throw new Problem(409, 'Reverse the payments on this bill first.')
  const used =
    await tx.execute(sql`SELECT 1 FROM campus.assets a WHERE a.bill_id=${id} AND (a.status<>'In use' OR EXISTS(
    SELECT FROM campus.depreciation_lines d JOIN campus.depreciation_runs r ON (r.school_id,r.id)=(d.school_id,d.run_id)
    WHERE (d.school_id,d.asset_id)=(a.school_id,a.id) AND r.reversal_entry IS NULL))`)
  if (used.rowCount)
    throw new Problem(409, 'An asset on this bill was depreciated or disposed of. Undo that first.')
  const entry = await reverse(tx, String(bill.entry_id), c.reason, request)
  const { rows } = await tx.execute(
    sql`SELECT id FROM campus.stock_movements WHERE bill_id=${id} AND kind='Purchase'`,
  )
  for (const row of rows) await undoMove(tx, String(row.id), c.reason, entry)
  await tx.execute(
    sql`UPDATE campus.assets SET status='Cancelled',version=version+1 WHERE bill_id=${id}`,
  )
  await tx.execute(sql`UPDATE campus.supplier_bills SET cancel_entry=${entry} WHERE id=${id}`)
  return { ok: true }
}
