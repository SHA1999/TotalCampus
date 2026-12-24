import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Moving a class to the next year, the school's printed details, the ERP home page and finding a guardian.
export async function erpTests({ t, call, read, a, b, db, scoped, sql }) {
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
    assert.equal(empty.version, 0)
    const profile = {
      address: '12 Lake Road, Hyderabad 500034',
      phone: '040 2345 6789, 98111 00000',
      email: 'office@example.org',
      website: 'www.example.org',
      board: 'CBSE',
      affiliation: '3630123',
      version: 0,
    }
    await fails(403, call('school/profile', manager, profile))
    await fails(400, call('school/profile', a, { ...profile, email: 'office' }))
    await fails(400, call('school/profile', a, { ...profile, phone: 'call us' }))
    await fails(400, call('school/profile', a, { ...profile, school: 'cedar' }))
    await ok(call('school/profile', a, profile))
    assert.equal((await ok(call('school/profile', a, profile))).version, 1)
    await fails(409, call('school/profile', a, { ...profile, address: 'Elsewhere' }))
    await ok(call('school/profile', a, { ...profile, board: '', version: 1 }))
    const { version: _, ...printed } = { ...profile, board: '' }
    assert.deepEqual((await ok(call('workspace', accounts))).letterhead, printed)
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
}
