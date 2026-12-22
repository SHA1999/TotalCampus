import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const jpeg = (text) => Buffer.concat([Buffer.from('ffd8ffe0', 'hex'), Buffer.from('\0' + text)])

// One photo per person, shown on every record that is that person. See docs/profile-photos.md.
export async function photoTests({
  t,
  call,
  read,
  a,
  b,
  url,
  db,
  scoped,
  sql,
  worker,
  processEvents,
}) {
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
  const send = async (token, who, bytes) => {
    const res = await fetch(url + '/photos/' + who, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
      body: bytes,
    })
    return { status: res.status, data: await res.json() }
  }
  const open = async (token, id) => {
    const res = await fetch(url + '/photos/' + id, {
      headers: { Authorization: 'Bearer ' + token },
    })
    return {
      status: res.status,
      type: res.headers.get('content-type'),
      body: Buffer.from(await res.arrayBuffer()),
    }
  }
  const remove = (token, who) => call('photos/' + who + '/remove', token, {})
  // Everyone in the school, so a member who asks about people they may not see gets no answer.
  const everyone = async () =>
    (
      await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(sql`SELECT 'student:'||id AS who FROM campus.students
          UNION ALL SELECT 'enrolment:'||id FROM campus.annual_enrolments UNION ALL SELECT 'guardian:'||id FROM campus.guardians
          UNION ALL SELECT 'lead:'||id FROM campus.enquiries UNION ALL SELECT 'contact:'||id FROM campus.contacts
          UNION ALL SELECT 'employee:'||id FROM campus.employees UNION ALL SELECT 'login:'||login FROM campus.directory()`),
      )
    ).rows.map((row) => row.who)
  const photos = async (token) => {
    const names = await everyone()
    const found = {}
    for (let i = 0; i < names.length; i += 300)
      Object.assign(found, await ok(call('photos/find', token, { who: names.slice(i, i + 300) })))
    return found
  }
  const signIn = async (login, role) => {
    const password = randomUUID()
    await ok(
      call('crm', a, {
        action: 'staff',
        login,
        name: login + ' name',
        active: true,
        password,
        role,
      }),
    )
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const lead = async (student, guardian, phone) => {
    const id = randomUUID()
    await ok(
      call('enquiries', a, {
        id,
        student,
        guardian,
        phone,
        source: 'Website',
        grade: 4,
        followUp: null,
        note: '',
      }),
    )
    return id
  }
  const admit = async (id) => {
    const e = (await read(a)).enquiries.find((x) => x.id === id)
    await ok(
      call(
        'enquiries/' + id,
        a,
        {
          student: e.student,
          guardian: e.guardian,
          phone: e.phone,
          email: e.email,
          source: e.source,
          grade: e.grade,
          followUp: null,
          note: e.note,
          version: e.version,
          contactRevision: e.contactRevision,
          stage: 'Admitted',
        },
        'PATCH',
      ),
    )
    return (await read(a)).students.find((s) => s.enquiryId === id)
  }
  const contactOf = async (id) => (await read(a)).crm.contacts.find((c) => c.lead === id).id

  const counsellor = await signIn('photocounsellor', 'Counsellor')
  const seller = await signIn('photoseller', 'CRM User')
  const teacher = await signIn('phototeacher', 'Education User')
  const hr = await signIn('photohr', 'HR Manager')
  const parent = await signIn('photoparent', 'Parent')
  const other = await signIn('photostranger', 'Parent')
  const pupil = await signIn('photopupil', 'Student')
  const child = await lead('Photo Child', 'Photo Guardian', '9000000431')
  const contact = await contactOf(child)
  let student, record

  await t.test('Only a small JPEG is accepted, and only on a real record', async () => {
    await fails(400, send(a, 'me', Buffer.from('<svg onload="x()"/>')), /JPG or PNG/)
    await fails(400, send(a, 'me', Buffer.from('89504e470d0a1a0a', 'hex')), /JPG or PNG/)
    await fails(400, send(a, 'me', Buffer.concat([jpeg('x'), Buffer.alloc(300000)])), /too large/)
    await fails(400, call('photos/me', a, { photo: 'x' }), /JPG or PNG/)
    await fails(400, send(a, 'login:someone', jpeg('x')))
    await fails(404, send(a, 'student:' + randomUUID(), jpeg('x')))
    await fails(404, send(b, 'lead:' + child, jpeg('x')))
    await fails(401, send('', 'me', jpeg('x')))
  })
  await t.test('A lead photo follows the child into the student record', async () => {
    const { id } = await ok(send(counsellor, 'lead:' + child, jpeg('child one')))
    const face = await ok(send(counsellor, 'contact:' + contact, jpeg('guardian')))
    const seen = await photos(counsellor)
    assert.equal(seen['lead:' + child], id)
    assert.equal(seen['contact:' + contact], face.id)
    const file = await open(counsellor, id)
    assert.deepEqual([file.status, file.type], [200, 'image/jpeg'])
    assert.deepEqual(file.body, jpeg('child one'))
    // A CRM User sees and changes only the photos of their own contacts.
    assert.equal((await photos(seller))['lead:' + child], undefined)
    assert.equal((await photos(seller))['contact:' + contact], undefined)
    assert.equal((await open(seller, id)).status, 404)
    await fails(404, send(seller, 'lead:' + child, jpeg('no')))
    // A teacher works with students, not with leads.
    assert.equal((await photos(teacher))['lead:' + child], undefined)
    assert.equal((await open(teacher, id)).status, 404)
    assert.equal((await open(b, id)).status, 404)

    student = await admit(child)
    record = await ok(call('erp/students/' + student.studentId, a))
    const after = await photos(a)
    assert.equal(after['student:' + student.studentId], id)
    assert.equal(after['enrolment:' + student.id], id)
    assert.equal(after['lead:' + child], id)
    assert.equal(after['guardian:' + record.guardians[0].id], face.id)
    assert.equal(after['contact:' + contact], face.id)
    assert.equal((await photos(teacher))['enrolment:' + student.id], id)
    assert.equal((await open(teacher, id)).status, 200)
    assert.equal((await open(teacher, face.id)).status, 404)
    // The school office now looks after both.
    await fails(403, send(counsellor, 'lead:' + child, jpeg('no')), /school office/)
    await fails(403, send(counsellor, 'student:' + student.studentId, jpeg('no')))
    await fails(403, send(teacher, 'student:' + student.studentId, jpeg('no')))
  })
  await t.test('A family changes its own photos and sees nobody else', async () => {
    let r = record
    const post = async (body) =>
      (r = await ok(call('erp/students/' + r.id, a, { requestId: randomUUID(), ...body })))
    const g = () => r.guardians[0]
    await ok(send(parent, 'me', jpeg('parent before linking')))
    await post({
      action: 'relationship',
      guardianId: g().id,
      relationship: g().relationship,
      linkVersion: g().linkVersion,
      status: 'Verified',
    })
    await post({ action: 'portal', guardianId: g().id, login: 'photoparent', current: null })
    await post({ action: 'portal', guardianId: null, login: 'photopupil', current: null })
    // The newest photo of the same person wins once the sign-in is linked.
    const linked = await photos(a)
    assert.equal(linked['guardian:' + g().id], (await photos(parent))['login:photoparent'])
    const mine = await ok(send(parent, 'me', jpeg('parent')))
    const kid = await ok(send(pupil, 'me', jpeg('pupil')))
    const seen = await photos(a)
    assert.equal(seen['guardian:' + g().id], mine.id)
    assert.equal(seen['contact:' + contact], mine.id)
    assert.equal(seen['student:' + r.id], kid.id)
    assert.equal(seen['lead:' + child], kid.id)
    const family = await photos(parent)
    assert.equal(family['student:' + r.id], kid.id)
    assert.equal(family['login:photoparent'], mine.id)
    assert.ok(Object.values(family).every((x) => [kid.id, mine.id].includes(x)))
    assert.deepEqual(await photos(other), {})
    assert.equal((await open(other, kid.id)).status, 404)
    await fails(403, send(other, 'student:' + r.id, jpeg('no')))
    await fails(403, send(parent, 'guardian:' + g().id, jpeg('no')))
    const next = await ok(send(parent, 'student:' + r.id, jpeg('from parent')))
    assert.equal((await photos(pupil))['login:photopupil'], next.id)
    assert.equal((await open(pupil, kid.id)).status, 404)
  })
  await t.test('Staff share one photo between the sign-in and the staff record', async () => {
    const id = randomUUID()
    const staff = {
      id,
      code: 'PH-1',
      name: 'Photo Teacher',
      designation: 'Teacher',
      department: 'Academics',
      joined: '2024-06-01',
      left: null,
      login: null,
      version: 0,
    }
    await ok(call('hrms/staff', hr, staff))
    const first = await ok(send(hr, 'employee:' + id, jpeg('from HR')))
    assert.equal((await photos(hr))['employee:' + id], first.id)
    await ok(call('hrms/staff', hr, { ...staff, login: 'phototeacher', version: 1 }))
    assert.equal((await photos(teacher))['login:phototeacher'], first.id)
    const own = await ok(send(teacher, 'me', jpeg('own')))
    assert.equal((await photos(hr))['employee:' + id], own.id)
    assert.equal((await photos(counsellor))['login:phototeacher'], own.id)
    assert.equal((await photos(parent))['login:phototeacher'], undefined)
    await fails(403, send(teacher, 'employee:' + id, jpeg('no')))
    await ok(remove(teacher, 'me'))
    assert.equal((await photos(hr))['employee:' + id], undefined)
  })
  await t.test('Merging duplicate leads keeps the photo', async () => {
    const keep = await lead('Photo Twin', 'Twin Guardian', '9000000432')
    const gone = await lead('Photo Twin', 'Twin Guardian', '9000000432')
    const { id } = await ok(send(a, 'lead:' + gone, jpeg('twin')))
    await ok(call('crm', a, { action: 'merge', keep, remove: gone }))
    const seen = await photos(a)
    assert.equal(seen['lead:' + keep], id)
    assert.equal(seen['lead:' + gone], undefined)
  })
  await t.test('Photos stay out of the database, and replaced ones are deleted', async () => {
    await assert.rejects(
      scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(sql`SELECT * FROM campus.photos`),
      ),
    )
    await assert.rejects(
      scoped(db, { school: 'maple', user: 'phototeacher' }, (tx) =>
        tx.execute(
          sql`SELECT campus.save_photo(${'student:' + student.studentId},${randomUUID()}::uuid,10,'x')`,
        ),
      ),
    )
    await processEvents(worker, db)
    const { rows } = await scoped(worker, { school: 'maple', user: 'staff-maple' }, (tx) =>
      tx.execute(
        sql`SELECT object_key FROM campus.object_deletions WHERE object_key LIKE 'maple/photos/%'`,
      ),
    )
    assert.deepEqual(rows, [])
  })
}
