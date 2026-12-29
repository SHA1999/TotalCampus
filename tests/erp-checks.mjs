import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Moving a class to the next year, the school's printed details, the ERP home page and finding a guardian.
export async function erpTests({ t, call, url, read, a, b, db, scoped, sql }) {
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
  const password = randomUUID()
  const grant = async (login, role) => {
    const staff = { action: 'staff', login, password, name: login, role, active: true }
    await ok(call('crm', a, staff))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const manager = await grant('erpoffice', 'ERP Admin')
  const teacher = await grant('erpteacher', 'Education User')
  const accounts = await grant('erpaccounts', 'Accounts User')

  const section = async (token, fields) => {
    const body = { id: randomUUID(), year: 2030, grade: 11, name: 'UP', capacity: 3, ...fields }
    await ok(call('erp/sections', token, body))
    return body.id
  }
  const importClass = (token, grade, names) =>
    ok(
      call('imports', token, {
        kind: 'students',
        commit: true,
        requestId: randomUUID(),
        rows: names.map((student, i) => ({
          student,
          birthDate: '2013-05-0' + (i + 1),
          grade: String(grade),
          guardian: 'Parent of ' + student,
          relationship: 'Father',
          phone: '981117000' + i,
          email: '',
        })),
      }),
    )
  const within = async (token, id) => (await ok(call(`students?section=${id}&size=50`, token))).rows

  const names = ['Uma Rao', 'Arun Rao', 'Lila Rao']
  const from = await section(a)
  await importClass(a, 11, names)
  const found = async (name) => (await read(a)).students.find((s) => s.student === name)
  const [uma, arun, lila] = await Promise.all(names.map(found))

  await t.test('An imported student owes nothing', () => {
    for (const s of [uma, arun, lila]) assert.deepEqual([s.amount, s.due, s.paid], [0, 0, true])
  })

  // Uma is roll 9 and Arun roll 4, so Arun comes first next year although Uma was placed first.
  const place = (s, roll) =>
    ok(call(`students/${s.id}/placement`, a, { sectionId: from, roll, version: 0 }))
  await place(uma, 9)
  await place(arun, 4)
  await place(lila, 12)
  const pupils = async () =>
    (await within(a, from)).map((s) => ({ id: s.id, version: s.placement.version }))
  const promote = (token, body, id = from) => call(`erp/sections/${id}/promote`, token, body)

  await t.test('A class moves to the next year together or not at all', async () => {
    const students = await pupils()
    const next = await section(a, { year: 2031, grade: 12, capacity: 2 })
    const body = () => ({ requestId: randomUUID(), sectionId: next, kind: 'Promotion', students })
    await fails(403, promote(teacher, body()))
    await fails(403, promote(accounts, body()))
    await fails(404, promote(b, body()))
    await fails(400, promote(a, { ...body(), kind: 'Repeat' }), /same class/)
    await fails(400, promote(a, { ...body(), students: [] }))
    await fails(409, promote(a, body()), /2 free seats, and you chose 3 students/)
    const stale = students.map((s, i) => (i ? s : { ...s, version: 99 }))
    await fails(409, promote(a, { ...body(), students: stale.slice(0, 2) }))
    const elsewhere = await section(a, { grade: 12, name: 'SAME' })
    await fails(400, promote(a, { ...body(), sectionId: elsewhere }), /later academic year/)
    assert.equal((await within(a, from)).length, 3)

    // Two offices press the button together. One wins, and each retry finds its own answer.
    const pair = students.slice(0, 2)
    const both = [body(), body()].map((x) => ({ ...x, students: pair }))
    const results = await Promise.all([promote(a, both[0]), promote(manager, both[1])])
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], JSON.stringify(results))
    const won = both[results.findIndex((r) => r.status === 201)]
    await ok(promote(a, won))
    await fails(409, promote(a, { ...won, students: pair.slice(0, 1) }), /already in use/)
    const moved = await within(a, next)
    assert.deepEqual(
      moved.map((s) => [s.student, s.placement.roll, s.grade]),
      [
        ['Arun Rao', 1, 12],
        ['Uma Rao', 2, 12],
      ],
    )
    assert.deepEqual(
      moved[0].history.map((h) => [h.year, h.kind, h.active]),
      [
        [2031, 'Promotion', true],
        [2030, 'Admission', false],
      ],
    )
    assert.equal(moved[0].admissionNo, arun.admissionNo)

    // Lila repeats the class. Her roll number follows the ones already there.
    const again = await section(a, { year: 2031, name: 'AGAIN' })
    const [left] = await pupils()
    const repeat = { requestId: randomUUID(), sectionId: again, kind: 'Repeat', students: [left] }
    await ok(promote(manager, repeat))
    assert.equal((await within(a, again))[0].student, 'Lila Rao')
    assert.equal((await within(a, from)).length, 0)
    // Class 12 is the last one.
    const last = (await within(a, next)).map((s) => ({ id: s.id, version: s.placement.version }))
    const after = await section(a, { year: 2032, grade: 12, name: 'AFTER' })
    const up = { requestId: randomUUID(), sectionId: after, kind: 'Promotion', students: last }
    await fails(400, promote(a, up, next), /next class/)
  })

  await t.test('Only an administrator changes what the school prints', async () => {
    const empty = await ok(call('school/profile', teacher))
    const { version } = empty
    const profile = {
      address: '12 Lake Road, Hyderabad 500034',
      phone: '040 2345 6789, 98111 00000',
      email: 'office@example.org',
      website: 'www.example.org',
      board: 'CBSE',
      affiliation: '3630123',
      gstin: '',
      ownAdmissionNumbers: true,
      sharedClassTeachers: false,
      parentsHelpTo: 5,
      certificateParents: 'Mother',
      version,
    }
    await fails(403, call('school/profile', manager, profile))
    await fails(400, call('school/profile', a, { ...profile, email: 'office' }))
    await fails(400, call('school/profile', a, { ...profile, phone: 'call us' }))
    await fails(400, call('school/profile', a, { ...profile, school: 'cedar' }))
    await ok(call('school/profile', a, profile))
    assert.equal((await ok(call('school/profile', a, profile))).version, version + 1)
    await fails(409, call('school/profile', a, { ...profile, address: 'Elsewhere' }))
    await ok(call('school/profile', a, { ...profile, board: '', version: version + 1 }))
    const {
      version: _,
      ownAdmissionNumbers,
      sharedClassTeachers,
      parentsHelpTo,
      certificateParents: _parents,
      ...lines
    } = profile
    const printed = { ...lines, board: '', logo: null }
    assert.deepEqual((await ok(call('workspace', accounts))).letterhead, printed)
    assert.deepEqual((await ok(call('workspace', accounts))).rules, {
      ownAdmissionNumbers,
      sharedClassTeachers,
      parentsHelpTo,
    })
    assert.equal((await ok(call('workspace', b))).letterhead.address, '')
    const audit = await ok(call('auth/audit?category=Record', a))
    assert.ok(audit.entries.some((e) => e.entity === 'school_profiles' && e.action === 'Changed'))
    // The database refuses too, whatever the server checked.
    await assert.rejects(
      scoped(db, { school: 'maple', user: 'erpoffice' }, (tx) =>
        tx.execute(sql`INSERT INTO campus.school_profiles(school_id,address) VALUES('maple','x')`),
      ),
      (e) => e.cause?.code === '42501',
    )
  })

  await t.test('The ERP home shows each role its own work', async () => {
    const all = await ok(call('erp/today', a))
    const billing = await ok(call('erp/billing', a))
    const buying = await ok(call('erp/purchasing', a))
    const stock = await ok(call('erp/stock', a))
    const shop = await ok(call('erp/shop', a))
    const summary = await ok(call('students/summary', a))
    const leave = await ok(call('erp/leave?size=50', a))
    assert.deepEqual(
      [all.money.outstanding, all.money.overdue],
      [billing.summary.outstanding, billing.summary.overdue],
    )
    assert.equal(all.money.supplierOverdue, buying.summary.overdue)
    assert.equal(all.money.lowStock, stock.items.filter((x) => x.low).length)
    assert.equal(all.money.handOver, shop.waiting)
    assert.equal(all.unplaced, summary.students - summary.placed)
    assert.equal(all.leave, leave.requests.filter((x) => x.status === 'Pending').length)
    assert.ok(all.attendance.present <= all.attendance.marked)
    const money = await ok(call('erp/today', accounts))
    assert.deepEqual(Object.keys(money).sort(), ['money', 'today'])
    const day = await ok(call('erp/today', teacher))
    assert.ok(!('money' in day) && !('unplaced' in day))
    // A teacher with no class has no register to take.
    assert.equal(day.attendance.sections, 0)
    const other = await ok(call('erp/today', b))
    assert.notDeepEqual(other.money, all.money)
  })

  await t.test('A guardian is found by name, mobile or child, in one school only', async () => {
    const find = (token, q) => call('erp/guardians?q=' + encodeURIComponent(q), token)
    for (const q of ['parent of uma', '9811170000', 'uma rao']) {
      const list = await ok(find(a, q))
      assert.ok(
        list.some((g) => g.name === 'Parent of Uma Rao' && g.students.includes('Uma Rao')),
        q,
      )
    }
    assert.ok((await ok(find(a, ''))).length <= 20)
    assert.deepEqual(await ok(find(b, 'parent of uma')), [])
    await fails(403, find(teacher, 'uma'))
    await fails(403, find(accounts, 'uma'))
  })

  // Saves the given lines on top of what the school has.
  const setProfile = async (token, fields) => {
    const now = await ok(call('school/profile', token))
    await ok(call('school/profile', token, { ...now, ...fields }))
  }
  const record = (token, id) => ok(call('erp/students/' + id, token))
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
  const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)

  await t.test('An import keeps the school’s numbers, sections, rolls and details', async () => {
    const row = (student, fields = {}) => ({
      student,
      birthDate: '2014-03-0' + (student.length % 9 || 1),
      Class: '',
      grade: '6',
      guardian: 'Parent of ' + student,
      relationship: 'Mother',
      phone: '98222' + String(10000 + student.length),
      email: '',
      ...fields,
    })
    const send = (token, rows, commit = false, requestId = randomUUID()) =>
      call('imports', token, { kind: 'students', rows, commit, requestId })
    for (const token of [a, b]) await section(token, { year, grade: 6, name: 'New Wing' })
    const rows = [
      row('Tara Menon', { 'Admission No': '2021/145', section: 'new wing' }),
      row('Vivaan Menon', {
        admissionNo: 'a-77',
        section: 'New Wing',
        roll: '1',
        gender: 'male',
        bloodGroup: 'ab+',
        address: '4 Hill Road',
        category: 'obc',
        medicalNotes: 'Allergic to peanuts',
      }),
      row('Zoya Khan Menon'),
    ]
    const bad = async (fields, message) => {
      const result = await ok(send(a, [row('Someone Else', fields)]))
      assert.equal(result.errors.length, 1, JSON.stringify([fields, result]))
      assert.match(result.errors[0].message, message)
    }
    await bad({ admissionNo: 'TC-0009' }, /cannot look like TC-0001/)
    await bad({ section: 'Nowhere' }, /Class 6 has no section Nowhere/)
    await bad({ roll: '4' }, /needs a section/)
    await bad({ section: 'New Wing', roll: '1000' }, /1 to 999/)
    await bad({ gender: 'x', bloodGroup: 'C', category: 'y' }, /gender.*blood group.*category/)
    const twice = await ok(
      send(a, [rows[0], { ...rows[2], admissionNo: '2021/145' }, { ...rows[1], roll: '1' }]),
    )
    assert.match(twice.errors[0].message, /repeats in the file/)
    const crowd = ['One Pupil', 'Second Pupil', 'Pupil Three', 'Fourth One Here'].map((x) =>
      row(x, { section: 'New Wing' }),
    )
    assert.match((await ok(send(a, crowd))).errors[0].message, /only 3 seats/)

    // The same file goes into both schools, twice each.
    for (const token of [a, b]) {
      const requestId = randomUUID()
      assert.equal((await ok(send(token, rows, true, requestId))).saved, 3)
      assert.equal((await ok(send(token, rows, true, requestId))).saved, 3)
    }
    const all = (await read(a)).students
    const [tara, vivaan, zoya] = rows.map((r) => all.find((s) => s.student === r.student))
    assert.deepEqual([tara.admissionNo, vivaan.admissionNo], ['2021/145', 'A-77'])
    assert.match(zoya.admissionNo, /^TC-\d{4,}$/)
    // Vivaan asked for roll 1, so Tara gets the next one although Tara came first.
    assert.deepEqual(
      [tara.placement.roll, vivaan.placement.roll, zoya.placement],
      [2, 1, undefined],
    )
    await bad({ section: 'New Wing', roll: '1' }, /roll number 1 is already used/)
    await bad({ admissionNo: '2021/145' }, /another student has admission number/)

    const [{ student_id: id }] = (
      await scoped(db, { school: 'maple', user: 'erpoffice' }, (tx) =>
        tx.execute(sql`SELECT student_id FROM campus.annual_enrolments WHERE id=${vivaan.id}`),
      )
    ).rows
    const details = {
      gender: 'Male',
      bloodGroup: 'AB+',
      address: '4 Hill Road',
      category: 'OBC',
      medicalNotes: 'Allergic to peanuts',
    }
    const saved = await record(manager, id)
    assert.deepEqual([saved.details, saved.ownAdmissionNo], [details, 'A-77'])
    await fails(403, call('erp/students/' + id, teacher))
    await fails(404, call('erp/students/' + id, b))
    // Private columns stay closed to a direct read, and the audit log has no health details.
    await assert.rejects(
      scoped(db, { school: 'maple', user: 'erpteacher' }, (tx) =>
        tx.execute(sql`SELECT medical_notes FROM campus.students`),
      ),
      (e) => e.cause?.code === '42501',
    )
    const hidden = await scoped(db, { school: 'maple', user: 'erpteacher' }, (tx) =>
      tx.execute(sql`SELECT * FROM campus.student_record_details(${id})`),
    )
    assert.equal(hidden.rowCount, 0)
    const audit = JSON.stringify(await ok(call('auth/audit?category=Record', a)))
    assert.ok(audit.includes('students') && !audit.includes('peanuts'))
    // A changed record keeps only what changed, so the log adds whose it is.
    const line = JSON.parse(audit).entries.find((e) => e.entity === 'students' && e.record === id)
    assert.equal(line.about, 'Vivaan Menon')

    const change = (fields) => ({
      requestId: randomUUID(),
      action: 'student',
      name: 'Vivaan Menon',
      birthDate: '2014-03-03',
      version: saved.version,
      ...fields,
    })
    const edit = (body) => call('erp/students/' + id, a, body)
    await fails(409, edit(change({ ownAdmissionNo: '2021/145' })), /Another student has/)
    await fails(400, edit(change({ ownAdmissionNo: 'TC-1' })))
    const older = await ok(edit(change()))
    assert.deepEqual(older.details, details, 'details that are not sent stay')
    const cleared = await ok(edit(change({ ownAdmissionNo: null, version: older.version })))
    assert.match(cleared.admissionNo, /^TC-/)

    await setProfile(a, { ownAdmissionNumbers: false })
    await bad({ admissionNo: '99' }, /turned off/)
    await fails(400, edit(change({ ownAdmissionNo: '99', version: cleared.version })), /Turn on/)
    await setProfile(a, { ownAdmissionNumbers: true })
  })

  await t.test('A teacher leads one section unless the school allows more', async () => {
    const one = await section(a, { year, grade: 10, name: 'LEAD1' })
    const two = await section(a, { year, grade: 10, name: 'LEAD2' })
    const next = await section(a, { year: year + 1, grade: 10, name: 'LEAD1' })
    const lead = (id, token = a) =>
      call(`erp/sections/${id}/teacher`, token, { teacher: 'erpteacher', version: 0 })
    await ok(lead(one))
    await ok(lead(one))
    await fails(409, lead(two), /already the class teacher of Class 10 · LEAD1/)
    await ok(lead(next))
    await setProfile(a, { sharedClassTeachers: true })
    await ok(lead(two))
    await setProfile(a, { sharedClassTeachers: false })
  })

  await t.test('The school logo is an image that only an administrator changes', async () => {
    const png = Buffer.concat([
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'),
      Buffer.from('logo'),
      Buffer.from('0000000049454e44ae426082', 'hex'),
    ])
    const send = async (token, body) => {
      const res = await fetch(url + '/school/logo', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
        body,
      })
      return { status: res.status, data: await res.json() }
    }
    const open = (token, id) =>
      fetch(url + '/school/logo/' + id, { headers: { Authorization: 'Bearer ' + token } })
    await fails(403, send(manager, png))
    await fails(400, send(a, Buffer.from('<svg onload="x()"/>')), /PNG or JPG/)
    const { id } = await ok(send(a, png))
    assert.equal((await ok(call('workspace', teacher))).letterhead.logo, id)
    assert.equal((await ok(call('workspace', b))).letterhead.logo, null)
    const shown = await open(teacher, id)
    assert.equal(shown.headers.get('content-type'), 'image/png')
    assert.deepEqual(Buffer.from(await shown.arrayBuffer()), png)
    assert.equal((await open(b, id)).status, 404)
    const changed = await ok(send(a, png))
    assert.equal((await open(a, id)).status, 404)
    await fails(403, call('school/logo/remove', manager, {}))
    await ok(call('school/logo/remove', a, {}))
    assert.equal((await open(a, changed.id)).status, 404)
    assert.equal((await ok(call('workspace', a))).letterhead.logo, null)
  })

  await t.test('GST is taken out of the price, only with a GST number', async () => {
    const gstin = '36ABCDE1234F1Z5'
    const now = await ok(call('school/profile', a))
    await fails(400, call('school/profile', a, { ...now, gstin: '36ABC' }), /GST number/)
    // A bus fee carries its own rate.
    const route = {
      id: randomUUID(),
      kind: 'Transport',
      name: 'Tax route',
      place: 'TS 09 1',
      contact: '',
      phone: '',
      capacity: 5,
      fee: 105000,
      gst: 5,
      stops: [{ name: 'Gate', pickup: '07:30', drop: '15:30', place: null }],
      driver: null,
      active: true,
      version: 0,
    }
    await ok(call('erp/services', a, route))
    const room = await section(a, { year, grade: 9, name: 'TAX' })
    await importClass(a, 9, ['Gopal Tax', 'Hina Tax'])
    for (const [i, name] of ['Gopal Tax', 'Hina Tax'].entries()) {
      const s = await found(name)
      await ok(call(`students/${s.id}/placement`, a, { sectionId: room, roll: i + 1, version: 0 }))
    }
    const plan = {
      id: randomUUID(),
      name: 'Taxed plan',
      year,
      grade: 9,
      items: [
        { name: 'Tuition', account: '4000', amount: 100000 },
        { name: 'Bus', account: '4000', amount: 105000, gst: 5 },
        { name: 'Camp', account: '4000', amount: 9999, gst: 18 },
      ],
      instalments: [],
      lateFee: null,
      lateAfter: 0,
    }
    await ok(call('erp/fee-plans', a, plan))
    const payable = async () => {
      const { accounts } = await ok(call('erp/ledger?year=' + year, a))
      assert.equal(
        accounts.reduce((sum, x) => sum + x.opening + x.debit - x.credit, 0),
        0,
      )
      const x = accounts.find((y) => y.code === '2400')
      return x.credit - x.debit + 0
    }
    const issue = async (label) => {
      const body = { requestId: randomUUID(), label, posted: today, due: today }
      await ok(call(`erp/fee-plans/${plan.id}/issue`, a, body))
      const { bills } = await ok(call('erp/billing?q=' + encodeURIComponent(label), a))
      return Promise.all(bills.map((x) => ok(call('erp/bills/' + x.id, a))))
    }
    const tax = (bill) => bill.items.map((x) => [x.gst, x.tax])
    const before = await payable()
    // Without a number the family pays the same and nothing is set aside.
    const [plain] = await issue('Plain term')
    assert.deepEqual(tax(plain), [[0, 0], [0, 0], [0, 0]]) // prettier-ignore
    assert.equal(await payable(), before)

    await setProfile(a, { gstin: gstin.toLowerCase() })
    assert.equal((await ok(call('workspace', accounts))).letterhead.gstin, gstin)
    const bills = await issue('Taxed term')
    assert.equal(bills.length, 2)
    for (const bill of bills) {
      assert.equal(bill.amount, plain.amount)
      // 5% inside 1,050.00 is 50.00. 18% inside 99.99 is 15.25, made even so that its halves match.
      assert.deepEqual(tax(bill), [[0, 0], [5, 5000], [18, 1526]]) // prettier-ignore
    }
    assert.equal(await payable(), before + 2 * 6526)
    const report = async (token) =>
      (await ok(call(`erp/fee-reports?from=${today}&to=${today}`, token))).gst
    assert.deepEqual(await report(a), [
      { rate: 5, bills: 2, amount: 210000, tax: 10000 },
      { rate: 18, bills: 2, amount: 19998, tax: 3052 },
    ])
    assert.deepEqual(await report(b), [])
    // A cancelled bill gives the tax back.
    const cancel = { requestId: randomUUID(), reason: 'Issued by mistake' }
    await ok(call(`erp/bills/${bills[0].id}/cancel`, a, cancel))
    assert.equal(await payable(), before + 6526)
    assert.equal((await report(a))[0].bills, 1)

    // Bus fees and uniforms carry the rate that was set on the route and the item.
    const rider = (await ok(call('erp/services/Transport/students?q=Gopal', a))).find(
      (x) => x.name === 'Gopal Tax',
    )
    const seat = { id: randomUUID(), studentId: rider.id, stop: 'Gate', starts: today }
    await ok(call(`erp/services/${route.id}/places`, a, seat))
    const only = async (label) => {
      const list = (await ok(call('erp/billing?q=' + encodeURIComponent(label), a))).bills
      const all = await Promise.all(list.map((x) => ok(call('erp/bills/' + x.id, a))))
      return all.find((x) => x.student === 'Gopal Tax')
    }
    const term = { requestId: randomUUID(), label: 'Bus GST', posted: today, due: today }
    await ok(call('erp/services/Transport/bill', a, { ...term, account: '4020' }))
    assert.deepEqual(tax(await only('Bus GST')), [[5, 5000]])
    const cap = {
      id: randomUUID(),
      name: 'Taxed cap',
      kind: 'Uniform',
      active: true,
      gst: 18,
      version: 0,
      sizes: [
        { id: randomUUID(), size: '', code: 'CAP-T', price: 11800, reorderAt: 0, active: true },
      ],
    }
    await ok(call('erp/shop/products', a, cap))
    await ok(
      call(`erp/stock/${cap.sizes[0].id}/count`, a, {
        id: randomUUID(),
        posted: today,
        expected: 0,
        counted: 5,
        rate: 6000,
        note: 'Opening stock',
      }),
    )
    const sold = await ok(
      call('erp/shop/sales', a, {
        requestId: randomUUID(),
        studentId: rider.id,
        lines: [{ itemId: cap.sizes[0].id, quantity: 2, price: 11800 }],
        posted: today,
        due: today,
        handOver: true,
        payment: null,
      }),
    )
    assert.deepEqual(tax(await ok(call('erp/bills/' + sold.id, a))), [[18, 3600]])
    await setProfile(a, { gstin: '' })
  })
}
