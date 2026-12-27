import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)

// Runs after the portal checks, which leave two placed students in section DAY of each school.
export async function notificationTests({ t, call, read, a, b, worker, processEvents }) {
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
  const drain = async () => {
    for (let i = 0; i < 4; i++) await processEvents(worker)
  }
  const member = async (admin, school, login, role) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login + ' name', active: true, password }
    await ok(call('crm', admin, { ...person, role, additional: [] }))
    return (await ok(call('login', null, { school, login, password }))).token
  }
  const schools = []
  for (const [token, school] of [
    [a, 'maple'],
    [b, 'cedar'],
  ]) {
    const { sections, students } = await read(token)
    const section = sections.find((s) => s.name === 'DAY' && s.year === year)
    const child = students
      .filter((s) => s.placement?.sectionId === section.id)
      .sort((x, y) => x.placement.roll - y.placement.roll)[0]
    const change = (body) =>
      call('erp/students/' + child.studentId, token, { requestId: randomUUID(), ...body })
    const parent = await member(token, school, 'alertparent', 'Parent')
    const created = await ok(
      change({
        action: 'create',
        name: 'Alert Guardian',
        phone: '9876543210',
        email: 'alert.guardian@example.test',
        relationship: 'Mother',
      }),
    )
    const guardian = created.guardians.find((g) => g.name === 'Alert Guardian')
    const { relationship, linkVersion } = guardian
    await ok(
      change({
        action: 'relationship',
        guardianId: guardian.id,
        relationship,
        linkVersion,
        status: 'Verified',
      }),
    )
    await ok(
      change({ action: 'portal', guardianId: guardian.id, login: 'alertparent', current: null }),
    )
    schools.push({ token, school, child, guardian, parent })
  }
  const [maple, cedar] = schools
  const inbox = (s) => ok(call('portal/notifications', s.parent))

  await t.test('Each school keeps its own templates', async () => {
    const { templates, connected } = await ok(call('erp/notifications', a))
    assert.equal(templates.length, 45)
    assert.deepEqual(connected, [])
    const absence = templates.find((x) => x.event === 'Absence' && x.channel === 'In-app')
    assert.equal(absence.enabled, true)
    assert.equal(absence.custom, false)
    const outside = templates.filter((x) => !['In-app', 'Phone'].includes(x.channel))
    assert.ok(outside.every((x) => !x.enabled))
    // The bus is news for a phone, not for the list in the app.
    const starts = (channel) =>
      templates.filter((x) => x.channel === channel && !x.enabled).map((x) => x.event)
    assert.deepEqual([starts('Phone'), starts('In-app')], [[], ['Bus near', 'Bus arrived']])
    await fails(403, call('erp/notifications', maple.parent))
    await fails(403, call('erp/notifications/templates', maple.parent, {}))
    const email = {
      event: 'Leave decision',
      channel: 'Email',
      enabled: true,
      subject: 'Leave for {student}',
      body: 'Maple decided: {status} ({from} to {to}).',
      version: 0,
    }
    assert.equal((await ok(call('erp/notifications/templates', a, email))).version, 1)
    await ok(call('erp/notifications/templates', a, email))
    await fails(409, call('erp/notifications/templates', a, { ...email, body: 'Stale {status}' }))
    const sms = { ...email, channel: 'SMS', body: 'x'.repeat(321) }
    await fails(400, call('erp/notifications/templates', a, sms))
    await fails(400, call('erp/notifications/templates', a, { ...email, event: 'Birthday' }))
    const custom = (await ok(call('erp/notifications', a))).templates.find(
      (x) => x.event === 'Leave decision' && x.channel === 'Email',
    )
    assert.deepEqual([custom.custom, custom.version, custom.body], [true, 1, email.body])
    const other = (await ok(call('erp/notifications', b))).templates.find(
      (x) => x.event === 'Leave decision' && x.channel === 'Email',
    )
    assert.deepEqual([other.custom, other.enabled], [false, false])
  })

  await t.test('A leave decision alerts the family in the portal and by email', async () => {
    const day = `${year + 1}-03-24`
    for (const s of schools) {
      const leave = { id: randomUUID(), from: day, to: day, reason: 'Medical visit' }
      await ok(call(`portal/students/${s.child.studentId}/leave`, s.parent, leave))
      await ok(call('erp/leave/' + leave.id, s.token, { status: 'Rejected', version: 1 }))
      await ok(call('erp/leave/' + leave.id, s.token, { status: 'Rejected', version: 1 }))
    }
    await drain()
    for (const s of schools) {
      const { notifications, unread } = await inbox(s)
      const alerts = notifications.filter(
        (x) => x.event === 'Leave decision' && x.body.includes('rejected'),
      )
      assert.equal(alerts.length, 1)
      assert.match(alerts[0].body, /was rejected\.$/)
      assert.equal(alerts[0].studentId, s.child.studentId)
      assert.ok(unread >= 1)
    }
    const { log } = await ok(call('erp/notifications', a))
    const email = log.find((x) => x.event === 'Leave decision' && x.channel === 'Email')
    assert.equal(email.destination, 'alert.guardian@example.test')
    const [named] = (await ok(call('portal', maple.parent))).children
    assert.equal(email.subject, 'Leave for ' + named.name)
    assert.equal(email.status, 'Skipped')
    assert.match(email.detail, /No Email connector/)
    const cedarLog = (await ok(call('erp/notifications', b))).log
    assert.ok(cedarLog.every((x) => x.channel === 'In-app' || x.status === 'Opted out'))
    assert.ok(!cedarLog.some((x) => x.destination === 'alert.guardian@example.test'))
  })

  await t.test('A payment sends a receipt alert once', async () => {
    const { bills } = await ok(call('portal/students/' + maple.child.studentId, maple.parent))
    const bill = bills.find((x) => x.outstanding > 0)
    assert.ok(bill)
    // Online fee checks may already have paid towards this bill, so count only new receipts.
    const receipts = async () =>
      (await inbox(maple)).notifications.filter(
        (x) => x.event === 'Payment receipt' && x.body.includes(bill.label),
      )
    await drain()
    const before = (await receipts()).length
    const payment = {
      requestId: randomUUID(),
      kind: 'Payment',
      posted: today,
      amount: 100,
      method: 'UPI',
      reference: 'ALERT-1',
    }
    await ok(call(`erp/bills/${bill.id}/payments`, a, payment))
    await ok(call(`erp/bills/${bill.id}/payments`, a, payment))
    await drain()
    const after = await receipts()
    assert.equal(after.length, before + 1)
    assert.ok(after.some((x) => /₹1 by UPI/.test(x.body)))
  })

  await t.test('Families can turn off an alert and mark alerts read', async () => {
    const { preferences } = await inbox(maple)
    assert.equal(preferences.length, 45)
    const notice = (title) => ({
      id: randomUUID(),
      title,
      body: 'Sports day is on Friday.',
      audience: 'Families',
      grade: null,
      starts: today,
      ends: null,
      active: true,
      version: 0,
    })
    const off = { event: 'Notice', channel: 'In-app', enabled: false }
    await ok(call('portal/notifications/preferences', maple.parent, off))
    await ok(call('portal/notifications/preferences', maple.parent, off))
    await fails(
      400,
      call('portal/notifications/preferences', maple.parent, { ...off, channel: 'Fax' }),
    )
    await fails(403, call('portal/notifications/preferences', a, off))
    await ok(call('erp/notices', a, notice('Alert notice maple')))
    await ok(call('erp/notices', b, notice('Alert notice cedar')))
    // A notice that starts later waits for its first day.
    await ok(call('erp/notices', b, { ...notice('Later notice'), starts: `${year + 1}-03-30` }))
    await drain()
    const titles = async (s) => (await inbox(s)).notifications.map((x) => x.subject)
    assert.ok(!(await titles(maple)).includes('Alert notice maple'))
    const cedarTitles = await titles(cedar)
    assert.ok(cedarTitles.includes('Alert notice cedar'))
    assert.ok(!cedarTitles.includes('Alert notice maple') && !cedarTitles.includes('Later notice'))
    const { log } = await ok(call('erp/notifications', a))
    const skipped = log.find(
      (x) => x.subject === 'Alert notice maple' && x.guardian === 'Alert Guardian',
    )
    assert.equal(skipped.status, 'Opted out')
    const after = await inbox(maple)
    assert.equal(
      after.preferences.find((x) => x.event === 'Notice' && x.channel === 'In-app').enabled,
      false,
    )

    const [first] = after.notifications
    await ok(call('portal/notifications/read', maple.parent, { ids: [first.id] }))
    assert.equal((await inbox(maple)).unread, after.unread - 1)
    await ok(call('portal/notifications/read', maple.parent, {}))
    assert.equal((await inbox(maple)).unread, 0)
    assert.ok((await inbox(cedar)).unread > 0)
    await fails(400, call('portal/notifications/read', maple.parent, { ids: ['nope'] }))
  })

  await t.test('A family writes to the school office and staff reply', async () => {
    const thread = {
      id: randomUUID(),
      studentId: maple.child.studentId,
      staff: null,
      subject: 'Bus timing',
      messageId: randomUUID(),
      body: 'Has the morning pickup changed?',
    }
    await ok(call('messages', maple.parent, thread))
    await ok(call('messages', maple.parent, thread))
    await fails(409, call('messages', maple.parent, { ...thread, subject: 'Other subject' }))
    await fails(
      404,
      call('messages', maple.parent, { ...thread, id: randomUUID(), staff: 'staff-maple' }),
    )
    const contacts = await ok(
      call(`portal/students/${maple.child.studentId}/contacts`, maple.parent),
    )
    assert.ok(Array.isArray(contacts))
    assert.deepEqual(
      await ok(call(`portal/students/${cedar.child.studentId}/contacts`, maple.parent)),
      [],
    )

    const staffView = await ok(call('messages', a))
    const seen = staffView.threads.find((x) => x.id === thread.id)
    assert.deepEqual([seen.unread, seen.side, seen.staffName], [true, 'staff', 'School office'])
    assert.ok(!(await ok(call('messages', b))).threads.some((x) => x.id === thread.id))
    await fails(404, call('messages/' + thread.id, b))
    await fails(404, call('messages/' + thread.id, cedar.parent))
    const { messages } = await ok(call('messages/' + thread.id, a))
    assert.deepEqual(
      messages.map((x) => [x.fromFamily, x.mine, x.body]),
      [[true, false, thread.body]],
    )
    assert.equal(
      (await ok(call('messages', a))).threads.find((x) => x.id === thread.id).unread,
      false,
    )
    const reply = { id: randomUUID(), body: 'No, it is still 7:40.' }
    await ok(call('messages/' + thread.id, a, reply))
    await ok(call('messages/' + thread.id, a, reply))
    await fails(409, call('messages/' + thread.id, a, { ...reply, body: 'Changed' }))
    await fails(404, call('messages/' + thread.id, b, { id: randomUUID(), body: 'Hello' }))
    await fails(400, call('messages/' + thread.id, a, { id: randomUUID(), body: '   ' }))

    const family = (await ok(call('messages', maple.parent))).threads
    assert.deepEqual(
      family.filter((x) => x.id === thread.id).map((x) => [x.unread, x.side, x.last]),
      [[true, 'family', reply.body]],
    )
    await drain()
    const alert = (await inbox(maple)).notifications.find((x) => x.event === 'Message')
    assert.match(alert.body, /No, it is still 7:40\./)
    const read = await ok(call('messages/' + thread.id, maple.parent))
    assert.deepEqual(
      read.messages.map((x) => x.mine),
      [true, false],
    )
  })

  await t.test('Staff write to a verified guardian of a student they may see', async () => {
    const students = await ok(
      call('erp/messages/students?q=' + encodeURIComponent(maple.child.student), a),
    )
    assert.ok(students.some((x) => x.id === maple.child.studentId))
    await fails(403, call('erp/messages/students', maple.parent))
    const guardians = await ok(call(`erp/messages/students/${maple.child.studentId}/guardians`, a))
    const target = guardians.find((g) => g.id === maple.guardian.id)
    assert.equal(target.portal, true)
    assert.deepEqual(
      await ok(call(`erp/messages/students/${maple.child.studentId}/guardians`, b)),
      [],
    )
    const thread = {
      id: randomUUID(),
      studentId: maple.child.studentId,
      guardianId: maple.guardian.id,
      subject: 'Library book',
      messageId: randomUUID(),
      body: 'Please return the library book this week.',
    }
    await fails(404, call('messages', b, thread))
    await fails(404, call('messages', a, { ...thread, guardianId: cedar.guardian.id }))
    await ok(call('messages', a, thread))
    const mine = (await ok(call('messages', maple.parent))).threads.find((x) => x.id === thread.id)
    assert.equal(mine.staff, 'staff-maple')

    // A teacher with no class of this student, and a student sign-in, see nothing.
    const outsider = await member(a, 'maple', 'alertteacher', 'Education User')
    assert.deepEqual((await ok(call('messages', outsider))).threads, [])
    await fails(404, call('messages/' + thread.id, outsider))
    await fails(
      404,
      call('messages', outsider, { ...thread, id: randomUUID(), messageId: randomUUID() }),
    )
  })
  return schools
}
