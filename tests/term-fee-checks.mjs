import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (today.slice(5) < '04-01' ? 1 : 0)
const inDays = (n) => new Date(Date.parse(today) + n * 86_400_000).toISOString().slice(0, 10)

// Fees in terms for a class and for one student, reminders sent by hand, and bills as PDF files.
export async function termFeeTests({ t, call, a, b, url, db, worker, processEvents, scoped, sql }) {
  const ok = async (work) => {
    const r = await work
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.data))
    return r.data
  }
  const fails = async (status, work, message) => {
    const r = await work
    assert.equal(r.status, status, JSON.stringify(r.data))
    if (message) assert.match(r.data.message, message)
  }
  const signIn = async (admin, school, login, role) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login, active: true, password, role }
    await ok(call('crm', admin, { ...person, additional: [] }))
    return (await ok(call('login', null, { school, login, password }))).token
  }
  const names = ['Tara Term', 'Uday Term', 'Veda Term', 'Yash Term']
  const section = { id: randomUUID(), year, grade: 8, name: 'TERMS', capacity: 10 }
  const plan = {
    id: randomUUID(),
    year,
    grade: 8,
    name: 'Term plan',
    items: [
      { name: 'Tuition', account: '4000', amount: 5_000_001 },
      { name: 'Books', account: '4000', amount: 1_000_000 },
    ],
    instalments: [
      { label: 'Term 1', due: today, share: 3334 },
      { label: 'Term 2', due: inDays(20), share: 3333 },
      { label: 'Term 3', due: inDays(60), share: 3333 },
    ],
  }
  const total = 6_000_001
  const termsPath = `erp/fee-plans/${plan.id}/terms`
  const terms = async (token = a) => {
    const { students } = await ok(call(termsPath, token))
    return new Map(students.filter((x) => names.includes(x.student)).map((x) => [x.student, x]))
  }
  const halves = [
    { label: 'First half', due: inDays(5), weight: 5000 },
    { label: 'Second half', due: inDays(90), weight: 5000 },
  ]
  const set = (students, list = halves, requestId = randomUUID()) => ({
    requestId,
    students: students.map(({ enrolmentId, open }) => ({ enrolmentId, amount: open })),
    terms: list,
  })
  // The unpaid bills always equal the receivable account, and the books balance.
  const reconcile = async (token = a) => {
    const { accounts } = await ok(call('erp/ledger?year=' + year, token))
    const balance = (x) => x.opening + x.debit - x.credit
    assert.equal(
      accounts.reduce((sum, x) => sum + balance(x), 0),
      0,
    )
    const { summary } = await ok(call('erp/billing', token))
    assert.equal(balance(accounts.find((x) => x.code === '1200')), summary.outstanding)
  }
  const reader = await signIn(a, 'maple', 'termreader', 'Accounts User')
  const teacher = await signIn(a, 'maple', 'termteacher', 'Education User')
  const parent = await signIn(a, 'maple', 'termparent', 'Parent')
  const stranger = await signIn(a, 'maple', 'termstranger', 'Parent')

  await t.test('One student pays in two terms before the class is billed in three', async () => {
    for (const token of [a, b]) {
      await ok(call('erp/sections', token, section))
      await ok(
        call('imports', token, {
          kind: 'students',
          commit: true,
          requestId: randomUUID(),
          rows: names.map((student, i) => ({
            student,
            birthDate: '2013-06-0' + (i + 1),
            grade: '8',
            guardian: 'Parent of ' + student,
            relationship: 'Mother',
            phone: '981227000' + i,
            admissionNo: 'TERM/' + (i + 1),
            section: 'TERMS',
          })),
        }),
      )
      await ok(call('erp/fee-plans', token, plan))
    }
    const tara = (await terms()).get('Tara Term')
    assert.equal(tara.unbilled, true)
    assert.equal(tara.open, total)
    assert.equal(tara.section, 'TERMS')
    const body = set([tara])
    await fails(403, call(termsPath, teacher, body))
    await fails(403, call(termsPath, reader, body))
    await fails(403, call(termsPath, teacher))
    assert.equal((await ok(call(termsPath, reader))).plan.name, 'Term plan')
    await fails(404, call('erp/fee-plans/' + randomUUID() + '/terms', a))
    await fails(404, call(termsPath, b, body))
    await fails(409, call(termsPath, a, set([{ ...tara, open: 5 }])), /Tara Term changed/)
    const late = [{ ...halves[0], due: inDays(-1) }, halves[1]]
    await fails(400, call(termsPath, a, set([tara], late)), /past/)
    await fails(400, call(termsPath, a, set([tara], [halves[1], halves[0]])), /order/)
    const same = [halves[0], { ...halves[1], label: 'FIRST HALF' }]
    await fails(400, call(termsPath, a, set([tara], same)), /different name/)
    const tiny = [
      { ...halves[0], weight: 1 },
      { ...halves[1], weight: 10_000_000 },
    ]
    await fails(400, call(termsPath, a, set([tara], tiny)), /at least/)
    await fails(400, call(termsPath, a, { ...body, school: 'cedar' }))
    assert.equal((await terms()).get('Tara Term').unbilled, true)

    // A retry and two presses at once give the student one set of bills.
    const twice = await Promise.all([call(termsPath, a, body), call(termsPath, a, body)])
    for (const r of twice) assert.deepEqual([r.status, r.data], [201, { students: 1 }])
    await fails(409, call(termsPath, a, { ...body, terms: [halves[0]] }), /already in use/)
    const now = (await terms()).get('Tara Term')
    assert.deepEqual(
      now.bills.map((x) => [x.label, x.due, x.amount, x.status]),
      [
        ['First half', inDays(5), 3_000_001, 'Unpaid'],
        ['Second half', inDays(90), 3_000_000, 'Unpaid'],
      ],
    )
    await reconcile()
  })

  await t.test(
    'Every instalment is billed at once, and own terms are not billed again',
    async () => {
      const issue = (fields) => ({
        requestId: randomUUID(),
        label: 'x',
        posted: today,
        due: today,
        ...fields,
      })
      const path = `erp/fee-plans/${plan.id}/issue`
      const { plans } = await ok(call('erp/billing', a))
      const count = plans.find((x) => x.id === plan.id).students
      assert.deepEqual(await ok(call(path, a, issue({ instalment: 1 }))), { students: count - 1 })
      assert.deepEqual(await ok(call(path, a, issue({ all: true }))), { students: (count - 1) * 2 })
      await fails(409, call(path, a, issue({ all: true })), /Every student/)
      await fails(409, call(path, a, issue({ instalment: 2 })), /already/)
      await fails(400, call(path, a, issue({ all: false })))
      const students = await terms()
      assert.equal(students.get('Tara Term').bills.length, 2)
      const uday = students.get('Uday Term')
      assert.deepEqual(
        uday.bills.map((x) => x.label),
        ['Term 1', 'Term 2', 'Term 3'],
      )
      assert.equal(
        uday.bills.reduce((sum, x) => sum + x.amount, 0),
        total,
      )
      // Equal terms are exact thirds of each charge, not 33.34% and twice 33.33%.
      assert.deepEqual(
        uday.bills.map((x) => x.amount),
        [2_000_000, 2_000_001, 2_000_000],
      )
      // The other school has the same plan ID and is not touched.
      assert.ok([...(await terms(b)).values()].every((x) => x.unbilled))
      await reconcile()
    },
  )

  await t.test('A paid term stays, and what is left goes into new terms', async () => {
    const uday = (await terms()).get('Uday Term')
    const [first, second] = uday.bills
    const pay = (bill, amount) =>
      call(`erp/bills/${bill.id}/payments`, a, {
        requestId: randomUUID(),
        kind: 'Payment',
        posted: today,
        amount,
        method: 'UPI',
        reference: 'TERM-' + amount,
      })
    await ok(pay(first, first.amount))
    const left = (await terms()).get('Uday Term')
    assert.equal(left.open, total - first.amount)
    assert.deepEqual(left.kept, ['Term 1'])
    const clash = [{ label: 'term 1', due: inDays(9), weight: 1 }]
    await fails(400, call(termsPath, a, set([left], clash)), /already has a bill named Term 1/)
    // Exact amounts for one student: the weights are paise.
    const own = [
      { label: 'October', due: inDays(9), weight: 1_000_050 },
      { label: 'November', due: inDays(40), weight: 1_000_000 },
      { label: 'January', due: inDays(80), weight: left.open - 2_000_050 },
    ]
    await ok(call(termsPath, a, set([left], own)))
    const now = (await terms()).get('Uday Term')
    assert.deepEqual(
      now.bills.map((x) => [x.label, x.amount]),
      [
        ['Term 1', first.amount],
        ['October', 1_000_050],
        ['November', 1_000_000],
        ['January', left.open - 2_000_050],
      ],
    )
    const detail = await ok(call('erp/bills/' + now.bills[1].id, a))
    assert.deepEqual(
      detail.items.map((x) => x.name),
      ['Tuition', 'Books'],
    )
    assert.equal(
      detail.items.reduce((sum, x) => sum + x.amount, 0),
      1_000_050,
    )
    assert.equal((await ok(call('erp/bills/' + second.id, a))).status, 'Cancelled')
    // A part payment keeps that bill out of the next change.
    await ok(pay(now.bills[1], 50))
    const again = (await terms()).get('Uday Term')
    assert.deepEqual(again.kept, ['Term 1', 'October'])
    assert.equal(again.open, left.open - 1_000_050)
    await reconcile()
    // Paying at once works for a class too, and one changed student stops the whole change.
    const students = await terms()
    const two = ['Veda Term', 'Yash Term'].map((x) => students.get(x))
    const once = [{ label: 'Rest of the year', due: inDays(3), weight: 1 }]
    await fails(409, call(termsPath, a, set([two[0], { ...two[1], open: 7 }], once)))
    assert.equal((await terms()).get('Veda Term').bills.length, 3)
    assert.deepEqual(await ok(call(termsPath, a, set(two, once))), { students: 2 })
    for (const name of ['Veda Term', 'Yash Term'])
      assert.deepEqual(
        (await terms()).get(name).bills.map((x) => x.amount),
        [total],
      )
    await reconcile()
  })

  let child
  await t.test('Families are reminded once a day, for all their bills together', async () => {
    const students = await terms()
    child = students.get('Uday Term')
    const change = (body) =>
      call('erp/students/' + child.studentId, a, { requestId: randomUUID(), ...body })
    const { guardians } = await ok(
      change({
        action: 'create',
        name: 'Term Guardian',
        phone: '9812270099',
        email: 'term.guardian@example.test',
        relationship: 'Father',
      }),
    )
    const { id, relationship, linkVersion } = guardians.find((g) => g.name === 'Term Guardian')
    const link = { action: 'relationship', guardianId: id, relationship, linkVersion }
    await ok(change({ ...link, status: 'Verified' }))
    await ok(change({ action: 'portal', guardianId: id, login: 'termparent', current: null }))
    const bills = child.bills.filter((x) => x.outstanding).map((x) => x.id)
    const other = students.get('Veda Term').bills.map((x) => x.id)
    await fails(403, call('erp/fee-reminders', reader, { bills }))
    await fails(403, call('erp/fee-reminders', parent, { bills }))
    await fails(409, call('erp/fee-reminders', b, { bills }), /already paid/)
    await fails(400, call('erp/fee-reminders', a, { bills: [] }))
    // Veda's parent is not verified yet, so no alert can reach them.
    const both = { bills: [...bills, ...other] }
    const sent = { sent: 1, already: 0, unreachable: 1 }
    assert.deepEqual(await ok(call('erp/fee-reminders', a, both)), sent)
    assert.deepEqual(await ok(call('erp/fee-reminders', a, both)), { ...sent, sent: 0, already: 1 })
    for (let i = 0; i < 4; i++) await processEvents(worker)
    const { notifications } = await ok(call('portal/notifications', parent))
    const mine = notifications.filter((x) => x.body.includes('October, November and January'))
    assert.equal(mine.length, 1)
    assert.match(mine[0].body, /for Uday Term has ₹/)
    assert.equal((await terms()).get('Uday Term').reminded, today)
    assert.equal((await terms()).get('Veda Term').reminded, null)
  })

  await t.test(
    'Bills and receipts download as PDF for the office and the family only',
    async () => {
      const get = async (path, token) => {
        const { path: file } = await ok(call(path, token))
        const res = await fetch(url + '/' + file)
        const bytes = Buffer.from(await res.arrayBuffer())
        return { status: res.status, bytes, headers: res.headers, file }
      }
      const [bill] = await ok(call('portal/bills', parent))
      const paid = bill.bills.find((x) => x.label === 'Term 1')
      const part = bill.bills.find((x) => x.label === 'October')
      for (const token of [a, reader, parent]) {
        const pdf = await get('fee-papers/bill/' + part.id, token)
        assert.equal(pdf.status, 200)
        assert.equal(pdf.headers.get('content-type'), 'application/pdf')
        assert.match(pdf.headers.get('content-disposition'), /^attachment; .*Fee%20bill%20FB-/)
        assert.equal(pdf.bytes.toString('latin1', 0, 5), '%PDF-')
        const receipt = await get('fee-papers/receipt/' + paid.payments[0].id, token)
        assert.match(receipt.headers.get('content-disposition'), /Fee%20receipt%20RC-/)
      }
      for (const token of [b, teacher, stranger]) {
        await fails(404, call('fee-papers/bill/' + part.id, token))
        await fails(404, call('fee-papers/receipt/' + paid.payments[0].id, token))
      }
      await fails(401, call('fee-papers/bill/' + part.id))
      await fails(404, call('fee-papers/wage/' + part.id, a))
      const { file } = await get('fee-papers/bill/' + part.id, parent)
      await fails(401, call(file.slice(0, -2) + 'zz'))
      // A reversed payment has no receipt any more.
      const undo = { requestId: randomUUID(), reason: 'Wrong student' }
      await ok(call(`erp/payments/${part.payments[0].id}/reverse`, a, undo))
      await fails(404, call('fee-papers/receipt/' + part.payments[0].id, a))
      const all = await ok(call(`erp/students/${child.studentId}/fees`, reader))
      assert.ok(all.bills.some((x) => x.label === 'October' && x.outstanding === x.amount))
      assert.ok(all.bills.every((x) => x.status !== 'Cancelled'))
      await fails(403, call(`erp/students/${child.studentId}/fees`, teacher))
      // The database itself refuses someone who calls the functions directly.
      const who = { school: 'maple', user: 'termteacher' }
      await assert.rejects(
        scoped(db, who, (tx) =>
          tx.execute(sql`SELECT * FROM campus.remind_fees(ARRAY[${part.id}]::uuid[])`),
        ),
      )
      await reconcile()
    },
  )
}
