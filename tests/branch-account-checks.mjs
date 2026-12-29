import { seedStudent } from './seed-student.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const month = today.slice(0, 7)
const fiscalYear = Number(today.slice(0, 4)) - (today.slice(5) < '04-01' ? 1 : 0)

// One set of accounts for a school with several branches. Maple has two open ones. Cedar has one,
// so nothing changes there.
export async function branchAccountTests({ t, call, read, a, b, db, scoped, sql }) {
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
  const branchList = async (token) => ok(call('school/branches', token))
  const main = (await branchList(a)).find((x) => x.main)
  const second = (await branchList(a)).find((x) => x.name === 'Kondapur')
  const password = randomUUID()
  const signIn = async (login, role, branches = []) => {
    const person = { action: 'staff', login, name: login, active: true, password, role }
    await ok(call('crm', a, { ...person, branches }))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const local = await signIn('kondapuraccounts', 'Accounts Manager', [second.id])
  const post = (token, path, body) => call('erp/' + path, token, body)
  const row = (fields) => ({ id: randomUUID(), ...fields })

  // Every line of an entry, as an account, a branch and the amount it adds.
  const entries = async (token, q, fields = {}) =>
    (
      await ok(
        call(
          'erp/journal?' + new URLSearchParams({ year: String(fiscalYear), q, ...fields }),
          token,
        ),
      )
    ).entries
  const names = new Map([
    [main.id, 'Baner'],
    [second.id, 'Kondapur'],
    [null, 'Shared'],
  ])
  const linesOf = (entry) =>
    entry.lines.map((x) => [x.account, names.get(x.branch) ?? x.branch, x.debit - x.credit])
  const posted = async (q, token = a) => {
    const found = await entries(token, q)
    assert.equal(found.length, 1, JSON.stringify(found))
    return linesOf(found[0])
  }
  // Income as a plus and costs as a minus, for an account at one branch.
  const result = async (token, account, branch) =>
    (await ok(call('erp/ledger?year=' + fiscalYear, token))).results.find(
      (x) => x.account === account && x.branch === branch,
    )?.amount ?? 0
  const supplier = row({ name: 'Branch Supplies', phone: '', email: '', active: true, version: 0 })
  await ok(post(a, 'suppliers', supplier))
  const expense = (rate, account = '5020') => ({
    kind: 'Expense',
    name: 'Repair work',
    account,
    quantity: 1,
    rate,
  })
  const billFor = (billNo, lines, fields = {}) =>
    row({
      supplierId: supplier.id,
      orderId: null,
      billNo,
      posted: today,
      due: today,
      lines,
      ...fields,
    })

  await t.test('A fee bill and its payments belong to the branch of the student', async () => {
    const year = 2045
    const people = {}
    for (const [name, branchId] of [
      ['Books Baner', main.id],
      ['Books Kondapur', second.id],
    ]) {
      const lead = row({
        student: name,
        guardian: 'Books Parent',
        phone: branchId === main.id ? '9711100001' : '9711100002',
        source: 'Referral',
        grade: 9,
        followUp: null,
        note: '',
        branchId,
      })
      await ok(call('enquiries', a, lead))
      await seedStudent({ db, scoped, sql }, lead.id)
      const student = (await read(a)).students.find((s) => s.enquiryId === lead.id)
      const room = row({ year, grade: 9, name: 'A', capacity: 10, branchId })
      await ok(call('erp/sections', a, room))
      const place = { sectionId: room.id, roll: 1, version: 0 }
      await ok(call(`students/${student.id}/placement`, a, place))
      people[name] = student
    }
    const plan = row({
      name: 'Branch books fee',
      year,
      grade: 9,
      items: [{ name: 'Tuition', account: '4000', amount: 100000 }],
      instalments: [],
      lateFee: null,
      lateAfter: 0,
      branchId: null,
    })
    await ok(post(a, 'fee-plans', plan))
    const before = await Promise.all([main.id, second.id].map((x) => result(a, '4000', x)))
    const issue = { requestId: randomUUID(), label: 'Books term', posted: today, due: today }
    await ok(post(a, `fee-plans/${plan.id}/issue`, issue))
    await ok(post(a, `fee-plans/${plan.id}/issue`, issue))
    const after = await Promise.all([main.id, second.id].map((x) => result(a, '4000', x)))
    assert.deepEqual(
      after.map((x, i) => x - before[i]),
      [100000, 100000],
    )
    const { bills } = await ok(call('erp/billing?q=Books%20term', a))
    const [baner, kondapur] = ['Books Baner', 'Books Kondapur'].map((n) =>
      bills.find((x) => x.student === n),
    )
    // One receipt for a family with children at both branches.
    const receipt = {
      requestId: randomUUID(),
      posted: today,
      method: 'Cash',
      reference: 'BOTH-1',
      amount: 70000,
      allocations: [
        { bill: baner.id, amount: 40000 },
        { bill: kondapur.id, amount: 30000 },
      ],
    }
    const done = await ok(post(a, 'receipts', receipt))
    assert.equal((await ok(post(a, 'receipts', receipt))).id, done.id)
    const found = (await entries(a, '')).find((e) =>
      e.lines.some((x) => x.debit === 40000 && x.branch === main.id),
    )
    assert.deepEqual(linesOf(found).sort(), [
      ['1000', 'Baner', 40000],
      ['1000', 'Kondapur', 30000],
      ['1200', 'Baner', -40000],
      ['1200', 'Kondapur', -30000],
    ])
    // The accountant of one branch sees that part of it, and cannot undo the whole.
    const part = (await entries(local, '')).find((e) => e.id === found.id)
    assert.deepEqual(linesOf(part).sort(), [
      ['1000', 'Kondapur', 30000],
      ['1200', 'Kondapur', -30000],
    ])
    const report = await ok(call(`erp/fee-reports?from=${today}&to=${today}`, local))
    const whole = await ok(call(`erp/fee-reports?from=${today}&to=${today}`, a))
    const cash = (x) => x.days.find((d) => d.method === 'Cash').amount
    assert.ok(cash(whole) - cash(report) >= 40000)
    const detail = await ok(call('erp/bills/' + kondapur.id, local))
    const undo = { requestId: randomUUID(), reason: 'Wrong family' }
    const reverse = (token) => post(token, `payments/${detail.payments[0].id}/reverse`, undo)
    await fails(409, reverse(local), /another branch/)
    await ok(reverse(a))
    assert.equal((await ok(call('erp/bills/' + baner.id, a))).outstanding, 100000)
    const own = { requestId: randomUUID(), amount: 25000, kind: 'Concession' }
    const less = { ...own, reason: 'Staff child', posted: today }
    await ok(post(local, `bills/${kondapur.id}/payments`, less))
  })

  await t.test('Bills, orders and payments ask for a branch, or Shared', async () => {
    const send = (body, token = a) => post(token, 'supplier-bills', body)
    const open = billFor('B-ASK', [expense(5000)])
    await fails(400, send(open), /Choose a branch, or Shared/)
    await fails(400, send({ ...open, branchId: randomUUID() }), /of this school/)
    await fails(400, send({ ...open, branchId: 'shared' }))
    const shared = { ...open, branchId: null }
    await ok(send(shared))
    await ok(send(shared))
    assert.deepEqual(await posted('B-ASK'), [
      ['5020', 'Shared', 5000],
      ['2000', 'Shared', -5000],
    ])
    // An order for a branch keeps its bill there.
    const order = row({
      supplierId: supplier.id,
      ordered: today,
      expected: null,
      branchId: second.id,
      lines: [expense(7000)],
    })
    await ok(post(a, 'orders', order))
    const lines = [{ orderLine: 1, quantity: 1, rate: 7000 }]
    const arrived = billFor('B-ORDER', lines, { orderId: order.id })
    await fails(400, send({ ...arrived, branchId: main.id }), /This order is for Kondapur/)
    await ok(send(arrived))
    const pay = { id: randomUUID(), posted: today, amount: 7000, method: 'Cheque', reference: '' }
    await ok(post(a, `supplier-bills/${arrived.id}/pay`, pay))
    const found = await entries(a, 'B-ORDER')
    assert.equal(found.length, 2)
    assert.ok(found.every((e) => e.lines.every((x) => x.branch === second.id)))
    // Nothing on a shared order has to be chosen again.
    const common = { ...order, id: randomUUID(), branchId: null }
    await ok(post(a, 'orders', common))
    await ok(send(billFor('B-COMMON', lines, { orderId: common.id })))
    assert.equal((await posted('B-COMMON'))[0][1], 'Shared')
    const old = { supplierId: supplier.id, posted: today, due: today, amount: 900 }
    const previous = row({ ...old, billNo: 'B-OLD', branchId: main.id })
    await ok(post(a, 'supplier-bills/previous', previous))
    assert.ok((await posted('B-OLD')).every((x) => x[1] === 'Baner'))

    // The accountant of one branch.
    const list = async (token) =>
      (await ok(call('erp/purchasing?status=All&q=Branch%20Supplies', token))).bills
        .map((x) => x.billNo)
        .sort()
    assert.deepEqual(await list(a), ['B-ASK', 'B-COMMON', 'B-OLD', 'B-ORDER'])
    assert.deepEqual(await list(local), ['B-ORDER'])
    await fails(404, call('erp/supplier-bills/' + open.id, local))
    await fails(404, post(local, `supplier-bills/${open.id}/pay`, { ...pay, id: randomUUID() }))
    await fails(403, send(billFor('B-NO', [expense(1)], { branchId: null }), local), /every branch/)
    await fails(403, send(billFor('B-NO', [expense(1)], { branchId: main.id }), local), /not work/)
    // Hidden or not, a supplier's bill is entered once.
    await fails(409, send(billFor('b-ask', [expense(1)]), local))
    const mine = billFor('B-LOCAL', [expense(1200)])
    await ok(send(mine, local))
    assert.deepEqual(await posted('B-LOCAL'), [
      ['5020', 'Kondapur', 1200],
      ['2000', 'Kondapur', -1200],
    ])
  })

  await t.test('Stock and assets are paid for by a branch', async () => {
    const paper = { code: 'BR-PAPER', name: 'Branch paper', unit: 'reams', reorderAt: 0 }
    const item = row({ ...paper, active: true, version: 0 })
    await ok(post(a, 'stock', item))
    const stockLine = { kind: 'Stock', itemId: item.id, quantity: 10, rate: 200 }
    const assetLine = { kind: 'Asset', name: 'Branch projector', quantity: 2, rate: 60000 }
    const bill = billFor('B-GOODS', [stockLine, assetLine], { branchId: main.id })
    await ok(post(a, 'supplier-bills', bill))
    const issue = { posted: today, quantity: 3, to: 'Branch office', account: '5010' }
    const give = (body, token = a) => post(token, `stock/${item.id}/issue`, body)
    await fails(400, give(row(issue)), /Choose a branch/)
    await ok(give(row({ ...issue, branchId: second.id })))
    assert.deepEqual(
      (await posted('Branch office')).map((x) => x[1]),
      ['Kondapur', 'Kondapur'],
    )
    // One store for the school, so somebody at the other branch can take from it.
    await ok(give(row({ ...issue, quantity: 1, to: 'Kondapur desk' }), local))
    assert.equal((await posted('Kondapur desk'))[0][1], 'Kondapur')
    const count = { posted: today, expected: 6, counted: 5, rate: null, note: 'Branch count' }
    await ok(post(a, `stock/${item.id}/count`, row({ ...count, branchId: null })))
    assert.equal((await posted('Branch count'))[0][1], 'Shared')

    const register = async (token) => (await ok(call('erp/assets', token))).assets
    const bought = (await register(a)).filter((x) => x.name === 'Branch projector')
    assert.deepEqual(
      bought.map((x) => x.branch),
      [main.id, main.id],
    )
    assert.ok(!(await register(local)).some((x) => x.name === 'Branch projector'))
    // The number continues after assets that this person cannot see.
    const own = {
      name: 'Kondapur van',
      location: '',
      acquired: today.slice(0, 4) - 1 + '-01-01',
      posted: today,
      cost: 1200000,
      opening: 0,
      salvage: 0,
      life: 120,
    }
    const van = row(own)
    await ok(post(local, 'assets', van))
    const [listed] = (await register(local)).filter((x) => x.id === van.id)
    assert.equal(listed.branch, second.id)
    assert.equal(new Set((await register(a)).map((x) => x.code)).size, (await register(a)).length)

    // Depreciation covers the school, with the part of each branch on its own lines.
    const edit = (asset, fields) => ({
      name: asset.name,
      location: '',
      salvage: 0,
      life: 60,
      version: asset.version,
      ...fields,
    })
    const [y, m] = month.split('-').map(Number)
    const at = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7)
    const atMonth = () => ok(call('erp/assets?month=' + at, a))
    let view = await atMonth()
    // Other checks may have posted this month already, and sold something since.
    if (view.runs.some((x) => x.month >= at))
      for (const x of view.assets.filter((x) => ['Sold', 'Scrapped'].includes(x.status))) {
        const undo = { requestId: randomUUID(), reason: 'Undo the month under it' }
        await ok(post(a, `assets/${x.id}/restore`, undo))
      }
    while (view.runs.some((x) => x.month >= at)) {
      const undo = { requestId: randomUUID(), reason: 'Post it again with the van' }
      await ok(post(a, `depreciation/${view.runs[0].id}/reverse`, undo))
      view = await atMonth()
    }
    const due = view.due.find((x) => x.id === van.id)
    assert.ok(due.amount > 0)
    const hidden = await ok(call('erp/assets?month=' + at, local))
    assert.deepEqual([hidden.due, hidden.runs], [[], []])
    const run = {
      id: randomUUID(),
      month: at,
      assets: view.due.length,
      total: view.due.reduce((n, x) => n + x.amount, 0),
    }
    await fails(403, post(local, 'depreciation', run), /every branch/)
    await ok(post(a, 'depreciation', run))
    const [entry] = await entries(a, '', { branch: second.id, account: '5040' }).then((list) =>
      list.filter((e) => e.lines.some((x) => x.debit === due.amount)),
    )
    assert.equal(
      entry.lines.reduce((n, x) => n + x.debit, 0),
      run.total,
    )
    await fails(
      403,
      post(local, `depreciation/${run.id}/reverse`, { requestId: randomUUID(), reason: 'Undo it' }),
    )

    // An asset can move. Selling it books the result where it is now.
    const asset = bought[0]
    await fails(
      403,
      post(local, 'assets/' + van.id, edit(listed, { life: 120, branchId: main.id })),
    )
    const move = edit(asset, { branchId: second.id })
    await ok(post(a, 'assets/' + asset.id, move))
    await ok(post(a, 'assets/' + asset.id, move))
    const now = (await register(local)).find((x) => x.id === asset.id)
    const sale = { how: 'Sold', posted: today, proceeds: 50000, method: 'Cash' }
    await ok(post(a, `assets/${asset.id}/dispose`, row({ ...sale, version: now.version })))
    const sold = await entries(a, asset.code)
    assert.ok(sold.some((e) => e.lines.every((x) => x.branch === second.id)))
  })

  await t.test('A journal entry can split one cost over branches', async () => {
    const line = (account, amount, branchId) => ({
      account,
      debit: amount > 0 ? amount : 0,
      credit: amount < 0 ? -amount : 0,
      branchId,
    })
    const journal = (memo, lines) => ({ requestId: randomUUID(), posted: today, memo, lines })
    const power = journal('Branch power', [
      line('5020', 600, main.id),
      line('5020', 300, second.id),
      line('5020', 100, null),
      line('1010', -1000, null),
    ])
    const send = (body, token = a) => post(token, 'journal', body)
    await ok(send(power))
    await ok(send(power))
    assert.deepEqual(await posted('Branch power'), [
      ['5020', 'Baner', 600],
      ['5020', 'Kondapur', 300],
      ['5020', 'Shared', 100],
      ['1010', 'Shared', -1000],
    ])
    await fails(400, send(journal('No branch', [line('5020', 1), line('1010', -1)])), /Choose a/)
    // The filter looks at the account and the branch on the same line.
    const has = async (token, fields) => (await entries(token, 'Branch power', fields)).length
    assert.equal(await has(a, { branch: main.id }), 1)
    assert.equal(await has(a, { branch: main.id, account: '1010' }), 0)
    assert.equal(await has(a, { branch: 'shared', account: '1010' }), 1)
    await fails(400, call(`erp/journal?year=${fiscalYear}&branch=elsewhere`, a))
    // One branch sees its line, not the other side, and cannot reverse the entry.
    const [seen] = await entries(local, 'Branch power')
    assert.deepEqual(linesOf(seen), [['5020', 'Kondapur', 300]])
    assert.equal(await has(local, { branch: main.id }), 0)
    const undo = { requestId: randomUUID(), reason: 'Wrong split' }
    await fails(409, post(local, `journal/${seen.id}/reverse`, undo), /another branch/)
    const report = await ok(call('erp/ledger?year=' + fiscalYear, local))
    assert.ok(report.results.length && report.results.every((x) => x.branch === second.id))
    const before = await result(a, '5020', second.id)
    await ok(post(a, `journal/${seen.id}/reverse`, undo))
    assert.equal((await result(a, '5020', second.id)) - before, 300)
    const own = journal('Local power', [line('5020', 50), line('1010', -50)])
    await ok(send(own, local))
    assert.ok((await posted('Local power')).every((x) => x[1] === 'Kondapur'))
    await fails(403, send(journal('Other', [line('5020', 1, main.id), line('1010', -1)]), local))
    await fails(403, send(journal('Other', [line('5020', 1, null), line('1010', -1)]), local))
  })

  await t.test('Salaries go to the branch of each staff member', async () => {
    const hr = await signIn('branchwages', 'HR Manager')
    // The latest month that other checks have not paid.
    const [y, m] = month.split('-').map(Number)
    let at = month
    let draft = await ok(call('hrms/payroll?month=' + at, hr))
    for (let i = 1; draft.run && i < 12; i++) {
      at = new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7)
      draft = await ok(call('hrms/payroll?month=' + at, hr))
    }
    for (const [name, branchId, amount] of [
      ['Wages Baner', main.id, 310000],
      ['Wages Kondapur', second.id, 620000],
      ['Wages Everywhere', null, 930000],
    ]) {
      const person = row({
        code: name.replace('Wages ', 'W-').toUpperCase(),
        name,
        designation: 'Teacher',
        department: 'Primary',
        joined: at + '-01',
        left: null,
        login: null,
        branchId,
        version: 0,
      })
      await ok(call('hrms/staff', hr, person))
      const lines = [
        { name: 'Basic', kind: 'Earning', amount },
        { name: 'Fund', kind: 'Deduction', amount: 1000 },
      ]
      await ok(call('hrms/salaries', hr, { employeeId: person.id, starts: at, version: 0, lines }))
    }
    draft = await ok(call('hrms/payroll?month=' + at, hr))
    const slips = draft.slips.filter((s) => s.gross)
    const run = {
      id: randomUUID(),
      month: at,
      employees: slips.length,
      net: slips.reduce((n, s) => n + s.net, 0),
    }
    await ok(call('hrms/payroll', hr, run))
    const gross = (branch) =>
      slips.filter((s) => (s.branchId ?? null) === branch).reduce((n, s) => n + s.gross, 0)
    const inAccounts = async (token) =>
      (await ok(call('erp/payroll', token))).runs.find((x) => x.id === run.id)
    const seen = await inAccounts(a)
    assert.equal(seen.gross, gross(main.id) + gross(second.id) + gross(null))
    assert.deepEqual(
      seen.branches.map((x) => [x.branch, x.gross]).sort(),
      [main.id, second.id, null].map((x) => [x, gross(x)]).sort(),
    )
    assert.equal((await inAccounts(local)).gross, gross(second.id))
    const act = (token, step, fields) =>
      post(token, `payroll/${run.id}/${step}`, {
        requestId: randomUUID(),
        posted: today,
        ...fields,
      })
    await fails(403, act(local, 'post'), /every branch/)
    const before = await Promise.all([main.id, second.id, null].map((x) => result(a, '5000', x)))
    await ok(act(a, 'post'))
    const after = await Promise.all([main.id, second.id, null].map((x) => result(a, '5000', x)))
    assert.deepEqual(
      after.map((x, i) => before[i] - x),
      [main.id, second.id, null].map(gross),
    )
    await ok(act(a, 'pay', { method: 'Bank transfer' }))
    // What is owed to staff is settled at each branch by itself.
    const owed = new Map()
    for (const e of await entries(a, '', { account: '2200' }))
      for (const x of e.lines.filter((x) => x.account === '2200'))
        owed.set(x.branch, (owed.get(x.branch) ?? 0) + x.debit - x.credit)
    assert.ok([main.id, second.id].every((x) => owed.get(x) === 0))
  })

  await t.test('One set of books still balances, and a year closes for every branch', async () => {
    const { accounts, results } = await ok(call('erp/ledger?year=' + fiscalYear, a))
    assert.equal(
      accounts.reduce((n, x) => n + x.debit - x.credit, 0),
      0,
    )
    // The branches and the shared part add up to the school.
    for (const x of accounts.filter((x) => ['Income', 'Expense'].includes(x.type)))
      assert.equal(
        results.filter((r) => r.account === x.code).reduce((n, r) => n + r.amount, 0) + x.result,
        0,
        x.name,
      )
    const close = { requestId: randomUUID() }
    await fails(403, post(local, `fiscal-years/${fiscalYear - 1}/close`, close), /every branch/)
  })

  await t.test('A school with one branch open never chooses, and shares nothing', async () => {
    const [only] = await branchList(b)
    const other = { ...supplier, id: randomUUID() }
    await ok(post(b, 'suppliers', other))
    const bill = billFor('ONE-1', [expense(5000)], { supplierId: other.id })
    await fails(400, post(b, 'supplier-bills', { ...bill, branchId: main.id }), /of this school/)
    await ok(post(b, 'supplier-bills', bill))
    const [entry] = await entries(b, 'ONE-1')
    assert.ok(entry.lines.every((x) => x.branch === only.id))
    assert.equal((await entries(a, 'ONE-1')).length, 0)

    // Closing a year empties every account at each branch, so no branch keeps an old balance.
    const year = fiscalYear - 1
    const journal = (memo, amount, branchId) => ({
      requestId: randomUUID(),
      posted: `${year}-06-01`,
      memo,
      lines: [
        { account: '5020', debit: amount, credit: 0, branchId },
        { account: '1010', debit: 0, credit: amount, branchId },
      ],
    })
    await ok(post(b, 'journal', journal('Old power', 700)))
    await ok(post(b, 'journal', journal('Old shared power', 200, null)))
    await ok(post(b, `fiscal-years/${year}/close`, { requestId: randomUUID() }))
    const list = await ok(call(`erp/journal?year=${year}&account=5020`, b))
    const sum = new Map()
    for (const x of list.entries.flatMap((e) => e.lines).filter((x) => x.account === '5020'))
      sum.set(x.branch, (sum.get(x.branch) ?? 0) + x.debit - x.credit)
    assert.deepEqual([sum.get(only.id), sum.get(null)], [0, 0])
  })
}
