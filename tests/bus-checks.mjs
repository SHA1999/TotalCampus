import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

export async function busTests({ t, call, a, b, db, scoped, sql }) {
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
  const schools = { maple: a, cedar: b }
  const signIn = async (school, login, role) => {
    const password = 'samplepassphrase123'
    const person = { action: 'staff', login, name: login + ' name', active: true, password, role }
    await ok(call('crm', schools[school], person))
    return (await ok(call('login', null, { school, login, password }))).token
  }
  const stop = (name, pickup, drop, lat) => ({
    name,
    pickup,
    drop,
    place: { lat, lng: 78.4 },
  })
  // The same IDs and usernames are used in both schools.
  const route = {
    id: randomUUID(),
    kind: 'Transport',
    name: 'Live route',
    place: 'TS 00 AB 9999',
    contact: 'Demo Driver',
    phone: '',
    capacity: 20,
    fee: 0,
    stops: [stop('Lake View', '07:10', '16:05', 17.4), stop('Old Market', '07:20', '15:55', 17.42)],
    active: true,
    version: 0,
  }
  const trip = { id: randomUUID(), routeId: route.id, direction: 'Pickup' }
  const people = {}

  await t.test('The office chooses the driver and puts the school on the map', async () => {
    for (const [school, admin] of Object.entries(schools)) {
      const driver = await signIn(school, 'busdriver', 'Driver')
      const other = await signIn(school, 'busdriver2', 'Driver')
      const teacher = await signIn(school, 'busteacher', 'Education User')
      const parent = await signIn(school, 'busparent', 'Parent')
      const stranger = await signIn(school, 'busstranger', 'Parent')
      people[school] = { driver, other, teacher, parent, stranger }
      const setup = await ok(call('erp/transport', admin))
      assert.equal(setup.school, null)
      assert.deepEqual(
        setup.drivers.map((x) => x.login),
        ['busdriver', 'busdriver2'],
      )
      const place = { lat: 17.46, lng: 78.4, version: 0 }
      await ok(call('erp/transport/school', admin, place))
      await ok(call('erp/transport/school', admin, place))
      await fails(409, call('erp/transport/school', admin, { ...place, lat: 17 }), /changed/)
      await fails(400, call('erp/transport/school', admin, { ...place, lat: 170, version: 1 }))
      await fails(
        400,
        call('erp/services', admin, { ...route, driver: 'busteacher' }),
        /Driver role/,
      )
      await fails(
        400,
        call('erp/services', admin, { ...route, kind: 'Hostel', stops: [], driver: 'busdriver' }),
        /Only a bus route/,
      )
      await ok(call('erp/services', admin, { ...route, driver: 'busdriver' }))
      await fails(403, call('erp/transport', teacher))
      await fails(403, call('erp/transport/school', teacher, place))
      for (const token of [driver, other]) await fails(403, call('erp/services/Transport', token))
    }
  })

  await t.test('A parent sees the bus of their own child only', async () => {
    for (const [school, admin] of Object.entries(schools)) {
      const [pupil] = await ok(call('erp/services/Transport/students', admin))
      people[school].pupil = pupil.id
      const path = 'erp/students/' + pupil.id
      const { guardians } = await ok(call(path, admin))
      const [guardian] = guardians
      if (guardian.status !== 'Verified')
        for (const step of [0, 1])
          await ok(
            call(path, admin, {
              requestId: randomUUID(),
              action: 'relationship',
              guardianId: guardian.id,
              relationship: 'Father',
              linkVersion: guardian.linkVersion + step,
              status: 'Verified',
            }),
          )
      const link = { requestId: randomUUID(), action: 'portal', guardianId: guardian.id }
      const linked = guardian.login
      await ok(call(path, admin, { ...link, login: 'busparent', current: linked }))
      const { parent, stranger, teacher } = people[school]
      const own = `portal/students/${pupil.id}/bus`
      // The child has no place on a bus yet.
      assert.equal((await ok(call(own, parent))).bus, null)
      await ok(
        call(`erp/services/${route.id}/places`, admin, {
          id: randomUUID(),
          studentId: pupil.id,
          stop: 'Old Market',
          starts: today,
        }),
      )
      const { bus, map } = await ok(call(own, parent))
      assert.match(map, /^https:/)
      assert.equal(bus.stop, 'Old Market')
      assert.equal(bus.trip, null)
      assert.ok(bus.next.day >= today)
      assert.deepEqual(
        bus.stops.map((x) => x.riders),
        [null, null],
      )
      await fails(404, call(own, stranger))
      await fails(403, call(own, teacher))
      await fails(403, call('transport/buses', parent))
      await fails(403, call('driver/buses', parent))
    }
    await fails(404, call(`portal/students/${people.cedar.pupil}/bus`, people.maple.parent))
  })

  await t.test('Only the chosen driver starts a trip, and everyone else follows it', async () => {
    for (const [school, admin] of Object.entries(schools)) {
      const { driver, other, teacher, parent, pupil } = people[school]
      assert.deepEqual((await ok(call('driver/buses', other))).buses, [])
      await fails(404, call('driver/trips', other, trip))
      await fails(403, call('driver/trips', teacher, trip))
      await fails(403, call('driver/trips', admin, trip))
      await ok(call('driver/trips', driver, trip))
      await ok(call('driver/trips', driver, trip))
      await fails(409, call('driver/trips', driver, { ...trip, direction: 'Drop' }), /request ID/)
      const seen = async () => (await ok(call(`portal/students/${pupil}/bus`, parent))).bus
      const waiting = await seen()
      assert.equal(waiting.trip.position, null)
      assert.equal(waiting.next, null)
      assert.deepEqual(
        waiting.trip.stops.map((x) => x.name),
        ['Lake View', 'Old Market', 'School'],
      )
      const path = `driver/trips/${trip.id}/`
      const move = (token, lat) => call(path + 'position', token, { lat, lng: 78.4, heading: 0 })
      assert.deepEqual(await ok(move(driver, 17.39)), { passed: 0 })
      const first = await seen()
      assert.deepEqual([first.trip.stops[1].km, first.trip.stops[1].minutes], [4.3, 14])
      assert.ok(first.trip.position.age < 30)
      assert.deepEqual(await ok(move(driver, 17.4)), { passed: 1 })
      assert.equal((await seen()).trip.stops[0].minutes, null)
      await fails(404, move(other, 17.5))
      await fails(403, move(parent, 17.5))
      await fails(400, move(driver, 95))
      // The driver corrects the list by hand.
      assert.deepEqual(await ok(call(path + 'stops', driver, { passed: 2 })), { passed: 2 })
      await fails(400, call(path + 'stops', driver, { passed: 4 }), /fewer stops/)
      const { buses } = await ok(call('transport/buses', teacher))
      const live = buses.find((x) => x.route.id === route.id)
      assert.equal(live.trip.passed, 2)
      assert.deepEqual(
        live.trip.stops.map((x) => x.riders),
        [0, 1, null],
      )
    }
  })

  await t.test('A trip ends, keeps no position, and gives way to the next one', async () => {
    for (const [school] of Object.entries(schools)) {
      const { driver, parent, pupil } = people[school]
      const path = `driver/trips/${trip.id}/`
      await ok(call(path + 'end', driver, undefined, 'POST'))
      await ok(call(path + 'end', driver, undefined, 'POST'))
      await fails(409, call(path + 'position', driver, { lat: 17.4, lng: 78.4 }), /has ended/)
      const { rows } = await scoped(db, { school, user: 'busdriver' }, (tx) =>
        tx.execute(sql`SELECT lat,lng,located,ended IS NOT NULL AS ended FROM campus.bus_trips`),
      )
      assert.deepEqual(rows, [{ lat: null, lng: null, located: null, ended: true }])
      const { bus } = await ok(call(`portal/students/${pupil}/bus`, parent))
      assert.equal(bus.trip, null)
      assert.ok(bus.next.day > today || bus.next.direction === 'Drop')
      // A new trip closes one that was left open.
      const again = [randomUUID(), randomUUID()]
      for (const id of again)
        await ok(call('driver/trips', driver, { ...trip, id, direction: 'Drop' }))
      await fails(
        409,
        call(`driver/trips/${again[0]}/position`, driver, { lat: 17.4, lng: 78.4 }),
        /has ended/,
      )
    }
  })

  await t.test('Another driver takes over when the office changes the route', async () => {
    const { driver, other } = people.maple
    await ok(call('erp/services', a, { ...route, driver: 'busdriver2', version: 1 }))
    const { buses } = await ok(call('driver/buses', other))
    await fails(404, call(`driver/trips/${buses[0].trip.id}/end`, driver, undefined, 'POST'))
    assert.deepEqual((await ok(call('driver/buses', driver))).buses, [])
    await ok(call('driver/trips', other, { ...trip, id: randomUUID(), direction: 'Drop' }))
    // The other school keeps its own driver and trip.
    const cedar = await ok(call('driver/buses', people.cedar.driver))
    assert.equal(cedar.buses.length, 1)
    assert.ok(cedar.buses[0].trip)
  })

  await t.test('Database rules keep drivers out of school records', async () => {
    const as = (user, statement, school = 'maple') =>
      scoped(db, { school, user }, (tx) => tx.execute(sql.raw(statement)))
    for (const table of ['enquiries', 'students', 'service_members', 'service_groups', 'contacts'])
      assert.equal((await as('busdriver2', `SELECT 1 FROM campus.${table}`)).rowCount, 0, table)
    for (const name of ['directory', 'app_directory', 'bus_drivers'])
      assert.equal((await as('busdriver2', `SELECT 1 FROM campus.${name}()`)).rowCount, 0, name)
    // Families reach a trip only through their own child.
    assert.equal((await as('busparent', 'SELECT 1 FROM campus.bus_trips')).rowCount, 0)
    const spied = await as('busparent', `SELECT campus.work_bus('${route.id}') AS state`)
    assert.equal(spied.rows[0].state, null)
    const code = (wanted) => (e) => (e.cause ?? e).code === wanted
    await assert.rejects(as('busparent', `SELECT campus.bus_state('${route.id}')`), code('42501'))
    await assert.rejects(as('busdriver2', 'DELETE FROM campus.bus_trips'), code('42501'))
    await assert.rejects(
      as(
        'busdriver',
        `INSERT INTO campus.bus_trips(school_id,id,route_id,direction,driver,stops)
         VALUES('maple','${randomUUID()}','${route.id}','Drop','busdriver','[]')`,
      ),
      code('42501'),
    )
    const moved = await as('busteacher', 'UPDATE campus.bus_trips SET passed=0')
    assert.equal(moved.rowCount, 0)
    const { rows } = await as('busteacher', 'SELECT DISTINCT school_id FROM campus.bus_trips')
    assert.deepEqual(rows, [{ school_id: 'maple' }])
  })
}
