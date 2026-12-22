import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

export async function progressionTests({ t, call, read, a, b, db, scoped, sql, worker }) {
  const schoolA = await read(a),
    schoolB = await read(b)
  const [first, second] = schoolA.students.filter((s) =>
    ['First Pupil', 'Second Pupil'].includes(s.student),
  )
  const other = schoolB.students.find((s) => s.student === 'Other Pupil')
  const sectionId = randomUUID()
  const create = async (token, fields = {}) => {
    const section = { id: randomUUID(), year: 2027, grade: 8, name: 'A', capacity: 1, ...fields }
    const result = await call('erp/sections', token, section)
    assert.equal(result.status, 201, JSON.stringify(result.data))
    return section.id
  }
  const progress = (token, student, fields = {}) =>
    call('students/' + student.id + '/progress', token, {
      requestId: randomUUID(),
      kind: 'Promotion',
      roll: 5,
      sectionId,
      version: student.placement?.version ?? 1,
      ...fields,
    })
  const find = async (token, student) =>
    (await read(token)).students.find((s) => s.studentId === student.studentId)
  const requestId = randomUUID()
  await t.test(
    'Progression requires a current placement, later year and matching class',
    async () => {
      await create(a, { id: sectionId })
      const unplaced = schoolA.students.find((s) => !s.placement)
      assert.equal((await progress(a, unplaced)).status, 409)
      assert.equal((await progress(b, first)).status, 404)
      assert.equal((await progress(b, other)).status, 404)
      assert.equal((await progress(a, first, { school: 'cedar' })).status, 400)
      assert.equal((await progress(a, first, { roll: 0 })).status, 400)
      assert.equal((await progress(a, first, { version: 999 })).status, 409)
      assert.equal((await progress(a, first, { kind: 'Repeat' })).status, 400)
      const wrong = await create(a, { grade: 9 })
      const past = await create(a, { year: 2025 })
      for (const id of [wrong, past])
        assert.equal((await progress(a, first, { sectionId: id })).status, 400)
      const next = await create(a, { grade: 7 })
      assert.equal(
        (
          await call('students/' + first.id + '/placement', a, {
            version: first.placement.version,
            sectionId: next,
            roll: 1,
          })
        ).status,
        400,
      )
      assert.deepEqual(await find(a, first), first)
    },
  )
  await t.test(
    'Concurrent last-seat competition preserves one active year and the admission invoice',
    async () => {
      for (const student of [first, second]) {
        assert.equal(
          (await call('students/' + student.id + '/lesson', a, { answer: 80 })).data.correct,
          true,
        )
      }
      const pair = [first, second]
      const ids = [requestId, randomUUID()]
      const results = await Promise.all(
        pair.map((s, i) => progress(a, s, { requestId: ids[i], roll: i + 1 })),
      )
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409], JSON.stringify(results))
      const i = results.findIndex((r) => r.status === 201)
      const before = pair[i],
        waiting = pair[1 - i]
      const after = await find(a, before)
      assert.notEqual(after.id, before.id)
      assert.equal(after.admissionNo, before.admissionNo)
      assert.equal(after.grade, 8)
      assert.equal(after.amount, before.amount)
      assert.equal(after.lessonComplete, false)
      assert.equal(after.course, 'Class 8 Foundations')
      assert.deepEqual(after.history, [
        {
          id: after.id,
          year: 2027,
          grade: 8,
          active: true,
          kind: 'Promotion',
          sectionId,
          roll: i + 1,
        },
        { ...before.history[0], active: false },
      ])
      assert.equal((await find(a, waiting)).id, waiting.id)
      assert.equal((await progress(a, before)).status, 409)
      assert.equal(
        (await call('students/' + before.id + '/placement', a, before.placement)).status,
        409,
      )
      assert.equal((await call('students/' + before.id + '/lesson', a)).status, 404)
      assert.equal((await call('students/' + before.id + '/lesson', a, { answer: 80 })).status, 404)
      assert.equal((await call('students/' + after.id + '/demo-receipt', a, {})).status, 201)
      assert.equal((await find(a, before)).paid, true)
      const repeat = await create(a, { year: 2029, grade: 8 })
      assert.equal((await progress(a, after, { kind: 'Repeat', sectionId: repeat })).status, 201)
      const returned = await find(a, before)
      assert.equal(returned.history.length, 3)
      assert.equal(returned.history[0].kind, 'Repeat')
      assert.equal(returned.history[1].active, false)
      assert.equal(returned.paid, true)
      assert.equal((await progress(a, before, { requestId: ids[i], roll: i + 1 })).status, 201)
      assert.equal((await progress(a, before, { requestId: ids[i], roll: 99 })).status, 409)
      assert.deepEqual(await find(a, before), returned)
      assert.equal((await progress(a, waiting)).status, 409)
      const preserved = await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(sql`
      SELECT (SELECT count(*)::int FROM campus.lesson_completions WHERE enrolment_id=${before.id}) AS lessons,
      (SELECT count(*)::int FROM campus.invoices WHERE enrolment_id IN (${before.id},${after.id},${returned.id})) AS invoices,
      (SELECT count(*)::int FROM campus.receipts WHERE enrolment_id=${before.id}) AS receipts`),
      )
      assert.deepEqual(preserved.rows, [{ lessons: 1, invoices: 1, receipts: 1 }])
    },
  )
  await t.test('School-local identifiers and progression permissions are independent', async () => {
    await create(b, { id: sectionId })
    const login = 'annualreader',
      password = randomUUID()
    const grant = async (role) => {
      assert.equal(
        (
          await call('crm', b, {
            action: 'staff',
            login,
            password,
            name: 'Annual Reader',
            role,
            active: true,
          })
        ).status,
        201,
      )
      return (await call('login', null, { school: 'cedar', login, password })).data.token
    }
    const teacher = await grant('Education User')
    assert.equal((await progress(teacher, other)).status, 403)
    assert.equal((await find(teacher, other)).history.length, 1)
    const admin = await grant('ERP Admin')
    assert.equal((await progress(admin, other, { requestId })).status, 201)
    assert.equal((await find(admin, other)).history.length, 2)
    const fees = await grant('Accounts Manager')
    const row = (await read(fees)).students.find((s) => s.admissionNo === other.admissionNo)
    assert.ok(!('history' in row))
    assert.equal((await call('students/' + row.id + '/demo-receipt', fees, {})).status, 201)
    assert.equal((await find(b, other)).paid, true)
    await assert.rejects(
      worker.execute(sql`SELECT * FROM campus.annual_enrolments`),
      (e) => e.cause?.code === '42501',
    )
  })
}
