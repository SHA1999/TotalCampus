import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Qualifications, documents and contracts, promotions and transfers, and ID cards. Called by the profile tests,
// where the clerk is an HR User and the plain sign-in belongs to the member.
export async function staffRecordTests({
  t,
  call,
  a,
  b,
  db,
  scoped,
  sql,
  url,
  ok,
  fails,
  people,
  daysFrom,
}) {
  const { manager, clerk, plain, boss, member } = people
  const today = daysFrom(0)
  const profile = (token, person = member) => call('hrms/staff/' + person.id, token)
  const records = async (token, person) => (await ok(profile(token, person))).records
  const post = (token, person, path, body) => call(`hrms/staff/${person.id}/${path}`, token, body)
  const trail = async (entity) =>
    (await ok(call('auth/audit?category=Record', a))).entries.filter((e) => e.entity === entity)
  const seen = async (table, school, user) =>
    (
      await scoped(db, { school, user }, (tx) =>
        tx.execute(sql`SELECT 1 FROM ${sql.raw('campus.' + table)}`),
      )
    ).rows.length

  await t.test('Qualifications and earlier jobs add up to teaching experience', async () => {
    const job = (from, to, teaching = true) => ({
      employer: 'Lakeside School',
      role: 'Teacher',
      from,
      to,
      teaching,
    })
    const background = (fields = {}) => ({
      qualifications: [
        { level: 'Teaching', name: 'B.Ed', institution: 'City College', year: 2012, result: '71%' },
      ],
      jobs: [
        job('2015-01-01', '2016-12-31'),
        // Half of this one is already counted, and the last was not teaching.
        job('2016-01-01', '2017-12-31'),
        job('2010-01-01', '2014-12-31', false),
      ],
      subjects: ['English', 'english', 'Art'],
      version: 0,
      ...fields,
    })
    const save = (token, body, person = member) => post(token, person, 'background', body)
    await fails(403, save(clerk, background()))
    await fails(403, save(plain, background()))
    await fails(404, save(b, background()))
    await fails(400, save(manager, background({ school: 'cedar' })))
    await fails(400, save(manager, background({ jobs: [job('2016-01-01', '2015-01-01')] })), /ends/)
    await fails(400, save(manager, background({ jobs: [job('2016-01-01', daysFrom(2))] })), /dates/)
    const later = { ...background().qualifications[0], year: Number(today.slice(0, 4)) + 1 }
    await fails(400, save(manager, background({ qualifications: [later] })), /future/)
    await ok(save(manager, background()))
    await ok(save(manager, background()))
    await fails(409, save(manager, background({ subjects: [] })))
    const read = await records(clerk)
    assert.deepEqual(read.background.subjects, ['English', 'Art'])
    assert.equal(read.documents, null)
    // Three years before, and since the first of April 2020 here.
    const here = (Date.parse(today) - Date.parse('2020-04-01')) / 86_400_000 + 1
    assert.ok(Math.abs(read.teachingMonths - (36 + here / 30.4375)) <= 1, read.teachingMonths)
    assert.equal((await ok(call('hrms/me', plain))).records.background.jobs.length, 3)
    assert.equal(await seen('employee_background', 'maple', 'profileclerk'), 1)
    assert.equal(await seen('employee_background', 'cedar', 'staff-cedar'), 0)
    assert.equal((await trail('employee_background'))[0].detail.jobs, 'Added')
  })

  const pdf = Buffer.from('%PDF-1.4 the signed contract')
  const document = (fields = {}) => ({
    id: randomUUID(),
    kind: 'Employment contract',
    title: 'Contract 2026',
    starts: '2026-01-01',
    ends: daysFrom(12),
    shared: false,
    renews: null,
    version: 0,
    ...fields,
  })
  const fileOf = (person, id) => `${url}/hrms/staff/${person.id}/documents/${id}/file`
  const send = async (token, id, body, name = 'contract.pdf', person = member) => {
    const res = await fetch(fileOf(person, id) + '?name=' + encodeURIComponent(name), {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
      body,
    })
    return { status: res.status, data: await res.json() }
  }
  const open = (token, id, person = member) =>
    fetch(fileOf(person, id), { headers: { Authorization: 'Bearer ' + token } })

  await t.test('Documents are private, encrypted and logged', async () => {
    const save = (token, body, person = member) => post(token, person, 'documents', body)
    const contract = document()
    await fails(403, save(clerk, contract))
    await fails(403, save(plain, contract))
    await fails(404, save(b, contract))
    await fails(400, save(manager, document({ ends: '2025-01-01' })), /first day/)
    await fails(400, save(manager, document({ kind: 'Secret' })))
    await ok(save(manager, contract))
    await ok(save(manager, contract))
    await fails(409, save(manager, { ...contract, title: 'Another' }))
    await fails(409, save(manager, contract, boss), /already in use/)

    await fails(400, send(manager, contract.id, Buffer.from('hello')), /PDF, JPG or PNG/)
    await fails(400, send(manager, contract.id, pdf, 'contract.png'), /PDF, JPG or PNG/)
    await fails(404, send(manager, contract.id, pdf, 'contract.pdf', boss))
    await fails(403, send(clerk, contract.id, pdf))
    await fails(404, send(b, contract.id, pdf))
    assert.equal((await open(manager, contract.id)).status, 404)
    await ok(send(manager, contract.id, pdf))
    await ok(send(manager, contract.id, pdf))
    const shown = await open(manager, contract.id)
    assert.equal(shown.headers.get('content-type'), 'application/pdf')
    assert.deepEqual(Buffer.from(await shown.arrayBuffer()), pdf)
    const entries = await trail('employee_documents')
    assert.deepEqual(
      entries.map((e) => e.action),
      ['Viewed', 'Changed', 'Created'],
    )
    assert.deepEqual(
      [entries[0].record, entries[0].detail.document, entries[1].detail.file],
      [member.id, 'Employment contract: Contract 2026', 'Changed'],
    )

    // The person sees it only once it is shared, and their own look is not logged.
    assert.equal((await open(clerk, contract.id)).status, 403)
    assert.equal((await open(b, contract.id)).status, 404)
    assert.equal((await open(plain, contract.id)).status, 404)
    assert.deepEqual((await ok(call('hrms/me', plain))).records.documents, [])
    await ok(save(manager, { ...contract, shared: true, version: 1 }))
    const [mine] = (await ok(call('hrms/me', plain))).records.documents
    assert.deepEqual(mine.file, {
      name: 'contract.pdf',
      kind: 'application/pdf',
      bytes: pdf.length,
    })
    assert.equal((await open(plain, contract.id)).status, 200)
    const views = (await trail('employee_documents')).filter((e) => e.action === 'Viewed')
    assert.equal(views.length, 1)
    assert.equal(await seen('employee_documents', 'maple', 'profileclerk'), 0)
    assert.equal(await seen('employee_documents', 'maple', 'profileperson'), 1)
    assert.equal(await seen('employee_documents', 'cedar', 'staff-cedar'), 0)

    // The same ID in the other school is another document.
    await ok(save(b, { ...contract, title: 'Cedar paper' }, boss))
    assert.equal((await records(b, boss)).documents[0].file, null)
  })

  await t.test('A document that ends is announced until it is renewed', async () => {
    const save = (body) => post(manager, member, 'documents', body)
    const waiting = async () => (await ok(call('hrms/today', manager))).ending
    const listed = async () =>
      (await ok(call('hrms/reports?report=documents', manager))).tables.map((x) => x.rows)
    const [old] = (await records(manager)).documents
    assert.deepEqual(await waiting(), [
      { id: member.id, name: 'Profile Member', kind: 'Employment contract', ends: daysFrom(12) },
    ])
    assert.equal((await ok(call('hrms/today', clerk))).ending, undefined)
    await fails(403, call('hrms/reports?report=documents', clerk))
    const [soon, without] = await listed()
    assert.deepEqual(soon[0].cells.slice(2), [
      'Contract 2026',
      'Employment contract',
      daysFrom(12),
      '12 days',
    ])
    assert.ok(!without.some((row) => row.person === member.id))

    const next = document({ title: 'Contract 2027', ends: daysFrom(60), renews: old.id })
    await fails(400, post(manager, boss, 'documents', next), /of this person/)
    await ok(save(next))
    await ok(save(next))
    await fails(409, save(document({ renews: old.id })), /already been renewed/)
    assert.deepEqual(await waiting(), [])
    assert.equal((await listed())[0][0].cells[2], 'Contract 2027')
    assert.equal((await records(manager)).documents.find((d) => d.id === old.id).renewed, true)

    // Without the new one, the old one counts again.
    const remove = (token, id) => post(token, member, `documents/${id}/remove`, {})
    await fails(403, remove(clerk, next.id))
    await fails(404, remove(b, next.id))
    await ok(remove(manager, next.id))
    await ok(remove(manager, next.id))
    assert.equal((await waiting()).length, 1)
    // Removing a document gives its file to the worker to delete.
    await ok(remove(manager, old.id))
    assert.equal((await open(manager, old.id)).status, 404)
    assert.deepEqual(await waiting(), [])
    assert.ok((await listed())[1].some((row) => row.person === member.id))
    assert.equal((await trail('employee_documents'))[0].action, 'Deleted')
  })

  await t.test('A promotion changes the record and keeps what it was before', async () => {
    const { employee } = await ok(profile(manager))
    const move = (fields = {}) => ({
      id: randomUUID(),
      kind: 'Promotion',
      effective: today,
      designation: 'Senior teacher',
      department: employee.department,
      managerId: employee.managerId,
      note: 'Letter 14',
      version: employee.version,
      ...fields,
    })
    const save = (token, body, person = member) => post(token, person, 'moves', body)
    const promotion = move()
    await fails(403, save(clerk, promotion))
    await fails(403, save(plain, promotion))
    await fails(404, save(b, promotion))
    await fails(400, save(manager, move({ effective: daysFrom(1) })), /on the day it starts/)
    await fails(400, save(manager, move({ effective: '2019-01-01' })), /joining/)
    await fails(400, save(manager, move({ designation: employee.designation })), /Change the role/)
    await fails(409, save(manager, move({ version: employee.version - 1 })))
    await ok(save(manager, promotion))
    await ok(save(manager, promotion))
    await fails(409, save(manager, { ...promotion, kind: 'Transfer' }), /already in use/)
    const after = await ok(profile(clerk))
    assert.deepEqual(
      [after.employee.designation, after.employee.version, after.employee.workPhone],
      ['Senior teacher', employee.version + 1, employee.workPhone],
    )
    assert.equal(after.records.moves.length, 1)
    assert.deepEqual(
      [after.records.moves[0].fromRole, after.records.moves[0].toRole],
      ['Teacher', 'Senior teacher'],
    )
    const back = { designation: 'Teacher', version: employee.version + 1 }
    await fails(400, save(manager, move({ ...back, effective: daysFrom(-9) })), /later change/)
    assert.equal((await ok(call('hrms/me', plain))).records.moves[0].note, 'Letter 14')
    assert.equal(await seen('employee_moves', 'cedar', 'staff-cedar'), 0)

    const remove = (token) => post(token, member, `moves/${promotion.id}/remove`, {})
    await fails(403, remove(clerk))
    await fails(404, remove(b))
    await ok(save(manager, move({ ...back, kind: 'Role change' })))
    await ok(remove(manager))
    const left = await ok(profile(manager))
    assert.equal(left.employee.designation, 'Teacher')
    assert.deepEqual(
      left.records.moves.map((m) => m.kind),
      ['Role change'],
    )
  })

  await t.test('ID cards show working staff to HR managers', async () => {
    await fails(403, call('hrms/staff/cards', clerk))
    const cards = await ok(call('hrms/staff/cards', manager))
    const card = cards.find((x) => x.id === member.id)
    assert.deepEqual([card.bloodGroup, card.emergency, card.code], ['A+', '9811100458', 'P-2'])
    assert.ok(!(await ok(call('hrms/staff/cards', b))).some((x) => x.id === member.id))
  })
}
