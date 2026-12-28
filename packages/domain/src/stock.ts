import { randomUUID } from 'node:crypto'
import {
  id as validId,
  reversalCommand,
  stockCountCommand,
  stockIssueCommand,
  stockItemCommand,
  type Stock,
  type StockMovement,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { costBranch } from './branches'
import { conflict } from './conflict'
import {
  checkPostingDate,
  digest,
  generalFund,
  lockLedger,
  post,
  replayed,
  reverse,
  schoolToday,
  spendAccounts,
  stockAdjustments,
  stockInHand,
} from './ledger'

type Move = {
  id: string
  itemId: string
  kind: StockMovement['kind']
  posted: string
  quantity: number
  value: number
  note: string
  billId?: string
  entry: string
  reverses?: string
  goodsId?: string
}

// Entries that belong to a bill are corrected there.
const elsewhere: Record<string, string> = {
  Purchase: 'Cancel the supplier bill instead.',
  Sale: 'Take it back from the student’s bill instead.',
  Return: 'Hand it over again from the student’s bill instead.',
}

// A movement that has not been undone.
const standing = sql`x.kind<>'Reversal' AND NOT EXISTS(SELECT FROM campus.stock_movements r
  WHERE (r.school_id,r.reverses)=(x.school_id,x.id))`

export async function balance(tx: Tx, itemId: string) {
  const [last] = (
    await tx.execute(sql`SELECT seq,posted::text,balance_quantity,balance_value::float8 FROM campus.stock_movements
      WHERE item_id=${itemId} ORDER BY seq DESC LIMIT 1`)
  ).rows
  return {
    seq: Number(last?.seq ?? 0),
    posted: last ? String(last.posted) : '',
    quantity: Number(last?.balance_quantity ?? 0),
    value: Number(last?.balance_value ?? 0),
  }
}

// Adds to an item's history. The caller holds the ledger lock and has posted any entry.
export async function move(tx: Tx, m: Move) {
  const now = await balance(tx, m.itemId)
  // Entries stay in date order, because each issue uses the average cost at that moment.
  if (m.posted < now.posted)
    throw invalid(
      `This stock has a later entry on ${now.posted.split('-').reverse().join('/')}. Choose that date or a later one.`,
    )
  const quantity = now.quantity + m.quantity
  if (quantity > 1_000_000_000) throw invalid('This quantity is too large.')
  await tx.execute(sql`INSERT INTO campus.stock_movements(school_id,item_id,seq,id,kind,posted,quantity,value,
      balance_quantity,balance_value,note,bill_id,entry_id,reverses,goods_id,actor)
    VALUES(campus.school_ctx(),${m.itemId},${now.seq + 1},${m.id},${m.kind},${m.posted},${m.quantity},${m.value},
      ${quantity},${now.value + m.value},${m.note},${m.billId ?? null},${m.entry},${m.reverses ?? null},
      ${m.goodsId ?? null},campus.user_ctx())`)
}

// Takes a movement back out at its own value. Only the newest can go, so later costs stay right.
export async function undoMove(tx: Tx, id: string, reason: string, entry: string) {
  const [old] = (
    await tx.execute(sql`SELECT m.item_id,m.quantity,m.value::float8,m.bill_id,i.name,
      EXISTS(SELECT FROM campus.stock_movements x
        WHERE (x.school_id,x.item_id)=(m.school_id,m.item_id) AND x.seq>m.seq AND ${standing}) AS later
      FROM campus.stock_movements m JOIN campus.stock_items i ON (i.school_id,i.id)=(m.school_id,m.item_id) WHERE m.id=${id}`)
  ).rows
  if (old.later)
    throw new Problem(
      409,
      `${old.name} has newer stock entries. Undo those first, or use a stock count.`,
    )
  await move(tx, {
    id: randomUUID(),
    itemId: String(old.item_id),
    kind: 'Reversal',
    posted: await schoolToday(tx),
    quantity: -Number(old.quantity),
    value: -Number(old.value),
    note: reason,
    billId: old.bill_id ? String(old.bill_id) : undefined,
    entry,
    reverses: id,
  })
}

async function readItem(tx: Tx, key: string) {
  const id = validId.parse(key).toLowerCase()
  const [item] = (await tx.execute(sql`SELECT name,unit FROM campus.stock_items WHERE id=${id}`))
    .rows
  if (!item) throw missing()
  return { id, name: String(item.name), unit: String(item.unit) }
}

export async function stock(tx: Tx): Promise<Stock> {
  await requireAccess(tx, 'fees')
  const { rows: items } =
    await tx.execute(sql`SELECT i.id,i.code,i.name,i.unit,i.reorder_at AS "reorderAt",i.active,i.version,
      i.product_id IS NOT NULL AS sold,coalesce(m.balance_quantity,0) AS quantity,coalesce(m.balance_value,0)::float8 AS value,
      i.active AND i.reorder_at>0 AND coalesce(m.balance_quantity,0)<=i.reorder_at AS low
    FROM campus.stock_items i LEFT JOIN LATERAL (SELECT balance_quantity,balance_value FROM campus.stock_movements x
      WHERE (x.school_id,x.item_id)=(i.school_id,i.id) ORDER BY x.seq DESC LIMIT 1) m ON true
    ORDER BY i.active DESC,i.name,i.id`)
  return {
    today: await schoolToday(tx),
    items,
    accounts: await spendAccounts(tx),
  } as unknown as Stock
}

export async function stockHistory(tx: Tx, key: string): Promise<StockMovement[]> {
  await requireAccess(tx, 'fees')
  const { id } = await readItem(tx, key)
  const { rows } =
    await tx.execute(sql`SELECT m.id,m.kind,m.posted::text,m.quantity,m.value::float8,
      m.balance_quantity AS balance,m.note,e.voucher,coalesce(d.name,m.actor) AS actor,r.id IS NOT NULL AS reversed
    FROM campus.stock_movements m LEFT JOIN campus.journal_entries e ON (e.school_id,e.id)=(m.school_id,m.entry_id)
    LEFT JOIN campus.stock_movements r ON (r.school_id,r.reverses)=(m.school_id,m.id)
    LEFT JOIN campus.directory() d ON d.login=m.actor
    WHERE m.item_id=${id} ORDER BY m.seq DESC LIMIT 100`)
  const newest = rows.find((row) => row.kind !== 'Reversal' && !row.reversed)
  return rows.map((row) => ({
    ...row,
    undoable: row === newest && !elsewhere[String(row.kind)],
  })) as unknown as StockMovement[]
}

export async function saveStockItem(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = stockItemCommand.parse(input)
  await lockLedger(tx)
  const same =
    await tx.execute(sql`SELECT 1 FROM campus.stock_items WHERE id=${c.id} AND code=${c.code} AND name=${c.name}
    AND unit=${c.unit} AND reorder_at=${c.reorderAt} AND active=${c.active} AND version IN (${c.version},${c.version + 1})`)
  if (same.rowCount) return { id: c.id }
  const sold = await tx.execute(
    sql`SELECT 1 FROM campus.stock_items WHERE id=${c.id} AND product_id IS NOT NULL`,
  )
  if (sold.rowCount) throw new Problem(409, 'Change this item under Uniforms and books.')
  const taken = await tx.execute(
    sql`SELECT 1 FROM campus.stock_items WHERE (code=${c.code} OR lower(name)=lower(${c.name})) AND id<>${c.id}`,
  )
  if (taken.rowCount) throw new Problem(409, 'A stock item already uses this code or name.')
  if (!c.active && (await balance(tx, c.id)).quantity)
    throw new Problem(409, 'Issue or count out the remaining stock before making this inactive.')
  const saved = c.version
    ? await tx.execute(sql`UPDATE campus.stock_items SET code=${c.code},name=${c.name},unit=${c.unit},
        reorder_at=${c.reorderAt},active=${c.active},version=version+1 WHERE id=${c.id} AND version=${c.version}`)
    : await tx.execute(sql`INSERT INTO campus.stock_items(school_id,id,code,name,unit,reorder_at,active)
        VALUES(campus.school_ctx(),${c.id},${c.code},${c.name},${c.unit},${c.reorderAt},${c.active}) ON CONFLICT DO NOTHING`)
  if (!saved.rowCount) throw conflict()
  return { id: c.id }
}

export async function issueStock(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const item = await readItem(tx, key)
  const c = stockIssueCommand.parse(input)
  const request = { id: c.id, hash: digest('issue', item.id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id: c.id }
  if (!(await spendAccounts(tx)).some((a) => a.code === c.account))
    throw invalid('Choose an active expense account.')
  await checkPostingDate(tx, c.posted)
  const now = await balance(tx, item.id)
  if (c.quantity > now.quantity)
    throw new Problem(409, `Only ${now.quantity} ${item.unit} of ${item.name} in stock.`)
  // Moving average cost. The last unit takes any rounding left over. Prices are at least
  // one paisa, so this is never zero.
  const value = Math.round((now.value * c.quantity) / now.quantity)
  const entry = await post(tx, {
    kind: 'Stock',
    posted: c.posted,
    memo: `${c.quantity} ${item.unit} of ${item.name} issued to ${c.to}`,
    branch: await costBranch(tx, c.branchId),
    lines: [
      { account: c.account, debit: value },
      { account: stockInHand, credit: value },
    ],
    request,
  })
  await move(tx, {
    id: c.id,
    itemId: item.id,
    kind: 'Issue',
    posted: c.posted,
    quantity: -c.quantity,
    value: -value,
    note: c.to,
    entry,
  })
  return { id: c.id }
}

// Sets the quantity to what was counted. The first count of an item is its opening stock.
export async function countStock(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const item = await readItem(tx, key)
  const c = stockCountCommand.parse(input)
  const request = { id: c.id, hash: digest('count', item.id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id: c.id }
  await checkPostingDate(tx, c.posted)
  const now = await balance(tx, item.id)
  if (now.quantity !== c.expected)
    throw new Problem(409, 'This stock changed while you were counting. Refresh and check again.')
  const change = c.counted - now.quantity
  if (!change) throw invalid('This matches the quantity already recorded.')
  if (!now.quantity && !c.rate) throw invalid('Enter what one costs.')
  const value = now.quantity
    ? Math.round((now.value * c.counted) / now.quantity) - now.value
    : change * (c.rate ?? 0)
  const [{ opening }] = (
    await tx.execute(
      sql`SELECT NOT EXISTS(SELECT FROM campus.stock_movements x WHERE x.item_id=${item.id} AND ${standing}) AS opening`,
    )
  ).rows
  const other = opening ? generalFund : stockAdjustments
  const size = Math.abs(value)
  const [debit, credit] = value > 0 ? [stockInHand, other] : [other, stockInHand]
  const entry = await post(tx, {
    kind: 'Stock',
    posted: c.posted,
    memo: `${opening ? 'Opening stock' : 'Stock count'} of ${item.name}: ${c.note}`.slice(0, 300),
    branch: await costBranch(tx, c.branchId),
    lines: [
      { account: debit, debit: size },
      { account: credit, credit: size },
    ],
    request,
  })
  await move(tx, {
    id: c.id,
    itemId: item.id,
    kind: opening ? 'Opening' : 'Count',
    posted: c.posted,
    quantity: change,
    value,
    note: c.note,
    entry,
  })
  return { id: c.id }
}

export async function undoStock(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(key).toLowerCase()
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('undo stock', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const [old] = (
    await tx.execute(sql`SELECT x.kind,x.entry_id,${standing} AS standing
      FROM campus.stock_movements x WHERE x.id=${id}`)
  ).rows
  if (!old) throw missing()
  if (!old.standing) throw new Problem(409, 'This stock entry is already undone.')
  const instead = elsewhere[String(old.kind)]
  if (instead) throw new Problem(409, instead)
  await undoMove(tx, id, c.reason, await reverse(tx, String(old.entry_id), c.reason, request))
  return { ok: true }
}
