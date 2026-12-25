import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

// Runs after the family checks, which leave a parent with two children in each school.
export async function phoneTests({ t, call, families, db, worker, processEvents, scoped, sql }) {
  const { sendPhoneAlerts } = await import('../packages/domain/dist/index.js')
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
  }
  const owner = async (statement, values) => {
    const read = (file) => readFileSync(join(process.env.TC_HOME, file), 'utf8')
    const { host, port, database } = JSON.parse(read('worker.json'))
    const password = read('owner.key').trim()
    const client = new pg.Client({ host, port, database, user: 'tc_owner', password })
    await client.connect()
    try {
      return await client.query(statement, values)
    } finally {
      await client.end()
    }
  }
  // Stands in for Google and Apple.
  let sent = []
  let answer = 'Sent'
  const push = {
    ready: () => true,
    send: async (platform, address, alert) => {
      sent.push({ platform, address, ...alert })
      return answer
    },
  }
  const deliver = async () => {
    sent = []
    for (let i = 0; i < 3; i++) await processEvents(worker)
    while (await sendPhoneAlerts(worker, push));
    return sent.map((x) => [x.data.school, x.title])
  }
  const alerts = async ({ admin }) =>
    (await ok(call('erp/notifications', admin))).log.filter((x) => x.channel === 'Phone')
  // The same phone in both schools.
  const phone = { platform: 'android', address: 'fictional-phone-address:one' }
  const notice = (title) => ({
    id: randomUUID(),
    title,
    body: 'Only the app shows this.',
    audience: 'Families',
    grade: null,
    starts: today,
    ends: null,
    active: true,
    version: 0,
  })
  const [maple, cedar] = families

  await t.test('A phone gets short alerts that hold a first name at most', async () => {
    for (const { admin, parent, pupil } of families) {
      await fails(403, call('portal/phone', admin, phone))
      await fails(403, call('portal/phone', pupil, phone))
      await fails(
        400,
        call('portal/phone', parent, { ...phone, address: '../../other/phone/path' }),
      )
      await fails(400, call('portal/phone', parent, { ...phone, platform: 'web' }))
    }
    // Nothing goes to a phone before the parent asks for it.
    await deliver()
    assert.deepEqual(sent, [])
    for (const { parent } of families) {
      await ok(call('portal/phone', parent, phone))
      await ok(call('portal/phone', parent, phone))
    }
    for (const { school, admin, parent, older } of families) {
      const day = `${Number(today.slice(0, 4)) + (today.slice(5, 7) < '04' ? 0 : 1)}-03-26`
      const leave = { id: randomUUID(), from: day, to: day, reason: 'Wedding' }
      await ok(call(`portal/students/${older.id}/leave`, parent, leave))
      await ok(call('erp/leave/' + leave.id, admin, { status: 'Approved', version: 1 }))
      const titles = await deliver()
      assert.deepEqual(titles, [[school, 'Leave approved for Zoya']])
      assert.equal(sent[0].address, phone.address)
      assert.doesNotMatch(JSON.stringify(sent), /Sultana|Wedding|26 Mar/)
      assert.deepEqual([sent[0].channel, sent[0].urgent], ['school', false])
      assert.deepEqual(sent[0].data, { school, event: 'Leave decision', studentId: older.id })
      const [row] = await alerts({ admin })
      assert.deepEqual([row.status, row.destination], ['Sent', ''])
    }
  })

  await t.test('A notice brings its ID, and a school or a parent can turn alerts off', async () => {
    const first = notice('Kin phone notice')
    await ok(call('erp/notices', maple.admin, first))
    assert.deepEqual(await deliver(), [['maple', first.title]])
    assert.equal(sent[0].data.notice, first.id)
    assert.doesNotMatch(JSON.stringify(sent), /Only the app/)

    const template = {
      event: 'Notice',
      channel: 'Phone',
      enabled: false,
      subject: 'Own words {body}',
      body: 'Own words {body}',
      version: 0,
    }
    await ok(call('erp/notifications/templates', maple.admin, template))
    const kept = (await ok(call('erp/notifications', maple.admin))).templates.find(
      (x) => x.event === 'Notice' && x.channel === 'Phone',
    )
    // The words on a locked screen stay the same.
    assert.deepEqual([kept.enabled, kept.subject, kept.custom], [false, '{title}', false])
    const off = { event: 'Notice', channel: 'Phone', enabled: false }
    await ok(call('portal/notifications/preferences', cedar.parent, off))
    for (const { admin } of families) await ok(call('erp/notices', admin, notice('Quiet notice')))
    assert.deepEqual(await deliver(), [])
    const quiet = (await alerts(cedar)).find((x) => x.subject === 'Quiet notice')
    assert.equal(quiet.status, 'Opted out')
    await ok(
      call('erp/notifications/templates', maple.admin, { ...template, enabled: true, version: 1 }),
    )
    await ok(call('portal/notifications/preferences', cedar.parent, { ...off, enabled: true }))
  })

  await t.test('Families hear once that the bus is near, and that it reached school', async () => {
    for (const { school, admin, parent, older, younger } of families) {
      const { groups } = await ok(call('erp/services/Transport', admin))
      const route = groups.find((x) => x.name === 'Kin one')
      const password = randomUUID()
      const login = 'kindriver'
      const person = { action: 'staff', login, name: login, active: true, password, role: 'Driver' }
      await ok(call('crm', admin, person))
      const driver = (await ok(call('login', null, { school, login, password }))).token
      const { stops, name, id } = route
      const body = { id, kind: 'Transport', name, stops, place: '', contact: '', phone: '' }
      await ok(
        call('erp/services', admin, {
          ...body,
          capacity: 10,
          fee: 0,
          active: true,
          driver: login,
          version: route.version,
        }),
      )
      // The sister now waits at the same stop, as if the office had moved her yesterday.
      await owner(
        "UPDATE campus.service_members SET group_id=$1,stop='Kin gate' WHERE school_id=$2 AND student_id=$3 AND kind='Transport' AND ends IS NULL",
        [id, school, younger.id],
      )
      const trip = { id: randomUUID(), routeId: id, direction: 'Pickup' }
      await ok(call('driver/trips', driver, trip))
      const move = async (lat) => {
        await ok(call(`driver/trips/${trip.id}/position`, driver, { lat, lng: 78.4 }))
        return deliver()
      }
      assert.deepEqual(await move(17.36), [])
      assert.deepEqual(await move(17.385), [[school, 'The bus is about 7 minutes away']])
      const [near] = sent
      assert.deepEqual([near.channel, near.urgent, near.tag], ['bus', true, trip.id])
      assert.ok([older.id, younger.id].includes(near.data.studentId))
      assert.doesNotMatch(JSON.stringify(near), /Kin|Zoya|Adil/)
      for (const lat of [17.39, 17.4, 17.42]) assert.deepEqual(await move(lat), [])
      const gate = 17.46
      assert.deepEqual(await move(gate), [[school, 'The bus reached school']])
      assert.equal(sent[0].tag, trip.id)
      assert.deepEqual(await move(gate), [])
      await ok(call(`driver/trips/${trip.id}/end`, driver, undefined, 'POST'))
      // The list in the app stays free of buses unless the school wants them there.
      const { notifications } = await ok(call('portal/notifications', parent))
      assert.ok(!notifications.some((x) => x.event.startsWith('Bus')))
      // Only the driver of a trip can say where its bus is.
      const raise = sql`SELECT campus.raise_bus_alert(${trip.id},'Kin lane',3)`
      await scoped(db, { school, user: 'kinparent' }, (tx) => tx.execute(raise))
      assert.deepEqual(await deliver(), [])
    }
  })

  await t.test('An alert is tried again, and a phone without the app is forgotten', async () => {
    const ages = (time) =>
      owner(`UPDATE campus.notifications SET updated=updated-interval '${time}'
        WHERE channel='Phone' AND status IN ('Queued','Sending')`)
    const phones = async () =>
      (await owner('SELECT school_id FROM campus.phones ORDER BY 1')).rows.map((x) => x.school_id)
    assert.deepEqual(await phones(), ['cedar', 'maple'])
    answer = 'Again'
    await ok(call('erp/notices', maple.admin, notice('Slow notice')))
    assert.equal((await deliver()).length, 1)
    assert.equal((await alerts(maple))[0].status, 'Queued')
    assert.equal((await deliver()).length, 0)
    await ages('1 minute')
    answer = 'Sent'
    assert.deepEqual(await deliver(), [['maple', 'Slow notice']])
    assert.equal((await alerts(maple))[0].status, 'Sent')

    answer = { refused: 'Not today' }
    await ok(call('erp/notices', maple.admin, notice('Refused notice')))
    await deliver()
    const [refused] = await alerts(maple)
    assert.deepEqual([refused.status, refused.detail], ['Skipped', 'Not today.'])

    answer = 'Gone'
    await ok(call('erp/notices', maple.admin, notice('Lost notice')))
    await deliver()
    assert.equal((await alerts(maple))[0].status, 'Failed')
    assert.deepEqual(await phones(), ['cedar'])

    // Signing out ends alerts on that phone, also for news that already waits.
    answer = 'Again'
    await ok(call('erp/notices', cedar.admin, notice('Last notice')))
    await deliver()
    await ok(call('auth/logout', cedar.parent, {}))
    assert.deepEqual(await phones(), [])
    await ages('1 minute')
    answer = 'Sent'
    assert.deepEqual(await deliver(), [])
    assert.equal((await alerts(cedar))[0].status, 'Blocked')
    const code = (wanted) => (e) => (e.cause ?? e).code === wanted
    for (const user of ['kinparent', 'staff-maple'])
      await assert.rejects(
        scoped(db, { school: 'maple', user }, (tx) => tx.execute(sql`SELECT 1 FROM campus.phones`)),
        code('42501'),
      )
  })
}
