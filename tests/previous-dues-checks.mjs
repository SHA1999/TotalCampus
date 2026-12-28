import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (today.slice(5) < '04-01' ? 1 : 0)
const opened = `${year}-04-01`
const longAgo = `${year - 1}-07-10`

// Bills for a class that has moved up early, and what families and suppliers owed before the school came.
export async function previousDuesTests({ t, call, a, b, db, scoped, sql }) {
  const ok = async (work) => {
    const r = await work
    assert.ok([200, 201].includes(r.status), JSON.stringify(r.data))
    return r.data
  }
  const fails = async (status, work, message) => {
    const r = await work
    assert.equal(r.status, status, JSON.stringify(r.data))
    if (message) assert.match(JSON.stringify(r.data), message)
  }
  const signIn = async (login, role) => {
    const password = randomUUID()
    await ok(call('crm', a, { action: 'staff', login, name: login, active: true, password, role }))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const reader = await signIn('duesreader', 'Accounts User')
  const teacher = await signIn('duesteacher', 'Education User')
  const billing = (token, q = '') => ok(call('erp/billing?q=' + encodeURIComponent(q), token))
  const balances = async (token) => {
    const { accounts } = await ok(call('erp/ledger?year=' + year, token))
    return Object.fromEntries(accounts.map((x) => [x.code, x.opening + x.debit - x.credit]))
  }
  // Each control account still equals its bills, and the ledger balances.
  const reconcile = async (token) => {
    const now = await balances(token)
    assert.equal(
      Object.values(now).reduce((x, y) => x + y, 0),
      0,
    )
    assert.equal(now['1200'], (await billing(token)).summary.outstanding)
    const { summary } = await ok(call('erp/purchasing', token))
    assert.equal(-now['2000'], summary.outstanding)
  }
  const undo = (reason = 'Entered by mistake') => ({ requestId: randomUUID(), reason })
  // Admission numbers and IDs are the same in both schools.
  const names = ['Nila Sen', 'Omar Sen', 'Pia Sen']
  const section = { id: randomUUID(), year, grade: 9, name: 'DUES', capacity: 10 }
  const next = { ...section, id: randomUUID(), year: year + 1, grade: 10 }
  const plan = {
    id: randomUUID(),
    year,
    grade: 9,
    name: 'Moved up early',
    items: [{ name: 'Tuition', account: '4000', amount: 900_000 }],
  }
  const issue = (label) => ({ requestId: randomUUID(), label, posted: today, due: today })
  const pupils = new Map()

  await t.test('A class that moved up early still gets the bills of this year', async () => {
    for (const token of [a, b]) {
      await ok(call('erp/sections', token, section))
      await ok(call('erp/sections', token, next))
      await ok(
        call('imports', token, {
          kind: 'students',
          commit: true,
          requestId: randomUUID(),
          rows: names.map((student, i) => ({
            student,
            birthDate: '2012-05-0' + (i + 1),
            grade: '9',
            guardian: 'Parent of ' + student,
            relationship: 'Father',
            phone: '981118000' + i,
            admissionNo: 'DUE/' + (i + 1),
            section: 'DUES',
          })),
        }),
      )
      const { rows } = await ok(call(`students?section=${section.id}&size=50`, token))
      assert.equal(rows.length, 3)
      pupils.set(token, rows)
      await ok(call('erp/fee-plans', token, plan))
      const count = async () => (await billing(token)).plans.find((x) => x.id === plan.id).students
      const before = await count()
      const issuePath = `erp/fee-plans/${plan.id}/issue`
      assert.deepEqual(await ok(call(issuePath, token, issue('Term 1'))), { students: before })

      const route = {
        id: randomUUID(),
        kind: 'Transport',
        name: 'Dues route',
        place: 'TS 00 AB 9999',
        contact: 'Demo Driver',
        phone: '',
        capacity: 5,
        fee: 50_000,
        stops: [{ name: 'Lake View', pickup: '07:30', drop: '15:45' }],
        active: true,
        version: 0,
      }
      await ok(call('erp/services', token, route))
      const nila = rows.find((s) => s.student === 'Nila Sen')
      await ok(
        call(`erp/services/${route.id}/places`, token, {
          id: randomUUID(),
          studentId: nila.studentId,
          stop: 'Lake View',
          starts: today,
        }),
      )
      const bus = (label) => ({ ...issue(label), account: '4020' })
      await ok(call('erp/services/Transport/bill', token, bus('Early bus')))

      await ok(
        call(`erp/sections/${section.id}/promote`, token, {
          requestId: randomUUID(),
          sectionId: next.id,
          kind: 'Promotion',
          students: rows.map((s) => ({ id: s.id, version: s.placement.version })),
        }),
      )
      // Pia leaves after the class moved up, so nothing more is billed for her.
      const pia = rows.find((s) => s.student === 'Pia Sen')
      await ok(
        call('erp/withdrawals', token, {
          studentId: pia.studentId,
          leftOn: today,
          reason: 'Moved away',
          conduct: 'Good',
        }),
      )
      assert.equal(await count(), before - 1)
      await fails(409, call(issuePath, token, issue('term 1')), /already has/)
      const second = issue('Term 2')
      assert.deepEqual(await ok(call(issuePath, token, second)), { students: before - 1 })
      assert.deepEqual(await ok(call(issuePath, token, second)), { students: before - 1 })
      const { bills } = await billing(token, 'Term 2')
      const mine = bills.filter((x) => x.admissionNo.startsWith('DUE/'))
      assert.deepEqual(mine.map((x) => x.student).sort(), ['Nila Sen', 'Omar Sen'])
      // The bill names the class it is for, not the class they are in now.
      assert.ok(mine.every((x) => x.grade === 9 && x.amount === 900_000))

      // The bus is not billed twice for the same month, and a new month goes with this year's class.
      await call('erp/services/Transport/bill', token, bus('early bus'))
      assert.equal(
        (await billing(token, 'early bus')).bills.filter((x) => x.student === 'Nila Sen').length,
        1,
      )
      await ok(call('erp/services/Transport/bill', token, bus('Later bus')))
      const later = (await billing(token, 'later bus')).bills.filter(
        (x) => x.student === 'Nila Sen',
      )
      assert.deepEqual(
        later.map((x) => x.grade),
        [9],
      )
      await reconcile(token)
    }
  })

  await t.test('What a family owed before is collected but is not income', async () => {
    for (const token of [a, b]) {
      const nila = pupils.get(token).find((s) => s.student === 'Nila Sen')
      const due = {
        requestId: randomUUID(),
        studentId: nila.studentId,
        label: 'Term 3 last year',
        amount: 1_250_050,
        posted: opened,
        due: longAgo,
      }
      const before = await balances(token)
      await fails(400, call('erp/previous-dues', token, { ...due, amount: 0 }))
      await fails(400, call('erp/previous-dues', token, { ...due, school: 'cedar' }))
      await fails(400, call('erp/previous-dues', token, { ...due, due: '1926-02-10' }), /year/)
      await fails(400, call('erp/previous-dues', token, { ...due, posted: '2199-04-01' }))
      await fails(404, call('erp/previous-dues', token, { ...due, studentId: randomUUID() }))
      const twice = await Promise.all([
        call('erp/previous-dues', token, due),
        call('erp/previous-dues', token, due),
      ])
      assert.deepEqual(
        twice.map((r) => r.status),
        [201, 201],
      )
      await fails(409, call('erp/previous-dues', token, { ...due, amount: 5 }), /already in use/)
      const again = { ...due, requestId: randomUUID(), label: 'TERM 3 last year' }
      await fails(409, call('erp/previous-dues', token, again), /already has/)
      const after = await balances(token)
      assert.equal(after['1200'] - before['1200'], due.amount)
      assert.equal(after['3000'] - before['3000'], -due.amount)
      for (const code of Object.keys(after).filter((x) => /^[45]/.test(x)))
        assert.equal(after[code], before[code], code)
      const [bill] = (await billing(token, due.label)).bills
      assert.deepEqual([bill.status, bill.due, bill.issued], ['Overdue', longAgo, opened])
      const paid = {
        requestId: randomUUID(),
        kind: 'Payment',
        posted: opened,
        amount: 50,
        method: 'Cash',
        reference: '',
      }
      await ok(call(`erp/bills/${bill.id}/payments`, token, paid))
      await fails(409, call(`erp/bills/${bill.id}/cancel`, token, undo()), /Reverse the payments/)
      const { payments } = await ok(call('erp/bills/' + bill.id, token))
      await ok(call(`erp/payments/${payments[0].id}/reverse`, token, undo()))
      await ok(call(`erp/bills/${bill.id}/cancel`, token, undo()))
      assert.equal((await balances(token))['3000'], before['3000'])
      // After a mistake is cancelled, the same dues can be entered again.
      await ok(call('erp/previous-dues', token, again))
      await reconcile(token)
    }
    const theirs = pupils.get(b)[0].studentId
    const body = { requestId: randomUUID(), studentId: theirs, label: 'X', amount: 1 }
    const dates = { posted: opened, due: opened }
    await fails(404, call('erp/previous-dues', a, { ...body, ...dates }))
    for (const token of [reader, teacher])
      await fails(403, call('erp/previous-dues', token, { ...body, ...dates }))
  })

  await t.test('A file of previous dues is saved whole or not at all', async () => {
    for (const token of [a, b]) {
      const file = (rows, fields = {}) => ({
        kind: 'dues',
        commit: false,
        requestId: randomUUID(),
        posted: opened,
        rows,
        ...fields,
      })
      const rows = [
        {
          admissionNo: 'due/1',
          student: 'nila  sen',
          amount: '₹12,000.50',
          dueDate: '10/07/' + (year - 1),
        },
        { admissionNo: 'DUE/2', amount: '300', dueDate: '', for: 'Term 1' },
        { admissionNo: 'DUE/2', amount: '400', dueDate: '', for: 'Term 2' },
      ]
      const bad = [
        { admissionNo: 'DUE/404', amount: '10' },
        { admissionNo: 'DUE/1', student: 'Omar Sen', amount: '10' },
        { admissionNo: 'DUE/2', amount: 'ten' },
        { admissionNo: 'DUE/2', amount: '10', dueDate: '31/02/2026' },
        { admissionNo: '', amount: '10' },
        { admissionNo: 'DUE/1', amount: '10', for: 'term 3 LAST year' },
      ]
      const { errors, saved } = await ok(call('imports', token, file(bad)))
      assert.equal(saved, 0)
      const message = (row) => errors.find((x) => x.row === row).message
      assert.match(message(2), /no student has admission number DUE\/404/)
      assert.match(message(3), /DUE\/1 is Nila Sen, not Omar Sen/)
      assert.match(message(4), /amount must be in rupees/)
      assert.match(message(5), /not a valid date.*repeats in the file/)
      assert.match(message(6), /admission number is missing/)
      assert.match(message(7), /already has previous dues/)
      const outstanding = async () => (await billing(token)).summary.outstanding
      const before = await outstanding()
      const mixed = file([...rows, bad[0]], { commit: true })
      await fails(400, call('imports', token, mixed), /Fix the rows/)
      await fails(400, call('imports', token, file(rows, { posted: undefined })), /date/)
      const check = file(rows)
      assert.equal((await ok(call('imports', token, check))).valid, 3)
      assert.equal(await outstanding(), before)
      const save = { ...check, commit: true }
      assert.equal((await ok(call('imports', token, save))).saved, 3)
      assert.equal((await ok(call('imports', token, save))).saved, 3)
      await fails(409, call('imports', token, { ...save, rows: rows.slice(1) }), /already in use/)
      assert.equal((await outstanding()) - before, 1_200_050 + 70_000)
      const { bills } = await billing(token, 'Omar Sen')
      const found = bills.filter((x) => x.issued === opened)
      assert.deepEqual(found.map((x) => x.label).sort(), ['Term 1', 'Term 2'])
      assert.ok(found.every((x) => x.due === opened))
      await reconcile(token)
    }
    const row = { kind: 'dues', commit: false, posted: opened, rows: [{ admissionNo: 'DUE/1' }] }
    await fails(403, call('imports', reader, { ...row, requestId: randomUUID() }))
    // The other files have no date of balances to give, and still work without one.
    await fails(403, call('imports', teacher, { ...row, requestId: randomUUID() }))
  })

  await t.test('What the school owed a supplier before is paid but is not spending', async () => {
    const supplier = {
      id: randomUUID(),
      name: 'Old Debts Traders',
      phone: '',
      email: '',
      active: true,
      version: 0,
    }
    const bill = {
      id: randomUUID(),
      supplierId: supplier.id,
      billNo: 'OLD-9',
      amount: 3_965_000,
      posted: opened,
      due: longAgo,
    }
    const path = 'erp/supplier-bills/previous'
    for (const token of [a, b]) {
      await ok(call('erp/suppliers', token, supplier))
      const before = await balances(token)
      await fails(400, call(path, token, { ...bill, amount: 0 }))
      await fails(400, call(path, token, { ...bill, due: '1926-01-01' }), /year/)
      await fails(404, call(path, token, { ...bill, supplierId: randomUUID() }))
      await ok(call(path, token, bill))
      await ok(call(path, token, bill))
      await fails(409, call(path, token, { ...bill, amount: 1 }), /already in use/)
      const again = { ...bill, id: randomUUID(), billNo: 'old-9' }
      await fails(409, call(path, token, again), /already entered/)
      const after = await balances(token)
      assert.equal(after['2000'] - before['2000'], -bill.amount)
      assert.equal(after['3000'] - before['3000'], bill.amount)
      for (const code of Object.keys(after).filter((x) => /^(1[35]|[45])/.test(x)))
        assert.equal(after[code], before[code], code)
      const detail = await ok(call('erp/supplier-bills/' + bill.id, token))
      assert.deepEqual([detail.previous, detail.status, detail.due], [true, 'Overdue', longAgo])
      assert.equal(detail.lines[0].kind, 'Previous')
      const pay = { id: randomUUID(), posted: today, amount: 100, method: 'UPI', reference: 'OLD' }
      await ok(call(`erp/supplier-bills/${bill.id}/pay`, token, pay))
      await fails(409, call(`erp/supplier-bills/${bill.id}/cancel`, token, undo()), /payments/)
      await ok(call(`erp/supplier-payments/${pay.id}/reverse`, token, undo()))
      await ok(call(`erp/supplier-bills/${bill.id}/cancel`, token, undo()))
      assert.equal((await balances(token))['3000'], before['3000'])
      await ok(call(path, token, again))
      await reconcile(token)
    }
    for (const token of [reader, teacher])
      await fails(403, call(path, token, { ...bill, id: randomUUID(), billNo: 'NO' }))
  })

  await t.test('Database rules protect previous dues', async () => {
    const as = (user, text) =>
      scoped(db, { school: 'maple', user }, (tx) => tx.execute(sql.raw(text)))
    // Only people who read the accounts learn who moved up, and only at their own school.
    assert.equal((await as('duesteacher', 'SELECT campus.moved_up()')).rowCount, 0)
    const seen = await as('duesreader', 'SELECT campus.moved_up() AS id')
    const ids = seen.rows.map((x) => x.id)
    const here = pupils.get(a).filter((s) => s.student !== 'Pia Sen')
    assert.ok(here.every((s) => ids.includes(s.id)))
    assert.ok(!pupils.get(b).some((s) => ids.includes(s.id)))
    const rejected = (user, text, code) =>
      assert.rejects(as(user, text), (e) => (e.cause ?? e).code === code)
    await rejected('staff-maple', 'UPDATE campus.supplier_bills SET previous=false', '42501')
    // An ordinary bill still cannot be due before its own date.
    const copy = (columns, values, table, where) =>
      `INSERT INTO campus.${table}(${columns}) SELECT ${values} FROM campus.${table} WHERE ${where} LIMIT 1`
    await rejected(
      'staff-maple',
      copy(
        'school_id,id,supplier_id,bill_no,posted,due,amount,entry_id',
        "school_id,gen_random_uuid(),supplier_id,'LATE-1',posted,posted-1,amount,entry_id",
        'supplier_bills',
        'previous',
      ),
      '23514',
    )
    await rejected(
      'staff-maple',
      copy(
        'school_id,id,student_id,enrolment_id,service,schedule_id,label,issued,due,amount,entry_id',
        "school_id,gen_random_uuid(),student_id,enrolment_id,'Shop',schedule_id,'Late',issued,issued-1,amount,entry_id",
        'fee_bills',
        "service='Previous'",
      ),
      '23514',
    )
  })
}
