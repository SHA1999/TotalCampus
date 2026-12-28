import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const fiscalYear = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
// A date in the financial year that has already ended, so closing can be tested on any day.
const lastYear = `${fiscalYear}-01-15`

export async function financeTests({ t, call, read, a, b, db, scoped, sql, worker }) {
  const maple = { school: 'maple', user: 'staff-maple' }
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
  const bills = (token, query = '') => ok(call('erp/billing' + query, token))
  const detail = (token, id) => ok(call('erp/bills/' + id, token))
  const ledger = (token, year = fiscalYear) => ok(call('erp/ledger?year=' + year, token))
  const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0)
  // Every closing balance, and the receivable account against the fee bills.
  const reconcile = async (token) => {
    const { accounts } = await ledger(token)
    assert.equal(sum(accounts, 'debit'), sum(accounts, 'credit'))
    assert.equal(sum(accounts, 'opening'), 0)
    const owed = accounts.find((x) => x.code === '1200')
    const { summary } = await bills(token)
    assert.equal(owed.opening + owed.debit - owed.credit, summary.outstanding)
    assert.equal(summary.billed, summary.paid + summary.conceded + summary.outstanding)
  }
  const journal = (fields = {}) => ({
    requestId: randomUUID(),
    posted: today,
    memo: 'Electricity bill',
    lines: [
      { account: '5020', debit: 150000, credit: 0 },
      { account: '1010', debit: 0, credit: 150000 },
    ],
    ...fields,
  })
  const plan = {
    id: randomUUID(),
    year: 2031,
    grade: 4,
    name: 'Day scholar',
    items: [
      { name: 'Tuition', account: '4000', amount: 1200000 },
      { name: 'Bus', account: '4020', amount: 300001 },
    ],
  }
  const issue = (fields = {}) => ({
    requestId: randomUUID(),
    label: 'Term 1',
    posted: today,
    due: today,
    ...fields,
  })
  const pay = (amount, fields = {}) => ({
    requestId: randomUUID(),
    kind: 'Payment',
    posted: today,
    amount,
    method: 'UPI',
    reference: randomUUID().slice(0, 12),
    ...fields,
  })

  await t.test('Existing admission charges and receipts reconcile to the ledger', async () => {
    for (const token of [a, b]) {
      await reconcile(token)
      const { students } = await read(token)
      const { summary } = await bills(token)
      assert.equal(summary.billed, sum(students, 'amount'))
      assert.equal(summary.outstanding, sum(students, 'due'))
      assert.ok(students.every((s) => s.paid === (s.due === 0)))
      assert.ok(students.some((s) => s.paid) && students.some((s) => !s.paid))
    }
  })

  await t.test('Journals must balance, use open accounts and reverse once', async () => {
    const before = (await ledger(a)).accounts
    const entry = journal()
    const posted = await ok(call('erp/journal', a, entry))
    assert.deepEqual(await ok(call('erp/journal', a, entry)), posted)
    await fails(409, call('erp/journal', a, { ...entry, memo: 'Something else' }))
    const uneven = [entry.lines[0], { ...entry.lines[1], credit: 149999 }]
    await fails(400, call('erp/journal', a, journal({ lines: uneven })), /must match/)
    await fails(400, call('erp/journal', a, journal({ lines: [entry.lines[0]] })))
    await fails(
      400,
      call('erp/journal', a, journal({ posted: '2199-01-01' })),
      /on or before today/,
    )
    await fails(
      400,
      call('erp/journal', a, journal({ posted: '2001-01-01' })),
      /previous financial/,
    )
    await fails(400, call('erp/journal', a, { ...journal(), school: 'cedar' }))
    const control = [{ ...entry.lines[0], account: '1200' }, entry.lines[1]]
    await fails(400, call('erp/journal', a, journal({ lines: control })), /fee bills/)
    const unknown = [{ ...entry.lines[0], account: '9999' }, entry.lines[1]]
    await fails(400, call('erp/journal', a, journal({ lines: unknown })), /active account/)
    const undo = () => ({ requestId: randomUUID(), reason: 'Wrong month' })
    const path = `erp/journal/${posted.id}/reverse`
    await fails(404, call(path, b, undo()))
    const results = await Promise.all([call(path, a, undo()), call(path, a, undo())])
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
    const after = (await ledger(a)).accounts
    const net = (rows, code) => {
      const row = rows.find((x) => x.code === code)
      return row.debit - row.credit
    }
    for (const code of ['5020', '1010']) assert.equal(net(after, code), net(before, code))
    const { entries } = await ok(call(`erp/journal?year=${fiscalYear}&account=5020`, a))
    assert.equal(entries.length, 2)
    assert.ok(entries.find((e) => e.id === posted.id).reversed)
    assert.equal((await ok(call(`erp/journal?year=${fiscalYear}&account=5020`, b))).total, 0)
    // Search and dates narrow the journal. Both schools see their own entries only.
    const { voucher, actor } = entries.find((e) => e.id === posted.id)
    assert.ok(actor)
    const find = async (token, fields) =>
      (await ok(call('erp/journal?' + new URLSearchParams({ year: fiscalYear, ...fields }), token)))
        .total
    assert.equal(await find(a, { q: voucher.toLowerCase(), account: '5020' }), 2)
    assert.equal(await find(a, { q: 'no such entry' }), 0)
    assert.equal(await find(b, { q: entry.memo }), 0)
    assert.ok(await find(a, { q: voucher, from: today, to: today }))
    const start = `${fiscalYear}-04-01`
    if (today > start) assert.equal(await find(a, { q: voucher, to: start }), 0)
    await fails(400, call(`erp/journal?year=${fiscalYear}&from=2001-01-01`, a), /inside the/)
    await fails(400, call(`erp/ledger?year=${fiscalYear}&to=2199-01-01`, a), /inside the/)
    const backwards = `from=${fiscalYear}-05-02&to=${fiscalYear}-05-01`
    await fails(400, call(`erp/ledger?year=${fiscalYear}&${backwards}`, a), /on or before/)
    // What moved before the first day becomes the opening balance, so closing balances agree.
    const whole = await ledger(a)
    const part = await ok(call(`erp/ledger?year=${fiscalYear}&from=${today}`, a))
    assert.equal(part.from, today)
    part.accounts.forEach((row, i) => {
      const all = whole.accounts[i]
      const end = (x) => x.opening + x.debit - x.credit
      assert.equal(end(row), end(all), row.code)
    })
    await reconcile(a)
  })

  await t.test('Accounts belong to one school and reject stale edits', async () => {
    const account = { action: 'create', code: '5100', name: 'Sports', type: 'Expense' }
    await ok(call('erp/accounts', a, account))
    await ok(call('erp/accounts', a, account))
    await fails(409, call('erp/accounts', a, { ...account, name: 'Other' }))
    await fails(409, call('erp/accounts', a, { ...account, code: '5101', name: 'sports' }))
    await ok(call('erp/accounts', b, { ...account, name: 'Cedar sports' }))
    const edit = {
      action: 'update',
      code: '5100',
      name: 'Sports and games',
      active: false,
      version: 1,
    }
    await ok(call('erp/accounts', a, edit))
    await fails(409, call('erp/accounts', a, edit))
    await fails(
      400,
      call('erp/accounts', a, { ...edit, code: '1200', name: 'Fees due' }),
      /stay active/,
    )
    const lines = [
      { account: '5100', debit: 100, credit: 0 },
      { account: '1000', debit: 0, credit: 100 },
    ]
    await fails(400, call('erp/journal', a, journal({ lines })), /active account/)
    assert.equal((await ledger(b)).accounts.find((x) => x.code === '5100').name, 'Cedar sports')
  })

  let termBills
  await t.test('A fee plan bills each placed student once', async () => {
    await ok(call('erp/fee-plans', a, plan))
    await ok(call('erp/fee-plans', a, plan))
    await fails(
      409,
      call('erp/fee-plans', a, { ...plan, id: randomUUID() }),
      /already has a fee plan/,
    )
    const expense = [{ ...plan.items[0], account: '5000' }]
    await fails(
      400,
      call('erp/fee-plans', a, { ...plan, id: randomUUID(), name: 'X1', items: expense }),
    )
    const path = `erp/fee-plans/${plan.id}/issue`
    await fails(409, call(path, a, issue()), /No students/)
    const section = { id: randomUUID(), year: 2031, grade: 4, name: 'F', capacity: 5 }
    await ok(call('erp/sections', a, section))
    const pupils = (await read(a)).students.filter((s) => s.grade === 4 && !s.placement).slice(0, 3)
    assert.equal(pupils.length, 3)
    const place = (s, i) =>
      ok(call(`students/${s.id}/placement`, a, { sectionId: section.id, roll: i + 1, version: 0 }))
    await place(pupils[0], 0)
    await place(pupils[1], 1)
    await fails(404, call(path, b, issue()))
    await fails(400, call(path, a, issue({ due: '2000-01-01' })), /before the bill date/)
    const first = issue()
    const runs = await Promise.all([
      call(path, a, first),
      call(path, a, first),
      call(path, a, issue()),
    ])
    assert.deepEqual(runs.map((r) => r.status).sort(), [201, 201, 409])
    await place(pupils[2], 2)
    assert.deepEqual(await ok(call(path, a, issue({ label: 'term 1' }))), { students: 1 })
    const found = await bills(a, '?q=term%201')
    assert.equal(found.total, 3)
    assert.ok(found.bills.every((x) => x.amount === 1500001 && x.status === 'Unpaid'))
    assert.equal(new Set(found.bills.map((x) => x.voucher)).size, 3)
    termBills = found.bills
    assert.equal((await bills(a, '?q=%25')).total, 0)
    assert.equal((await bills(b, '?q=term%201')).total, 0)
    await reconcile(a)
  })

  await t.test('Part payments, concessions and reversals keep the balance exact', async () => {
    const [bill, other] = termBills
    const path = `erp/bills/${bill.id}/payments`
    await fails(404, call(path, b, pay(100)))
    await fails(404, call('erp/bills/' + bill.id, b))
    const part = pay(500000, { reference: 'UPI-1' })
    await ok(call(path, a, part))
    await ok(call(path, a, part))
    await fails(409, call(path, a, { ...part, amount: 1 }))
    await fails(409, call(path, a, pay(100, { reference: 'upi-1' })), /already recorded/)
    assert.equal((await detail(a, bill.id)).status, 'Part paid')
    await fails(409, call(path, a, pay(1000002)), /more than the balance/)
    await fails(400, call(path, a, pay(0)))
    await fails(400, call(path, a, pay(1.5)))
    const { method, reference, ...rest } = pay(1)
    await fails(400, call(path, a, { ...rest, kind: 'Concession' }))
    await ok(call(path, a, { ...rest, kind: 'Concession', reason: 'Sibling concession' }))
    // Two offices collecting the last balance cannot both succeed.
    const race = await Promise.all([call(path, a, pay(1000000)), call(path, a, pay(1000000))])
    assert.deepEqual(race.map((r) => r.status).sort(), [201, 409])
    let view = await detail(a, bill.id)
    assert.equal(view.status, 'Paid')
    assert.deepEqual([view.paid, view.conceded, view.outstanding], [1500000, 1, 0])
    const undo = () => ({ requestId: randomUUID(), reason: 'Cheque returned' })
    await fails(409, call(`erp/bills/${bill.id}/cancel`, a, undo()), /Reverse the payments/)
    const receipt = view.payments.find((p) => p.amount === 500000)
    await fails(404, call(`erp/payments/${receipt.id}/reverse`, b, undo()))
    const back = undo()
    await ok(call(`erp/payments/${receipt.id}/reverse`, a, back))
    await ok(call(`erp/payments/${receipt.id}/reverse`, a, back))
    await fails(409, call(`erp/payments/${receipt.id}/reverse`, a, undo()))
    view = await detail(a, bill.id)
    assert.equal(view.outstanding, 500000)
    assert.ok(view.payments.find((p) => p.id === receipt.id).reversed)
    await ok(call(`erp/bills/${other.id}/cancel`, a, undo()))
    await fails(409, call(`erp/bills/${other.id}/payments`, a, pay(1)), /cancelled/)
    assert.equal((await detail(a, other.id)).outstanding, 0)
    assert.deepEqual(await ok(call(`erp/fee-plans/${plan.id}/issue`, a, issue())), { students: 1 })
    await reconcile(a)
  })

  await t.test('A reversed admission receipt can be collected again', async () => {
    const student = (await read(b)).students.find((s) => !s.paid)
    const path = `students/${student.id}/demo-receipt`
    const find = async () => (await read(b)).students.find((s) => s.id === student.id)
    const { bills: open } = await bills(b, '?status=Open&q=' + student.admissionNo)
    const bill = open.find((x) => x.label === 'Admission')
    await ok(call(`erp/bills/${bill.id}/payments`, b, pay(100000)))
    assert.deepEqual([(await find()).due, (await find()).paid], [150000, false])
    await ok(call(path, b, {}))
    assert.equal((await find()).paid, true)
    const undo = () => ({ requestId: randomUUID(), reason: 'Entered twice' })
    await fails(409, call(`erp/bills/${bill.id}/cancel`, b, undo()), /admission charge/)
    const cash = (await detail(b, bill.id)).payments.find((p) => p.method === 'Cash')
    assert.equal(cash.amount, 150000)
    await ok(call(`erp/payments/${cash.id}/reverse`, b, undo()))
    assert.equal((await find()).due, 150000)
    await ok(call(path, b, {}))
    assert.equal((await find()).due, 0)
    await reconcile(b)
  })

  await t.test('Closing a year moves its result to the general fund and locks it', async () => {
    const income = journal({
      posted: lastYear,
      memo: 'Hall rent',
      lines: [
        { account: '1010', debit: 900000, credit: 0 },
        { account: '4090', debit: 0, credit: 900000 },
      ],
    })
    await ok(call('erp/journal', a, income))
    await ok(call('erp/journal', a, journal({ posted: lastYear })))
    const path = `erp/fiscal-years/${fiscalYear - 1}/close`
    await fails(
      400,
      call(`erp/fiscal-years/${fiscalYear}/close`, a, { requestId: randomUUID() }),
      /after it ends/,
    )
    await fails(409, call(path, b, { requestId: randomUUID() }), /no open income/)
    const close = { requestId: randomUUID() }
    const entry = await ok(call(path, a, close))
    assert.deepEqual(await ok(call(path, a, close)), entry)
    await fails(409, call(path, a, { requestId: randomUUID() }))
    const closed = await ledger(a, fiscalYear - 1)
    const of = (code) => closed.accounts.find((x) => x.code === code)
    assert.equal(of('4090').result, -900000)
    assert.equal(of('4090').debit - of('4090').credit, 0)
    assert.equal(of('3000').credit - of('3000').debit, 750000)
    assert.equal((await ledger(a)).accounts.find((x) => x.code === '3000').opening, -750000)
    await fails(409, call('erp/journal', a, journal({ posted: lastYear })), /is closed/)
    await reconcile(a)
  })

  await t.test('Finance roles and database rules hold outside the workflow', async () => {
    const password = randomUUID()
    const grant = async (role) => {
      const staff = { action: 'staff', login: 'financeuser', name: 'Finance User', active: true }
      await ok(call('crm', a, { ...staff, password, role }))
      const login = { school: 'maple', login: staff.login, password }
      return (await ok(call('login', null, login))).token
    }
    const teacher = await grant('Education User')
    for (const path of ['erp/ledger', 'erp/billing', `erp/journal?year=${fiscalYear}`])
      await fails(403, call(path, teacher))
    const reader = await grant('Accounts User')
    await reconcile(reader)
    await fails(403, call('erp/journal', reader, journal()))
    await fails(403, call(`erp/bills/${termBills[0].id}/payments`, reader, pay(1)))
    await fails(403, call('erp/fee-plans', reader, { ...plan, id: randomUUID(), name: 'Other' }))
    const manager = await grant('Accounts Manager')
    await ok(call(`erp/bills/${termBills[0].id}/payments`, manager, pay(100)))

    const entry = (id, fields = {}) => {
      const x = { school: 'maple', actor: 'staff-maple', number: 9001, ...fields }
      return sql`INSERT INTO campus.journal_entries(school_id,id,series,number,year,posted,kind,memo,actor)
        VALUES(${x.school},${id},'JV',${x.number},${fiscalYear},${today},'Journal','Direct',${x.actor})`
    }
    const line = (id, n, debit, credit) =>
      sql`INSERT INTO campus.journal_lines(school_id,entry_id,line,account,debit,credit) VALUES('maple',${id},${n},'1000',${debit},${credit})`
    const rejected = (code, work) =>
      assert.rejects(scoped(db, maple, work), (e) => (e.cause ?? e).code === code)
    const id = randomUUID()
    await rejected('23514', (tx) => tx.execute(entry(id)))
    await rejected('23514', async (tx) => {
      await tx.execute(entry(id))
      await tx.execute(line(id, 1, 100, 0))
      await tx.execute(line(id, 2, 0, 99))
    })
    await rejected('42501', (tx) => tx.execute(entry(id, { school: 'cedar' })))
    await rejected('42501', (tx) => tx.execute(entry(id, { actor: 'admissions' })))
    const { entries } = await ok(call(`erp/journal?year=${fiscalYear}`, a))
    await rejected('42501', (tx) => tx.execute(line(entries[0].id, 30, 100, 0)))
    for (const statement of [
      sql`UPDATE campus.journal_lines SET debit=1`,
      sql`DELETE FROM campus.journal_entries`,
      sql`UPDATE campus.fee_bills SET amount=1`,
      sql`DELETE FROM campus.fee_payments`,
    ])
      await rejected('42501', (tx) => tx.execute(statement))
    const unscoped = await db.execute(sql`SELECT * FROM campus.journal_entries`)
    assert.equal(unscoped.rows.length, 0)
    for (const table of ['journal_entries', 'fee_bills'])
      await assert.rejects(
        worker.execute(sql.raw('SELECT * FROM campus.' + table)),
        (e) => e.cause?.code === '42501',
      )
  })
}
