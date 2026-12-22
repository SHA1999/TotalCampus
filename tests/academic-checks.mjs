import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function academicTests({ t, call, read, a, b, form, db, scoped, sql, worker }) {
  const section = { id: randomUUID(), grade: 7, year: 2026, name: 'A', capacity: 1 }
  const create = (token, fields = {}) => call('erp/sections', token, { ...section, ...fields })
  const assign = (token, id, fields = {}) =>
    call('students/' + id + '/placement', token, {
      sectionId: section.id,
      roll: 1,
      version: 0,
      ...fields,
    })
  async function admit(token, student) {
    const id = randomUUID()
    const { id: ignored, ...details } = form
    const fields = { ...details, student }
    assert.equal((await call('enquiries', token, { ...fields, id })).status, 201)
    assert.equal(
      (await call('enquiries/' + id, token, { ...fields, stage: 'Admitted', version: 1 }, 'PATCH'))
        .status,
      200,
    )
    return (await read(token)).students.find((s) => s.enquiryId === id)
  }
  const password = randomUUID()
  async function grant(role) {
    const login = 'academicuser'
    assert.equal(
      (
        await call('crm', a, {
          action: 'staff',
          login,
          name: 'School Office',
          password,
          role,
          active: true,
        })
      ).status,
      201,
    )
    return (await call('login', null, { school: 'maple', login, password })).data.token
  }
  const admin = await grant('ERP Admin')
  await t.test('School section setup validates, normalizes, and safely retries', async () => {
    for (const fields of [
      { school: 'cedar' },
      { capacity: 0 },
      { grade: 13 },
      { year: 0 },
      { name: ' ' },
    ])
      assert.equal((await create(admin, fields)).status, 400)
    assert.equal((await create(admin, { name: ' a ' })).status, 201)
    assert.equal((await create(admin)).status, 201)
    assert.equal((await create(admin, { capacity: 3 })).status, 409)
    assert.equal((await create(admin, { id: randomUUID() })).status, 409)
    assert.deepEqual((await read(a)).sections, [{ ...section, enrolled: 0, archived: 0 }])
    assert.deepEqual((await read(b)).sections, [])
  })
  const first = await admit(a, 'First Pupil')
  const second = await admit(a, 'Second Pupil')
  const other = await admit(b, 'Other Pupil')
  await t.test(
    'The same section ID and roll can be used independently in each school',
    async () => {
      assert.equal((await assign(b, other.id)).status, 404)
      assert.equal((await create(b)).status, 201)
      assert.equal((await assign(b, first.id)).status, 404)
      assert.equal((await assign(b, other.id)).status, 201)
      assert.equal((await assign(admin, first.id, { roll: 0 })).status, 400)
      assert.equal((await assign(admin, first.id, { school: 'cedar' })).status, 400)
      const wrong = (await read(a)).students.find((s) => s.grade !== section.grade)
      assert.ok([400, 409].includes((await assign(admin, wrong.id)).status))
    },
  )
  await t.test(
    'Last seat, transfers, stale changes, roll collisions and audit history',
    async () => {
      const pair = [first, second]
      const results = await Promise.all(pair.map((s, i) => assign(admin, s.id, { roll: i + 1 })))
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
      const index = results.findIndex((r) => r.status === 201)
      const winner = pair[index],
        waiting = pair[1 - index]
      assert.equal((await assign(admin, winner.id, { roll: index + 1 })).status, 201)
      const sectionId = randomUUID()
      assert.equal((await create(admin, { id: sectionId, name: 'B', capacity: 3 })).status, 201)
      const transfer = { sectionId, version: 1, roll: 9 }
      assert.equal((await assign(admin, winner.id, transfer)).status, 201)
      assert.equal((await assign(admin, winner.id, transfer)).status, 201)
      assert.equal((await assign(admin, winner.id, { ...transfer, roll: 4 })).status, 409)
      assert.equal((await assign(admin, waiting.id, { sectionId, roll: 9 })).status, 409)
      assert.equal((await assign(admin, waiting.id)).status, 201)
      const saved = (await read(a)).students.find((s) => s.id === winner.id)
      assert.deepEqual(saved, {
        ...winner,
        history: [
          {
            id: winner.id,
            year: 2026,
            grade: 7,
            kind: 'Admission',
            active: true,
            sectionId,
            roll: 9,
          },
        ],
        placement: { ...transfer, version: 2 },
      })
      const history = await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(
          sql`SELECT version,actor FROM campus.academic_events WHERE enrolment_id=${winner.id} ORDER BY version`,
        ),
      )
      assert.deepEqual(history.rows, [
        { version: 1, actor: 'academicuser' },
        { version: 2, actor: 'academicuser' },
      ])
      assert.equal((await db.execute(sql`SELECT * FROM campus.sections`)).rows.length, 0)
      await assert.rejects(
        worker.execute(sql`SELECT * FROM campus.placements`),
        (e) => e.cause?.code === '42501',
      )
    },
  )
  await t.test(
    'Education sees placements without finance, accounts sees finance without placements',
    async () => {
      const teacher = await grant('Education User')
      const view = await read(teacher)
      assert.equal(view.sections.length, 2)
      assert.ok(view.students.some((s) => s.placement))
      assert.ok(view.students.every((s) => !('amount' in s) && !('paid' in s)))
      assert.equal((await assign(teacher, first.id)).status, 403)
      assert.equal((await create(teacher)).status, 403)
      const accounts = await grant('Accounts User')
      const fees = await read(accounts)
      assert.deepEqual(fees.sections, [])
      assert.ok(fees.students.every((s) => !('placement' in s)))
      assert.equal((await assign(accounts, first.id)).status, 403)
      assert.equal((await create(admin)).status, 403)
    },
  )
}
