import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)

// Runs after the school day checks, which leave two students placed in section DAY of each school.
export async function examTests({ t, call, read, a, b, db, scoped, sql, worker }) {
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
  const staff = async (login) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login + ' name', active: true, password }
    await ok(call('crm', a, { ...person, role: 'Education User' }))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const classTeacher = await staff('classteacher')
  const mathsTeacher = await staff('mathsteacher')
  const stranger = await staff('stranger')
  const exams = async (token) => (await ok(call('erp/exams', token))).exams
  const classOf = async (token) => {
    const { sections, students } = await read(token)
    const section = sections.find((s) => s.name === 'DAY' && s.year === year)
    const pupils = students.filter((s) => s.placement?.sectionId === section.id)
    assert.equal(pupils.length, 2)
    return {
      section,
      pupils: pupils.sort((x, y) => x.placement.roll - y.placement.roll).map((s) => s.id),
    }
  }
  const maple = await classOf(a)
  const cedar = await classOf(b)
  // The same exam and paper IDs are used in both schools.
  const exam = { id: randomUUID(), year, name: 'Half yearly' }
  const subject = (name) => ({ id: randomUUID(), name, active: true, version: 0 })
  const [algebra, history] = [subject('Algebra'), subject('History')]
  const paper = (subjectId, fields = {}) => ({
    id: randomUUID(),
    subjectId,
    held: today,
    starts: '09:00',
    ends: '11:00',
    maximum: 80,
    pass: 27,
    version: 0,
    ...fields,
  })
  const first = paper(algebra.id)
  const second = paper(history.id, { starts: '12:00', ends: '13:00', maximum: 50, pass: 17 })
  const row = (enrolmentId, marks) => ({
    enrolmentId,
    marks: marks === 'absent' ? null : marks,
    absent: marks === 'absent',
  })
  const sheet = (group, paper) => `erp/papers/${paper.id}/marks/${group.section.id}`
  const marks = (group, ...values) => group.pupils.map((id, i) => row(id, values[i]))

  await t.test('Grade scales are ordered, complete and belong to one school', async () => {
    const { scale } = await ok(call('erp/exams', a))
    assert.equal(scale.bands.length, 8)
    const bands = [
      { minimum: 0, grade: 'f' },
      { minimum: 40, grade: 'B' },
      { minimum: 75, grade: 'A' },
    ]
    await fails(400, call('erp/grades', a, { version: 1, bands: bands.slice(1) }), /start at 0/)
    const repeated = bands.with(1, { minimum: 40, grade: 'A' })
    await fails(400, call('erp/grades', a, { version: 1, bands: repeated }), /once/)
    await ok(call('erp/grades', a, { version: 1, bands }))
    await ok(call('erp/grades', a, { version: 1, bands }))
    await fails(409, call('erp/grades', a, { version: 1, bands: bands.slice(0, 2) }))
    await fails(403, call('erp/grades', classTeacher, { version: 2, bands }))
    assert.equal((await ok(call('erp/exams', a))).scale.bands[0].grade, 'A')
    assert.equal((await ok(call('erp/exams', b))).scale.bands[0].grade, 'A1')
  })

  await t.test('Exams and papers reject clashes, stale edits and other schools', async () => {
    for (const [token, group] of [
      [a, maple],
      [b, cedar],
    ]) {
      const body = { ...exam, grade: group.section.grade }
      await ok(call('erp/exams', token, body))
      await ok(call('erp/exams', token, body))
      await fails(409, call('erp/exams', token, { ...body, name: 'Other' }))
      const again = { ...body, id: randomUUID(), name: 'HALF YEARLY' }
      await fails(409, call('erp/exams', token, again), /already has an exam/)
      for (const s of [algebra, history]) await ok(call('erp/subjects', token, s))
      const path = `erp/exams/${exam.id}/papers`
      await ok(call(path, token, first))
      await ok(call(path, token, first))
      await fails(409, call(path, token, paper(algebra.id, { starts: '15:00', ends: '16:00' })))
      const overlapping = { ...second, starts: '10:30', ends: '12:30' }
      await fails(409, call(path, token, overlapping), /held at that time/)
      await fails(400, call(path, token, { ...second, pass: 51 }), /pass mark/)
      await fails(400, call(path, token, { ...second, held: `${year + 1}-06-01` }))
      await ok(call(path, token, second))
      const longer = { ...second, ends: '13:30', version: 1 }
      await ok(call(path, token, longer))
      await ok(call(path, token, longer))
      await fails(409, call(path, token, { ...longer, ends: '14:00' }))
    }
    const spare = { ...exam, id: randomUUID(), grade: maple.section.grade, name: 'Spare' }
    await ok(call('erp/exams', a, spare))
    await fails(403, call('erp/exams', classTeacher, { ...spare, id: randomUUID() }))
    await fails(404, call(`erp/exams/${spare.id}/papers`, b, paper(algebra.id)))
    await fails(404, call(`erp/exams/${spare.id}/remove`, b, { version: 1 }))
    await ok(call(`erp/exams/${spare.id}/remove`, a, { version: 1 }))
  })

  await t.test('Only the right teachers enter marks, within the maximum', async () => {
    const path = sheet(maple, first)
    const draft = { version: 0, marks: marks(maple, 64.5, null) }
    await fails(403, call(path, mathsTeacher, draft))
    const weekday = new Date(today + 'T00:00:00Z').getUTCDay() || 7
    const lesson = { subjectId: algebra.id, teacher: 'mathsteacher', roomId: null }
    const slot = { weekday, period: 5, stamp: null, lesson }
    await ok(call('erp/timetable/' + maple.section.id, a, slot))
    await ok(call(path, mathsTeacher, draft))
    assert.deepEqual(await ok(call(path, mathsTeacher, draft)), { version: 1 })
    await fails(403, call(sheet(maple, second), mathsTeacher))
    await fails(403, call(path, stranger))
    await fails(404, call(sheet(maple, first), b))
    await fails(
      400,
      call(path, classTeacher, { version: 1, marks: marks(maple, 81, 1) }),
      /more than 80/,
    )
    const both = [{ ...row(maple.pupils[0], 10), absent: true }, row(maple.pupils[1], 1)]
    await fails(400, call(path, classTeacher, { version: 1, marks: both }))
    await fails(400, call(path, classTeacher, { version: 1, marks: marks(maple, 10.005, 1) }))
    await fails(409, call(path, classTeacher, { version: 1, marks: marks(maple, 10).slice(0, 1) }))
    await fails(409, call(path, classTeacher, { version: 0, marks: marks(maple, 1, 1) }))
    const [seen] = (await exams(mathsTeacher)).filter((x) => x.id === exam.id)
    assert.deepEqual(seen.sheets, [
      { paperId: first.id, sectionId: maple.section.id, students: 2, entered: 1 },
    ])
    const harder = { ...first, maximum: 100, version: 1 }
    await fails(409, call(`erp/exams/${exam.id}/papers`, a, harder), /already entered/)
    await fails(409, call(`erp/papers/${first.id}/remove`, a, { version: 1 }), /has marks/)
    await fails(409, call(`erp/exams/${exam.id}/remove`, a, { version: 1 }), /cannot be deleted/)
  })

  await t.test('Publishing needs every mark and freezes the report cards', async () => {
    const publish = (token, version) => call(`erp/exams/${exam.id}/publish`, token, { version })
    const results = (token) => ok(call(`erp/exams/${exam.id}/results`, token))
    const own = async (token, group) =>
      (await results(token)).cards.filter((c) => c.sectionId === group.section.id)
    // Earlier checks left students in other sections of the class. The exam covers them too.
    for (const [token, group] of [
      [a, maple],
      [b, cedar],
    ]) {
      const { sheets } = (await exams(token)).find((x) => x.id === exam.id)
      for (const { paperId, sectionId, students } of sheets) {
        if (!students || sectionId === group.section.id) continue
        const path = `erp/papers/${paperId}/marks/${sectionId}`
        const { students: list } = await ok(call(path, token))
        const body = { version: 0, marks: list.map((s) => row(s.enrolmentId, 'absent')) }
        await ok(call(path, token, body))
      }
    }
    await fails(409, publish(a, 1), /3 marks are still missing/)
    await fails(403, call(`erp/exams/${exam.id}/results`, classTeacher))
    await ok(call(sheet(maple, first), classTeacher, { version: 1, marks: marks(maple, 64.5, 20) }))
    await ok(
      call(sheet(maple, second), classTeacher, { version: 0, marks: marks(maple, 33, 'absent') }),
    )
    await fails(403, publish(classTeacher, 1))
    assert.deepEqual(await ok(publish(a, 1)), { issue: 1 })
    assert.deepEqual(await ok(publish(a, 1)), { issue: 1 })
    const issued = await results(classTeacher)
    const [top, low] = issued.cards
    assert.equal(top.total, 97.5)
    assert.equal(top.percent, 75)
    assert.equal(top.grade, 'A')
    assert.ok(top.passed && top.attendance.days === 1)
    assert.deepEqual([low.passed, low.grade, low.papers[1].absent], [false, 'F', true])
    assert.equal((await results(stranger)).cards.length, 0)
    const late = { version: 2, marks: marks(maple, 70, 20) }
    await fails(409, call(sheet(maple, first), classTeacher, late), /published/)
    const bands = [
      { minimum: 0, grade: 'Z' },
      { minimum: 10, grade: 'Y' },
    ]
    await ok(call('erp/grades', a, { version: 2, bands }))
    assert.deepEqual(await results(classTeacher), issued)

    await ok(call(`erp/exams/${exam.id}/withdraw`, a, { version: 2 }))
    await ok(call(`erp/exams/${exam.id}/withdraw`, a, { version: 2 }))
    await ok(call(sheet(maple, first), classTeacher, late))
    assert.deepEqual(await ok(publish(a, 3)), { issue: 2 })
    const reissued = await own(a, maple)
    assert.deepEqual([reissued[0].total, reissued[0].grade], [103, 'Y'])

    const other = (await exams(b)).find((x) => x.id === exam.id)
    assert.deepEqual(
      [other.published, other.sheets.find((s) => s.sectionId === cedar.section.id).entered],
      [false, 0],
    )
    await ok(call(sheet(cedar, first), b, { version: 0, marks: marks(cedar, 80, 73) }))
    await ok(call(sheet(cedar, second), b, { version: 0, marks: marks(cedar, 50, 45) }))
    await ok(publish(b, 1))
    assert.deepEqual(
      (await own(b, cedar)).map((c) => [c.percent, c.grade]),
      [
        [100, 'A1'],
        [90.8, 'A2'],
      ],
    )
  })

  await t.test('Database rules protect marks and report cards', async () => {
    const as = (user, statement) =>
      scoped(db, { school: 'maple', user }, (tx) => tx.execute(statement))
    const denied = (user, statement) =>
      assert.rejects(as(user, statement), (e) => (e.cause ?? e).code === '42501')
    await denied('staff-maple', sql`UPDATE campus.report_cards SET card='{}'`)
    await denied('staff-maple', sql`DELETE FROM campus.exam_marks`)
    await denied(
      'classteacher',
      sql`INSERT INTO campus.report_cards(school_id,exam_id,issue,enrolment_id,section_id,card,actor)
        VALUES('maple',${exam.id},9,${maple.pupils[0]},${maple.section.id},'{}','classteacher')`,
    )
    // Published marks stay fixed even for an administrator's direct update.
    assert.equal((await as('staff-maple', sql`UPDATE campus.exam_marks SET marks=1`)).rowCount, 0)
    const cards = await as(
      'staff-maple',
      sql`SELECT issue FROM campus.report_cards WHERE section_id=${maple.section.id} ORDER BY issue`,
    )
    assert.deepEqual(
      cards.rows.map((r) => r.issue),
      [1, 1, 2, 2],
    )
    const visible = await as('mathsteacher', sql`SELECT DISTINCT paper_id FROM campus.exam_marks`)
    assert.deepEqual(visible.rows, [{ paper_id: first.id }])
    assert.equal((await as('stranger', sql`SELECT 1 FROM campus.exam_marks`)).rows.length, 0)
    assert.equal((await db.execute(sql`SELECT * FROM campus.report_cards`)).rows.length, 0)
    await assert.rejects(
      worker.execute(sql`SELECT * FROM campus.report_cards`),
      (e) => e.cause?.code === '42501',
    )
  })
}
