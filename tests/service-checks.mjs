import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const at = (days) =>
  new Date(Date.parse(today + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)

export async function serviceTests({ t, call, a, b, db, scoped, sql }) {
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
  const list = (token, kind = 'Transport') => ok(call('erp/services/' + kind, token))
  const find = async (token, id, kind) => (await list(token, kind)).groups.find((x) => x.id === id)
  const stop = (name) => ({ name, pickup: '07:30', drop: '15:45' })
  // The same IDs are used in both schools.
  const route = {
    id: randomUUID(),
    kind: 'Transport',
    name: 'North route',
    place: 'TS 00 AB 1234',
    contact: 'Demo Driver',
    phone: '',
    capacity: 1,
    fee: 150_000,
    stops: [stop('Lake View'), stop('Old Market')],
    active: true,
    version: 0,
  }
  const room = {
    ...route,
    id: randomUUID(),
    kind: 'Hostel',
    name: '101',
    place: 'Block A',
    capacity: 2,
    fee: 900_000,
    stops: [],
  }
  const teacher = await signIn('serviceteacher', 'Education User')
  const accountant = await signIn('serviceaccounts', 'Accounts Manager')
  const worker = await signIn('serviceworker', 'Employee')
  const places = {}

  await t.test('Routes and rooms never take more students than they have places', async () => {
    for (const token of [a, b]) {
      await fails(400, call('erp/services', token, { ...route, stops: [] }), /at least one stop/)
      await fails(400, call('erp/services', token, { ...room, stops: route.stops }), /no stops/)
      await ok(call('erp/services', token, route))
      await ok(call('erp/services', token, route))
      await ok(call('erp/services', token, room))
      await fails(
        409,
        call('erp/services', token, { ...route, id: randomUUID(), name: 'NORTH ROUTE' }),
        /has this name/,
      )
      await fails(409, call('erp/services', token, { ...route, fee: 1 }), /changed/)
      const students = await ok(call('erp/services/Transport/students', token))
      assert.ok(students.length >= 2)
      const [one, two] = students
      const place = (studentId, fields = {}) => ({
        id: randomUUID(),
        studentId,
        stop: 'Lake View',
        starts: at(-1),
        ...fields,
      })
      const path = `erp/services/${route.id}/places`
      await fails(400, call(path, token, place(one.id, { stop: 'Nowhere' })), /stop/)
      await fails(400, call(path, token, place(one.id, { starts: at(1) })), /before today/)
      await fails(404, call(path, token, place(randomUUID())))
      // Two people try to give away the last seat together.
      const tries = [place(one.id), place(two.id)]
      const results = await Promise.all(tries.map((body) => call(path, token, body)))
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
      const won = tries[results.findIndex((r) => r.status === 201)]
      await ok(call(path, token, won))
      await fails(409, call(path, token, { ...won, stop: 'Old Market' }), /request ID/)
      assert.equal((await find(token, route.id)).used, 1)
      await fails(
        409,
        call('erp/services', token, { ...route, stops: [stop('Old Market')], version: 1 }),
        /still uses the stop Lake View/,
      )
      await fails(409, call('erp/services', token, { ...route, active: false, version: 1 }), /End/)
      await ok(call(`erp/services/${room.id}/places`, token, place(one.id, { stop: '' })))
      places[token] = { won, students: [one.id, two.id] }
    }
  })

  await t.test('Bus and hostel fees become ordinary fee bills', async () => {
    const term = {
      requestId: randomUUID(),
      label: 'Bus term 1',
      posted: today,
      due: today,
      account: '4020',
    }
    for (const token of [a, b]) {
      await fails(
        400,
        call('erp/services/Transport/bill', token, { ...term, account: '5000' }),
        /income account/,
      )
      assert.deepEqual(await ok(call('erp/services/Transport/bill', token, term)), { students: 1 })
      assert.deepEqual(await ok(call('erp/services/Transport/bill', token, term)), { students: 1 })
      await fails(
        409,
        call('erp/services/Transport/bill', token, { ...term, requestId: randomUUID() }),
        /already has/,
      )
      const { bills } = await ok(call('erp/billing?q=Bus%20term%201', token))
      assert.equal(bills.length, 1)
      assert.equal(bills[0].amount, 150_000)
      const detail = await ok(call('erp/bills/' + bills[0].id, token))
      assert.deepEqual(detail.items, [
        { name: 'Bus: North route', amount: 150_000, gst: 0, tax: 0 },
      ])
      // A cancelled bill can be issued again, and a changed fee applies to new bills only.
      const reason = { requestId: randomUUID(), reason: 'Wrong fee' }
      await ok(call(`erp/bills/${bills[0].id}/cancel`, token, reason))
      await ok(call('erp/services', token, { ...route, fee: 160_000, version: 1 }))
      await ok(call('erp/services/Transport/bill', token, { ...term, requestId: randomUUID() }))
      const again = await ok(call('erp/billing?q=Bus%20term%201&status=Unpaid', token))
      assert.deepEqual(
        again.bills.map((x) => x.amount),
        [160_000],
      )
      const hostel = { ...term, requestId: randomUUID(), account: '4090' }
      assert.deepEqual(await ok(call('erp/services/Hostel/bill', token, hostel)), { students: 1 })
    }
    await fails(403, call('erp/services/Transport/bill', teacher, term))
  })

  await t.test('A place can end and be given to someone else', async () => {
    for (const token of [a, b]) {
      const { won, students } = places[token]
      const path = `erp/places/${won.id}/end`
      await fails(400, call(path, token, { ends: at(-2), version: 1 }), /last day/)
      await fails(409, call(path, token, { ends: today, version: 2 }))
      await ok(call(path, token, { ends: at(-1), version: 1 }))
      await ok(call(path, token, { ends: at(-1), version: 1 }))
      const next = {
        id: randomUUID(),
        studentId: students.find((x) => x !== won.studentId),
        stop: 'Old Market',
        starts: today,
      }
      await ok(call(`erp/services/${route.id}/places`, token, next))
      const rows = [
        ...(await list(token)).places,
        ...(await list(token, 'Transport?view=Past')).places,
      ]
      assert.equal(rows.filter((x) => x.groupId === route.id && !x.ends).length, 1)
      assert.equal(rows.find((x) => x.id === won.id).ends, at(-1))
    }
  })

  await t.test('Notices reach only the people they are for', async () => {
    const notice = {
      id: randomUUID(),
      title: 'Sports day',
      body: 'Wear house colours.',
      audience: 'Everyone',
      grade: null,
      starts: today,
      ends: null,
      active: true,
      version: 0,
    }
    for (const token of [a, b]) await ok(call('erp/notices', token, notice))
    const family = {
      ...notice,
      id: randomUUID(),
      title: 'Class 5 picnic',
      audience: 'Families',
      grade: 5,
    }
    const later = { ...notice, id: randomUUID(), title: 'Next week', starts: at(7) }
    await ok(call('erp/notices', a, family))
    await ok(call('erp/notices', a, later))
    await fails(400, call('erp/notices', a, { ...notice, grade: 5, version: 1 }), /one class/)
    await fails(400, call('erp/notices', a, { ...notice, ends: at(-1), version: 1 }), /last day/)
    const titles = async (token) => (await ok(call('notices', token))).notices.map((x) => x.title)
    for (const token of [teacher, worker, a]) assert.deepEqual(await titles(token), ['Sports day'])
    assert.equal((await ok(call('erp/notices', a))).notices.length, 3)
    await fails(403, call('erp/notices', teacher))
    await fails(403, call('erp/notices', teacher, { ...notice, version: 1 }))
    await ok(call('erp/notices', a, { ...notice, active: false, version: 1 }))
    await fails(409, call('erp/notices', a, { ...notice, title: 'Old', version: 1 }), /changed/)
    assert.deepEqual(await titles(worker), [])
    assert.deepEqual(await titles(b), ['Sports day'])
  })

  await t.test('School news has a kind, a pinned banner and event days', async () => {
    const base = {
      body: 'Details for families and staff.',
      audience: 'Everyone',
      grade: null,
      starts: today,
      ends: null,
      active: true,
      version: 0,
    }
    const event = { ...base, id: randomUUID(), title: 'Annual day', kind: 'Event', eventOn: at(5) }
    await fails(
      400,
      call('erp/notices', b, { ...event, kind: 'News' }),
      /Only an event can have an event day/,
    )
    await ok(call('erp/notices', b, event))
    const pinned = {
      ...base,
      id: randomUUID(),
      title: 'Results are out',
      kind: 'News',
      pinned: true,
    }
    await ok(call('erp/notices', b, pinned))
    await ok(call('erp/notices', b, pinned))
    const { notices } = await ok(call('notices', b))
    assert.deepEqual(
      notices.map((x) => [x.title, x.kind, x.pinned]),
      [
        ['Results are out', 'News', true],
        ['Annual day', 'Event', false],
        ['Sports day', 'Announcement', false],
      ],
    )
    assert.equal(notices[1].eventOn, at(5))
    // Unpinning keeps the notice but moves it out of the banner.
    await ok(call('erp/notices', b, { ...pinned, pinned: false, version: 1 }))
    const after = (await ok(call('notices', b))).notices
    assert.equal(after.filter((x) => x.pinned).length, 0)
    assert.equal(after.length, 3)
  })

  await t.test('Roles and database rules protect services', async () => {
    assert.ok((await list(teacher)).groups.length)
    assert.deepEqual((await list(teacher)).accounts, [])
    assert.ok((await list(accountant)).accounts.length)
    await fails(403, call('erp/services/Transport', worker))
    await fails(400, call('erp/services/Canteen', a))
    await fails(403, call('erp/services', accountant, { ...route, version: 2 }))
    const as = (user, statement) =>
      scoped(db, { school: 'maple', user }, (tx) => tx.execute(sql.raw(statement)))
    for (const name of ['service_groups', 'service_members']) {
      const { rows } = await as('serviceteacher', `SELECT DISTINCT school_id FROM campus.${name}`)
      assert.deepEqual(rows, [{ school_id: 'maple' }])
      assert.equal((await as('serviceworker', `SELECT 1 FROM campus.${name}`)).rowCount, 0)
    }
    const hidden = await as('serviceworker', `SELECT 1 FROM campus.notices`)
    assert.equal(hidden.rowCount, 0)
    for (const text of [
      'DELETE FROM campus.notices',
      'UPDATE campus.service_members SET student_id=student_id',
      "UPDATE campus.fee_bills SET service='Hostel'",
    ])
      await assert.rejects(as('staff-maple', text), (e) => (e.cause ?? e).code === '42501', text)
    const changed = await as('serviceteacher', 'UPDATE campus.service_groups SET fee=1')
    assert.equal(changed.rowCount, 0)
  })
}
