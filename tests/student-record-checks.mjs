import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function studentRecordTests({
  t,
  call,
  read,
  a,
  b,
  form,
  db,
  scoped,
  sql,
  worker,
  original,
}) {
  const route = (id) => 'erp/students/' + id
  const get = async (id, token = a) => {
    const response = await call(route(id), token)
    assert.equal(response.status, 200, JSON.stringify(response.data))
    return response.data
  }
  const write = (id, command, token = a) =>
    call(route(id), token, { requestId: randomUUID(), ...command })
  const save = async (id, command, token = a) => {
    const response = await write(id, command, token)
    assert.equal(response.status, 201, JSON.stringify(response.data))
    return response.data
  }
  const staff = async (login, role) => {
    const password = randomUUID()
    assert.equal(
      (
        await call('crm', a, {
          action: 'staff',
          login,
          name: 'Records tester',
          role,
          password,
          active: true,
        })
      ).status,
      201,
    )
    return (await call('login', null, { school: 'maple', login, password })).data.token
  }
  const [one, two, third] = original.students.map((s) => s.studentId)
  const admin = await staff('recordsadmin', 'ERP Admin')
  const other = (await read(b)).students[0].studentId
  await t.test(
    'Upgrade assigns distinct permanent records to each admission, never by phone',
    async () => {
      for (const student of original.students) {
        assert.ok(student.studentId && student.studentId !== student.id)
        const record = await get(student.studentId, admin)
        assert.equal(record.name, student.student)
        assert.equal(record.guardians.length, 1)
        assert.equal(record.guardians[0].status, 'Pending')
        assert.equal(
          record.guardians[0].name,
          original.enquiries.find((e) => e.id === student.enquiryId).guardian,
        )
      }
      const roster = (await read(a)).students
      assert.equal(new Set(roster.map((s) => s.studentId)).size, roster.length)
      const siblings = roster.filter((s) => ['First Pupil', 'Second Pupil'].includes(s.student))
      assert.equal(siblings.length, 2)
      const [left, right] = await Promise.all(siblings.map((s) => get(s.studentId)))
      assert.equal(left.guardians[0].phone, right.guardians[0].phone)
      assert.notEqual(left.guardians[0].id, right.guardians[0].id)
      assert.equal((await call(route(original.students[0].id), a)).status, 404)
    },
  )
  await t.test(
    'Sales admission snapshots contact details, ERP edits leave CRM and existing invoices unchanged',
    async () => {
      const rep = await staff('recordsrep', 'CRM User')
      const { id: oldId, ...fields } = form
      const id = randomUUID()
      const lead = {
        ...fields,
        student: 'Sample Pupil',
        email: 'family@example.org',
        profile: {
          birthDate: '2015-02-03',
          previousSchool: '',
          academicYear: '',
          relationship: 'Father',
          alternatePhone: '',
          city: '',
          address: '',
          temperature: 'Unrated',
          campaign: '',
          interests: '',
        },
      }
      assert.equal((await call('enquiries', rep, { ...lead, id })).status, 201)
      assert.equal(
        (await call('enquiries/' + id, rep, { ...lead, stage: 'Admitted', version: 1 }, 'PATCH'))
          .status,
        200,
      )
      const before = await read(a)
      const enrolled = before.students.find((s) => s.enquiryId === id)
      const record = await get(enrolled.studentId)
      assert.equal(record.birthDate, lead.profile.birthDate)
      assert.equal(record.guardians[0].relationship, 'Father')
      assert.equal(record.guardians[0].email, lead.email)
      assert.equal((await call(route(record.id), rep)).status, 403)
      const command = {
        action: 'student',
        name: 'Corrected Pupil',
        birthDate: '2015-02-04',
        version: record.version,
        requestId: randomUUID(),
      }
      for (const invalid of [
        { name: ' ' },
        { birthDate: '2999-01-01' },
        { school: 'cedar' },
        { birthDate: '2015-02-29' },
      ])
        assert.equal((await write(record.id, { ...command, ...invalid }, admin)).status, 400)
      const saved = await save(record.id, command, admin)
      assert.equal(saved.version, record.version + 1)
      assert.equal(saved.birthDate, command.birthDate)
      const teacher = await staff('birthreview', 'Education User')
      assert.equal((await call(route(record.id), teacher)).status, 403)
      const reader = { school: 'maple', user: 'birthreview' }
      const hidden = await scoped(db, reader, (tx) =>
        tx.execute(sql`SELECT campus.student_record_birth_date(${record.id}) AS dob`),
      )
      assert.equal(hidden.rows[0].dob, null)
      await assert.rejects(
        scoped(db, reader, (tx) => tx.execute(sql`SELECT birth_date FROM campus.students`)),
        (e) => e.cause?.code === '42501',
      )
      assert.deepEqual(await save(record.id, command, admin), saved)
      assert.equal(
        (await write(record.id, { ...command, name: 'Stale name', requestId: randomUUID() }))
          .status,
        409,
      )
      const after = await read(a)
      assert.deepEqual(
        after.students.find((s) => s.id === enrolled.id),
        { ...enrolled, student: command.name },
      )
      assert.deepEqual(
        after.enquiries.find((e) => e.id === id),
        before.enquiries.find((e) => e.id === id),
      )
    },
  )
  await t.test(
    'Guardian reuse is explicit, contact updates are shared and verification belongs to one child',
    async () => {
      const create = {
        action: 'create',
        name: 'Demo Family',
        phone: '9000000001',
        email: '',
        relationship: 'Mother',
        requestId: randomUUID(),
      }
      assert.equal((await write(one, { ...create, phone: 'bad' })).status, 400)
      const [created, replay] = await Promise.all([save(one, create), save(one, create)])
      assert.deepEqual(created, replay)
      assert.equal(created.guardians.length, 2)
      assert.equal((await write(one, { ...create, name: 'Changed payload' })).status, 409)
      const guardian = created.guardians.find((g) => g.name === create.name)
      const guardianId = guardian.id
      const link = { action: 'link', guardianId, relationship: 'Aunt' }
      assert.equal((await write(other, link, b)).status, 404)
      const sibling = await save(two, link)
      assert.equal((await write(two, link)).status, 409)
      const linked = (r) => r.guardians.find((g) => g.id === guardianId)
      assert.equal(linked(sibling).studentCount, 2)
      assert.equal(linked(sibling).status, 'Pending')
      const relationship = {
        action: 'relationship',
        guardianId,
        relationship: guardian.relationship,
        status: 'Verified',
        linkVersion: guardian.linkVersion,
      }
      const verified = linked(await save(one, relationship, admin))
      assert.equal(verified.status, 'Verified')
      assert.equal((await write(one, relationship)).status, 409)
      const edit = {
        action: 'guardian',
        guardianId,
        version: guardian.version,
        name: 'Updated Family',
        email: 'updated@example.org',
        phone: '',
      }
      assert.equal((await write(third, edit)).status, 404)
      await save(one, edit)
      assert.equal((await write(two, edit)).status, 409)
      const second = linked(await get(two))
      assert.equal(second.email, edit.email)
      assert.equal(second.status, 'Pending')
      assert.equal(second.relationship, 'Aunt')
      const revoked = linked(
        await save(one, { ...relationship, status: 'Revoked', linkVersion: verified.linkVersion }),
      )
      assert.equal(revoked.status, 'Revoked')
      assert.ok(
        [400, 409].includes(
          (await write(one, { ...relationship, linkVersion: revoked.linkVersion })).status,
        ),
      )
      const restored = linked(
        await save(one, { ...relationship, status: 'Pending', linkVersion: revoked.linkVersion }),
      )
      assert.equal(restored.status, 'Pending')
      const confirmed = linked(
        await save(one, { ...relationship, linkVersion: restored.linkVersion }),
      )
      const revised = linked(
        await save(one, {
          ...relationship,
          relationship: 'Guardian',
          linkVersion: confirmed.linkVersion,
        }),
      )
      assert.equal(revised.status, 'Pending')
      assert.equal(linked(await get(two)).status, 'Pending')
      assert.equal(linked(await get(third)), undefined)
      const audit = await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(
          sql`SELECT actor FROM campus.student_record_events WHERE request_id=${create.requestId}`,
        ),
      )
      assert.deepEqual(audit.rows, [{ actor: 'staff-maple' }])
      const independent = await save(other, create, b)
      assert.equal(independent.guardians.length, 2)
      assert.ok(!linked(independent))
    },
  )
  await t.test(
    'School and role checks protect student details, including direct restricted-role queries',
    async () => {
      assert.equal((await call(route(one), b)).status, 404)
      assert.equal((await call(route(other), admin)).status, 404)
      const guardian = (await get(other, b)).guardians[0]
      await assert.rejects(
        scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
          tx.execute(
            sql`INSERT INTO campus.student_guardians(school_id,student_id,guardian_id,relationship) VALUES ('maple',${one},${guardian.id},'Parent')`,
          ),
        ),
        (e) => e.cause?.code === '23503',
      )
      for (const [login, role] of [
        ['recordsteacher', 'Education User'],
        ['recordsfees', 'Accounts User'],
        ['recordslms', 'Course Creator'],
      ]) {
        const token = await staff(login, role)
        const view = await read(token)
        assert.ok(view.students.length)
        assert.ok(
          view.students.every(
            (s) =>
              !('guardians' in s) &&
              !('birthDate' in s) &&
              'studentId' in s === (role === 'Education User'),
          ),
        )
        assert.equal((await call(route(one), token)).status, 403)
        assert.equal(
          (
            await write(
              one,
              { action: 'student', name: 'No access', birthDate: '', version: 1 },
              token,
            )
          ).status,
          403,
        )
        const guardians = await scoped(db, { school: 'maple', user: login }, (tx) =>
          tx.execute(sql`SELECT id FROM campus.guardians`),
        )
        assert.equal(guardians.rows.length, 0)
      }
      await assert.rejects(
        worker.execute(sql`SELECT id FROM campus.guardians`),
        (e) => e.cause?.code === '42501',
      )
    },
  )
}
