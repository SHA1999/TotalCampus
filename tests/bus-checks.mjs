import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import pg from 'pg'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

export async function busTests({ t, call, a, b, db, worker, scoped, sql }) {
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
      assert.deepEqual(
        setup.schools.map((x) => [x.main, x.place]),
        [[true, null]],
      )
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

  await t.test('The worker finds the way along the roads once and keeps it', async () => {
    const { drawRoads, decodeLine, encodeLine } = await import('../packages/domain/dist/index.js')
    const asked = []
    let mood = 'busy'
    // Answers like an OSRM server. Every road makes a corner to the east.
    const server = createServer((req, res) => {
      asked.push(decodeURIComponent(req.url))
      const places = req.url.split('/driving/')[1].split('?')[0].split(';')
      const legs = places.slice(1).map((x, i) => {
        const [from, to] = [places[i], x].map((y) => y.split(',').map(Number))
        const line = [from, [from[0] + 0.01, from[1]], [to[0] + 0.01, to[1]], to]
        const geometry = encodeLine(line.map(([lng, lat]) => ({ lat, lng })))
        return { distance: 5000, steps: [{ geometry }] }
      })
      res.statusCode = { busy: 429, lost: 400, fine: 200 }[mood]
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(mood === 'fine' ? { code: 'Ok', routes: [{ legs }] } : { code: 'No' }))
    }).listen(0, '127.0.0.1')
    await once(server, 'listening')
    const before = process.env.TC_ROUTE_SERVER
    process.env.TC_ROUTE_SERVER = 'none'
    assert.equal(await drawRoads(worker), false)
    process.env.TC_ROUTE_SERVER = `http://127.0.0.1:${server.address().port}/`
    const wanted = (school) =>
      scoped(worker, { school, user: 'worker' }, async (tx) => {
        const { rows } = await tx.execute(
          sql`SELECT route_id,direction,legs IS NOT NULL AS found,tries,due>now() AS later,due='infinity' AS never
            FROM campus.bus_roads WHERE route_id=${route.id} ORDER BY direction DESC`,
        )
        return rows
      })
    const again = (school) =>
      scoped(worker, { school, user: 'worker' }, (tx) =>
        tx.execute(sql`UPDATE campus.bus_roads SET due=now()`),
      )
    try {
      assert.equal((await wanted('maple')).length, 2)
      // Each call asks at most once, and a busy server is asked again later.
      while (await drawRoads(worker));
      const tried = asked.length
      assert.ok(tried >= 4)
      for (const x of await wanted('cedar'))
        assert.deepEqual([x.found, x.tries, x.later, x.never], [false, 1, true, false])
      assert.equal(await drawRoads(worker), false)
      assert.equal(asked.length, tried)
      // Nothing about the school goes out, only places.
      assert.match(asked[0], /^\/route\/v1\/driving\/[-\d.,;]+\?overview=false&steps=true/)

      mood = 'lost'
      await again('cedar')
      while (await drawRoads(worker));
      assert.ok((await wanted('cedar')).every((x) => x.never && !x.found))

      mood = 'fine'
      await again('maple')
      while (await drawRoads(worker));
      assert.ok((await wanted('maple')).every((x) => x.found))
      const { driver, other, pupil, parent } = people.maple
      const own = async () => (await ok(call(`portal/students/${pupil}/bus`, parent))).bus.trip
      // The afternoon trip starts at the school, and its road does too.
      const open = await own()
      assert.equal(open.direction, 'Drop')
      const ahead = decodeLine(open.road.ahead)
      assert.deepEqual(ahead[0], { lat: 17.46, lng: 78.4 })
      assert.deepEqual(ahead.at(-1), { lat: 17.4, lng: 78.4 })
      const place = { lat: 17.44, lng: 78.41 }
      await ok(call(`driver/trips/${open.id}/position`, other, place))
      const { road, stops } = await own()
      assert.equal(road.on, true)
      assert.deepEqual(decodeLine(road.ahead)[0], place)
      assert.deepEqual([stops[0].km, stops[1].km], [3.3, 8.3])
      assert.equal((await ok(call('driver/buses', people.cedar.driver))).buses[0].trip.road, null)

      // The same stops again ask nothing. A moved stop asks for its own way.
      const count = asked.length
      const change = { ...route, driver: 'busdriver2', capacity: 21, version: 2 }
      await ok(call('erp/services', a, change))
      assert.equal(await drawRoads(worker), false)
      const moved = [{ ...route.stops[0], place: { lat: 17.41, lng: 78.4 } }, route.stops[1]]
      await ok(call('erp/services', a, { ...change, stops: moved, version: 3 }))
      while (await drawRoads(worker));
      assert.equal(asked.length, count + 2)
      // The trip on its way keeps its own stops, so the new road is not drawn for it.
      assert.equal((await own()).road, null)
      await fails(403, call('erp/services', driver, change))
    } finally {
      if (before === undefined) delete process.env.TC_ROUTE_SERVER
      else process.env.TC_ROUTE_SERVER = before
      server.close()
    }
  })

  await t.test('The next trip follows the way the driver took', async () => {
    const { decodeLine, learnRoads } = await import('../packages/domain/dist/index.js')
    const { other, pupil, parent } = people.maple
    const work = (statement, school = 'maple') =>
      scoped(worker, { school, user: 'worker' }, (tx) => tx.execute(sql.raw(statement)))
    const road = async () => (await ok(call(`portal/students/${pupil}/bus`, parent))).bus.trip.road
    const begin = async () => {
      const id = randomUUID()
      await ok(call('driver/trips', other, { ...trip, id, direction: 'Drop' }))
      return id
    }
    // From the school to Old Market on a road in the west, where the suggested one goes east.
    const id = await begin()
    // Trips that ended before have nothing to teach any more.
    while (await learnRoads(worker));
    assert.ok(decodeLine((await road()).ahead).every((x) => x.lng >= 78.4))
    const way = [[17.46, 78.4]]
    for (let lat = 17.46; lat > 17.419; lat -= 0.004) way.push([Number(lat.toFixed(3)), 78.396])
    for (const [lat, lng] of [...way, [17.42, 78.4]])
      await ok(call(`driver/trips/${id}/position`, other, { lat, lng }))
    // Another place a few metres on is no news for the path.
    await ok(call(`driver/trips/${id}/position`, other, { lat: 17.42003, lng: 78.4 }))
    const count = 'SELECT count(*)::int AS n FROM campus.bus_tracks'
    assert.equal((await work(count)).rows[0].n, 13)
    assert.equal((await work(count, 'cedar')).rows[0].n, 0)
    // The test sends in a moment what takes a bus a quarter of an hour.
    const read = (file) => readFileSync(join(process.env.TC_HOME, file), 'utf8')
    const { host, port, database } = JSON.parse(read('worker.json'))
    const password = read('owner.key').trim()
    const owner = new pg.Client({ host, port, database, user: 'tc_owner', password })
    await owner.connect()
    await owner.query(`UPDATE campus.bus_tracks p SET seen=now()-interval '1 hour'+x.n*interval '1 minute'
      FROM (SELECT trip_id,seen,row_number() OVER (ORDER BY seen) AS n FROM campus.bus_tracks) x
      WHERE (p.trip_id,p.seen)=(x.trip_id,x.seen)`)
    await owner.end()
    // Families already see where the bus went. Nothing is learned before the trip ends.
    assert.ok(decodeLine((await road()).done).some((x) => x.lng === 78.396))
    assert.equal(await learnRoads(worker), false)

    await ok(call(`driver/trips/${id}/end`, other, undefined, 'POST'))
    assert.equal(await learnRoads(worker), true)
    assert.equal(await learnRoads(worker), false)
    assert.equal((await work(count)).rows[0].n, 0)
    await begin()
    const line = decodeLine((await road()).ahead)
    assert.ok(line.some((x) => x.lng === 78.396))
    // The bus never reached Lake View, so the suggested way stays for the last part.
    assert.deepEqual(line.at(-1), { lat: 17.41, lng: 78.4 })
    assert.ok(line.some((x) => x.lng === 78.41))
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
    await assert.rejects(as('busteacher', 'SELECT 1 FROM campus.bus_roads'), code('42501'))
    // Nobody but the driver adds to the path of a trip, or reads it as it is.
    const { rows: open } = await as(
      'busteacher',
      'SELECT id FROM campus.bus_trips WHERE ended IS NULL',
    )
    const add = `INSERT INTO campus.bus_tracks(school_id,trip_id,lat,lng) VALUES('maple','${open[0].id}',17,78)`
    for (const user of ['busdriver', 'busteacher', 'busparent'])
      await assert.rejects(as(user, add), code('42501'))
    await as('busdriver2', add)
    assert.equal((await as('busdriver2', 'SELECT 1 FROM campus.bus_tracks')).rowCount, 1)
    for (const user of ['busdriver', 'busteacher', 'busparent'])
      assert.equal((await as(user, 'SELECT 1 FROM campus.bus_tracks')).rowCount, 0)
    const moved = await as('busteacher', 'UPDATE campus.bus_trips SET passed=0')
    assert.equal(moved.rowCount, 0)
    const { rows } = await as('busteacher', 'SELECT DISTINCT school_id FROM campus.bus_trips')
    assert.deepEqual(rows, [{ school_id: 'maple' }])
  })
}
