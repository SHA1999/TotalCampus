import {
  feeReminderCommand,
  id as validId,
  termsCommand,
  type FeeBill,
  type FeeReminders,
  type StudentFees,
  type TermFees,
  type TermStudent,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { invalid, missing, Problem, requireAccess } from './base'
import {
  billedBy,
  billRows,
  chargeStudents,
  earlierIssue,
  exactShare,
  inClass,
  instalmentShare,
  planGoods,
  samePlans,
  withdrawBill,
  type Goods,
} from './billing'
import { digest, idFrom, lockLedger, schoolToday } from './ledger'

type Charge = { name: string; account: string; amount: number; gst: number }
type PlanBill = TermStudent['bills'][number] & {
  entry: string
  termOf: string[] | null
  items: Charge[]
  goods: (Goods & { handed: number })[]
}
type Plan = TermFees['plan'] & { items: Charge[]; goods: Goods[] }
type Pupil = Pick<
  TermStudent,
  'enrolmentId' | 'studentId' | 'student' | 'admissionNo' | 'section'
> & {
  bills: PlanBill[]
}

async function readPlan(tx: Tx, key: string): Promise<Plan> {
  const id = validId.parse(key).toLowerCase()
  const [plan] = (
    await tx.execute(sql`SELECT p.id,p.name,p.year,p.grade,p.active,
      (SELECT sum(i.amount)::float8 FROM campus.fee_plan_items i WHERE i.plan_id=p.id) AS total,
      (SELECT jsonb_agg(jsonb_build_object('name',i.name,'account',i.account,'amount',i.amount,'gst',i.gst) ORDER BY i.line)
        FROM campus.fee_plan_items i WHERE i.plan_id=p.id) AS items,
      (SELECT coalesce(jsonb_agg(jsonb_build_object('line',x.line,'label',x.label,'due',x.due,'share',${exactShare}) ORDER BY x.line),'[]')
        FROM campus.fee_instalments x WHERE x.plan_id=p.id) AS instalments
      FROM campus.fee_plans p WHERE p.id=${id}`)
  ).rows
  if (!plan) throw missing()
  return { ...(plan as unknown as Plan), goods: await planGoods(tx, id) }
}

// The students a plan bills, each with the bills they have for it.
async function readPupils(tx: Tx, planId: string, today: string, only?: string[]) {
  const chosen = only ? sql`AND a.id=ANY(${`{${only.join(',')}}`}::uuid[])` : sql``
  const { rows } = await tx.execute(sql`WITH pupils AS MATERIALIZED (
      SELECT a.id,a.student_id FROM campus.fee_plans p
      JOIN campus.annual_enrolments a ON (a.school_id,a.year,a.grade)=(p.school_id,p.year,p.grade)
      WHERE p.id=${planId} AND ${inClass} AND ${billedBy} ${chosen}
    ), own AS MATERIALIZED (
      SELECT b.id,b.enrolment_id,b.term_of,b.late_for FROM campus.fee_plans p JOIN campus.fee_bills b ON b.school_id=p.school_id
      WHERE p.id=${planId} AND b.enrolment_id IN (SELECT id FROM pupils) AND b.plan_id IN (${samePlans}) AND b.cancel_entry IS NULL
    )
    SELECT u.id AS "enrolmentId",s.id AS "studentId",s.name AS student,c.name AS section,
      campus.admission_label(x.admission_no,s.own_admission_no) AS "admissionNo",
      (SELECT coalesce(jsonb_agg(jsonb_build_object('id',r.id,'voucher',r.voucher,'label',r.label,'due',r.due,'amount',r.amount,
          'paid',r.paid,'conceded',r.conceded,'outstanding',r.outstanding,'status',r.status,'entry',r.entry_id,
          'lateFee',o.late_for IS NOT NULL,'termOf',o.term_of,
          'items',(SELECT jsonb_agg(jsonb_build_object('name',i.name,'account',i.account,'amount',i.amount,'gst',i.gst) ORDER BY i.line)
            FROM campus.fee_bill_items i WHERE i.bill_id=r.id),
          'goods',(SELECT coalesce(jsonb_agg(jsonb_build_object('productId',g.product_id,'itemId',g.item_id,'quantity',g.quantity,
              'handed',coalesce((SELECT -sum(m.quantity) FROM campus.stock_movements m WHERE m.goods_id=g.id),0)) ORDER BY g.line),'[]')
            FROM campus.fee_bill_goods g WHERE g.bill_id=r.id)) ORDER BY r.due,r.number),'[]')
        FROM own o JOIN (${billRows(today)}) r ON r.id=o.id WHERE o.enrolment_id=u.id) AS bills
    FROM pupils u JOIN campus.students s ON s.id=u.student_id
    JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
    LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(s.school_id,u.id)
    LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
    ORDER BY s.name,s.id`)
  return rows as unknown as Pupil[]
}

// What new terms would take the place of: the bills nothing was paid on, and the instalments of the
// plan that are not billed yet. A bill that is paid, part paid or handed out stays as it is.
function openPart(plan: Plan, bills: PlanBill[]) {
  const live = bills.filter((b) => !b.lateFee)
  if (!live.length)
    return { replaces: [], kept: [], covers: ['*'], items: plan.items, goods: plan.goods }
  const replaces = live.filter(
    (b) => b.outstanding === b.amount && !b.goods.some((g) => g.handed > 0),
  )
  const kept = live.filter((b) => !replaces.includes(b))
  const covers = new Set(replaces.flatMap((b) => b.termOf ?? [b.label.toLowerCase()]))
  const items = replaces.flatMap((b) => b.items)
  const parts = plan.instalments
  const names = parts.map((x) => x.label.toLowerCase())
  // Somebody who has a bill for the whole plan has no more instalments to come.
  if (live.every((b) => b.termOf || names.includes(b.label.toLowerCase()))) {
    const billed = new Set(live.flatMap((b) => b.termOf ?? [b.label.toLowerCase()]))
    const shares = parts.map((x) => x.share)
    if (!billed.has('*'))
      names.forEach((name, i) => {
        if (billed.has(name)) return
        covers.add(name)
        for (const item of plan.items)
          items.push({ ...item, amount: instalmentShare(item.amount, shares, i) })
      })
  }
  const merged = new Map<string, Charge>()
  for (const item of items) {
    const key = [item.name, item.account, item.gst].join('\n')
    const { name, account, gst } = item
    merged.set(key, { name, account, gst, amount: item.amount + (merged.get(key)?.amount ?? 0) })
  }
  return {
    replaces,
    kept,
    covers: [...covers],
    items: [...merged.values()].filter((x) => x.amount > 0),
    goods: replaces.flatMap((b) => b.goods.map(({ handed: _, ...g }) => g)),
  }
}
const sum = (list: { amount: number }[]) => list.reduce((all, x) => all + x.amount, 0)

// Splits charges by weight. The terms add up to each charge, and each term is exact to the paisa.
export function splitCharges<T extends { amount: number }>(items: T[], weights: number[]): T[][] {
  const total = sum(items)
  const whole = weights.reduce((all, x) => all + x, 0)
  // The largest charge takes the rounding of the others.
  const largest = items.reduce((at, x, i) => (x.amount > items[at].amount ? i : at), 0)
  let before = items.map(() => 0)
  let weight = 0
  return weights.map((x) => {
    weight += x
    const upTo = Math.round(total * (weight / whole))
    const now = items.map((item) => Math.round(item.amount * (upTo / total)))
    now[largest] = upTo - now.reduce((all, n, i) => (i === largest ? all : all + n), 0)
    const term = items.map((item, i) => ({ ...item, amount: now[i] - before[i] }))
    before = now
    return term
  })
}

export async function termFees(tx: Tx, key: string): Promise<TermFees> {
  await requireAccess(tx, 'fees')
  const { items, goods, ...plan } = await readPlan(tx, key)
  const today = await schoolToday(tx)
  const pupils = await readPupils(tx, plan.id, today)
  const ids = `{${pupils.map((x) => x.studentId).join(',')}}`
  const { rows } = await tx.execute(
    sql`SELECT student,last::text FROM campus.fee_reminders(${ids}::uuid[])`,
  )
  const reminded = new Map(rows.map((row) => [String(row.student), String(row.last)]))
  return {
    today,
    plan,
    students: pupils.map(({ bills, ...pupil }) => {
      const open = openPart({ ...plan, items, goods }, bills)
      return {
        ...pupil,
        bills: bills.map(({ entry: _e, termOf: _t, items: _i, goods: _g, ...bill }) => bill),
        unbilled: !bills.some((b) => !b.lateFee),
        open: sum(open.items),
        kept: open.kept.map((b) => b.label),
        reminded: reminded.get(pupil.studentId) ?? null,
      }
    }),
  }
}

// Puts what each student still has to pay for a plan in terms. Their unpaid bills are cancelled and
// a bill for each term takes their place, all in one step. Income is unchanged.
export async function setTerms(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = termsCommand.parse(input)
  const hash = digest('terms', key.toLowerCase(), c)
  await lockLedger(tx)
  const earlier = await earlierIssue(tx, c.requestId, hash)
  if (earlier) return { students: c.students.length }
  const plan = await readPlan(tx, key)
  const today = await schoolToday(tx)
  const labels = c.terms.map((x) => x.label.toLowerCase())
  if (new Set(labels).size !== labels.length) throw invalid('Give each term a different name.')
  if (c.terms.some((x, i) => i && x.due < c.terms[i - 1].due))
    throw invalid('List the terms in order of their due dates.')
  if (c.terms[0].due < today) throw invalid('The first due date cannot be in the past.')
  const pupils = new Map(
    (
      await readPupils(
        tx,
        plan.id,
        today,
        c.students.map((x) => x.enrolmentId),
      )
    ).map((x) => [x.enrolmentId, x]),
  )
  const { rows } = await tx.execute(
    sql`SELECT code FROM campus.accounts WHERE active AND type='Income'`,
  )
  const income = new Set(rows.map((row) => String(row.code)))
  const bills: Parameters<typeof chargeStudents>[1]['pupils'] = []
  for (const { enrolmentId, amount } of c.students) {
    const pupil = pupils.get(enrolmentId)
    if (!pupil) throw missing()
    const open = openPart(plan, pupil.bills)
    if (sum(open.items) !== amount)
      throw new Problem(
        409,
        `The bills of ${pupil.student} changed in the meantime. Refresh and try again.`,
      )
    if (!plan.active && !open.replaces.length) throw new Problem(409, 'This fee plan is archived.')
    if (open.items.some((x) => !income.has(x.account)))
      throw new Problem(409, 'An income account in this plan is inactive.')
    const taken = open.kept.find((b) => labels.includes(b.label.toLowerCase()))
    if (taken)
      throw invalid(`${pupil.student} already has a bill named ${taken.label}. Use other names.`)
    const terms = splitCharges(
      open.items,
      c.terms.map((x) => x.weight),
    )
    if (terms.some((x) => sum(x) < 100 || x.some((item) => item.amount < 0)))
      throw invalid('Each term must be at least ₹1.')
    for (const bill of open.replaces) {
      const request = digest(hash, bill.id)
      await withdrawBill(tx, bill.id, bill.entry, 'Paid in terms instead', {
        id: idFrom(request),
        hash: request,
      })
    }
    terms.forEach((items, i) =>
      bills.push({
        id: enrolmentId,
        studentId: pupil.studentId,
        label: c.terms[i].label,
        due: c.terms[i].due,
        items: items.filter((x) => x.amount > 0),
        goods: i ? [] : open.goods,
        termOf: open.covers,
      }),
    )
  }
  await chargeStudents(tx, {
    requestId: c.requestId,
    hash,
    label: 'Terms',
    posted: today,
    due: c.terms.at(-1)!.due,
    memo: plan.name + ' · in terms',
    planId: plan.id,
    pupils: bills,
  })
  return { students: c.students.length }
}

// Reminds the families of these bills by the alerts that the school has turned on.
export async function remindFees(tx: Tx, input: unknown): Promise<FeeReminders> {
  await requireAccess(tx, 'payment')
  const { bills } = feeReminderCommand.parse(input)
  const { rows } = await tx.execute(
    sql`SELECT sent,reached FROM campus.remind_fees(${`{${bills.join(',')}}`}::uuid[])`,
  )
  if (!rows.length) throw new Problem(409, 'These bills are already paid. Refresh the page.')
  return {
    sent: rows.filter((x) => x.sent).length,
    already: rows.filter((x) => !x.sent && x.reached).length,
    unreachable: rows.filter((x) => !x.reached).length,
  }
}

// Every bill of one student, for the student record.
export async function studentFees(tx: Tx, key: string): Promise<StudentFees> {
  await requireAccess(tx, 'fees')
  const id = validId.parse(key).toLowerCase()
  const today = await schoolToday(tx)
  const { rows } =
    await tx.execute(sql`SELECT id,voucher,student,"admissionNo",grade,label,issued,due,amount,paid,conceded,outstanding,status
      FROM (${billRows(today)}) b WHERE b.student_id=${id} AND b.status<>'Cancelled' ORDER BY b.due DESC,b.number DESC LIMIT 200`)
  return { today, bills: rows as unknown as FeeBill[] }
}
