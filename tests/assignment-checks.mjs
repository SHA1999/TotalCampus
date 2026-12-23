import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

// Assignment rules, availability, family matching, reassignment, lost leads and applications as leads.
export async function assignmentTests({ t, call, read, a, b, db, scoped, sql, worker }) {
  const { escalateOverdue } = await import('../packages/domain/dist/index.js')
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    return result.data
  }
  const crm = (token, cmd) => call('crm', token, cmd)
  const member = async (login, role) => {
    const password = randomUUID()
    await ok(
      crm(a, { action: 'staff', login, name: login + ' name', active: true, password, role }),
    )
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const rule = (fields) => ({
    action: 'rule',
    id: randomUUID(),
    version: 0,
    name: 'Rule',
    priority: 1,
    active: true,
    sources: [],
    gradeFrom: -4,
    gradeTo: 12,
    campaign: '',
    days: [],
    hourFrom: 0,
    hourTo: 24,
    method: 'Round robin',
    pool: [],
    cap: null,
    hours: 24,
    fallback: null,
    escalation: 'None',
    ...fields,
  })
  let phone = 9100000000
  const lead = async (source, fields = {}) => {
    const id = randomUUID()
    await ok(
      call('enquiries', a, {
        id,
        student: 'Rota Student',
        guardian: 'Rota Parent',
        phone: String(++phone),
        grade: 4,
        source,
        followUp: null,
        note: '',
        ...fields,
      }),
    )
    const data = await read(a)
    return {
      id,
      owner: data.crm.contacts.find((c) => c.lead === id).owner,
      log: data.crm.assignments.find((x) => x.lead === id),
      entry: data.enquiries.find((e) => e.id === id),
    }
  }
  const tokens = {}
  for (const login of ['rota1', 'rota2', 'rota3', 'load1', 'load2'])
    tokens[login] = await member(login, 'CRM Manager')
  const user = await member('rotauser', 'CRM User')
  const rota = rule({
    name: 'Walk-in rota',
    sources: ['Walk-in'],
    pool: ['rota1', 'rota2', 'rota3'],
  })
  const balance = rule({
    name: 'Phone balance',
    priority: 2,
    sources: ['Phone'],
    method: 'Load balanced',
    pool: ['load1', 'load2'],
    cap: 1,
    fallback: 'rota3',
    hours: 2,
  })

  await t.test('Round robin rotates through the pool and skips people who are away', async () => {
    await ok(crm(a, rota))
    await ok(crm(a, balance))
    const owners = []
    for (let i = 0; i < 4; i++) owners.push((await lead('Walk-in')).owner)
    assert.deepEqual(owners, ['rota1', 'rota2', 'rota3', 'rota1'])
    await fails(403, crm(user, { action: 'away', login: 'rota2', until: today }))
    await ok(crm(user, { action: 'away', login: 'rotauser', until: today }))
    await ok(crm(a, { action: 'away', login: 'rota2', until: today }))
    assert.equal((await lead('Walk-in')).owner, 'rota3')
    const team = (await read(a)).crm.availability
    assert.equal(team.find((m) => m.login === 'rota2').awayUntil, today)
    await ok(crm(a, { action: 'away', login: 'rota2', until: null }))
    assert.equal((await lead('Walk-in')).owner, 'rota1')
    assert.equal((await lead('Walk-in')).owner, 'rota2')
  })

  await t.test('Staff on approved leave today get no new leads', async () => {
    // HR approves leave through its own screens. Here the owner account writes the record directly.
    const home = process.env.TC_HOME
    const owner = new pg.Client({
      ...JSON.parse(readFileSync(join(home, 'api.json'), 'utf8')),
      user: 'tc_owner',
      password: readFileSync(join(home, 'owner.key'), 'utf8').trim(),
    })
    await owner.connect()
    try {
      const employee = randomUUID(),
        type = randomUUID()
      await owner.query(
        `INSERT INTO campus.employees(school_id,id,code,name,designation,department,joined,login)
         VALUES('maple',$1,'ROTA3','Rota Three','Counsellor','Admissions','2020-01-01','rota3')`,
        [employee],
      )
      await owner.query(
        `INSERT INTO campus.leave_types(school_id,id,name,paid) VALUES('maple',$1,'Rota leave',true)`,
        [type],
      )
      await owner.query(
        `INSERT INTO campus.staff_leave(school_id,id,employee_id,type_id,from_day,to_day,reason,status,requested_by,decided_by)
         VALUES('maple',$1,$2,$3,$4,$4,'Family event','Approved','staff-maple','staff-maple')`,
        [randomUUID(), employee, type, today],
      )
    } finally {
      await owner.end()
    }
    assert.equal((await lead('Walk-in')).owner, 'rota1')
    assert.ok((await read(a)).crm.availability.find((m) => m.login === 'rota3').onLeave)
  })

  await t.test('Load balancing respects the open-lead limit, then the backup owner', async () => {
    const first = await lead('Phone')
    assert.equal(first.owner, 'load1')
    assert.equal(
      Date.parse((await read(a)).crm.contacts.find((c) => c.lead === first.id).deadline) -
        Date.parse(first.entry.created),
      7_200_000,
    )
    assert.equal((await lead('Phone')).owner, 'load2')
    // Both are at their limit and the backup is on leave, so the administrator gets it.
    const third = await lead('Phone')
    assert.equal(third.owner, 'staff-maple')
    assert.equal(third.log.reason, 'Default')
    await ok(crm(a, { ...balance, version: 1, fallback: 'rota1' }))
    balance.version = 2
    const fourth = await lead('Phone')
    assert.equal(fourth.owner, 'rota1')
    assert.equal(fourth.log.reason, 'Fallback')
  })

  await t.test('A sibling enquiry goes to the counsellor the family already has', async () => {
    const first = await lead('Walk-in', { student: 'Older Sibling' })
    const sibling = await lead('Referral', { student: 'Younger Sibling', phone: first.entry.phone })
    assert.equal(sibling.owner, first.owner)
    assert.equal(sibling.log.reason, 'Family')
  })

  await t.test(
    'Leads can be reassigned with their open tasks, and only within the school',
    async () => {
      const item = await lead('Walk-in')
      await ok(
        crm(a, {
          action: 'task',
          lead: item.id,
          owner: item.owner,
          title: 'Call back',
          priority: 'Normal',
          due: today,
        }),
      )
      await ok(crm(a, { action: 'reassign', leads: [item.id], owner: 'load2', note: 'Covering' }))
      const data = await read(a)
      assert.equal(data.crm.contacts.find((c) => c.lead === item.id).owner, 'load2')
      assert.equal(data.crm.tasks.find((x) => x.lead === item.id).owner, 'load2')
      const log = data.crm.assignments.find((x) => x.lead === item.id)
      assert.deepEqual([log.reason, log.previous, log.note], ['Manual', item.owner, 'Covering'])
      await fails(409, crm(a, { action: 'reassign', leads: [item.id], owner: 'load2', note: '' }))
      await fails(
        404,
        crm(b, { action: 'reassign', leads: [item.id], owner: 'staff-cedar', note: '' }),
      )
      await fails(
        400,
        crm(a, { action: 'reassign', leads: [item.id], owner: 'observer', note: '' }),
      )
    },
  )

  await t.test('Leads close as lost with a reason and reopen cleanly', async () => {
    const item = await lead('Website')
    const change = (stage, lostReason) =>
      call(
        'enquiries/' + item.id,
        a,
        {
          student: item.entry.student,
          guardian: item.entry.guardian,
          phone: item.entry.phone,
          grade: item.entry.grade,
          source: item.entry.source,
          followUp: null,
          note: '',
          stage,
          lostReason,
          version: item.entry.version,
        },
        'PATCH',
      )
    await fails(400, change('Lost', ''))
    await ok(change('Lost', 'Chose another school'))
    let entry = (await read(a)).enquiries.find((e) => e.id === item.id)
    assert.deepEqual([entry.stage, entry.lostReason], ['Lost', 'Chose another school'])
    item.entry.version = entry.version
    await ok(change('Contacted', 'ignored'))
    entry = (await read(a)).enquiries.find((e) => e.id === item.id)
    assert.deepEqual([entry.stage, entry.lostReason], ['Contacted', ''])
  })

  await t.test('Online applications become owned leads and close when rejected', async () => {
    const form = (await ok(call('public/admissions/maple'))).grades
    assert.ok(form.length, 'admissions should still be open from the admission tests')
    const id = randomUUID()
    await ok(
      call('public/admissions/maple', null, {
        id,
        student: 'Online Lead',
        birthDate: '2018-02-02',
        grade: form[0],
        guardian: 'Online Parent',
        relationship: 'Father',
        phone: '9822200002',
        email: 'online.parent@example.test',
        address: '',
        previousSchool: '',
        previousAdmission: '',
        documents: [],
        note: '',
      }),
    )
    const data = await read(a)
    const entry = data.enquiries.find((e) => e.id === id)
    assert.deepEqual(
      [entry.stage, entry.source, entry.email],
      ['Applied', 'Website', 'online.parent@example.test'],
    )
    assert.ok(data.crm.assignments.find((x) => x.lead === id))
    const { student, guardian, phone, grade, source, note, version, contactRevision } = entry
    const admit = { student, guardian, phone, grade, source, note, version, contactRevision }
    await fails(
      409,
      call('enquiries/' + id, a, { ...admit, followUp: null, stage: 'Admitted' }, 'PATCH'),
    )
    const app = await ok(call('applications/' + id, a))
    await ok(
      call('applications/' + id, a, {
        action: 'reject',
        version: app.version,
        reason: 'Class full',
      }),
    )
    const closed = (await read(a)).enquiries.find((e) => e.id === id)
    assert.deepEqual([closed.stage, closed.lostReason], ['Lost', 'Application rejected'])
  })

  await t.test('Duplicate leads are listed and merge into the lead to keep', async () => {
    const first = await lead('Walk-in', { student: 'Twin Check' })
    const second = await lead('Phone', { student: 'twin check', phone: first.entry.phone })
    let data = await read(a)
    assert.ok(
      data.crm.duplicates.some(
        (d) => [d.lead, d.match].sort().join() === [first.id, second.id].sort().join(),
      ),
    )
    await ok(
      crm(a, {
        action: 'interact',
        lead: second.id,
        id: randomUUID(),
        channel: 'Note',
        direction: 'Outbound',
        provider: 'Internal',
        subject: '',
        body: 'Asked about transport',
        record: false,
        live: false,
      }),
    )
    await fails(404, crm(b, { action: 'merge', keep: first.id, remove: second.id }))
    await ok(crm(a, { action: 'merge', keep: first.id, remove: second.id }))
    data = await read(a)
    assert.ok(data.crm.log.some((i) => i.lead === first.id && i.body === 'Asked about transport'))
    const closed = data.enquiries.find((e) => e.id === second.id)
    assert.deepEqual([closed.stage, closed.lostReason], ['Lost', 'Duplicate of Twin Check'])
    assert.ok(!data.crm.duplicates.some((d) => d.lead === second.id || d.match === second.id))
    await fails(409, crm(a, { action: 'merge', keep: first.id, remove: second.id }))
  })

  await t.test(
    'Staff get alerts for new leads and family replies, and can mark them read',
    async () => {
      const item = await lead('Walk-in')
      const mine = tokens[item.owner]
      assert.ok(mine, 'the rota rule should assign a rota member')
      let alerts = (await read(mine)).crm.alerts
      assert.ok(alerts.some((x) => x.lead === item.id && x.kind === 'Assigned' && !x.read))
      await ok(
        crm(a, {
          action: 'interact',
          lead: item.id,
          id: randomUUID(),
          channel: 'WhatsApp',
          direction: 'Inbound',
          provider: 'WhatsApp',
          subject: '',
          body: 'Is there a bus from Kothrud?',
          record: false,
          live: false,
        }),
      )
      alerts = (await read(mine)).crm.alerts
      assert.ok(alerts.some((x) => x.lead === item.id && x.kind === 'Reply'))
      assert.ok(
        !(await read(a)).crm.alerts.some((x) => x.lead === item.id && x.kind === 'Assigned'),
      )
      await ok(crm(mine, { action: 'readAlerts', ids: [] }))
      assert.ok((await read(mine)).crm.alerts.every((x) => x.read))
    },
  )

  await t.test('Office hours push first-response deadlines past nights and Sundays', async () => {
    await fails(
      403,
      crm(tokens.rota1, {
        action: 'hours',
        version: 0,
        businessHours: true,
        days: [1],
        opens: 9,
        closes: 17,
      }),
    )
    await fails(
      400,
      crm(a, { action: 'hours', version: 0, businessHours: true, days: [1], opens: 17, closes: 9 }),
    )
    await ok(
      crm(a, {
        action: 'hours',
        version: 0,
        businessHours: true,
        days: [1, 2, 3, 4, 5, 6],
        opens: 9,
        closes: 17,
      }),
    )
    await fails(
      409,
      crm(a, { action: 'hours', version: 0, businessHours: true, days: [1], opens: 9, closes: 17 }),
    )
    const due = await scoped(
      db,
      { school: 'maple', user: 'staff-maple' },
      async (tx) =>
        (
          await tx.execute(
            sql`SELECT extract(epoch FROM campus.response_due('maple','2026-12-19 15:00+05:30',4))::float8 AS d`,
          )
        ).rows[0].d,
    )
    // Saturday 3 pm plus 4 office hours: 2 hours on Saturday, then 2 on Monday from 9 am.
    assert.equal(due * 1000, Date.parse('2026-12-21T11:00:00+05:30'))
    await ok(
      crm(a, {
        action: 'hours',
        version: 1,
        businessHours: false,
        days: [1, 2, 3, 4, 5, 6],
        opens: 9,
        closes: 17,
      }),
    )
  })

  await t.test('A missed first response moves the lead on once when the rule says so', async () => {
    await ok(crm(a, { ...rota, version: 1, escalation: 'Reassign' }))
    const item = await lead('Walk-in')
    await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
      tx.execute(
        sql`UPDATE campus.contacts SET deadline=now()-interval '1 minute' WHERE lead=${item.id}`,
      ),
    )
    assert.ok((await escalateOverdue(worker, 'maple')) >= 1)
    const data = await read(a)
    const moved = data.crm.contacts.find((c) => c.lead === item.id)
    assert.notEqual(moved.owner, item.owner)
    assert.ok(Date.parse(moved.deadline) > Date.now())
    const log = data.crm.assignments.find((x) => x.lead === item.id)
    assert.deepEqual([log.reason, log.previous], ['Escalation', item.owner])
    assert.ok(
      (await read(tokens[item.owner])).crm.alerts.some(
        (x) => x.lead === item.id && x.kind === 'Overdue',
      ),
    )
    await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
      tx.execute(
        sql`UPDATE campus.contacts SET deadline=now()-interval '1 minute' WHERE lead=${item.id}`,
      ),
    )
    await escalateOverdue(worker, 'maple')
    assert.equal((await read(a)).crm.contacts.find((c) => c.lead === item.id).owner, moved.owner)
  })
}
