import { chosenBranch, listBranches } from './branches'
import { randomUUID } from 'node:crypto'
import {
  billQuery,
  equalShares,
  feePlanCommand,
  feePlanStatus,
  gstInside,
  id as validId,
  issueBills,
  reversalCommand,
  settleBill,
  type Billing,
  type BillGoods,
  type BillDetail,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import { conflict } from './conflict'
import { schoolProfile } from './schoolProfile'
import {
  bank,
  checkPostingDate,
  concessions,
  digest,
  gstPayable,
  lockLedger,
  post,
  receivable,
  replayed,
  reserveNumbers,
  reverse,
  schoolToday,
} from './ledger'

// Fixed lookups by primary key keep this predictable right after a bulk import,
// before PostgreSQL has gathered statistics on the new rows.
export const billRows = (today: string) => sql`
  SELECT b.bill_id AS id,e.voucher,s.name AS student,
    campus.admission_label(x.admission_no,s.own_admission_no) AS "admissionNo",
    a.grade,b.label,b.issued::text,b.due::text,b.amount::float8,b.paid::float8,b.conceded::float8,b.outstanding::float8,
    CASE WHEN b.cancelled THEN 'Cancelled' WHEN b.outstanding=0 THEN 'Paid'
      WHEN b.due<${today}::date THEN 'Overdue' WHEN b.outstanding<b.amount THEN 'Part paid' ELSE 'Unpaid' END AS status,
    b.admission_id IS NOT NULL AS admission,b.entry_id,b.student_id,b.branch_id,e.number
  FROM campus.fee_balances b
  CROSS JOIN LATERAL (SELECT voucher,number FROM campus.journal_entries e WHERE (e.school_id,e.id)=(b.school_id,b.entry_id) OFFSET 0) e
  CROSS JOIN LATERAL (SELECT name,own_admission_no,origin_enrolment_id FROM campus.students s WHERE (s.school_id,s.id)=(b.school_id,b.student_id) OFFSET 0) s
  CROSS JOIN LATERAL (SELECT admission_no FROM campus.enrolments x WHERE (x.school_id,x.id)=(b.school_id,s.origin_enrolment_id) OFFSET 0) x
  CROSS JOIN LATERAL (SELECT grade FROM campus.annual_enrolments a WHERE (a.school_id,a.id)=(b.school_id,b.enrolment_id) OFFSET 0) a`

export async function billing(tx: Tx, input: unknown): Promise<Billing> {
  await requireAccess(tx, 'fees')
  const { q, status, page } = billQuery.parse(input)
  const today = await schoolToday(tx)
  const pageSize = 12
  const { rows: plans } = await tx.execute(sql`SELECT p.id,p.year,p.grade,p.name,p.active,p.version,
      (SELECT sum(i.amount)::float8 FROM campus.fee_plan_items i WHERE (i.school_id,i.plan_id)=(p.school_id,p.id)) AS total,
      (SELECT count(*)::int FROM campus.annual_enrolments a WHERE ${inClass} AND (a.school_id,a.year,a.grade)=(p.school_id,p.year,p.grade)
        AND ${billedBy}) AS students,
      (SELECT jsonb_agg(jsonb_build_object('name',i.name,'account',i.account,'amount',i.amount,'gst',i.gst,'goods',
          (SELECT coalesce(jsonb_agg(jsonb_build_object('productId',g.product_id,'name',k.name,'quantity',g.quantity) ORDER BY k.name),'[]')
            FROM campus.fee_plan_goods g JOIN campus.sale_products k ON (k.school_id,k.id)=(g.school_id,g.product_id)
            WHERE (g.school_id,g.plan_id,g.item_line)=(i.school_id,i.plan_id,i.line))) ORDER BY i.line)
        FROM campus.fee_plan_items i WHERE (i.school_id,i.plan_id)=(p.school_id,p.id)) AS items,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('line',x.line,'label',x.label,'due',x.due,'share',x.share) ORDER BY x.line),'[]')
        FROM campus.fee_instalments x WHERE (x.school_id,x.plan_id)=(p.school_id,p.id)) AS instalments,
      p.late_fee AS "lateFee",p.late_after AS "lateAfter",p.branch_id AS "branchId"
      FROM campus.fee_plans p ORDER BY p.active DESC,p.year DESC,p.grade,p.name`)
  const { rows: accounts } = await tx.execute(
    sql`SELECT code,name FROM campus.accounts WHERE active AND type='Income' ORDER BY code`,
  )
  const { rows: products } = await tx.execute(
    sql`SELECT id,name FROM campus.sale_products WHERE active ORDER BY kind DESC,name`,
  )
  // The bills of the school are worked out once, for the totals and for the page of the list.
  // strpos treats a typed % or _ as an ordinary character.
  const [{ total, bills, ...totals }] = (
    await tx.execute(sql`WITH every AS MATERIALIZED (${billRows(today)}), live AS (
        SELECT *,${today}::date-due::date AS late FROM every WHERE status<>'Cancelled'),
      matches AS (SELECT * FROM every b
        WHERE (${status}::text='All' OR b.status=${status} OR (${status}='Open' AND b.outstanding>0))
          AND strpos(lower(b.student||' '||b."admissionNo"||' '||b.voucher||' '||b.label),lower(${q}))>0),
      page AS (SELECT id,voucher,student,"admissionNo",grade,label,issued,due,amount,paid,conceded,outstanding,status,
          row_number() OVER (ORDER BY issued DESC,number DESC,id) AS place
        FROM matches ORDER BY place LIMIT ${pageSize} OFFSET ${page * pageSize})
      SELECT coalesce(sum(amount),0) AS billed,coalesce(sum(paid),0) AS paid,
        coalesce(sum(conceded),0) AS conceded,coalesce(sum(outstanding),0) AS outstanding,
        coalesce(sum(outstanding) FILTER(WHERE late>0),0) AS overdue,
        coalesce(sum(outstanding) FILTER(WHERE late<=0),0) AS a0,
        coalesce(sum(outstanding) FILTER(WHERE late BETWEEN 1 AND 30),0) AS a1,
        coalesce(sum(outstanding) FILTER(WHERE late BETWEEN 31 AND 60),0) AS a2,
        coalesce(sum(outstanding) FILTER(WHERE late BETWEEN 61 AND 90),0) AS a3,
        coalesce(sum(outstanding) FILTER(WHERE late>90),0) AS a4,
        (SELECT count(*)::int FROM matches) AS total,
        (SELECT coalesce(jsonb_agg(to_jsonb(p)-'place' ORDER BY p.place),'[]') FROM page p) AS bills FROM live`)
  ).rows
  const { a0, a1, a2, a3, a4, ...summary } = totals
  const ageing = [
    { label: 'Not due yet', amount: a0 },
    { label: '1–30 days', amount: a1 },
    { label: '31–60 days', amount: a2 },
    { label: '61–90 days', amount: a3 },
    { label: 'Over 90 days', amount: a4 },
  ]
  return {
    today,
    plans,
    accounts,
    products,
    summary,
    ageing,
    bills,
    total,
    pageSize,
  } as unknown as Billing
}

async function readBill(tx: Tx, id: string) {
  const [bill] = (
    await tx.execute(sql`SELECT * FROM (${billRows(await schoolToday(tx))}) b WHERE b.id=${id}`)
  ).rows
  if (!bill) throw missing()
  return bill
}

// The uniforms and books on a bill. A size counts as out until it is taken back.
export async function billGoods(tx: Tx, billId: string): Promise<BillGoods[]> {
  const { rows } = await tx.execute(sql`SELECT g.id,p.name,g.quantity,g.item_id AS "itemId",
      coalesce((SELECT -sum(m.quantity) FROM campus.stock_movements m WHERE (m.school_id,m.goods_id)=(g.school_id,g.id)),0)::int AS handed,
      (SELECT jsonb_agg(jsonb_build_object('id',i.id,'size',i.size,'active',i.active,
          'quantity',coalesce((SELECT m.balance_quantity FROM campus.stock_movements m
            WHERE (m.school_id,m.item_id)=(i.school_id,i.id) ORDER BY m.seq DESC LIMIT 1),0),
          'out',coalesce((SELECT -sum(m.quantity) FROM campus.stock_movements m
            WHERE (m.school_id,m.item_id,m.goods_id)=(i.school_id,i.id,g.id)),0)) ORDER BY i.code)
        FROM campus.stock_items i WHERE (i.school_id,i.product_id)=(g.school_id,g.product_id)) AS sizes
    FROM campus.fee_bill_goods g JOIN campus.sale_products p ON (p.school_id,p.id)=(g.school_id,g.product_id)
    WHERE g.bill_id=${billId} ORDER BY g.line`)
  return rows as unknown as BillGoods[]
}

export async function billDetail(tx: Tx, key: string): Promise<BillDetail> {
  await requireAccess(tx, 'fees')
  const id = validId.parse(key).toLowerCase()
  const { entry_id, student_id, branch_id, number, ...bill } = await readBill(tx, id)
  const [school] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  const { rows: items } = await tx.execute(
    sql`SELECT name,amount::float8,gst,tax::float8 FROM campus.fee_bill_items WHERE bill_id=${id} ORDER BY line`,
  )
  const { rows: payments } =
    await tx.execute(sql`SELECT p.id,e.voucher,CASE WHEN p.receipt_id IS NOT NULL THEN e.voucher END AS receipt,
      p.kind,p.method,p.reference,p.posted::text,p.amount::float8,
      p.reversal_entry IS NOT NULL AS reversed FROM campus.fee_payments p
      JOIN campus.journal_entries e ON (e.school_id,e.id)=(p.school_id,p.entry_id)
      WHERE p.bill_id=${id} ORDER BY p.posted,e.created,e.number`)
  const today = await schoolToday(tx)
  return {
    ...bill,
    school: school.name,
    today,
    items,
    goods: await billGoods(tx, id),
    payments,
  } as unknown as BillDetail
}

// A student who has moved up early still owes the fees of the class they were in. One who left does not.
export const inClass = sql.raw('(a.active OR a.id IN (SELECT campus.moved_up()))')
// The students (a) that a fee plan (p) bills. A plan for one branch bills only its students. It also
// takes the place of a plan with the same name for every branch, so nobody is billed twice.
export const billedBy = sql.raw(`(p.branch_id IS NULL OR a.branch_id=p.branch_id)
  AND NOT (p.branch_id IS NULL AND EXISTS(SELECT FROM campus.fee_plans o WHERE o.active AND lower(o.name)=lower(p.name)
    AND (o.school_id,o.year,o.grade,o.branch_id)=(p.school_id,p.year,p.grade,a.branch_id)))`)
// The plan itself and the plans it replaces or that replace it. A bill from one of them counts for all.
export const samePlans = sql.raw(`SELECT o.id FROM campus.fee_plans o
  WHERE (o.school_id,o.year,o.grade,lower(o.name))=(p.school_id,p.year,p.grade,lower(p.name))`)

export async function addFeePlan(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = feePlanCommand.parse(input)
  await chosenBranch(tx, c.branchId)
  if (!c.branchId && (await listBranches(tx)).some((b) => !b.mine))
    throw invalid('Choose one of your branches for this plan.')
  const { rows } = await tx.execute(
    sql`SELECT code FROM campus.accounts WHERE active AND type='Income'`,
  )
  const income = new Set(rows.map((row) => row.code))
  if (c.items.some((item) => !income.has(item.account)))
    throw invalid('Choose an active income account for every fee.')
  if (new Set(c.instalments.map((x) => x.label.toLowerCase())).size !== c.instalments.length)
    throw invalid('Give each instalment a different name.')
  if (c.instalments.some((x, i) => i && x.due < c.instalments[i - 1].due))
    throw invalid('List the instalments in order of their due dates.')
  if (c.lateFee === null && c.lateAfter) throw invalid('Enter the late fee amount.')
  const goods = c.items.flatMap((item, i) => item.goods.map((x) => ({ ...x, line: i + 1 })))
  if (goods.length) {
    const { rows: sold } = await tx.execute(sql`SELECT id FROM campus.sale_products WHERE active`)
    const known = new Set(sold.map((row) => row.id))
    if (goods.some((x) => !known.has(x.productId)))
      throw invalid('Choose uniforms and books that the school still sells.')
  }
  const added =
    await tx.execute(sql`INSERT INTO campus.fee_plans(school_id,id,year,grade,name,actor,late_fee,late_after,branch_id,even_terms)
    VALUES(campus.school_ctx(),${c.id},${c.year},${c.grade},${c.name},campus.user_ctx(),${c.lateFee},${c.lateAfter},${c.branchId}::uuid,
      ${equalShares(c.instalments.map((x) => x.share))})
    ON CONFLICT DO NOTHING RETURNING id`)
  if (!added.rowCount) {
    const [old] = (
      await tx.execute(sql`SELECT p.year,p.grade,p.name,p.late_fee,p.late_after,p.branch_id,
        (SELECT jsonb_agg(jsonb_build_array(i.name,i.account,i.amount,i.gst,
          (SELECT coalesce(jsonb_agg(jsonb_build_array(g.product_id,g.quantity) ORDER BY g.product_id),'[]') FROM campus.fee_plan_goods g
            WHERE (g.school_id,g.plan_id,g.item_line)=(i.school_id,i.plan_id,i.line))) ORDER BY i.line)
        FROM campus.fee_plan_items i WHERE (i.school_id,i.plan_id)=(p.school_id,p.id)) AS items,
        (SELECT coalesce(jsonb_agg(jsonb_build_array(x.label,x.due::text,x.share) ORDER BY x.line),'[]')
        FROM campus.fee_instalments x WHERE (x.school_id,x.plan_id)=(p.school_id,p.id)) AS instalments
        FROM campus.fee_plans p WHERE p.id=${c.id}`)
    ).rows
    if (!old)
      throw new Problem(409, 'This class already has a fee plan with that name for this year.')
    const items = c.items.map((item) => [
      item.name,
      item.account,
      item.amount,
      item.gst,
      item.goods
        .map((x) => [x.productId, x.quantity] as const)
        .sort(([x], [y]) => (x < y ? -1 : 1)),
    ])
    const instalments = c.instalments.map((x) => [x.label, x.due, x.share])
    if (
      digest(
        old.year,
        old.grade,
        old.name,
        old.items,
        old.instalments,
        old.late_fee,
        old.late_after,
        old.branch_id,
      ) !== digest(c.year, c.grade, c.name, items, instalments, c.lateFee, c.lateAfter, c.branchId)
    )
      throw new Problem(409, 'This request ID is already in use.')
    return { id: c.id }
  }
  const items = JSON.stringify(c.items.map((item, i) => ({ ...item, line: i + 1 })))
  await tx.execute(sql`INSERT INTO campus.fee_plan_items(school_id,plan_id,line,name,account,amount,gst)
    SELECT campus.school_ctx(),${c.id}::uuid,x.line,x.name,x.account,x.amount,x.gst
    FROM jsonb_to_recordset(${items}::jsonb) x(line smallint,name text,account text,amount int,gst smallint)`)
  if (goods.length)
    await tx.execute(sql`INSERT INTO campus.fee_plan_goods(school_id,plan_id,item_line,product_id,quantity)
      SELECT campus.school_ctx(),${c.id}::uuid,x.line,x."productId",x.quantity
      FROM jsonb_to_recordset(${JSON.stringify(goods)}::jsonb) x(line smallint,"productId" uuid,quantity int)`)
  if (c.instalments.length) {
    const parts = JSON.stringify(c.instalments.map((x, i) => ({ ...x, line: i + 1 })))
    await tx.execute(sql`INSERT INTO campus.fee_instalments(school_id,plan_id,line,label,due,share)
      SELECT campus.school_ctx(),${c.id}::uuid,x.line,x.label,x.due,x.share
      FROM jsonb_to_recordset(${parts}::jsonb) x(line smallint,label text,due date,share int)`)
  }
  return { id: c.id }
}

export async function changeFeePlan(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(key).toLowerCase()
  const c = feePlanStatus.parse(input)
  if (!(await tx.execute(sql`SELECT 1 FROM campus.fee_plans WHERE id=${id}`)).rowCount)
    throw missing()
  const saved =
    await tx.execute(sql`UPDATE campus.fee_plans SET active=${c.active},version=version+1
    WHERE id=${id} AND version=${c.version}`)
  if (!saved.rowCount) throw conflict()
  return { id }
}

// The amount includes GST at the rate given, if any.
type Charge = { name: string; account: string; amount: number; gst?: number }
// Uniforms or books that come with a bill. The size is empty until it is chosen.
export type Goods = { productId: string; itemId?: string; quantity: number }

// What each student collects for a plan, whichever charge it is listed under.
export async function planGoods(tx: Tx, planId: string): Promise<Goods[]> {
  const { rows } =
    await tx.execute(sql`SELECT g.product_id,sum(g.quantity)::int AS quantity FROM campus.fee_plan_goods g
      WHERE g.plan_id=${planId} GROUP BY 1 ORDER BY min(g.item_line),1`)
  return rows.map((row) => ({ productId: String(row.product_id), quantity: Number(row.quantity) }))
}

// Returns the earlier result when the same bills are issued again.
export async function earlierIssue(tx: Tx, requestId: string, hash: string) {
  const [earlier] = (
    await tx.execute(
      sql`SELECT payload_hash,students FROM campus.fee_schedules WHERE request_id=${requestId}`,
    )
  ).rows
  if (!earlier) return
  if (earlier.payload_hash !== hash) throw new Problem(409, 'This request ID is already in use.')
  return { students: Number(earlier.students) }
}

// Issue one bill to each student. The caller holds the ledger lock and has checked
// that this is not a repeat and that nobody here already has the bill.
export async function chargeStudents(
  tx: Tx,
  c: {
    requestId: string
    hash: string
    label: string
    posted: string
    due: string
    memo: string
    planId?: string
    service?: string
    pupils: {
      id: string
      studentId: string
      items: Charge[]
      lateFor?: string
      goods?: Goods[]
      // The bills of the plan that this one stands for, when the student pays in terms of their own.
      termOf?: string[]
      // Dues from before the school started here keep their own name and the day they were due.
      label?: string
      due?: string
    }[]
  },
) {
  if (c.due < c.posted) throw invalid('The due date cannot be before the bill date.')
  await checkPostingDate(tx, c.posted)
  // Without a GST number the school may not charge the tax, so it keeps the whole amount.
  const { gstin } = await schoolProfile(tx)
  const n = await reserveNumbers(tx, 'Fee bill', c.posted, c.pupils.length)
  const ids = JSON.stringify(c.pupils.map((pupil) => pupil.id))
  const { rows: places } = await tx.execute(sql`SELECT id,branch_id FROM campus.annual_enrolments
    WHERE id IN (SELECT jsonb_array_elements_text(${ids}::jsonb)::uuid)`)
  const branches = new Map(places.map((row) => [String(row.id), String(row.branch_id)]))
  const rows = c.pupils.map((pupil, i) => ({
    branch: branches.get(pupil.id),
    number: n.first + i,
    student: pupil.studentId,
    enrolment: pupil.id,
    bill: randomUUID(),
    entry: randomUUID(),
    amount: pupil.items.reduce((sum, item) => sum + item.amount, 0),
    items: pupil.items.map((item, line) => {
      const gst = gstin ? (item.gst ?? 0) : 0
      return { ...item, gst, tax: gstInside(item.amount, gst), line: line + 1 }
    }),
    late: pupil.lateFor ?? null,
    terms: pupil.termOf ?? null,
    label: pupil.label ?? c.label,
    due: pupil.due ?? c.due,
    goods: (pupil.goods ?? []).map((x, line) => ({
      id: randomUUID(),
      line: line + 1,
      product: x.productId,
      item: x.itemId ?? null,
      quantity: x.quantity,
    })),
  }))
  const total = rows.reduce((sum, row) => sum + row.amount, 0)
  const schedule = randomUUID()
  const planId = c.planId ?? null
  const service = c.service ?? null
  await tx.execute(sql`INSERT INTO campus.fee_schedules(school_id,id,plan_id,service,label,posted,due,students,total,actor,request_id,payload_hash)
    VALUES(campus.school_ctx(),${schedule},${planId},${service},${c.label},${c.posted},${c.due},${rows.length},${total},
      campus.user_ctx(),${c.requestId},${c.hash})`)
  const batch = sql`jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
    x(number int,student uuid,enrolment uuid,bill uuid,entry uuid,amount bigint,items jsonb,late uuid,terms jsonb,label text,due date,branch uuid)`
  const charges = sql`${batch} CROSS JOIN LATERAL jsonb_to_recordset(x.items) y(line smallint,name text,account text,amount bigint,gst smallint,tax bigint)`
  await tx.execute(sql`INSERT INTO campus.journal_entries(school_id,id,series,number,year,posted,kind,memo,actor)
    SELECT campus.school_ctx(),x.entry,${n.series},x.number,${n.year}::int,${c.posted}::date,'Fee bill',
      ${c.memo},campus.user_ctx() FROM ${batch}`)
  await tx.execute(sql`INSERT INTO campus.journal_lines(school_id,entry_id,line,account,student_id,debit,credit,branch_id)
    SELECT campus.school_ctx(),x.entry,1,${receivable},x.student,x.amount,0::bigint,x.branch FROM ${batch}
    UNION ALL SELECT campus.school_ctx(),x.entry,y.line+1,y.account,NULL::uuid,0::bigint,y.amount-y.tax,x.branch FROM ${charges}
    UNION ALL SELECT campus.school_ctx(),x.entry,max(y.line)+2,${gstPayable},NULL::uuid,0::bigint,sum(y.tax)::bigint,x.branch FROM ${charges}
      GROUP BY x.entry,x.branch HAVING sum(y.tax)>0`)
  await tx.execute(sql`INSERT INTO campus.fee_bills(school_id,id,student_id,enrolment_id,plan_id,service,schedule_id,label,issued,due,amount,entry_id,late_for,term_of)
    SELECT campus.school_ctx(),x.bill,x.student,x.enrolment,${planId}::uuid,${service}::text,${schedule}::uuid,x.label,
      ${c.posted}::date,x.due,x.amount,x.entry,x.late,
      CASE WHEN jsonb_typeof(x.terms)='array' THEN ARRAY(SELECT jsonb_array_elements_text(x.terms)) END FROM ${batch}`)
  await tx.execute(sql`INSERT INTO campus.fee_bill_items(school_id,bill_id,line,name,account,amount,gst,tax)
    SELECT campus.school_ctx(),x.bill,y.line,y.name,y.account,y.amount,CASE WHEN y.tax>0 THEN y.gst ELSE 0 END,y.tax FROM ${charges}`)
  const goods = rows.flatMap((row) => row.goods.map((x) => ({ ...x, bill: row.bill })))
  if (goods.length)
    await tx.execute(sql`INSERT INTO campus.fee_bill_goods(school_id,id,bill_id,line,product_id,item_id,quantity)
      SELECT campus.school_ctx(),x.id,x.bill,x.line,x.product,x.item,x.quantity
      FROM jsonb_to_recordset(${JSON.stringify(goods)}::jsonb) x(id uuid,bill uuid,line smallint,product uuid,item uuid,quantity int)`)
  return { students: rows.length }
}

// Bill each student in the plan's class and year, also after they moved up, who does not already have this term's bill.
export async function issuePlan(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const planId = validId.parse(key).toLowerCase()
  const c = issueBills.parse(input)
  const hash = digest('issue', planId, c)
  await lockLedger(tx)
  const earlier = await earlierIssue(tx, c.requestId, hash)
  if (earlier) return earlier
  const { rows: parts } = await tx.execute(
    sql`SELECT x.line,x.label,x.due::text,${exactShare} AS share FROM campus.fee_instalments x
      JOIN campus.fee_plans p ON (p.school_id,p.id)=(x.school_id,x.plan_id) WHERE x.plan_id=${planId} ORDER BY x.line`,
  )
  const part = c.instalment ? parts.find((x) => Number(x.line) === c.instalment) : undefined
  if (c.instalment && !part) throw invalid('Choose one of this plan’s instalments.')
  if (c.all && !parts.length) throw invalid('This plan has no instalments.')
  if (part) {
    c.label = String(part.label)
    c.due = String(part.due)
  }
  if (c.all) {
    c.label = 'All instalments'
    c.due = [c.posted, ...parts.map((x) => String(x.due))].sort().at(-1)!
  }
  if (c.due < c.posted) throw invalid('The due date cannot be before the bill date.')
  await checkPostingDate(tx, c.posted)
  const [plan] = (
    await tx.execute(sql`SELECT year,grade,name,active FROM campus.fee_plans WHERE id=${planId}`)
  ).rows
  if (!plan) throw missing()
  if (!plan.active) throw new Problem(409, 'This fee plan is archived.')
  const { rows: items } =
    await tx.execute(sql`SELECT i.line,i.name,i.account,i.amount,i.gst,a.active FROM campus.fee_plan_items i
      JOIN campus.accounts a ON (a.school_id,a.code)=(i.school_id,i.account) WHERE i.plan_id=${planId} ORDER BY i.line`)
  if (items.some((item) => !item.active))
    throw new Problem(409, 'An income account in this plan is inactive.')
  const { rows: pupils } =
    await tx.execute(sql`SELECT a.id,a.student_id,ARRAY(SELECT lower(b.label) FROM campus.fee_bills b
          WHERE (b.school_id,b.enrolment_id)=(a.school_id,a.id) AND b.plan_id IN (${samePlans}) AND b.cancel_entry IS NULL
            AND b.late_for IS NULL AND b.term_of IS NULL) AS labels,
        ARRAY(SELECT DISTINCT t FROM campus.fee_bills b,unnest(b.term_of) t
          WHERE (b.school_id,b.enrolment_id)=(a.school_id,a.id) AND b.plan_id IN (${samePlans}) AND b.cancel_entry IS NULL) AS covered,
        ARRAY(SELECT lower(b.label) FROM campus.fee_bills b WHERE (b.school_id,b.enrolment_id)=(a.school_id,a.id)
          AND b.plan_id IN (${samePlans}) AND b.cancel_entry IS NULL AND b.term_of IS NOT NULL) AS own,
        EXISTS(SELECT FROM campus.fee_bills b JOIN campus.fee_bill_goods g ON (g.school_id,g.bill_id)=(b.school_id,b.id)
          WHERE (b.school_id,b.enrolment_id)=(a.school_id,a.id) AND b.plan_id IN (${samePlans}) AND b.cancel_entry IS NULL) AS supplied
      FROM campus.fee_plans p JOIN campus.annual_enrolments a ON (a.school_id,a.year,a.grade)=(p.school_id,p.year,p.grade)
      WHERE p.id=${planId} AND ${inClass} AND ${billedBy} ORDER BY a.created,a.id`)
  if (!pupils.length)
    throw new Problem(409, 'No students are placed in this class and academic year yet.')
  const shares = parts.map((x) => Number(x.share))
  // What is billed now: one name for everybody, or each instalment with its own name and due date.
  const bills = (c.all ? parts : [{ line: c.instalment, label: c.label, due: c.due }]).map((x) => ({
    label: String(x.label),
    // An instalment that was due before the bill date is due at once.
    due: String(x.due) < c.posted ? c.posted : String(x.due),
    items: items
      .map((item) => ({
        name: String(item.name),
        account: String(item.account),
        gst: Number(item.gst),
        amount: x.line
          ? instalmentShare(Number(item.amount), shares, Number(x.line) - 1)
          : Number(item.amount),
      }))
      .filter((item) => item.amount > 0),
  }))
  if (bills.some((x) => !x.items.length)) throw invalid('This instalment is too small to bill.')
  const names = new Set(parts.map((x) => String(x.label).toLowerCase()))
  const goods = await planGoods(tx, planId)
  const due = pupils.flatMap((pupil) => {
    const labels = pupil.labels as string[]
    const covered = pupil.covered as string[]
    const own = pupil.own as string[]
    // Somebody who pays in terms of their own, or was billed for the whole plan, has these bills already.
    if (covered.includes('*') || (c.all && labels.some((x) => !names.has(x)))) return []
    return bills
      .filter((x) => ![...labels, ...covered, ...own].includes(x.label.toLowerCase()))
      .map((x, i) => ({
        id: String(pupil.id),
        studentId: String(pupil.student_id),
        ...x,
        // Instalments pay for the same uniforms and books, so only the first one brings them.
        goods: i || (parts.length && (part || c.all) && pupil.supplied) ? [] : goods,
      }))
  })
  if (!due.length)
    throw new Problem(
      409,
      c.all
        ? 'Every student already has the bills of this plan.'
        : `Every student already has a ${c.label} bill for this plan.`,
    )
  return chargeStudents(tx, {
    ...c,
    hash,
    planId,
    memo: plan.name + ' · ' + c.label,
    pupils: due,
  })
}

// The share of instalment x of plan p to bill by. Equal terms count as one part each.
export const exactShare = sql`CASE WHEN p.even_terms THEN 1 ELSE x.share END`

// Each instalment takes the difference of rounded running totals, so the instalments
// of a charge always add up to the charge itself.
const total = (shares: number[]) => shares.reduce((sum, x) => sum + x, 0)
export function instalmentShare(amount: number, shares: number[], index: number) {
  const upTo = (n: number) => Math.round((amount * total(shares.slice(0, n))) / total(shares))
  return upTo(index + 1) - upTo(index)
}

export async function settle(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(key).toLowerCase()
  const c = settleBill.parse(input)
  const request = { id: c.requestId, hash: digest('settle', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id }
  const bill = await readBill(tx, id)
  await checkPostingDate(tx, c.posted)
  if (bill.status === 'Cancelled') throw new Problem(409, 'This bill is cancelled.')
  if (c.posted < String(bill.issued)) throw invalid('Choose a date on or after the bill date.')
  if (c.amount > Number(bill.outstanding))
    throw new Problem(409, 'The amount is more than the balance due. Refresh and try again.')
  const method = c.kind === 'Payment' ? c.method : null
  const reference = c.kind === 'Payment' ? c.reference : ''
  if (reference) {
    const used =
      await tx.execute(sql`SELECT 1 FROM campus.fee_payments WHERE bill_id=${id} AND method=${method}
      AND lower(reference)=lower(${reference}) AND reversal_entry IS NULL`)
    if (used.rowCount)
      throw new Problem(409, 'This payment reference is already recorded on the bill.')
  }
  const entry = await post(tx, {
    kind: c.kind === 'Payment' ? 'Fee payment' : 'Concession',
    posted: c.posted,
    memo:
      bill.voucher +
      ' · ' +
      (c.kind === 'Payment' ? [c.method, c.reference].filter(Boolean).join(' ') : c.reason),
    branch: bill.branch_id as string | null,
    lines: [
      { account: c.kind === 'Payment' ? bank[c.method] : concessions, debit: c.amount },
      { account: receivable, credit: c.amount, student: String(bill.student_id) },
    ],
    request,
  })
  await tx.execute(sql`INSERT INTO campus.fee_payments(school_id,id,bill_id,kind,method,reference,posted,amount,entry_id)
    VALUES(campus.school_ctx(),${randomUUID()},${id},${c.kind},${method},${reference},${c.posted},${c.amount},${entry})`)
  return { id }
}

export async function reversePayment(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(key).toLowerCase()
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('reverse payment', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id }
  const [payment] = (
    await tx.execute(sql`SELECT p.entry_id,p.reversal_entry,p.receipt_id,r.advance::float8,
      EXISTS(SELECT FROM campus.payment_orders o WHERE (o.school_id,o.receipt_id)=(p.school_id,p.receipt_id)) AS online
      FROM campus.fee_payments p LEFT JOIN campus.fee_receipts r ON (r.school_id,r.id)=(p.school_id,p.receipt_id)
      WHERE p.id=${id}`)
  ).rows
  if (!payment) throw missing()
  if (payment.reversal_entry) throw new Problem(409, 'This payment is already reversed.')
  if (payment.online)
    throw new Problem(409, 'This was paid online. Refund it from Online payments instead.')
  if (Number(payment.advance))
    throw new Problem(409, 'Refund the advance on this receipt before reversing it.')
  const entry = await reverse(tx, String(payment.entry_id), c.reason, request)
  // A receipt is one entry, so reversing it reverses every bill it settled.
  if (payment.receipt_id) {
    await tx.execute(
      sql`UPDATE campus.fee_payments SET reversal_entry=${entry} WHERE receipt_id=${payment.receipt_id}`,
    )
    await tx.execute(
      sql`UPDATE campus.fee_receipts SET reversal_entry=${entry} WHERE id=${payment.receipt_id}`,
    )
  } else
    await tx.execute(sql`UPDATE campus.fee_payments SET reversal_entry=${entry} WHERE id=${id}`)
  return { id }
}

// Takes back a bill that nothing was paid on. The caller has checked that.
export async function withdrawBill(
  tx: Tx,
  id: string,
  entry: string,
  reason: string,
  request: { id: string; hash: string },
) {
  const reversal = await reverse(tx, entry, reason, request)
  await tx.execute(sql`UPDATE campus.fee_bills SET cancel_entry=${reversal} WHERE id=${id}`)
}

export async function cancelBill(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(key).toLowerCase()
  const c = reversalCommand.parse(input)
  const request = { id: c.requestId, hash: digest('cancel bill', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id }
  const bill = await readBill(tx, id)
  if (bill.admission)
    throw new Problem(409, 'An admission charge cannot be cancelled. Record a concession instead.')
  if (bill.status === 'Cancelled') throw new Problem(409, 'This bill is already cancelled.')
  if (Number(bill.outstanding) !== Number(bill.amount))
    throw new Problem(409, 'Reverse the payments and concessions on this bill first.')
  if ((await billGoods(tx, id)).some((x) => x.handed))
    throw new Problem(409, 'Take back the uniforms and books on this bill first.')
  await withdrawBill(tx, id, String(bill.entry_id), c.reason, request)
  return { id }
}
