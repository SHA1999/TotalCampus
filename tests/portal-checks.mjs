import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)

// Runs after the other checks, which leave two students with marks in section DAY of each school.
export async function portalTests({ t, call, read, a, b, db, scoped, sql }) {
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
  const member = async (admin, school, login, role, additional = [], active = true) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login + ' name', active, password }
    await ok(call('crm', admin, { ...person, role, additional }))
    return active && (await ok(call('login', null, { school, login, password }))).token
  }
  const schools = []
  for (const [token, school] of [
    [a, 'maple'],
    [b, 'cedar'],
  ]) {
    const { sections, students } = await read(token)
    const section = sections.find((s) => s.name === 'DAY' && s.year === year)
    const pupils = students
      .filter((s) => s.placement?.sectionId === section.id)
      .sort((x, y) => x.placement.roll - y.placement.roll)
    assert.equal(pupils.length, 2)
    schools.push({
      token,
      school,
      section,
      child: pupils[0],
      other: pupils[1],
      // The same usernames are used in both schools.
      parent: await member(token, school, 'familyparent', 'Parent'),
      pupil: await member(token, school, 'familystudent', 'Student'),
    })
  }
  const [maple, cedar] = schools
  const record = (s, pupil = s.child) => ok(call('erp/students/' + pupil.studentId, s.token))
  const change = (s, body, pupil = s.child, token = s.token) =>
    call('erp/students/' + pupil.studentId, token, { requestId: randomUUID(), ...body })
  const link = (guardianId, login, current = null) => ({
    action: 'portal',
    guardianId,
    login,
    current,
  })
  const setStatus = async (s, guardian, status) => {
    const { guardians } = await record(s)
    const { relationship, linkVersion } = guardians.find((g) => g.id === guardian.id)
    const body = { action: 'relationship', guardianId: guardian.id, relationship, linkVersion }
    return ok(change(s, { ...body, status }))
  }
  const mine = async (token) => (await ok(call('portal', token))).children
  const open = (token, pupil) => call('portal/students/' + pupil.studentId, token)

  await t.test('A sign-in sees a student only through a verified guardian', async () => {
    for (const s of schools) {
      assert.deepEqual(await mine(s.parent), [])
      await fails(404, open(s.parent, s.child))
      const created = await ok(
        change(s, {
          action: 'create',
          name: 'Portal Guardian',
          phone: '',
          email: '',
          relationship: 'Aunt',
        }),
      )
      s.guardian = created.guardians.find((g) => g.name === 'Portal Guardian')
      const body = link(s.guardian.id, 'familyparent')
      await fails(409, change(s, body), /Verify this guardian/)
      await setStatus(s, s.guardian, 'Verified')
      await fails(400, change(s, link(s.guardian.id, 'familystudent')), /Parent role/)
      await fails(400, change(s, link(s.guardian.id, 'nobody')), /Parent role/)
      await fails(400, change(s, link(null, 'familyparent')), /Student role/)
      const request = { requestId: randomUUID(), ...body }
      const path = 'erp/students/' + s.child.studentId
      for (let i = 0; i < 2; i++) {
        const { guardians } = await ok(call(path, s.token, request))
        assert.equal(guardians.find((g) => g.id === s.guardian.id).login, 'familyparent')
      }
      await fails(409, change(s, body), /changed/)
      await fails(409, change(s, link(null, 'familystudent', 'familyparent')), /changed/)
      assert.equal((await ok(change(s, link(null, 'familystudent')))).login, 'familystudent')
      await fails(409, change(s, link(null, 'familystudent'), s.other), /someone else/)
      await fails(404, change(s, link(s.guardian.id, null), s.other))

      const [child, ...rest] = await mine(s.parent)
      assert.equal(rest.length, 0)
      assert.equal(child.id, s.child.studentId)
      assert.equal(child.relationship, 'Aunt')
      assert.equal(child.section, 'DAY')
      assert.deepEqual(
        (await mine(s.pupil)).map((x) => [x.id, x.relationship]),
        [[s.child.studentId, null]],
      )
      await ok(open(s.parent, s.child))
      await fails(404, open(s.parent, s.other))
      await fails(404, open(s.pupil, s.other))
      // Both sign-ins are linked, so neither is offered again.
      for (const role of ['Parent', 'Student'])
        assert.deepEqual(await ok(call('erp/portal-logins?role=' + role, s.token)), [])
    }
    await fails(404, open(maple.parent, cedar.child))
    await fails(403, call('portal', a))
    await fails(403, call('erp/portal-logins?role=Parent', maple.parent))
    await fails(403, change(maple, link(null, null, 'familystudent'), maple.child, maple.parent))
  })

  await t.test('The portal shows the same record as the school', async () => {
    for (const s of schools) {
      const seen = await ok(open(s.parent, s.child))
      assert.deepEqual(await ok(open(s.pupil, s.child)).then((x) => x.bills), seen.bills)
      const range = `from=${year}-04-01&to=${year + 1}-03-31`
      const summary = await ok(call(`erp/attendance/${s.section.id}/summary?${range}`, s.token))
      const row = summary.students.find((x) => x.enrolmentId === s.child.id)
      assert.ok(row.days)
      assert.equal(seen.attendance.length, row.days)
      assert.equal(seen.percent, row.percent)

      const { exams } = await ok(call('erp/exams', s.token))
      const cards = []
      for (const exam of exams.filter((x) => x.published)) {
        const { cards: all } = await ok(call(`erp/exams/${exam.id}/results`, s.token))
        cards.push(...all.filter((x) => x.enrolmentId === s.child.id))
      }
      assert.deepEqual(
        seen.reports.map((x) => x.card),
        cards,
      )
      s.cards = cards.length

      assert.ok(seen.bills.length)
      for (const bill of seen.bills) {
        const real = await ok(call('erp/bills/' + bill.id, s.token))
        assert.equal(bill.outstanding, real.outstanding)
        assert.deepEqual(
          bill.items,
          real.items.map(({ name, amount }) => ({ name, amount })),
        )
        assert.equal(bill.outstanding, bill.amount - bill.paid - bill.conceded)
        assert.ok(!('entryId' in bill))
      }
    }
    assert.ok(maple.cards + cedar.cards > 0)
  })

  await t.test('A parent requests leave and the school decides', async () => {
    const day = `${year + 1}-03-20`
    const leave = { id: randomUUID(), from: day, to: day, reason: 'Family wedding' }
    for (const s of schools) {
      const path = `portal/students/${s.child.studentId}/leave`
      await fails(403, call(path, s.pupil, leave))
      await fails(404, call(`portal/students/${s.other.studentId}/leave`, s.parent, leave))
      await fails(400, call(path, s.parent, { ...leave, to: `${year + 1}-03-19` }), /last day/)
      await fails(400, call(path, s.parent, { ...leave, to: `${year + 1}-04-02` }), /academic year/)
      await fails(400, call(path, s.parent, { ...leave, school: 'cedar' }))
      await ok(call(path, s.parent, leave))
      await ok(call(path, s.parent, leave))
      await fails(409, call(path, s.parent, { ...leave, reason: 'Another reason' }), /in use/)
      await fails(409, call(path, s.parent, { ...leave, id: randomUUID() }), /already has leave/)
      const cancel = `${path}/${leave.id}/cancel`
      await fails(404, call(cancel, s.pupil, { version: 1 }))
      await fails(409, call(cancel, s.parent, { version: 4 }), /changed/)
      await ok(call(cancel, s.parent, { version: 1 }))
      await ok(call(cancel, s.parent, { version: 1 }))
      const second = { ...leave, id: randomUUID() }
      await ok(call(path, s.parent, second))
      const { leave: queue } = await ok(call('erp/leave', s.token)).then((x) =>
        x.leave ? x : { leave: x.requests },
      )
      assert.equal(queue.find((x) => x.id === second.id).status, 'Pending')
      await ok(call('erp/leave/' + second.id, s.token, { status: 'Approved', version: 1 }))
      const { leave: seen } = await ok(open(s.parent, s.child))
      assert.equal(seen.find((x) => x.id === second.id).status, 'Approved')
      const late = call(`${path}/${second.id}/cancel`, s.parent, { version: 2 })
      await fails(409, late, /Contact the school/)
    }
  })

  await t.test('Families see their own notices', async () => {
    const notice = {
      body: 'Read this notice.',
      audience: 'Families',
      starts: today,
      ends: null,
      active: true,
      version: 0,
    }
    const { grade } = maple.child
    for (const [title, fields] of [
      ['For our class', { grade }],
      ['For another class', { grade: grade === 1 ? 2 : 1 }],
      ['For staff', { grade: null, audience: 'Staff' }],
      ['For all families', { grade: null }],
    ])
      await ok(call('erp/notices', a, { ...notice, ...fields, id: randomUUID(), title }))
    const { notices } = await ok(call('portal', maple.parent))
    const titles = notices.map((x) => x.title).filter((x) => x.startsWith('For '))
    assert.deepEqual(titles.sort(), ['For all families', 'For our class'])
    assert.deepEqual((await ok(call('notices', maple.parent))).notices, [])
  })

  await t.test('A family sign-in cannot read school records', async () => {
    const { permissions, students, enquiries, sections, crm } = await read(maple.parent)
    assert.deepEqual(permissions.apps, ['LMS', 'Portal'])
    assert.deepEqual([students, enquiries, sections, crm.team, crm.contacts], [[], [], [], [], []])
    for (const path of ['erp/billing', 'erp/exams', 'erp/leave', 'erp/accounts', 'hrms/staff'])
      assert.notEqual((await call(path, maple.parent)).status, 200, path)
    const as = (user, statement, school = 'maple') =>
      scoped(db, { school, user }, (tx) => tx.execute(sql.raw(statement)))
    const { rows: tables } = await as(
      'staff-maple',
      `SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
       WHERE n.nspname='campus' AND c.relkind IN ('r','v')`,
    )
    // Reference rows with no personal data that every member may read.
    const open = ['branches', 'memberships', 'schools']
    // Every sign-in sees its own sessions and codes, and nobody else's.
    const own = (name) =>
      ['sessions', 'sign_in_codes'].includes(name) ? " WHERE login<>'familyparent'" : ''
    for (const { name } of tables) {
      if (open.includes(name)) continue
      const found = await as(
        'familyparent',
        `SELECT count(*)::int AS n FROM campus.${name}${own(name)}`,
      ).catch((e) => {
        assert.equal((e.cause ?? e).code, '42501', name)
        return { rows: [{ n: 0 }] }
      })
      assert.equal(found.rows[0].n, 0, name + ' is readable')
    }
    const self = await as('familyparent', 'SELECT user_id FROM campus.memberships')
    assert.deepEqual(self.rows, [{ user_id: 'familyparent' }])
    for (const name of [
      'directory',
      'app_directory',
      'portal_candidates',
      'teachers',
      'staff_logins',
    ])
      assert.equal(
        (await as('familyparent', `SELECT * FROM campus.${name}()`)).rows.filter(
          (x) => x.login !== 'familyparent',
        ).length,
        0,
        name,
      )
    const hidden = `SELECT campus.family_record('${maple.other.studentId}') AS r`
    assert.equal((await as('familyparent', hidden)).rows[0].r, null)
    const insert = (enrolment, by) =>
      `INSERT INTO campus.student_leave(school_id,id,enrolment_id,from_day,to_day,reason,requested_by)
       VALUES('maple',gen_random_uuid(),'${enrolment}','${today}','${today}','Direct','${by}')`
    for (const [user, text] of [
      ['familyparent', insert(maple.other.id, 'familyparent')],
      ['familyparent', insert(maple.child.id, 'staff-maple')],
      ['familystudent', insert(maple.child.id, 'familystudent')],
      [
        'familyparent',
        `INSERT INTO campus.portal_logins(school_id,login,student_id,actor)
         VALUES('maple','familyparent','${maple.other.studentId}','familyparent')`,
      ],
    ])
      await assert.rejects(as(user, text), (e) => (e.cause ?? e).code === '42501', text)
    assert.equal((await as('familyparent', 'DELETE FROM campus.portal_logins')).rowCount, 0)
  })

  await t.test('Access ends with the link, the role or the account', async () => {
    const { parent, pupil, guardian, child } = maple
    await setStatus(maple, guardian, 'Revoked')
    assert.deepEqual(await mine(parent), [])
    await fails(404, open(parent, child))
    assert.deepEqual((await ok(call('portal', parent))).notices, [])
    await ok(open(pupil, child))
    await ok(open(cedar.parent, cedar.child))
    await setStatus(maple, guardian, 'Pending')
    await fails(404, open(parent, child))
    await setStatus(maple, guardian, 'Verified')
    await ok(open(parent, child))

    // A teacher who is also a parent keeps both kinds of access.
    const both = await member(a, 'maple', 'familyparent', 'Education User', ['Parent'])
    assert.deepEqual((await read(both)).permissions.apps, ['ERP', 'LMS', 'Portal'])
    await ok(open(both, child))
    await fails(404, open(both, maple.other))
    const teacher = await member(a, 'maple', 'familyparent', 'Education User')
    await fails(403, open(teacher, child))

    await ok(change(maple, link(null, null, 'familystudent')))
    assert.deepEqual(await mine(pupil), [])
    await member(a, 'maple', 'familyparent', 'Parent', [], false)
    const path = 'portal/students/' + child.studentId
    assert.notEqual((await call(path, both)).status, 200)
    const free = async (role, q = '') =>
      (await ok(call(`erp/portal-logins?role=${role}&q=${q}`, a))).map((x) => x.login)
    assert.deepEqual(await free('Student'), ['familystudent'])
    assert.deepEqual(await free('Student', 'nobody'), [])
    assert.deepEqual(await free('Parent'), [])
  })
}
