import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const iso = (date) => date.toISOString().slice(0, 10)
const shift = (months) => {
  const [y, m] = today.split('-').map(Number)
  return iso(new Date(Date.UTC(y, m - 1 + months, 1))).slice(0, 7)
}
// A month that has ended, so the figures are the same on any test date.
const month = shift(-1)
const monthDays = new Date(
  Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0),
).getUTCDate()
// Four weekdays, Tuesday to Friday, in the second week of that month.
const tuesday = new Date(month + '-08T00:00:00Z')
while (tuesday.getUTCDay() !== 2) tuesday.setUTCDate(tuesday.getUTCDate() + 1)
const [tue, wed, thu, fri] = [0, 1, 2, 3].map((n) => iso(new Date(+tuesday + n * 86_400_000)))

export async function staffTests({ t, call, a, b, db, scoped, sql, worker }) {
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
  const signIn = async (login, role) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login + ' name', active: true, password, role }
    await ok(call('crm', a, person))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const manager = await signIn('hrmanager', 'HR Manager')
  const clerk = await signIn('hrclerk', 'HR User')
  const approver = await signIn('approver', 'Leave Approver')
  const worker1 = await signIn('stafflogin', 'Employee')
  const other = await signIn('otherstaff', 'Employee')
  const accounts = await signIn('accountant', 'Accounts Manager')
  // The same IDs and staff numbers are used in both schools.
  const person = (code, name, fields = {}) => ({
    id: randomUUID(),
    code,
    name,
    designation: 'Teacher',
    department: 'Primary',
    joined: '2020-04-01',
    left: null,
    login: null,
    version: 0,
    ...fields,
  })
  const meera = person('T-1', 'Meera Das')
  const ravi = person('T-2', 'Ravi Pillai')
  const types = async (token) =>
    Object.fromEntries((await ok(call('hrms/leave', token))).types.map((x) => [x.name, x]))
  const leave = (who, type, from, to = from, half = false) => ({
    id: randomUUID(),
    employeeId: who.id,
    typeId: type.id,
    from,
    to,
    half,
    reason: 'Family event',
  })
  const marks = (first, second) => [
    { employeeId: meera.id, status: first },
    { employeeId: ravi.id, status: second },
  ]

  await t.test('Staff records reject reused numbers, stale edits and other roles', async () => {
    for (const token of [a, b]) {
      await ok(call('hrms/staff', token, meera))
      await ok(call('hrms/staff', token, meera))
      await ok(call('hrms/staff', token, ravi))
      await fails(409, call('hrms/staff', token, person('t-1', 'Copy')), /staff number/)
      await fails(400, call('hrms/staff', token, person('T-9', 'Left', { left: '2019-01-01' })))
    }
    const linked = { ...meera, login: 'stafflogin', version: 1 }
    await ok(call('hrms/staff', manager, linked))
    await fails(409, call('hrms/staff', manager, { ...linked, name: 'Old screen' }))
    const taken = { ...ravi, login: 'stafflogin', version: 1 }
    await fails(409, call('hrms/staff', manager, taken), /another staff member/)
    await fails(400, call('hrms/staff', b, { ...ravi, login: 'stafflogin', version: 1 }))
    await fails(403, call('hrms/staff', clerk, person('T-3', 'No')))
    await fails(403, call('hrms/staff', worker1))
    assert.deepEqual((await ok(call('hrms/staff', clerk))).logins, [])
    assert.equal((await ok(call('hrms/me', worker1))).employee.code, 'T-1')
    assert.equal((await ok(call('hrms/me', other))).employee, null)
  })

  await t.test('Leave follows balances, working days and separate approval', async () => {
    const kind = await types(a)
    const casual = leave(meera, kind['Casual leave'], tue, wed)
    await ok(call('hrms/leave', worker1, casual))
    await ok(call('hrms/leave', worker1, casual))
    await fails(409, call('hrms/leave', worker1, { ...casual, half: true, to: tue }))
    await fails(404, call('hrms/leave', other, leave(meera, kind['Casual leave'], fri)))
    await fails(409, call('hrms/leave', clerk, leave(meera, kind['Sick leave'], wed)), /already/)
    const holiday = iso(new Date(+tuesday - 86_400_000))
    await ok(call('erp/holidays', a, { action: 'add', day: holiday, name: 'Founders day' }))
    await fails(400, call('hrms/leave', clerk, leave(ravi, kind['Sick leave'], holiday)), /school/)
    const tiny = { ...kind['Sick leave'], days: 0 }
    await ok(call('hrms/leave-types', manager, tiny))
    await fails(409, call('hrms/leave', clerk, leave(ravi, tiny, fri)), /0 of Sick leave/)
    const flipped = { ...kind['Casual leave'], paid: false }
    await fails(400, call('hrms/leave-types', manager, flipped), /new type/)
    const decide = (token, id, status, version = 1) =>
      call('hrms/leave/' + id, token, { status, version })
    await fails(403, decide(worker1, casual.id, 'Approved'))
    await fails(403, decide(clerk, casual.id, 'Approved'))
    await ok(decide(approver, casual.id, 'Approved'))
    await ok(decide(approver, casual.id, 'Approved'))
    await fails(409, decide(approver, casual.id, 'Rejected', 2), /already approved/)
    await fails(403, decide(worker1, casual.id, 'Cancelled', 2))
    await fails(404, decide(b, casual.id, 'Cancelled', 2))
    const draft = leave(meera, kind['Casual leave'], fri)
    await ok(call('hrms/leave', worker1, draft))
    await ok(decide(worker1, draft.id, 'Cancelled'))
    const unpaid = leave(ravi, kind['Unpaid leave'], thu, thu, true)
    await ok(call('hrms/leave', clerk, unpaid))
    await ok(decide(manager, unpaid.id, 'Approved'))
    // An approver who is on the staff list cannot approve their own request.
    const lead = person('T-4', 'Approver', { login: 'approver', left: today })
    await ok(call('hrms/staff', manager, lead))
    const own = leave(lead, kind['Casual leave'], tue)
    await ok(call('hrms/leave', manager, own))
    await fails(403, decide(approver, own.id, 'Approved'), /another approver/)
    await ok(decide(manager, own.id, 'Rejected'))
    await ok(call('hrms/staff', manager, { ...lead, login: null, left: '2020-04-02', version: 1 }))
    const mine = await ok(call('hrms/me', worker1))
    assert.equal(mine.requests.length, 2)
    assert.ok(mine.requests.every((r) => r.employee === 'Meera Das'))
    if (mine.used.length) assert.equal(mine.used[0].days, 2)
    assert.equal((await ok(call('hrms/leave', b))).requests.length, 0)
  })

  await t.test('Staff attendance covers everyone and knows approved leave', async () => {
    const register = await ok(call('hrms/attendance?day=' + tue, clerk))
    assert.deepEqual(
      register.staff.map((s) => [s.name, s.leave, s.fullLeave]),
      [
        ['Meera Das', 'Casual leave', true],
        ['Ravi Pillai', null, false],
      ],
    )
    const save = (token, day, version, list) =>
      call('hrms/attendance/' + day, token, { version, marks: list })
    await fails(400, save(clerk, tue, 0, marks('Leave', 'Leave')), /no approved/)
    await fails(409, save(clerk, tue, 0, marks('Leave', 'Present').slice(1)))
    await ok(save(clerk, tue, 0, marks('Leave', 'Present')))
    await ok(save(clerk, tue, 0, marks('Leave', 'Present')))
    await fails(409, save(clerk, tue, 0, marks('Leave', 'Absent')))
    await ok(save(clerk, tue, 1, marks('Leave', 'Absent')))
    await ok(save(clerk, thu, 0, marks('Present', 'Half day')))
    await fails(403, save(worker1, tue, 2, marks('Leave', 'Present')))
    await fails(400, save(clerk, '2999-01-01', 0, marks('Present', 'Present')), /future/)
    assert.deepEqual(
      (await ok(call('hrms/me', worker1))).attendance.map((m) => [m.day, m.status]),
      [
        [thu, 'Present'],
        [tue, 'Leave'],
      ],
    )
    assert.equal((await ok(call('hrms/attendance?day=' + tue, b))).version, 0)
  })

  const salary = (who, lines, fields = {}) => ({
    employeeId: who.id,
    starts: shift(-3),
    version: 0,
    lines: lines.map(([name, kind, amount]) => ({ name, kind, amount })),
    ...fields,
  })
  const payroll = (token, at = month) => ok(call('hrms/payroll?month=' + at, token))
  const total = (slips) => slips.reduce((sum, s) => sum + s.net, 0)
  const run = { id: randomUUID(), month, employees: 2 }

  await t.test('Payroll pays for days worked and fixes the payslips', async () => {
    const basic = ['Basic', 'Earning', 3_000_001]
    const fund = ['Provident fund', 'Deduction', 180_000]
    await fails(400, call('hrms/salaries', manager, salary(meera, [fund])), /earning/)
    await fails(
      400,
      call('hrms/salaries', manager, salary(meera, [['Basic', 'Earning', 1], fund])),
      /more than/,
    )
    await ok(call('hrms/salaries', manager, salary(meera, [basic, fund])))
    await ok(call('hrms/salaries', manager, salary(meera, [basic, fund])))
    await fails(409, call('hrms/salaries', manager, salary(meera, [basic])))
    for (const token of [clerk, approver, worker1, accounts]) {
      await fails(403, call('hrms/payroll', token))
      await fails(403, call('hrms/salaries', token, salary(ravi, [basic])))
    }
    assert.deepEqual(
      (await payroll(manager)).missing.map((p) => p.name),
      ['Ravi Pillai'],
    )
    await ok(call('hrms/salaries', manager, salary(ravi, [basic, fund])))
    const draft = await payroll(manager)
    const [first, second] = draft.slips
    // Paid leave costs nothing. Ravi was absent one day and took half a day unpaid.
    assert.deepEqual([first.unpaidDays, first.gross, first.net], [0, 3_000_001, 2_820_001])
    assert.equal(second.unpaidDays, 1.5)
    assert.equal(second.gross, Math.round((3_000_001 * (monthDays - 1.5)) / monthDays))
    assert.ok(draft.unmarked > 0)
    const body = { ...run, net: total(draft.slips) }
    await fails(409, call('hrms/payroll', manager, { ...body, net: 1 }), /figures have changed/)
    await fails(400, call('hrms/payroll', manager, { ...body, month: shift(1) }))
    await ok(call('hrms/payroll', manager, body))
    await ok(call('hrms/payroll', manager, body))
    await fails(409, call('hrms/payroll', manager, { ...body, id: randomUUID() }), /already final/)
    await fails(
      409,
      call('hrms/salaries', manager, salary(meera, [basic], { version: 1 })),
      /final/,
    )
    const raise = salary(meera, [['Basic', 'Earning', 4_000_000]], { starts: shift(0) })
    await ok(call('hrms/salaries', manager, raise))
    assert.deepEqual((await payroll(manager)).slips, draft.slips)
    const mine = await ok(call('hrms/me', worker1))
    assert.deepEqual(mine.payslips, [first])
    assert.deepEqual((await payroll(b)).slips, [])
  })

  await t.test('Accounts posts, pays and reverses payroll by its totals', async () => {
    const act = (token, step, fields) =>
      call(`erp/payroll/${run.id}/${step}`, token, { requestId: randomUUID(), ...fields })
    const balance = async (code) => {
      const { accounts: list } = await ok(call('erp/ledger', accounts))
      const row = list.find((x) => x.code === code)
      return row.opening + row.debit - row.credit
    }
    const codes = ['1010', '2100', '2200', '5000']
    const before = await Promise.all(codes.map(balance))
    const moved = async () =>
      (await Promise.all(codes.map(balance))).map((amount, i) => amount - before[i])
    const [listed] = (await ok(call('erp/payroll', accounts))).runs
    assert.deepEqual([listed.id, listed.state], [run.id, 'Ready to post'])
    assert.ok(!JSON.stringify(listed).includes('Meera'))
    await fails(403, act(manager, 'post', { posted: today }))
    await fails(409, act(accounts, 'pay', { posted: today, method: 'Cheque' }), /Post this/)
    const posting = { requestId: randomUUID(), posted: today }
    const first = await ok(act(accounts, 'post', posting))
    assert.deepEqual(await ok(act(accounts, 'post', posting)), first)
    await fails(409, act(accounts, 'post', { posted: today }), /already posted/)
    const { gross, deductions, net } = listed
    assert.deepEqual(await moved(), [0, -deductions, -net, gross])
    await fails(409, call(`hrms/payroll/${run.id}/cancel`, manager, {}), /accounts/)
    await fails(409, act(accounts, 'reverse', { ...posting, posted: undefined, reason: 'Reused' }))
    await ok(act(accounts, 'pay', { posted: today, method: 'Bank transfer' }))
    assert.deepEqual(await moved(), [-net, -deductions, 0, gross])
    await fails(404, act(b, 'reverse', { reason: 'Wrong school' }))
    const manual = {
      requestId: randomUUID(),
      posted: today,
      memo: 'Direct change',
      lines: [
        { account: '2200', debit: 100, credit: 0 },
        { account: '1010', debit: 0, credit: 100 },
      ],
    }
    await fails(400, call('erp/journal', accounts, manual), /payroll/)
    await ok(act(accounts, 'reverse', { reason: 'Wrong bank date' }))
    await ok(act(accounts, 'reverse', { reason: 'Wrong month' }))
    assert.deepEqual(await moved(), [0, 0, 0, 0])
    await ok(call(`hrms/payroll/${run.id}/cancel`, manager, {}))
    await ok(call(`hrms/payroll/${run.id}/cancel`, manager, {}))
    assert.deepEqual((await ok(call('hrms/me', worker1))).payslips, [])
    await fails(404, act(accounts, 'post', { posted: today }))
    const again = { ...run, id: randomUUID(), net: total((await payroll(manager)).slips) }
    await ok(call('hrms/payroll', manager, again))
  })

  await t.test('Database rules keep salaries and payslips private', async () => {
    const as = (user, statement) =>
      scoped(db, { school: 'maple', user }, (tx) => tx.execute(statement))
    const count = async (user, table) =>
      (await as(user, sql`SELECT 1 FROM ${sql.raw('campus.' + table)}`)).rows.length
    const blocked = (user, statement) =>
      assert.rejects(as(user, statement), (e) => (e.cause ?? e).code === '42501')
    for (const user of ['hrclerk', 'approver', 'accountant', 'otherstaff']) {
      assert.equal(await count(user, 'salaries'), 0, user)
      assert.equal(await count(user, 'payslips'), 0, user)
    }
    assert.equal(await count('stafflogin', 'salaries'), 0)
    assert.equal(await count('stafflogin', 'payslips'), 1)
    assert.equal(await count('stafflogin', 'employees'), 1)
    assert.equal(await count('stafflogin', 'pay_runs'), 0)
    assert.equal(await count('accountant', 'employees'), 0)
    await blocked('hrmanager', sql`UPDATE campus.payslips SET slip='{}'`)
    await blocked('hrmanager', sql`UPDATE campus.pay_runs SET entry_id=gen_random_uuid()`)
    // Decided leave is out of reach for the person who asked for it.
    const changed = await as(
      'stafflogin',
      sql`UPDATE campus.staff_leave SET status='Cancelled',decided_by='stafflogin'`,
    )
    assert.equal(changed.rowCount, 0)
    assert.equal((await db.execute(sql`SELECT * FROM campus.payslips`)).rows.length, 0)
    await assert.rejects(
      worker.execute(sql`SELECT * FROM campus.payslips`),
      (e) => e.cause?.code === '42501',
    )
  })
}
