import { randomUUID } from 'node:crypto'
import {
  findQuery,
  goodsBillQuery,
  handOverCommand,
  id as validId,
  productCommand,
  saleCommand,
  shopSales,
  sizedName,
  takeBackCommand,
  type GoodsBills,
  type Shop,
  type StudentOption,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { billGoods, billRows, chargeStudents, earlierIssue, settle } from './billing'
import { conflict } from './conflict'
import {
  checkPostingDate,
  costOfGoods,
  digest,
  lockLedger,
  post,
  replayed,
  schoolToday,
  stockInHand,
} from './ledger'
import { balance, move } from './stock'

const handed = sql`coalesce((SELECT -sum(m.quantity) FROM campus.stock_movements m
  WHERE (m.school_id,m.goods_id)=(g.school_id,g.id)),0)::int`
// Bills with uniforms or books on them, and whether some are still to be handed over.
const goodsBills = sql`(SELECT g.bill_id,bool_or(g.quantity>${handed}) AS waiting,
    jsonb_agg(jsonb_build_object('name',p.name,'size',coalesce(i.size,''),'quantity',g.quantity,'handed',${handed})
      ORDER BY g.line) AS goods
  FROM campus.fee_bill_goods g JOIN campus.sale_products p ON (p.school_id,p.id)=(g.school_id,g.product_id)
  LEFT JOIN campus.stock_items i ON (i.school_id,i.id)=(g.school_id,g.item_id) GROUP BY g.bill_id)`

// Bills whose uniforms or books are still to be given to the family.
export async function goodsToHandOver(tx: Tx) {
  const [{ waiting }] = (
    await tx.execute(sql`SELECT count(*)::int AS waiting FROM ${goodsBills} w
      JOIN campus.fee_bills b ON b.id=w.bill_id WHERE w.waiting AND b.cancel_entry IS NULL`)
  ).rows
  return Number(waiting)
}

export async function shop(tx: Tx): Promise<Shop> {
  await requireAccess(tx, 'fees')
  const { rows: products } =
    await tx.execute(sql`SELECT p.id,p.name,p.kind,p.active,p.gst,p.version,
      (SELECT jsonb_agg(jsonb_build_object('id',i.id,'size',i.size,'code',i.code,'price',i.price,
          'reorderAt',i.reorder_at,'active',i.active,'quantity',coalesce(m.balance_quantity,0),
          'low',i.active AND i.reorder_at>0 AND coalesce(m.balance_quantity,0)<=i.reorder_at) ORDER BY i.active DESC,i.code)
        FROM campus.stock_items i LEFT JOIN LATERAL (SELECT balance_quantity FROM campus.stock_movements x
          WHERE (x.school_id,x.item_id)=(i.school_id,i.id) ORDER BY x.seq DESC LIMIT 1) m ON true
        WHERE (i.school_id,i.product_id)=(p.school_id,p.id)) AS sizes
    FROM campus.sale_products p ORDER BY p.active DESC,p.kind DESC,p.name`)
  return {
    today: await schoolToday(tx),
    products,
    waiting: await goodsToHandOver(tx),
  } as unknown as Shop
}

export async function listGoodsBills(tx: Tx, input: unknown): Promise<GoodsBills> {
  await requireAccess(tx, 'fees')
  const { q, view, page } = goodsBillQuery.parse(input)
  const pageSize = 12
  const matches = sql`FROM (${billRows(await schoolToday(tx))}) b JOIN ${goodsBills} w ON w.bill_id=b.id
    WHERE (${view}::text='All' OR (w.waiting AND b.status<>'Cancelled'))
      AND strpos(lower(b.student||' '||b."admissionNo"||' '||b.voucher||' '||b.label),lower(${q}))>0`
  const [{ total }] = (await tx.execute(sql`SELECT count(*)::int AS total ${matches}`)).rows
  // Those waiting longest come first in the queue.
  const order =
    view === 'Waiting' ? sql`b.issued,b.number,b.id` : sql`b.issued DESC,b.number DESC,b.id`
  const { rows: bills } =
    await tx.execute(sql`SELECT b.id,b.voucher,b.student,b."admissionNo",b.grade,b.label,b.issued,b.due,b.amount,b.paid,
      b.conceded,b.outstanding,b.status,w.goods ${matches} ORDER BY ${order} LIMIT ${pageSize} OFFSET ${page * pageSize}`)
  return { bills, total, pageSize } as unknown as GoodsBills
}

export async function shopStudents(tx: Tx, query: unknown) {
  await requireAccess(tx, 'payment')
  const { q } = findQuery.parse(query)
  const { rows } = await tx.execute(sql`SELECT * FROM (SELECT s.id,s.name,a.grade,
      campus.admission_label(x.admission_no,s.own_admission_no) AS "admissionNo"
    FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
    JOIN campus.annual_enrolments a ON (a.school_id,a.student_id)=(s.school_id,s.id) AND a.active) s
    WHERE strpos(lower(name||' '||"admissionNo"),${q.toLowerCase()})>0 ORDER BY name,"admissionNo" LIMIT 20`)
  return rows as unknown as StudentOption[]
}

export async function saveProduct(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = productCommand.parse(input)
  const hash = digest('product', c)
  const sizes = c.sizes.map((x) => x.size.toLowerCase())
  if (new Set(sizes).size !== sizes.length)
    throw invalid(sizes.length > 1 ? 'Give each size a different name.' : 'Enter a size.')
  await lockLedger(tx)
  const [old] = (
    await tx.execute(sql`SELECT version,payload_hash FROM campus.sale_products WHERE id=${c.id}`)
  ).rows
  if (old && Number(old.version) === c.version + 1 && old.payload_hash === hash) return { id: c.id }
  if (Number(old?.version ?? 0) !== c.version) throw conflict()
  const taken = await tx.execute(
    sql`SELECT 1 FROM campus.sale_products WHERE lower(name)=lower(${c.name}) AND id<>${c.id}`,
  )
  if (taken.rowCount) throw new Problem(409, 'Another uniform or book already uses this name.')
  if (old)
    await tx.execute(sql`UPDATE campus.sale_products SET name=${c.name},kind=${c.kind},active=${c.active},gst=${c.gst},
      payload_hash=${hash},version=version+1 WHERE id=${c.id}`)
  else {
    const added =
      await tx.execute(sql`INSERT INTO campus.sale_products(school_id,id,name,kind,active,gst,payload_hash)
        VALUES(campus.school_ctx(),${c.id},${c.name},${c.kind},${c.active},${c.gst},${hash}) ON CONFLICT DO NOTHING`)
    if (!added.rowCount) throw conflict()
  }
  const { rows: saved } = await tx.execute(
    sql`SELECT id,size FROM campus.stock_items WHERE product_id=${c.id}`,
  )
  const sent = new Set(c.sizes.map((x) => x.id))
  // Sizes that were not sent keep their stock, but still follow the product's name.
  const kept = saved.filter((row) => !sent.has(String(row.id)))
  if (kept.some((row) => sizes.includes(String(row.size).toLowerCase())))
    throw new Problem(409, 'This item already has one of these sizes.')
  const names = [
    ...c.sizes.map((x) => ({ id: x.id, code: x.code, name: sizedName(c.name, x.size) })),
    ...kept.map((row) => ({
      id: String(row.id),
      code: null,
      name: sizedName(c.name, String(row.size)),
    })),
  ]
  const codes = c.sizes.map((x) => x.code)
  if (new Set(codes).size !== codes.length) throw invalid('Give each size a different code.')
  const [clash] = (
    await tx.execute(sql`SELECT i.code,i.name,i.code=x.code AS code_used FROM campus.stock_items i
      JOIN jsonb_to_recordset(${JSON.stringify(names)}::jsonb) x(id uuid,code text,name text)
        ON i.id<>x.id AND (i.code=x.code OR lower(i.name)=lower(x.name))
      WHERE i.id NOT IN (SELECT y.id FROM jsonb_to_recordset(${JSON.stringify(c.sizes)}::jsonb) y(id uuid))
        AND (i.product_id IS DISTINCT FROM ${c.id} OR i.code=x.code) LIMIT 1`)
  ).rows
  if (clash)
    throw new Problem(
      409,
      clash.code_used
        ? `${clash.name} already uses the code ${clash.code}.`
        : `Stock already has an item called ${clash.name}.`,
    )
  // Frees the names, sizes and codes first, so two sizes can swap.
  const known = new Set(saved.map((row) => String(row.id)))
  for (const x of c.sizes) {
    if (!x.active && (await balance(tx, x.id)).quantity)
      throw new Problem(
        409,
        `Sell, issue or count out the remaining ${sizedName(c.name, x.size)} first.`,
      )
    if (known.has(x.id))
      await tx.execute(
        sql`UPDATE campus.stock_items SET name=id::text,size=left(id::text,16),
          code='TMP-'||upper(left(id::text,16)) WHERE id=${x.id}`,
      )
  }
  const unit = c.kind === 'Book' ? 'copies' : 'pieces'
  for (const x of c.sizes) {
    const name = sizedName(c.name, x.size)
    const done = known.has(x.id)
      ? await tx.execute(sql`UPDATE campus.stock_items SET code=${x.code},name=${name},size=${x.size},price=${x.price},
          reorder_at=${x.reorderAt},active=${x.active},version=version+1 WHERE id=${x.id}`)
      : await tx.execute(sql`INSERT INTO campus.stock_items(school_id,id,code,name,unit,reorder_at,active,product_id,size,price)
          VALUES(campus.school_ctx(),${x.id},${x.code},${name},${unit},${x.reorderAt},${x.active},${c.id},${x.size},${x.price})
          ON CONFLICT DO NOTHING`)
    if (!done.rowCount) throw conflict()
  }
  for (const row of kept)
    await tx.execute(
      sql`UPDATE campus.stock_items SET name=${sizedName(c.name, String(row.size))} WHERE id=${row.id}`,
    )
  return { id: c.id }
}

type Bill = {
  id: string
  voucher: string
  student: string
  issued: string
  branch: string | null
}

async function readGoodsBill(tx: Tx, key: string): Promise<Bill> {
  const id = validId.parse(key).toLowerCase()
  const [bill] = (
    await tx.execute(sql`SELECT voucher,student,issued,status,branch_id
      FROM (${billRows(await schoolToday(tx))}) b WHERE b.id=${id}`)
  ).rows
  if (!bill) throw missing()
  if (bill.status === 'Cancelled') throw new Problem(409, 'This bill is cancelled.')
  return {
    id,
    voucher: String(bill.voucher),
    student: String(bill.student),
    issued: String(bill.issued),
    branch: bill.branch_id as string | null,
  }
}

// Takes the goods out of stock at their average cost. The caller holds the ledger lock.
async function giveGoods(
  tx: Tx,
  bill: Bill,
  posted: string,
  lines: { goodsId: string; itemId: string; quantity: number }[],
  request?: { id: string; hash: string },
) {
  const goods = await billGoods(tx, bill.id)
  const left = new Map(goods.map((x) => [x.id, x.quantity - x.handed]))
  const stock = new Map<string, { quantity: number; value: number }>()
  const moves = []
  for (const line of lines) {
    const item = goods.find((x) => x.id === line.goodsId)
    const size = item?.sizes.find((x) => x.id === line.itemId)
    if (!item || !size) throw missing()
    const name = sizedName(item.name, size.size)
    if (!size.active) throw new Problem(409, `${name} is no longer sold.`)
    const due = left.get(item.id)!
    if (line.quantity > due)
      throw new Problem(409, `Only ${due} of ${item.name} left to hand over on this bill.`)
    left.set(item.id, due - line.quantity)
    const now = stock.get(size.id) ?? (await balance(tx, size.id))
    if (line.quantity > now.quantity)
      throw new Problem(
        409,
        `Only ${now.quantity} of ${name} in stock. Enter the supplier’s bill or a stock count first, or hand it over later.`,
      )
    const value = Math.round((now.value * line.quantity) / now.quantity)
    stock.set(size.id, { quantity: now.quantity - line.quantity, value: now.value - value })
    moves.push({ ...line, value, name })
  }
  const total = moves.reduce((sum, x) => sum + x.value, 0)
  const entry = await post(tx, {
    kind: 'Stock',
    posted,
    memo: `${bill.voucher} · handed to ${bill.student}: ${moves
      .map((x) => `${x.quantity} × ${x.name}`)
      .join(', ')}`.slice(0, 300),
    branch: bill.branch,
    lines: [
      { account: costOfGoods, debit: total },
      { account: stockInHand, credit: total },
    ],
    request,
  })
  for (const x of moves)
    await move(tx, {
      id: randomUUID(),
      itemId: x.itemId,
      kind: 'Sale',
      posted,
      quantity: -x.quantity,
      value: -x.value,
      note: `${bill.student}, ${bill.voucher}`.slice(0, 200),
      entry,
      goodsId: x.goodsId,
    })
}

// Bills a student for what they buy. The bill sits with their other fees until it is paid.
export async function sellGoods(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = saleCommand.parse(input)
  const hash = digest('sale', c)
  await lockLedger(tx)
  const billOf = async () => {
    const [row] = (
      await tx.execute(sql`SELECT b.id FROM campus.fee_bills b JOIN campus.fee_schedules s
        ON (s.school_id,s.id)=(b.school_id,b.schedule_id) WHERE s.request_id=${c.requestId}`)
    ).rows
    return String(row.id)
  }
  if (await earlierIssue(tx, c.requestId, hash)) return { id: await billOf() }
  if (new Set(c.lines.map((x) => x.itemId)).size !== c.lines.length)
    throw invalid('List each item once and change its quantity instead.')
  const [pupil] = (
    await tx.execute(
      sql`SELECT id FROM campus.annual_enrolments WHERE student_id=${c.studentId} AND active`,
    )
  ).rows
  if (!pupil) throw missing()
  const { rows: items } =
    await tx.execute(sql`SELECT i.id,i.name,i.price::float8,i.active AND p.active AS active,p.id AS product,p.gst
      FROM campus.stock_items i JOIN campus.sale_products p ON (p.school_id,p.id)=(i.school_id,i.product_id)`)
  const lines = c.lines.map((line) => {
    const item = items.find((x) => x.id === line.itemId)
    if (!item) throw missing()
    if (!item.active) throw new Problem(409, `${item.name} is no longer sold.`)
    if (item.price !== line.price)
      throw new Problem(409, `The price of ${item.name} has changed. Refresh and try again.`)
    return {
      ...line,
      name: String(item.name),
      product: String(item.product),
      gst: Number(item.gst),
    }
  })
  await chargeStudents(tx, {
    requestId: c.requestId,
    hash,
    label: 'Uniforms and books',
    posted: c.posted,
    due: c.payment ? c.posted : c.due,
    memo: 'Uniforms and books',
    service: 'Shop',
    pupils: [
      {
        id: String(pupil.id),
        studentId: c.studentId,
        items: lines.map((x) => ({
          name: `${x.quantity} × ${x.name}`,
          account: shopSales,
          amount: x.quantity * x.price,
          gst: x.gst,
        })),
        goods: lines.map((x) => ({
          productId: x.product,
          itemId: x.itemId,
          quantity: x.quantity,
        })),
      },
    ],
  })
  const id = await billOf()
  if (c.handOver) {
    const goods = await billGoods(tx, id)
    await giveGoods(
      tx,
      await readGoodsBill(tx, id),
      c.posted,
      goods.map((x) => ({ goodsId: x.id, itemId: x.itemId!, quantity: x.quantity })),
    )
  }
  if (c.payment)
    await settle(tx, id, {
      requestId: randomUUID(),
      kind: 'Payment',
      posted: c.posted,
      amount: lines.reduce((sum, x) => sum + x.quantity * x.price, 0),
      ...c.payment,
    })
  return { id }
}

export async function handOver(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = handOverCommand.parse(input)
  const request = { id: c.requestId, hash: digest('hand over', key.toLowerCase(), c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const bill = await readGoodsBill(tx, key)
  await checkPostingDate(tx, c.posted)
  if (c.posted < bill.issued) throw invalid('Choose a date on or after the bill date.')
  await giveGoods(tx, bill, c.posted, c.lines, request)
  return { ok: true }
}

// Puts goods back in stock at what they cost, so they can be exchanged or the bill cancelled.
export async function takeBack(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = takeBackCommand.parse(input)
  const request = { id: c.requestId, hash: digest('take back', key.toLowerCase(), c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { ok: true }
  const bill = await readGoodsBill(tx, key)
  const goods = (await billGoods(tx, bill.id)).find((x) => x.id === c.goodsId)
  const size = goods?.sizes.find((x) => x.id === c.itemId)
  if (!goods || !size) throw missing()
  const name = sizedName(goods.name, size.size)
  if (c.quantity > size.out)
    throw new Problem(409, `The student has ${size.out} of ${name} from this bill.`)
  if (!size.active) throw new Problem(409, `Put ${name} back on sale first.`)
  const [{ value }] = (
    await tx.execute(sql`SELECT -sum(value)::float8 AS value FROM campus.stock_movements
      WHERE goods_id=${goods.id} AND item_id=${size.id}`)
  ).rows
  const back = Math.round((Number(value) * c.quantity) / size.out)
  const posted = await schoolToday(tx)
  const entry = await post(tx, {
    kind: 'Stock',
    posted,
    memo: `${bill.voucher} · ${bill.student} returned ${c.quantity} × ${name}: ${c.reason}`.slice(
      0,
      300,
    ),
    branch: bill.branch,
    lines: [
      { account: stockInHand, debit: back },
      { account: costOfGoods, credit: back },
    ],
    request,
  })
  await move(tx, {
    id: randomUUID(),
    itemId: size.id,
    kind: 'Return',
    posted,
    quantity: c.quantity,
    value: back,
    note: `${bill.student}, ${bill.voucher}: ${c.reason}`.slice(0, 200),
    entry,
    goodsId: goods.id,
  })
  return { ok: true }
}
