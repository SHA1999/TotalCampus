import { randomUUID } from 'node:crypto'
import {
  checkoutResult,
  familyPayCommand,
  feeReportQuery,
  lateFeeCommand,
  receiptCommand,
  refundCommand,
  sandboxOutcome,
  studentBillsQuery,
  id as validId,
  type CheckoutOrder,
  type FamilyPayments,
  type FeeReport,
  type OpenBill,
  type PaymentOrder,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { sandboxCheckout, type Gateway, type GatewayEvent } from '@campus/integrations'
import { invalid, missing, Problem, requireAccess } from './base'
import { askGateway, gatewayNamed, gatewayOf, paymentGateway, sandboxSecret } from './gateways'
import { billRows, chargeStudents } from './billing'
import {
  bank,
  byBranch,
  checkPostingDate,
  digest,
  idFrom,
  lockLedger,
  post,
  receivable,
  replayed,
  schoolToday,
  type Line,
} from './ledger'

export const gatewayClearing = '1020'
export const feeAdvances = '2300'
export const lateFees = '4050'
const methodAccount = (method: string) =>
  method === 'Online' ? gatewayClearing : bank[method as keyof typeof bank]

type Allocation = {
  bill: string
  student: string
  voucher: string
  amount: number
  // The branch that billed it.
  branch: string | null
}

// One entry: the money in, against each bill's receivable and any advance.
// The caller holds the ledger lock and has checked the date and the balances.
export async function postReceipt(
  tx: Tx,
  r: {
    method: string
    reference: string
    posted: string
    amount: number
    advance: number
    // The branch that holds the advance. Without one it is shared.
    advanceBranch?: string | null
    allocations: Allocation[]
    request?: { id: string; hash: string }
  },
) {
  const advanceBranch = r.advanceBranch ?? null
  const lines: Line[] = byBranch([
    ...r.allocations,
    { branch: advanceBranch, amount: r.advance },
  ]).map((x) => ({ account: methodAccount(r.method), debit: x.amount, branch: x.branch }))
  for (const x of r.allocations)
    lines.push({ account: receivable, credit: x.amount, student: x.student, branch: x.branch })
  if (r.advance) lines.push({ account: feeAdvances, credit: r.advance, branch: advanceBranch })
  const vouchers = r.allocations.map((x) => x.voucher).join(', ')
  const memo = (
    'Receipt · ' +
    [r.method, r.reference].filter(Boolean).join(' ') +
    (vouchers ? ' · ' + vouchers : '') +
    (r.advance ? ' · advance' : '')
  ).slice(0, 300)
  const entry = await post(tx, {
    kind: 'Fee payment',
    posted: r.posted,
    memo,
    branch: null,
    lines,
    request: r.request,
  })
  const id = randomUUID()
  await tx.execute(sql`INSERT INTO campus.fee_receipts(school_id,id,method,reference,posted,amount,advance,entry_id)
    VALUES(campus.school_ctx(),${id},${r.method},${r.reference},${r.posted},${r.amount},${r.advance},${entry})`)
  if (r.allocations.length) {
    const rows = JSON.stringify(r.allocations.map((x) => ({ bill: x.bill, amount: x.amount })))
    await tx.execute(sql`INSERT INTO campus.fee_payments(school_id,id,bill_id,kind,method,reference,posted,amount,entry_id,receipt_id)
      SELECT campus.school_ctx(),gen_random_uuid(),x.bill,'Payment',${r.method},${r.reference},${r.posted}::date,x.amount,
        ${entry}::uuid,${id}::uuid FROM jsonb_to_recordset(${rows}::jsonb) x(bill uuid,amount bigint)`)
  }
  return { id, entry }
}

async function readBills(tx: Tx, ids: string[]) {
  const { rows } = await tx.execute(
    sql`SELECT * FROM (${billRows(await schoolToday(tx))}) b WHERE b.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)`,
  )
  return new Map(rows.map((row) => [String(row.id), row]))
}

// Open bills for a student search, so one receipt can settle several of them.
export async function openBills(tx: Tx, input: unknown): Promise<OpenBill[]> {
  await requireAccess(tx, 'fees')
  const { q } = studentBillsQuery.parse(input)
  const { rows } =
    await tx.execute(sql`SELECT id,voucher,student,student_id AS "studentId","admissionNo",label,due,outstanding
    FROM (${billRows(await schoolToday(tx))}) b WHERE b.outstanding>0
      -- The students first, so only their bills are worked out.
      AND b.student_id=ANY(ARRAY(SELECT s.id FROM campus.students s
        JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
        WHERE strpos(lower(s.name||' '||campus.admission_label(x.admission_no,s.own_admission_no)),lower(${q}))>0))
    ORDER BY b.student,b.due,b.number LIMIT 40`)
  return rows as unknown as OpenBill[]
}

export async function collect(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = receiptCommand.parse(input)
  const request = { id: c.requestId, hash: digest('receipt', c) }
  await lockLedger(tx)
  const earlier = await replayed(tx, request)
  if (earlier) {
    const [row] = (
      await tx.execute(sql`SELECT id FROM campus.fee_receipts WHERE entry_id=${earlier}`)
    ).rows
    return { id: String(row.id) }
  }
  await checkPostingDate(tx, c.posted)
  const bills = await readBills(
    tx,
    c.allocations.map((x) => x.bill),
  )
  const allocations: Allocation[] = []
  for (const x of c.allocations) {
    const bill = bills.get(x.bill)
    if (!bill) throw missing()
    if (bill.status === 'Cancelled') throw new Problem(409, `${bill.voucher} is cancelled.`)
    if (c.posted < String(bill.issued))
      throw invalid(`Choose a date on or after the date of ${bill.voucher}.`)
    if (x.amount > Number(bill.outstanding))
      throw new Problem(
        409,
        `The amount for ${bill.voucher} is more than its balance. Refresh and try again.`,
      )
    allocations.push({
      bill: x.bill,
      student: String(bill.student_id),
      voucher: String(bill.voucher),
      branch: bill.branch_id as string | null,
      amount: x.amount,
    })
  }
  const { id } = await postReceipt(tx, { ...c, advance: 0, allocations, request })
  return { id }
}

// Bill the late fee of each plan once for every bill still unpaid after its grace period.
export async function applyLateFees(tx: Tx, input: unknown) {
  await requireAccess(tx, 'payment')
  const c = lateFeeCommand.parse(input)
  await lockLedger(tx)
  await checkPostingDate(tx, c.posted)
  const [account] = (
    await tx.execute(sql`SELECT active FROM campus.accounts WHERE code=${lateFees}`)
  ).rows
  if (!account?.active) throw new Problem(409, 'Turn on the Late fees account first.')
  const { rows } =
    await tx.execute(sql`SELECT f.id AS bill,f.student_id,f.enrolment_id,f.label,p.id AS plan,p.name,p.late_fee
    FROM campus.fee_balances b
    JOIN campus.fee_bills f ON (f.school_id,f.id)=(b.school_id,b.bill_id)
    JOIN campus.fee_plans p ON (p.school_id,p.id)=(f.school_id,f.plan_id)
    WHERE NOT b.cancelled AND b.outstanding>0 AND f.late_for IS NULL AND p.late_fee IS NOT NULL
      AND b.due+p.late_after<${c.posted}::date AND f.issued<=${c.posted}::date
      AND NOT EXISTS(SELECT FROM campus.fee_bills l WHERE (l.school_id,l.late_for)=(f.school_id,f.id) AND l.cancel_entry IS NULL)
    ORDER BY p.id,f.label,f.issued,f.id`)
  const groups = new Map<string, typeof rows>()
  for (const row of rows) {
    const key = row.plan + '\n' + row.label
    groups.set(key, [...(groups.get(key) ?? []), row])
  }
  let bills = 0
  for (const [key, group] of groups) {
    const hash = digest('late fee', c, key)
    const label = ('Late fee · ' + group[0].label).slice(0, 60)
    // A separate schedule for each plan and term, with an ID derived from the request.
    const requestId = idFrom(hash)
    const result = await chargeStudents(tx, {
      requestId,
      hash,
      label,
      posted: c.posted,
      due: c.posted,
      memo: group[0].name + ' · ' + label,
      planId: String(group[0].plan),
      pupils: group.map((row) => ({
        id: String(row.enrolment_id),
        studentId: String(row.student_id),
        lateFor: String(row.bill),
        items: [{ name: 'Late fee', account: lateFees, amount: Number(row.late_fee) }],
      })),
    })
    bills += result.students
  }
  return { bills }
}

// A parent starts paying one or more open bills of their children.
export async function startFamilyPayment(tx: Tx, input: unknown): Promise<CheckoutOrder> {
  await requireAccess(tx, 'family')
  const c = familyPayCommand.parse(input)
  const bills = [...new Set(c.bills)].sort()
  const hash = digest('family payment', bills)
  const [school] = (await tx.execute(sql`SELECT name FROM campus.schools`)).rows
  const checkout = (row: Record<string, unknown>, gateway: Gateway) => ({
    id: String(row.id),
    gateway: gateway.name,
    keyId: gateway.keyId,
    live: gateway.live,
    session: row.gateway_session ? String(row.gateway_session) : null,
    gatewayOrder: String(row.gateway_order),
    amount: Number(row.amount),
    school: String(school.name),
  })
  const closed = () =>
    new Problem(409, 'This school does not take payments online now. Pay at the school office.')
  const [old] = (
    await tx.execute(
      sql`SELECT id,gateway,gateway_order,gateway_session,amount::float8,payload_hash FROM campus.payment_orders WHERE request_id=${c.requestId}`,
    )
  ).rows
  if (old) {
    if (old.payload_hash !== hash) throw new Problem(409, 'This request ID is already in use.')
    const begun = await gatewayOf(tx, String(old.gateway))
    if (!begun) throw closed()
    return checkout(old, begun)
  }
  const gateway = await paymentGateway(tx)
  if (!gateway) throw closed()
  const { rows } = await tx.execute(
    sql`SELECT bill_id,outstanding::float8 FROM campus.family_open_bills() WHERE bill_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(bills)}::jsonb)::uuid)`,
  )
  if (rows.length !== bills.length)
    throw new Problem(409, 'A bill is already paid or is no longer open. Refresh and try again.')
  const allocations = rows.map((row) => ({
    bill: String(row.bill_id),
    amount: Number(row.outstanding),
  }))
  const amount = allocations.reduce((sum, x) => sum + x.amount, 0)
  if (amount < 100) throw invalid('Online payments start at ₹1.')
  const id = randomUUID()
  const payer = gateway.name === 'Cashfree' ? await payerOf(tx) : undefined
  const order = await askGateway(() => gateway.createOrder(amount, id.replaceAll('-', ''), payer))
  await tx.execute(sql`INSERT INTO campus.payment_orders(school_id,id,gateway,gateway_order,gateway_session,amount,allocations,created_by,request_id,payload_hash)
    VALUES(campus.school_ctx(),${id},${gateway.name},${order.id},${order.session ?? null},${amount},${JSON.stringify(allocations)}::jsonb,
      campus.user_ctx(),${c.requestId},${hash})`)
  return checkout({ id, gateway_order: order.id, gateway_session: order.session, amount }, gateway)
}
// Cashfree asks who pays. The parent's own mobile number, the one codes go to.
async function payerOf(tx: Tx) {
  const [row] = (
    await tx.execute(
      sql`SELECT campus.school_ctx()||':'||campus.user_ctx() AS id,(SELECT phone FROM campus.code_target()) AS phone`,
    )
  ).rows
  if (!/^[6-9]\d{9}$/.test(String(row.phone ?? '')))
    throw invalid('Ask the school office to add your mobile number, and then pay online.')
  return { id: String(row.id), phone: String(row.phone) }
}

export async function familyPayments(tx: Tx): Promise<FamilyPayments> {
  await requireAccess(tx, 'family')
  const { rows } =
    await tx.execute(sql`SELECT id,gateway,amount::float8,status,created::text,paid::text,
    bills,refunded::float8 FROM campus.family_orders()`)
  return {
    gateway: (await paymentGateway(tx))?.name ?? null,
    orders: rows as unknown as FamilyPayments['orders'],
  }
}

// The family's own order, for checkout and confirmation.
export async function familyOrder(tx: Tx, key: string) {
  await requireAccess(tx, 'family')
  const id = validId.parse(key).toLowerCase()
  const [order] = (
    await tx.execute(sql`SELECT o.gateway,o.gateway_order,o.status,o.school_id FROM campus.payment_orders o
      WHERE o.id=${id} AND o.created_by=campus.user_ctx()`)
  ).rows
  if (!order) throw missing()
  return {
    school: String(order.school_id),
    gateway: String(order.gateway),
    gatewayOrder: String(order.gateway_order),
    status: String(order.status),
  }
}

// The sandbox's checkout page: a successful test payment returns a signed result.
export async function sandboxCheckoutFor(tx: Tx, key: string, input: unknown) {
  const { outcome } = sandboxOutcome.parse(input)
  const order = await familyOrder(tx, key)
  if (order.gateway !== 'Sandbox') throw new Problem(409, 'This order uses the live gateway.')
  // A practice payment settles real bills in the books, so it stops when the school stops using it.
  if ((await paymentGateway(tx))?.name !== 'Sandbox')
    throw new Problem(409, 'This school does not use practice payments now.')
  if (!['Created', 'Failed'].includes(order.status))
    throw new Problem(409, 'This order is already settled.')
  if (outcome === 'failure') return { failed: true as const }
  return sandboxCheckout(sandboxSecret(), order.gatewayOrder)
}

// Proof that an order was paid. The provider's signature is checked, or the provider is asked.
export async function verifyCheckout(
  order: { school: string; gateway: string; gatewayOrder: string },
  input: unknown,
) {
  const proof = checkoutResult.parse(input)
  const gateway = gatewayNamed(order.school, order.gateway)
  if (!gateway) throw new Problem(409, 'This school no longer uses that payment provider.')
  const paid = await askGateway(() => gateway.confirm(order.gatewayOrder, proof))
  if (paid) return paid
  throw order.gateway === 'Cashfree'
    ? new Problem(
        409,
        'The payment is not complete. If money left your account, wait a few minutes.',
      )
    : new Problem(400, 'The payment could not be verified.')
}

// Records a captured payment once, against the bills chosen when the order was made.
// Runs as the school's owner account, because the parent has no ledger access.
export async function settleOrder(
  tx: Tx,
  p: { gateway: string; order: string; payment: string; amount?: number; currency?: string },
) {
  await lockLedger(tx)
  const [order] = (
    await tx.execute(sql`SELECT id,amount::float8,allocations,status,gateway_payment,onboarding_id FROM campus.payment_orders
      WHERE gateway=${p.gateway} AND gateway_order=${p.order} FOR UPDATE`)
  ).rows
  if (!order) return 'Unknown order'
  if (order.gateway_payment === p.payment) return 'Already recorded'
  if (['Paid', 'Refunded'].includes(String(order.status))) {
    await tx.execute(sql`UPDATE campus.payment_orders SET note=${('Second payment ' + p.payment + ' needs a refund in the gateway dashboard').slice(0, 200)}
      WHERE id=${order.id}`)
    return 'Second payment for a settled order'
  }
  if (order.status === 'Review') return 'Order is held for review'
  if (
    (p.amount !== undefined && p.amount !== Number(order.amount)) ||
    (p.currency ?? 'INR') !== 'INR'
  ) {
    await tx.execute(sql`UPDATE campus.payment_orders SET status='Review',
      note=${('Gateway reported ' + p.amount + ' ' + p.currency + ' for payment ' + p.payment).slice(0, 200)}
      WHERE id=${order.id}`)
    return 'Amount or currency differs'
  }
  const wanted = order.allocations as { bill: string; amount: number }[]
  const bills = await readBills(
    tx,
    wanted.map((x) => x.bill),
  )
  const allocations: Allocation[] = []
  for (const x of wanted) {
    const bill = bills.get(x.bill)
    const amount = bill ? Math.min(x.amount, Number(bill.outstanding)) : 0
    if (amount > 0)
      allocations.push({
        bill: x.bill,
        student: String(bill!.student_id),
        voucher: String(bill!.voucher),
        branch: bill!.branch_id as string | null,
        amount,
      })
  }
  const allocated = allocations.reduce((sum, x) => sum + x.amount, 0)
  const total = Number(order.amount)
  // An admission fee is held for the branch the child joins, and other money for the branch of its bills.
  const [holder] = order.onboarding_id
    ? (
        await tx.execute(sql`SELECT e.branch_id FROM campus.onboardings o
          JOIN campus.enquiries e ON (e.school_id,e.id)=(o.school_id,o.lead_id) WHERE o.id=${order.onboarding_id}`)
      ).rows
    : [...bills.values()]
  const receipt = await postReceipt(tx, {
    method: 'Online',
    reference: p.payment,
    posted: await schoolToday(tx),
    amount: total,
    advance: total - allocated,
    advanceBranch: holder?.branch_id as string | null | undefined,
    allocations,
  })
  await tx.execute(sql`UPDATE campus.payment_orders SET status='Paid',gateway_payment=${p.payment},receipt_id=${receipt.id},
    paid=now(),note=${total > allocated && !order.onboarding_id ? 'Part of this payment is held as an advance to refund' : ''} WHERE id=${order.id}`)
  return total > allocated ? 'Recorded with an advance' : 'Recorded'
}

// A signed webhook. Each event ID is handled once, in any order.
export async function handleGatewayEvent(
  tx: Tx,
  gateway: string,
  eventId: string,
  event: GatewayEvent,
) {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(eventId)) throw invalid('Missing event ID.')
  await lockLedger(tx)
  const [seen] = (
    await tx.execute(
      sql`SELECT outcome FROM campus.gateway_events WHERE gateway=${gateway} AND event_id=${eventId}`,
    )
  ).rows
  if (seen) return { outcome: String(seen.outcome), replay: true }
  const { kind } = event
  let outcome = 'Ignored'
  if (event.type === 'paid')
    outcome = await settleOrder(tx, {
      gateway,
      order: event.order,
      payment: event.payment,
      amount: event.amount,
      currency: event.currency,
    })
  else if (event.type === 'failed') {
    const failed = await tx.execute(sql`UPDATE campus.payment_orders SET status='Failed',
      note=${event.reason || 'The payment failed'}
      WHERE gateway=${gateway} AND gateway_order=${event.order} AND status='Created'`)
    outcome = failed.rowCount ? 'Marked failed' : 'No open order'
  } else if (event.type === 'refund') {
    const done = await tx.execute(sql`UPDATE campus.payment_refunds
      SET status=${event.done ? 'Processed' : 'Failed'}
      WHERE gateway_refund=${event.refund} AND status='Pending'`)
    outcome = done.rowCount ? 'Refund updated' : 'No pending refund'
  }
  await tx.execute(sql`INSERT INTO campus.gateway_events(school_id,gateway,event_id,kind,outcome)
    VALUES(campus.school_ctx(),${gateway},${eventId},${kind},${outcome})`)
  return { outcome, replay: false }
}

// Refund a whole online payment, which reopens its bills, or only its advance.
export async function refundOrder(tx: Tx, key: string, input: unknown) {
  await requireAccess(tx, 'payment')
  const id = validId.parse(key).toLowerCase()
  const c = refundCommand.parse(input)
  const request = { id: c.requestId, hash: digest('refund', id, c) }
  await lockLedger(tx)
  if (await replayed(tx, request)) return { id }
  const [order] = (
    await tx.execute(sql`SELECT o.status,o.gateway,o.gateway_order,o.gateway_payment,o.amount::float8,o.receipt_id,
      r.advance::float8,r.advance_refunded::float8,r.advance_applied::float8,
      (SELECT l.branch_id FROM campus.journal_lines l WHERE (l.school_id,l.entry_id)=(r.school_id,r.entry_id)
        AND l.account=${feeAdvances} LIMIT 1) AS advance_branch,
      campus.sees_entry(r.entry_id) AS whole FROM campus.payment_orders o
      LEFT JOIN campus.fee_receipts r ON (r.school_id,r.id)=(o.school_id,o.receipt_id) WHERE o.id=${id}`)
  ).rows
  if (!order) throw missing()
  if (order.status !== 'Paid') throw new Problem(409, 'Only a paid order can be refunded.')
  const gateway = await gatewayOf(tx, String(order.gateway))
  if (!gateway)
    throw new Problem(
      409,
      `This was paid through ${order.gateway}. Add its keys again under School settings, Payments, or refund it on the ${order.gateway} website.`,
    )
  // An advance applied to a bill later, as admission onboarding does, is refunded with that bill's payment.
  const advanceLeft =
    Number(order.advance) - Number(order.advance_refunded) - Number(order.advance_applied)
  const elsewhere = () =>
    new Problem(
      409,
      'This payment also covers a student at another branch. Ask someone who works at every branch to refund it.',
    )
  if (!order.whole) throw elsewhere()
  const advanceBranch = order.advance_branch as string | null
  let amount: number, lines: Line[]
  if (c.scope === 'Advance') {
    if (!advanceLeft) throw new Problem(409, 'There is no advance left to refund on this payment.')
    amount = advanceLeft
    lines = [
      { account: feeAdvances, debit: amount, branch: advanceBranch },
      { account: gatewayClearing, credit: amount, branch: advanceBranch },
    ]
  } else {
    const { rows } = await tx.execute(
      sql`SELECT p.amount::float8,b.student_id AS student,b.branch_id AS branch FROM campus.fee_payments p
        LEFT JOIN campus.fee_bills b ON (b.school_id,b.id)=(p.school_id,p.bill_id)
        WHERE p.receipt_id=${order.receipt_id} AND p.reversal_entry IS NULL ORDER BY p.bill_id`,
    )
    if (rows.some((row) => !row.student)) throw elsewhere()
    amount = rows.reduce((sum, row) => sum + Number(row.amount), 0) + advanceLeft
    lines = rows.map((row) => ({
      account: receivable,
      debit: Number(row.amount),
      student: String(row.student),
      branch: row.branch as string | null,
    }))
    if (advanceLeft) lines.push({ account: feeAdvances, debit: advanceLeft, branch: advanceBranch })
    const parts = lines.map((x) => ({ branch: x.branch ?? null, amount: x.debit ?? 0 }))
    for (const x of byBranch(parts))
      lines.push({ account: gatewayClearing, credit: x.amount, branch: x.branch })
  }
  const posted = await schoolToday(tx)
  await checkPostingDate(tx, posted)
  const entry = await post(tx, {
    kind: 'Refund',
    posted,
    memo: `Refund of ${order.gateway_payment} · ${c.reason}`.slice(0, 300),
    branch: null,
    lines,
    request,
  })
  if (c.scope === 'Advance') {
    await tx.execute(sql`UPDATE campus.fee_receipts SET advance_refunded=advance_refunded+${amount}
      WHERE id=${order.receipt_id}`)
  } else {
    await tx.execute(
      sql`UPDATE campus.fee_payments SET reversal_entry=${entry} WHERE receipt_id=${order.receipt_id} AND reversal_entry IS NULL`,
    )
    await tx.execute(
      sql`UPDATE campus.fee_receipts SET reversal_entry=${entry} WHERE id=${order.receipt_id}`,
    )
    await tx.execute(sql`UPDATE campus.payment_orders SET status='Refunded' WHERE id=${id}`)
  }
  // The gateway is called last, so a failed database step never leaves money refunded.
  const refund = await askGateway(() =>
    gateway.refund({
      order: String(order.gateway_order),
      payment: String(order.gateway_payment),
      amount,
      receipt: entry.slice(0, 40),
    }),
  )
  await tx.execute(sql`INSERT INTO campus.payment_refunds(school_id,id,order_id,scope,amount,reason,gateway_refund,status,entry_id,actor)
    VALUES(campus.school_ctx(),${randomUUID()},${id},${c.scope},${amount},${c.reason},${refund.id},
      ${refund.status === 'processed' ? 'Processed' : 'Pending'},${entry},campus.user_ctx())`)
  return { id }
}

// Daily collection by method, the receipts behind it, defaulters and recent online orders.
export async function feeReport(tx: Tx, input: unknown): Promise<FeeReport> {
  await requireAccess(tx, 'fees')
  const { from, to } = feeReportQuery.parse(input)
  if (to < from) throw invalid('The end date cannot be before the start date.')
  if (Date.parse(to) - Date.parse(from) > 92 * 86_400_000)
    throw invalid('Choose a range of up to three months.')
  const today = await schoolToday(tx)
  const money = sql`(SELECT * FROM (
    -- One receipt can settle bills of two branches. Somebody who sees one of them counts that part.
    SELECT r.posted,r.method,r.reference,coalesce((SELECT sum(l.debit) FROM campus.journal_lines l
      WHERE (l.school_id,l.entry_id)=(r.school_id,r.entry_id)),r.amount)::bigint AS amount,r.entry_id,
      (SELECT y.id FROM campus.fee_payments y WHERE (y.school_id,y.receipt_id)=(r.school_id,r.id) AND y.reversal_entry IS NULL LIMIT 1) AS payment
      FROM campus.fee_receipts r WHERE r.reversal_entry IS NULL
    UNION ALL
    SELECT p.posted,p.method,p.reference,p.amount,p.entry_id,p.id FROM campus.fee_payments p
     WHERE p.kind='Payment' AND p.receipt_id IS NULL AND p.reversal_entry IS NULL
  ) u WHERE u.posted BETWEEN ${from}::date AND ${to}::date) m`
  const { rows: days } =
    await tx.execute(sql`SELECT m.posted::text AS day,m.method,count(*)::int AS receipts,
    sum(m.amount)::float8 AS amount FROM ${money} GROUP BY 1,2 ORDER BY 1 DESC,2`)
  const { rows: receipts } =
    await tx.execute(sql`SELECT e.voucher,m.payment,m.posted::text,m.method,m.reference,m.amount::float8,
    coalesce((SELECT string_agg(DISTINCT s.name,', ') FROM campus.journal_lines l JOIN campus.students s
      ON (s.school_id,s.id)=(l.school_id,l.student_id) WHERE (l.school_id,l.entry_id)=(e.school_id,e.id)),
      -- An admission fee is received before the student record exists.
      (SELECT n.student||' · Admission fee' FROM campus.fee_receipts f
        LEFT JOIN campus.payment_orders o ON (o.school_id,o.receipt_id)=(f.school_id,f.id)
        JOIN campus.onboardings n ON n.school_id=f.school_id AND (n.receipt_id=f.id OR n.id=o.onboarding_id)
        WHERE (f.school_id,f.entry_id)=(e.school_id,e.id) LIMIT 1),'') AS students
    FROM ${money} JOIN campus.journal_entries e ON e.id=m.entry_id ORDER BY m.posted DESC,e.number DESC LIMIT 300`)
  const [{ refunds }] = (
    await tx.execute(sql`SELECT coalesce(sum(amount),0)::float8 AS refunds FROM campus.payment_refunds
      WHERE status<>'Failed' AND (created AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${from}::date AND ${to}::date`)
  ).rows
  const { rows: gst } =
    await tx.execute(sql`SELECT i.gst AS rate,count(DISTINCT b.id)::int AS bills,sum(i.amount)::float8 AS amount,sum(i.tax)::float8 AS tax
      FROM campus.fee_bill_items i JOIN campus.fee_bills b ON (b.school_id,b.id)=(i.school_id,i.bill_id)
      WHERE i.tax>0 AND b.cancel_entry IS NULL AND b.issued BETWEEN ${from}::date AND ${to}::date GROUP BY 1 ORDER BY 1`)
  const { rows: defaulters } = await tx.execute(sql`SELECT s.id AS "studentId",s.name AS student,
    campus.admission_label(x.admission_no,s.own_admission_no) AS "admissionNo",
    (SELECT a.grade FROM campus.annual_enrolments a WHERE (a.school_id,a.student_id)=(s.school_id,s.id)
      ORDER BY a.active DESC,a.year DESC,a.created DESC LIMIT 1) AS grade,
    coalesce(g.name,'') AS guardian,coalesce(g.phone,'') AS phone,
    d.bills,d.overdue::float8,d.oldest::text AS "oldestDue",(${today}::date-d.oldest) AS days,d.ids AS "billIds"
    FROM (SELECT school_id,student_id,count(*)::int AS bills,array_agg(bill_id) AS ids,sum(outstanding) AS overdue,min(due) AS oldest
      FROM campus.fee_balances WHERE NOT cancelled AND outstanding>0 AND due<${today}::date GROUP BY 1,2) d
    JOIN campus.students s ON (s.school_id,s.id)=(d.school_id,d.student_id)
    JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
    LEFT JOIN LATERAL (SELECT gu.name,gu.phone FROM campus.student_guardians l
      JOIN campus.guardians gu ON (gu.school_id,gu.id)=(l.school_id,l.guardian_id)
      WHERE (l.school_id,l.student_id)=(s.school_id,s.id) AND l.status<>'Revoked'
      ORDER BY l.status='Verified' DESC,gu.name LIMIT 1) g ON true
    ORDER BY d.overdue DESC,s.name LIMIT 200`)
  return {
    from,
    to,
    days,
    receipts,
    refunds: Number(refunds),
    gst,
    defaulters,
    orders: await paymentOrders(tx),
  } as unknown as FeeReport
}

async function paymentOrders(tx: Tx): Promise<PaymentOrder[]> {
  const { rows } = await tx.execute(sql`SELECT o.id,o.gateway,o.gateway_order AS "gatewayOrder",
    o.gateway_payment AS "gatewayPayment",o.amount::float8,o.status,o.note,o.created_by AS "createdBy",o.created::text,
    e.voucher AS receipt,coalesce(r.advance,0)::float8 AS advance,coalesce(r.advance_refunded,0)::float8 AS "advanceRefunded",
    -- An admission fee is asked for before there is a student or a bill.
    CASE WHEN o.onboarding_id IS NOT NULL THEN (SELECT jsonb_build_array(jsonb_build_object('bill',o.id,'amount',o.amount,
        'label','Admission fee','student',coalesce(max(n.student),'')))
      FROM campus.onboardings n WHERE (n.school_id,n.id)=(o.school_id,o.onboarding_id))
    ELSE (SELECT coalesce(jsonb_agg(jsonb_build_object('bill',a->>'bill','amount',(a->>'amount')::bigint,'label',b.label,'student',s.name)),'[]')
      FROM jsonb_array_elements(o.allocations) a
      LEFT JOIN campus.fee_bills b ON b.school_id=o.school_id AND b.id=(a->>'bill')::uuid
      LEFT JOIN campus.students s ON (s.school_id,s.id)=(b.school_id,b.student_id)) END AS bills,
    (SELECT coalesce(jsonb_agg(jsonb_build_object('scope',f.scope,'amount',f.amount,'status',f.status,'created',f.created)
      ORDER BY f.created),'[]') FROM campus.payment_refunds f WHERE (f.school_id,f.order_id)=(o.school_id,o.id)) AS refunds
    FROM campus.payment_orders o
    LEFT JOIN campus.fee_receipts r ON (r.school_id,r.id)=(o.school_id,o.receipt_id)
    LEFT JOIN campus.journal_entries e ON (e.school_id,e.id)=(r.school_id,r.entry_id)
    ORDER BY o.created DESC LIMIT 50`)
  return rows as unknown as PaymentOrder[]
}
