import { seedStudent } from './seed-student.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Playgroup, Nursery, LKG and UKG are stored as classes -4 to -1. They run in both schools.
const [playgroup, nursery, lkg, ukg] = [-4, -3, -2, -1]

export async function preschoolTests({ t, call, read, a, b, db, scoped, sql }) {
  const contracts = await import('../packages/contracts/dist/index.js')
  const domain = await import('../packages/domain/dist/index.js')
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
  const today = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10)
  const year = Number(today.slice(0, 4)) + 3
  const child = (fields) => ({
    student: 'Tara Kulkarni',
    guardian: 'Nita Kulkarni',
    phone: '9000004401',
    source: 'Walk-in',
    followUp: null,
    note: '',
    ...fields,
  })
  const admit = async (token, fields) => {
    const id = randomUUID()
    const lead = child(fields)
    await ok(call('enquiries', token, { ...lead, id }))
    await seedStudent({ db, scoped, sql }, id, token === b ? 'cedar' : 'maple')
    return (await read(token)).students.find((s) => s.enquiryId === id)
  }
  const section = async (token, grade, fields = {}) => {
    const made = { id: randomUUID(), year, grade, name: 'PRE', capacity: 5, ...fields }
    await ok(call('erp/sections', token, made))
    return made
  }

  await t.test('Class names, order and the many ways schools write them', () => {
    assert.deepEqual(contracts.grades.slice(0, 5), [
      'Playgroup',
      'Nursery',
      'LKG',
      'UKG',
      'Class 1',
    ])
    assert.equal(contracts.grades.length, 16)
    assert.deepEqual([lkg, ukg, 5, 12].map(contracts.nextClass), [ukg, 1, 6, undefined])
    assert.equal(contracts.classRange(nursery, 2), 'Nursery to Class 2')
    assert.equal(contracts.classRange(1, 5), 'Classes 1 to 5')
    assert.equal(
      contracts.classList([5, 1, ukg, lkg, 7, 8]),
      'LKG to Class 1, Class 5, Class 7, Class 8',
    )
    const written = {
      'Play Group': playgroup,
      'Pre-Nursery': playgroup,
      nursery: nursery,
      'Pre KG': nursery,
      'L.K.G.': lkg,
      'Jr. KG': lkg,
      'KG 1': lkg,
      'PP-1': lkg,
      'Class UKG': ukg,
      'Senior KG': ukg,
      'KG-II': ukg,
      // Either could be meant, so a counsellor settles it.
      KG: 0,
      Kindergarten: 0,
      'Class 1': 1,
      V: 5,
    }
    for (const [text, grade] of Object.entries(written))
      assert.equal(domain.classFrom(text), grade, text)
    const unclear = domain.webhookLead({ name: 'Ravi K', phone: '9811111111', class: 'KG' })
    assert.deepEqual([unclear.grade, unclear.note], [null, 'class: KG'])
  })

  for (const [token, name] of [
    [a, 'Maple'],
    [b, 'Cedar'],
  ])
    await t.test(
      `${name}: a child is admitted to UKG, billed, and promoted to Class 1`,
      async () => {
        for (const grade of [0, -5, 13]) {
          await fails(400, call('enquiries', token, { ...child({ grade }), id: randomUUID() }))
          const body = { id: randomUUID(), year, grade, name: 'PRE', capacity: 5 }
          await fails(400, call('erp/sections', token, body))
        }
        const pupil = await admit(token, { grade: ukg })
        assert.deepEqual([pupil.grade, pupil.course], [ukg, 'UKG Foundations'])
        const found = await ok(call('students?grade=-1&size=50', token))
        assert.ok(found.rows.some((s) => s.id === pupil.id))
        assert.ok(found.rows.every((s) => s.grade === ukg))
        await fails(400, call('students?grade=0', token))
        assert.ok((await ok(call('leads?grade=-1&size=50', token))).total >= 1)

        const now = await section(token, ukg)
        const wrong = await section(token, lkg)
        const place = (sectionId) =>
          call(`students/${pupil.id}/placement`, token, { sectionId, roll: 1, version: 0 })
        await fails(400, place(wrong.id))
        await ok(place(now.id))

        const plan = {
          id: randomUUID(),
          year,
          grade: ukg,
          name: 'Preschool day',
          items: [{ name: 'Tuition', account: '4000', amount: 900000 }],
        }
        await ok(call('erp/fee-plans', token, plan))
        const issue = { requestId: randomUUID(), label: 'Term 1', posted: today, due: today }
        assert.deepEqual(await ok(call(`erp/fee-plans/${plan.id}/issue`, token, issue)), {
          students: 1,
        })

        // UKG is followed by Class 1. There is no class 0 between them.
        const move = (sectionId) =>
          call(`students/${pupil.id}/progress`, token, {
            requestId: randomUUID(),
            kind: 'Promotion',
            roll: 1,
            sectionId,
            version: 1,
          })
        const second = await section(token, 2, { year: year + 1 })
        await fails(400, move(second.id), /next class/)
        const first = await section(token, 1, { year: year + 1 })
        await ok(move(first.id))
        const moved = (await read(token)).students.find((s) => s.studentId === pupil.studentId)
        assert.deepEqual([moved.grade, moved.course], [1, 'Class 1 Foundations'])
        assert.deepEqual(
          moved.history.map((h) => h.grade),
          [1, ukg],
        )
      },
    )

  await t.test('Lists, notices and messages use the class names', async () => {
    const row = {
      student: 'Veer Kulkarni',
      birthDate: '2022-02-14',
      grade: 'Nursery',
      guardian: 'Nita Kulkarni',
      relationship: 'Mother',
      phone: '9000004402',
      email: '',
    }
    const check = (rows) =>
      ok(call('imports', a, { kind: 'students', rows, commit: false, requestId: randomUUID() }))
    assert.equal((await check([row, { ...row, student: 'Veda Kulkarni', grade: 'LKG' }])).valid, 2)
    for (const grade of ['-2', '0', 'KG', '13']) {
      const { errors } = await check([{ ...row, grade }])
      assert.match(errors[0].message, /Playgroup, Nursery, LKG, UKG or 1 to 12/)
    }
    const notice = {
      id: randomUUID(),
      title: 'Colour day',
      body: 'Wear something yellow.',
      audience: 'Families',
      grade: lkg,
      starts: today,
      ends: null,
      active: true,
      version: 0,
    }
    await ok(call('erp/notices', a, notice))
    await fails(400, call('erp/notices', a, { ...notice, id: randomUUID(), grade: 0 }))
    const { rows } = await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
      tx.execute(
        sql`SELECT campus.class_title(-4) AS first,campus.class_title(-1) AS last,campus.class_title(3) AS later`,
      ),
    )
    assert.deepEqual(rows, [{ first: 'Playgroup', last: 'UKG', later: 'Class 3' }])
  })
}
