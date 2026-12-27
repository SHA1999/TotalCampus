import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

// What families ask the school office, its deadline, and the home page that counts it.
// Runs after the notification checks, which leave a parent and a child in each school.
export async function supportTests({ t, call, families, worker, processEvents }) {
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
  // The owner of the database moves the clock. The API has no way to do this.
  const read = (name) => readFileSync(join(process.env.TC_HOME, name), 'utf8').trim()
  const owner = new pg.Client({
    host: '127.0.0.1',
    port: Number(read('port')),
    user: 'tc_owner',
    password: read('owner.key'),
    database: JSON.parse(read('api.json')).database,
  })
  await owner.connect()
  const row = async (text, values) => (await owner.query(text, values)).rows[0]
  const member = async (s, login, role, extra = {}) => {
    const password = randomUUID()
    await ok(
      call('crm', s.token, {
        action: 'staff',
        login,
        name: login + ' name',
        role,
        additional: [],
        active: true,
        password,
        ...extra,
      }),
    )
    return (await ok(call('login', null, { school: s.school, login, password }))).token
  }
  const ask = async (s, subject, body = 'Please look at this.') => {
    const id = randomUUID()
    const messageId = randomUUID()
    await ok(
      call('messages', s.parent, {
        id,
        studentId: s.child.studentId,
        staff: null,
        subject,
        messageId,
        body,
      }),
    )
    return id
  }
  const write = (id, token, body) => ok(call('messages/' + id, token, { id: randomUUID(), body }))
  const open = async (id, token) => (await ok(call('messages/' + id, token))).request
  const act = (id, token, body) => call(`messages/${id}/request`, token, body)
  const list = (token, query = '') => ok(call('crm/support?scope=all' + query, token))
  const round = async () => {
    await owner.query('SELECT 1')
    for (const s of families)
      await worker.$client.query('SELECT campus.chase_requests($1)', [s.school])
    await processEvents(worker)
  }
  const alerts = async (token) =>
    (await ok(call('workspace', token))).crm.alerts.filter((x) => x.kind === 'Support')
  const [maple, cedar] = families
  const staff = {
    manager: await member(maple, 'supportmanager', 'CRM Manager'),
    agent: await member(maple, 'supportagent', 'CRM User'),
    counsellor: await member(maple, 'supportcounsellor', 'Counsellor'),
    viewer: await member(maple, 'supportviewer', 'Viewer'),
    teacher: await member(maple, 'supportteacher', 'Education User'),
    office: await member(maple, 'supportoffice', 'ERP Admin'),
    contractor: await member(maple, 'supporttemp', 'CRM Contractor'),
  }

  try {
    await t.test('A request is due at the same time on the next school day', async () => {
      const due = async (start) =>
        (
          await row(
            `SELECT to_char(campus.request_due('maple',$1::timestamptz) AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD HH24:MI') AS at`,
            [start + '+05:30'],
          )
        ).at
      await owner.query('BEGIN')
      try {
        await owner.query(`DELETE FROM campus.crm_settings WHERE school_id='maple'`)
        await owner.query(
          `INSERT INTO campus.school_weeks(school_id,days) VALUES('maple','{1,2,3,4,5,6}')
           ON CONFLICT(school_id) DO UPDATE SET days=excluded.days`,
        )
        await owner.query(`DELETE FROM campus.holidays WHERE school_id='maple'`)
        // 5 January 2027 is a Tuesday.
        assert.equal(await due('2027-01-05 11:00'), '2027-01-06 11:00')
        assert.equal(await due('2027-01-05 23:59'), '2027-01-06 23:59')
        assert.equal(await due('2027-01-06 00:01'), '2027-01-07 00:01')
        assert.equal(await due('2027-01-09 15:30'), '2027-01-11 15:30')
        // On a day off it counts from the opening of the next school day.
        assert.equal(await due('2027-01-10 20:00'), '2027-01-12 09:00')
        await owner.query(
          `INSERT INTO campus.holidays(school_id,day,name) VALUES('maple','2027-01-06','Festival')`,
        )
        assert.equal(await due('2027-01-05 11:00'), '2027-01-07 11:00')
        assert.equal(await due('2027-01-06 11:00'), '2027-01-08 09:00')
        await owner.query(
          `INSERT INTO campus.crm_settings(school_id,support_days) VALUES('maple',2)`,
        )
        assert.equal(await due('2027-01-07 11:00'), '2027-01-09 11:00')
      } finally {
        await owner.query('ROLLBACK')
      }
    })

    await t.test('A question to the office becomes a request in both schools', async () => {
      for (const s of families) {
        const id = await ask(s, 'Fee question ' + s.school)
        const { items, counts } = await list(s.token)
        const item = items.find((x) => x.id === id)
        assert.deepEqual([item.status, item.owner, item.unread], ['Open', null, true])
        assert.ok(Date.parse(item.due) > Date.now())
        assert.ok(counts.open >= 1)
        s.request = id
      }
      assert.ok(!(await list(cedar.token)).items.some((x) => x.id === maple.request))
      await fails(404, call('messages/' + maple.request, cedar.token))
      await fails(404, act(maple.request, cedar.token, { action: 'resolve', version: 1 }))
      // The family sees how it is going, and nothing that is for staff.
      const own = (await ok(call('messages', maple.parent))).threads.find(
        (x) => x.id === maple.request,
      )
      assert.deepEqual([own.status, own.answered, own.due], ['Open', false, null])
      assert.equal((await ok(call('messages/' + maple.request, maple.parent))).request, undefined)
      await fails(404, act(maple.request, maple.parent, { action: 'resolve', version: 2 }))
      await fails(403, call('crm/support', maple.parent))
      await fails(403, call('crm/today', maple.parent))
      assert.ok((await alerts(staff.manager)).some((x) => x.thread === maple.request && x.office))
      assert.deepEqual(await alerts(staff.agent), [])
    })

    await t.test('Each role sees the requests it works on', async () => {
      const id = maple.request
      for (const who of ['agent', 'counsellor']) {
        assert.deepEqual((await list(staff[who])).items, [])
        await fails(404, call('messages/' + id, staff[who]))
      }
      for (const who of ['viewer', 'teacher', 'contractor']) {
        await fails(403, call('crm/support', staff[who]))
        await fails(404, call('messages/' + id, staff[who]))
        await fails(404, act(id, staff[who], { action: 'resolve', version: 2 }))
      }
      assert.ok((await ok(call('messages', staff.office))).threads.some((x) => x.id === id))
      const request = await open(id, staff.manager)
      assert.equal(request.manager, true)
      const names = request.owners.map((x) => x.login)
      assert.ok(names.includes('supportagent') && names.includes('supportmanager'))
      assert.ok(!names.includes('supportviewer') && !names.includes('supportteacher'))
      const hand = { action: 'assign', version: request.version, owner: 'supportviewer' }
      await fails(400, act(id, staff.manager, hand), /cannot handle/)
      await ok(act(id, staff.manager, { ...hand, owner: 'supportagent' }))
      // A repeat after a lost answer changes nothing.
      await ok(act(id, staff.manager, { ...hand, owner: 'supportagent' }))
      await fails(409, act(id, staff.manager, { ...hand, owner: 'supportmanager' }))
      assert.deepEqual(
        (await list(staff.agent)).items.map((x) => x.id),
        [id],
      )
      assert.ok((await alerts(staff.agent)).some((x) => x.thread === id))
      const mine = await open(id, staff.agent)
      assert.equal(mine.manager, false)
      assert.ok((await alerts(staff.agent)).every((x) => x.thread !== id || x.read))
      await fails(
        400,
        act(id, staff.agent, { action: 'assign', version: mine.version, owner: null }),
      )
    })

    await t.test('A reply does not stop the clock, resolving does', async () => {
      const id = maple.request
      const before = await open(id, staff.agent)
      await write(id, staff.agent, 'We are checking.')
      const after = await open(id, staff.agent)
      assert.deepEqual([after.status, after.due], ['Open', before.due])
      const family = async () =>
        (await ok(call('messages', maple.parent))).threads.find((x) => x.id === id)
      assert.equal((await family()).answered, true)

      const note = { action: 'note', id: randomUUID(), body: 'Ask accounts for the receipt.' }
      await ok(act(id, staff.agent, note))
      await ok(act(id, staff.agent, note))
      await fails(409, act(id, staff.agent, { ...note, body: 'Changed' }))
      const noted = await ok(call('messages/' + id, staff.manager))
      assert.equal(noted.request.notes.filter((x) => x.kind === 'Note').length, 1)
      assert.ok(!JSON.stringify(await ok(call('messages/' + id, maple.parent))).includes('receipt'))

      // Nobody closes a request over a message they have not read.
      await write(id, maple.parent, 'Here is more detail.')
      const resolve = { action: 'resolve', version: after.version }
      await fails(409, act(id, staff.agent, resolve), /Read the latest/)
      const now = await open(id, staff.agent)
      assert.equal(now.due, before.due)
      await ok(act(id, staff.agent, { ...resolve, version: now.version }))
      await ok(act(id, staff.agent, { ...resolve, version: now.version }))
      await fails(
        409,
        act(id, staff.manager, { action: 'wait', version: now.version }),
        /supportagent name already marked/,
      )
      const done = await family()
      assert.deepEqual([done.status, done.due], ['Resolved', null])
      await round()
      const { notifications } = await ok(call('portal/notifications', maple.parent))
      assert.equal(notifications.filter((x) => /is resolved/.test(x.body)).length, 1)
      assert.ok((await list(staff.agent, '&tab=Resolved')).items.some((x) => x.id === id))
    })

    await t.test('Waiting for the family stops the clock until they answer', async () => {
      const id = await ask(maple, 'Transfer certificate')
      const { version } = await open(id, staff.manager)
      const message = { id: randomUUID(), body: 'Which date do you need it for?' }
      await ok(act(id, staff.manager, { action: 'wait', version, message }))
      await ok(act(id, staff.manager, { action: 'wait', version, message }))
      const { messages, request } = await ok(call('messages/' + id, staff.manager))
      assert.deepEqual([messages.length, request.status, request.due], [2, 'Waiting', null])
      assert.ok(
        (await list(maple.token, '&tab=Waiting%20for%20family')).items.some((x) => x.id === id),
      )
      await write(id, maple.parent, 'The 14th.')
      const back = await open(id, staff.manager)
      assert.equal(back.status, 'Open')
      assert.ok(Date.parse(back.due) > Date.now())
      // The school has already written, so the family does not go back to Received.
      const { threads } = await ok(call('messages', maple.parent))
      assert.equal(threads.find((x) => x.id === id).answered, true)
      // A message that cannot be sent leaves the request as it was.
      await fails(
        409,
        act(id, staff.manager, {
          action: 'wait',
          version,
          message: { id: randomUUID(), body: 'x' },
        }),
      )
      assert.equal((await ok(call('messages/' + id, staff.manager))).messages.length, 3)
    })

    await t.test('A family that writes again within a week gets the same person', async () => {
      const id = maple.request
      await write(id, maple.parent, 'It happened again.')
      const again = await open(id, staff.agent)
      assert.deepEqual([again.status, again.owner], ['Open', 'supportagent'])
      await ok(act(id, staff.agent, { action: 'resolve', version: again.version }))
      await owner.query(
        `UPDATE campus.family_threads SET resolved=now()-interval '8 days' WHERE id=$1`,
        [id],
      )
      await write(id, maple.parent, 'A month later.')
      assert.equal((await open(id, staff.manager)).owner, null)
      await fails(404, call('messages/' + id, staff.agent))
    })

    await t.test(
      'Staff hear once that a request is nearly due, and once that it is late',
      async () => {
        const id = await ask(maple, 'Bus pass')
        const { version } = await open(id, staff.manager)
        await ok(act(id, staff.manager, { action: 'assign', version, owner: 'supportagent' }))
        const move = (when) =>
          owner.query(`UPDATE campus.family_threads SET due=now()+$2::interval WHERE id=$1`, [
            id,
            when,
          ])
        const about = async (token) =>
          (await alerts(token)).filter((x) => x.thread === id).map((x) => x.body.split(':')[0])
        await move('1 hour')
        await round()
        await round()
        const soon = 'Parent request due within 2 hours'
        assert.equal((await about(staff.agent)).filter((x) => x === soon).length, 1)
        assert.ok(!(await about(staff.manager)).includes(soon))
        await move('-1 hour')
        await round()
        await round()
        for (const token of [staff.agent, staff.manager])
          assert.equal((await about(token)).filter((x) => x === 'Parent request overdue').length, 1)
        const { items, counts } = await list(staff.agent, '&tab=Overdue')
        assert.deepEqual([items.map((x) => x.id), counts.overdue], [[id], 1])
        const { waiting } = await ok(call('workspace', staff.agent))
        assert.deepEqual([waiting.support, waiting.supportLate], [1, 1])
        const unread = await ok(call('crm/unread', staff.agent))
        assert.deepEqual([unread.support, unread.supportLate], [1, 1])
        assert.deepEqual(
          await alerts(cedar.token).then((x) => x.filter((y) => y.thread === id)),
          [],
        )
        maple.late = id
      },
    )

    await t.test('The home page counts what this person has to do', async () => {
      const mine = await ok(call('crm/today', staff.agent))
      assert.deepEqual([mine.scope, mine.everyone], ['mine', false])
      assert.equal(mine.late.Request, 1)
      assert.equal(mine.first[0].id, maple.late)
      assert.equal(mine.first[0].late, true)
      // Asking for everyone does not widen what a counsellor gets.
      const wider = await ok(call('crm/today?scope=all', staff.counsellor))
      assert.deepEqual([wider.scope, wider.support.open, wider.first.length], ['mine', 0, 0])
      const all = await ok(call('crm/today?scope=all', staff.manager))
      assert.deepEqual([all.scope, all.everyone], ['all', true])
      const { waiting } = await ok(call('workspace', staff.manager))
      const kinds = (x) => x.late['Follow-up'] + x.due['Follow-up']
      assert.equal(kinds(all), waiting.followUps)
      assert.equal(all.late.Task + all.due.Task, waiting.tasks)
      assert.equal(all.inbox.leads + all.inbox.senders, waiting.emails)
      const times = all.first.map((x) => Date.parse(x.at))
      assert.deepEqual(
        times,
        times.toSorted((x, y) => x - y),
      )
      // Someone who only reads sees the school's day, without what families wrote.
      const viewer = await ok(call('crm/today', staff.viewer))
      assert.deepEqual([viewer.scope, viewer.support, viewer.late.Request], ['all', undefined, 0])
      await fails(403, call('crm/today', staff.contractor))
      await fails(400, call('crm/today?scope=school', staff.manager))
      const other = await ok(call('crm/today?scope=all', cedar.token))
      assert.ok(!other.first.some((x) => x.id === maple.late))
    })

    await t.test('A school chooses who handles new requests and how long it takes', async () => {
      const settings = async () => (await ok(call('workspace', maple.token))).crm.support
      const { version } = await settings()
      const save = { action: 'support', version, owner: 'supportcounsellor', days: 2 }
      await fails(403, call('crm', staff.manager, save))
      await fails(400, call('crm', maple.token, { ...save, owner: 'supportviewer' }))
      await fails(400, call('crm', maple.token, { ...save, days: 9 }))
      await ok(call('crm', maple.token, save))
      await fails(409, call('crm', maple.token, save))
      const id = await ask(maple, 'Sports day')
      assert.equal((await open(id, staff.counsellor)).owner, 'supportcounsellor')
      await fails(404, call('messages/' + id, staff.agent))
      const saved = await settings()
      assert.deepEqual([saved.owner, saved.days], ['supportcounsellor', 2])
      await ok(call('crm', maple.token, { ...save, version: saved.version, owner: null, days: 1 }))
      assert.equal((await ok(call('workspace', cedar.token))).crm.support.owner, null)
      // Later checks start from a school that has not saved any settings.
      if (!version) await owner.query(`DELETE FROM campus.crm_settings WHERE school_id='maple'`)
    })

    await t.test('Somebody limited to one branch gets only its requests', async () => {
      const id = await ask(maple, 'Branch question')
      const [{ id: elsewhere }] = [
        await row(
          `INSERT INTO campus.branches(school_id,id,name) VALUES('maple',gen_random_uuid(),'Support branch') RETURNING id`,
        ),
      ]
      await owner.query(
        `INSERT INTO campus.staff_branches(school_id,login,branch_id) VALUES('maple','supportmanager',$1)`,
        [elsewhere],
      )
      assert.ok(!(await list(staff.manager)).items.some((x) => x.id === id))
      await fails(404, call('messages/' + id, staff.manager))
      const { owners } = await open(id, maple.token)
      assert.ok(!owners.some((x) => x.login === 'supportmanager'))
      await owner.query(`DELETE FROM campus.staff_branches WHERE login='supportmanager'`)
      await owner.query(`DELETE FROM campus.branches WHERE id=$1`, [elsewhere])
      assert.ok((await list(staff.manager)).items.some((x) => x.id === id))
    })

    await t.test('New messages stay new for a colleague who has not read them', async () => {
      const id = await ask(maple, 'Two readers')
      await open(id, maple.token)
      const fresh = async (token) => (await list(token)).items.find((x) => x.id === id).unread
      assert.deepEqual([await fresh(maple.token), await fresh(staff.manager)], [false, true])
      await write(id, maple.token, 'Answered.')
      assert.equal(await fresh(staff.manager), false)
      const found = await list(maple.token, '&q=two%20READERS')
      assert.deepEqual(
        found.items.map((x) => x.id),
        [id],
      )
    })
  } finally {
    await owner.end()
  }
}
