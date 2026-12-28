import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
// Bills dated at the start of the financial year, so their due dates have passed.
const start = `${year}-04-01`

// Runs after the portal checks. Uses section DAY of each school and a new parent sign-in.
export async function onlineFeeTests({ t, call, read, a, b, url }) {
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise, message) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    if (message) assert.match(result.data.message, message)
  }
  const secret = readFileSync(join(process.env.TC_HOME, 'payments.key'), 'utf8').trim()
  const sign = (body) => createHmac('sha256', secret).update(body).digest('hex')
  const hook = async (school, event, signature) => {
    const body = JSON.stringify(event)
    const res = await fetch(url + '/hooks/' + school + '/Razorpay', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Razorpay-Signature': signature ?? sign(body),
        'X-Razorpay-Event-Id': event.id,
      },
      body,
    })
    return { status: res.status, data: await res.json() }
  }
  const captured = (order, payment, amount) => ({
    id: 'evt_' + randomUUID().replaceAll('-', '').slice(0, 14),
    event: 'payment.captured',
    payload: { payment: { entity: { id: payment, order_id: order, amount, currency: 'INR' } } },
  })
  const ledger = async (token) => {
    const { accounts } = await ok(call('erp/ledger?year=' + year, token))
    const balance = (code) => {
      const x = accounts.find((row) => row.code === code)
      return x.opening + x.debit - x.credit
    }
    return { accounts, balance }
  }
  const reconcile = async (token) => {
    const { accounts, balance } = await ledger(token)
    assert.equal(
      accounts.reduce((s, x) => s + x.debit, 0),
      accounts.reduce((s, x) => s + x.credit, 0),
    )
    const { summary } = await ok(call('erp/billing', token))
    assert.equal(balance('1200'), summary.outstanding)
    return balance
  }
  const bill = (token, id) => ok(call('erp/bills/' + id, token))

  const schools = []
  for (const [token, school] of [
    [a, 'maple'],
    [b, 'cedar'],
  ]) {
    const { sections, students } = await read(token)
    const section = sections.find((s) => s.name === 'DAY' && s.year === year)
    const pupils = students
      .filter((s) => s.placement?.sectionId === section.id)
      .sort((x, y) => x.placement.roll - y.placement.roll)
    schools.push({ token, school, section, child: pupils[0], other: pupils[1] })
  }
  const [maple, cedar] = schools
  const plan = (s, fields = {}) => ({
    id: randomUUID(),
    year,
    grade: s.section.grade,
    name: 'Online term plan',
    items: [
      { name: 'Tuition', account: '4000', amount: 1000001 },
      { name: 'Library', account: '4090', amount: 20000 },
    ],
    instalments: [
      { label: 'April', due: `${year}-04-10`, share: 3333 },
      { label: 'May', due: `${year}-04-20`, share: 3333 },
      { label: 'Rest', due: `${year + 1}-03-01`, share: 3334 },
    ],
    lateFee: 25000,
    lateAfter: 5,
    ...fields,
  })
  const billsOf = async (s, pupil, label) => {
    // The whole class is billed at once, so one student can be on any page.
    const found = []
    for (let page = 0; ; page++) {
      const query = new URLSearchParams({ q: label, page: String(page) })
      const { bills, total } = await ok(call('erp/billing?' + query, s.token))
      found.push(...bills)
      if (!bills.length || found.length >= total)
        return found.filter((x) => x.student === pupil.student)
    }
  }

  await t.test('Instalments split a plan exactly and bill one at a time', async () => {
    await fails(
      400,
      call('erp/fee-plans', a, plan(maple, { instalments: plan(maple).instalments.slice(0, 2) })),
    )
    await fails(
      400,
      call('erp/fee-plans', a, plan(maple, { lateFee: null, lateAfter: 3 })),
      /late fee/,
    )
    for (const s of schools) {
      s.plan = plan(s)
      await ok(call('erp/fee-plans', s.token, s.plan))
      await ok(call('erp/fee-plans', s.token, s.plan))
      const listed = (await ok(call('erp/billing', s.token))).plans.find((p) => p.id === s.plan.id)
      assert.equal(listed.instalments.length, 3)
      assert.equal(listed.lateFee, 25000)
      await fails(
        400,
        call('erp/fee-plans/' + s.plan.id + '/issue', s.token, {
          requestId: randomUUID(),
          label: 'x',
          posted: start,
          due: start,
          instalment: 9,
        }),
      )
      for (const instalment of [1, 2, 3]) {
        const body = {
          requestId: randomUUID(),
          label: 'ignored',
          posted: start,
          due: start,
          instalment,
        }
        const { students } = await ok(call('erp/fee-plans/' + s.plan.id + '/issue', s.token, body))
        assert.ok(students >= 2)
      }
      const mine = [
        ...(await billsOf(s, s.child, 'April')),
        ...(await billsOf(s, s.child, 'May')),
        ...(await billsOf(s, s.child, 'Rest')),
      ].filter((x) => !x.label.startsWith('Late'))
      assert.equal(mine.length, 3)
      assert.equal(
        mine.reduce((sum, x) => sum + x.amount, 0),
        1020001,
      )
      const april = mine.find((x) => x.label === 'April')
      assert.equal(april.due, `${year}-04-10`)
      assert.equal(april.status, 'Overdue')
      s.bills = Object.fromEntries(mine.map((x) => [x.label, x]))
      await reconcile(s.token)
    }
  })

  await t.test('Late fees are charged once per overdue bill after the grace period', async () => {
    for (const s of schools) {
      const first = await ok(
        call('erp/late-fees', s.token, { requestId: randomUUID(), posted: today }),
      )
      assert.ok(first.bills >= 4, JSON.stringify(first))
      const again = await ok(
        call('erp/late-fees', s.token, { requestId: randomUUID(), posted: today }),
      )
      assert.equal(again.bills, 0)
      const late = await billsOf(s, s.child, 'Late fee')
      assert.deepEqual(late.map((x) => x.label).sort(), ['Late fee · April', 'Late fee · May'])
      assert.ok(late.every((x) => x.amount === 25000))
      s.late = late.find((x) => x.label === 'Late fee · April')
      await reconcile(s.token)
    }
    await fails(400, call('erp/late-fees', a, { requestId: randomUUID(), posted: '2100-01-01' }))
  })

  await t.test('One receipt settles several bills and reverses as one', async () => {
    const { April, May } = maple.bills
    const receipt = (allocations, fields = {}) => ({
      requestId: randomUUID(),
      posted: today,
      method: 'Cash',
      reference: '',
      amount: allocations.reduce((sum, x) => sum + x.amount, 0),
      allocations,
      ...fields,
    })
    const found = await ok(call('erp/open-bills?q=' + encodeURIComponent(maple.child.student), a))
    assert.ok(found.some((x) => x.id === April.id) && found.some((x) => x.id === May.id))
    await fails(
      400,
      call('erp/receipts', a, receipt([{ bill: April.id, amount: 5 }], { amount: 6 })),
    )
    await fails(
      409,
      call('erp/receipts', a, receipt([{ bill: April.id, amount: April.amount + 1 }])),
    )
    await fails(404, call('erp/receipts', b, receipt([{ bill: April.id, amount: 1 }])))
    const body = receipt([
      { bill: April.id, amount: April.amount },
      { bill: May.id, amount: 1000 },
    ])
    const done = await ok(call('erp/receipts', a, body))
    assert.equal((await ok(call('erp/receipts', a, body))).id, done.id)
    assert.equal((await bill(a, April.id)).status, 'Paid')
    const may = await bill(a, May.id)
    assert.equal(may.outstanding, May.amount - 1000)
    assert.ok(may.payments[0].receipt)
    await reconcile(a)
    const reason = { requestId: randomUUID(), reason: 'Wrong family' }
    await ok(call('erp/payments/' + may.payments[0].id + '/reverse', a, reason))
    assert.equal((await bill(a, April.id)).outstanding, April.amount)
    assert.equal((await bill(a, May.id)).outstanding, May.amount)
    await reconcile(a)
  })

  await t.test('A parent pays open bills online and the payment is recorded once', async () => {
    const s = maple
    // A new verified guardian with a parent sign-in, for this check only.
    const password = randomUUID()
    const person = {
      action: 'staff',
      login: 'feeparent',
      name: 'Fee parent',
      active: true,
      password,
    }
    await ok(call('crm', a, { ...person, role: 'Parent', additional: [] }))
    s.parent = (
      await ok(call('login', null, { school: 'maple', login: 'feeparent', password }))
    ).token
    const path = 'erp/students/' + s.child.studentId
    const created = await ok(
      call(path, a, {
        requestId: randomUUID(),
        action: 'create',
        name: 'Fee Guardian',
        phone: '9000000777',
        email: '',
        relationship: 'Mother',
      }),
    )
    const guardian = created.guardians.find((g) => g.name === 'Fee Guardian')
    await ok(
      call(path, a, {
        requestId: randomUUID(),
        action: 'relationship',
        guardianId: guardian.id,
        relationship: 'Mother',
        linkVersion: guardian.linkVersion,
        status: 'Verified',
      }),
    )
    await ok(
      call(path, a, {
        requestId: randomUUID(),
        action: 'portal',
        guardianId: guardian.id,
        login: 'feeparent',
        current: null,
      }),
    )
    const { April } = s.bills
    const start = { requestId: randomUUID(), bills: [April.id, s.late.id] }
    await fails(403, call('portal/payments', a, start))
    await fails(403, call('erp/receipts', s.parent, { requestId: randomUUID() }))
    const others = await billsOf(s, s.other, 'April')
    await fails(
      409,
      call('portal/payments', s.parent, { requestId: randomUUID(), bills: [others[0].id] }),
    )
    const order = await ok(call('portal/payments', s.parent, start))
    assert.equal(order.gateway, 'Sandbox')
    assert.equal(order.amount, April.amount + 25000)
    assert.equal(
      (await ok(call('portal/payments', s.parent, start))).gatewayOrder,
      order.gatewayOrder,
    )
    await fails(409, call('portal/payments', s.parent, { ...start, bills: [April.id] }))
    await fails(
      403,
      call('portal/payments/' + order.id + '/sandbox', cedar.token, { outcome: 'success' }),
    )
    assert.deepEqual(
      await ok(call('portal/payments/' + order.id + '/sandbox', s.parent, { outcome: 'failure' })),
      { failed: true },
    )
    const paid = await ok(
      call('portal/payments/' + order.id + '/sandbox', s.parent, { outcome: 'success' }),
    )
    await fails(
      400,
      call('portal/payments/' + order.id + '/confirm', s.parent, {
        ...paid,
        signature: 'a'.repeat(64),
      }),
    )
    const before = (await ledger(a)).balance('1020')
    assert.equal(
      (await ok(call('portal/payments/' + order.id + '/confirm', s.parent, paid))).outcome,
      'Recorded',
    )
    assert.equal(
      (await ok(call('portal/payments/' + order.id + '/confirm', s.parent, paid))).outcome,
      'Already recorded',
    )
    assert.equal((await bill(a, April.id)).status, 'Paid')
    assert.equal((await bill(a, s.late.id)).status, 'Paid')
    assert.equal((await ledger(a)).balance('1020'), before + order.amount)
    await reconcile(a)
    // The gateway's own webhook for the same payment changes nothing, and a replay is recognised.
    const event = captured(order.gatewayOrder, paid.payment, order.amount)
    await fails(403, hook('maple', event, 'b'.repeat(64)))
    assert.equal((await ok(hook('maple', event))).outcome, 'Already recorded')
    assert.equal((await ok(hook('maple', event))).replay, true)
    assert.equal(
      (await ok(hook('cedar', { ...event, id: event.id + 'x' }))).outcome,
      'Unknown order',
    )
    const mine = await ok(call('portal/payments', s.parent))
    assert.equal(mine.orders[0].status, 'Paid')
    // A family sees its online payment beside the bill.
    const record = await ok(call('portal/students/' + s.child.studentId, s.parent))
    assert.ok(
      record.bills.find((x) => x.id === April.id).payments.some((x) => x.method === 'Online'),
    )
    s.order = order
  })

  await t.test('Webhooks settle late payments, hold advances and refund them', async () => {
    const s = maple
    const { May, Rest } = s.bills
    const order = await ok(
      call('portal/payments', s.parent, { requestId: randomUUID(), bills: [May.id, Rest.id] }),
    )
    const second = await ok(
      call('portal/payments', s.parent, { requestId: randomUUID(), bills: [May.id, Rest.id] }),
    )
    // The office takes cash for part of May before the gateway reports the payment.
    await ok(
      call('erp/bills/' + May.id + '/payments', a, {
        requestId: randomUUID(),
        kind: 'Payment',
        posted: today,
        amount: 5000,
        method: 'Cash',
        reference: '',
      }),
    )
    await ok(hook('maple', { ...captured(order.gatewayOrder, 'pay_lateone123', order.amount + 1) }))
    let report = await ok(call(`erp/fee-reports?from=${today}&to=${today}`, a))
    assert.equal(report.orders.find((o) => o.id === order.id).status, 'Review')

    const event = captured(second.gatewayOrder, 'pay_webhookonly1', second.amount)
    assert.equal((await ok(hook('maple', event))).outcome, 'Recorded with an advance')
    report = await ok(call(`erp/fee-reports?from=${today}&to=${today}`, a))
    const listed = report.orders.find((o) => o.id === second.id)
    assert.equal(listed.status, 'Paid')
    assert.equal(listed.advance, 5000)
    assert.ok(report.days.some((d) => d.method === 'Online' && d.amount >= second.amount))
    let balance = await reconcile(a)
    assert.equal(balance('2300'), -5000)

    const refund = (scope) => ({ requestId: randomUUID(), scope, reason: 'Paid twice' })
    await fails(
      403,
      call('erp/payment-orders/' + second.id + '/refund', s.parent, refund('Advance')),
    )
    await fails(409, call('erp/payment-orders/' + order.id + '/refund', a, refund('Full')))
    const advance = refund('Advance')
    await ok(call('erp/payment-orders/' + second.id + '/refund', a, advance))
    await ok(call('erp/payment-orders/' + second.id + '/refund', a, advance))
    await fails(
      409,
      call('erp/payment-orders/' + second.id + '/refund', a, refund('Advance')),
      /no advance/,
    )
    balance = await reconcile(a)
    assert.equal(balance('2300'), 0)
    const may = await bill(a, May.id)
    const online = may.payments.find((x) => x.method === 'Online')
    await fails(
      409,
      call('erp/payments/' + online.id + '/reverse', a, {
        requestId: randomUUID(),
        reason: 'Mistake',
      }),
      /Refund it/,
    )
    await ok(call('erp/payment-orders/' + second.id + '/refund', a, refund('Full')))
    await fails(409, call('erp/payment-orders/' + second.id + '/refund', a, refund('Full')))
    assert.equal((await bill(a, Rest.id)).outstanding, Rest.amount)
    assert.equal((await bill(a, May.id)).outstanding, May.amount - 5000)
    await reconcile(a)
    report = await ok(call(`erp/fee-reports?from=${today}&to=${today}`, a))
    assert.equal(report.orders.find((o) => o.id === second.id).status, 'Refunded')
    assert.equal(report.refunds >= second.amount, true)
    assert.ok(report.defaulters.some((d) => d.studentId === s.other.studentId))
    await fails(400, call(`erp/fee-reports?from=${today}&to=${year - 1}-01-01`, a))
    assert.equal((await ok(call(`erp/fee-reports?from=${today}&to=${today}`, b))).orders.length, 0)
  })
  return maple.parent
}
