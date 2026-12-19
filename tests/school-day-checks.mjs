import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
const shift = (days) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10)
const weekday = new Date(today + 'T00:00:00Z').getUTCDay() || 7
const everyDay = [1, 2, 3, 4, 5, 6, 7]

export async function schoolDayTests({ t, call, read, a, b, db, scoped, sql, worker }) {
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
  const setup = (token) => ok(call('erp/school-day', token))
  const staff = async (login, role) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login + ' name', active: true, password, role }
    await ok(call('crm', a, person))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const teacher = await staff('classteacher', 'Education User')
  const other = await staff('otherteacher', 'Education User')
  const cashier = await staff('cashier', 'Accounts User')

  // Two students in one class of each school, placed in this academic year's section.
  const sectionOf = async (token, name) => {
    const { students } = await read(token)
    const open = students.filter((s) => s.history.find((h) => h.active).year === null)
    const grade = open.map((s) => s.grade).find((g) => open.filter((s) => s.grade === g).length > 1)
    assert.ok(grade, 'two unplaced students in one class')
    const section = { id: randomUUID(), year, grade, name, capacity: 40 }
    await ok(call('erp/sections', token, section))
    const pupils = open.filter((s) => s.grade === grade).slice(0, 2)
    for (const [i, pupil] of pupils.entries())
      await ok(
        call(`students/${pupil.id}/placement`, token, {
          sectionId: section.id,
          roll: i + 1,
          version: 0,
        }),
      )
    return { ...section, pupils: pupils.map((p) => p.id) }
  }
  const maple = await sectionOf(a, 'DAY')
  const cedar = await sectionOf(b, 'DAY')
  const second = { id: randomUUID(), year, grade: maple.grade, name: 'DAYB', capacity: 40 }
  await ok(call('erp/sections', a, second))
  const maths = { id: randomUUID(), name: 'Mathematics', active: true, version: 0 }
  const lab = { id: randomUUID(), name: 'Science lab', capacity: 30, active: true, version: 0 }

  await t.test('Subjects, rooms, working days and holidays keep their rules', async () => {
    await ok(call('erp/subjects', a, maths))
    await ok(call('erp/subjects', a, maths))
    await ok(call('erp/subjects', b, maths))
    await ok(call('erp/rooms', a, lab))
    const again = { ...maths, id: randomUUID(), name: 'MATHEMATICS' }
    await fails(409, call('erp/subjects', a, again), /already a subject/)
    const renamed = { ...maths, name: 'Maths', version: 1 }
    await ok(call('erp/subjects', a, renamed))
    await ok(call('erp/subjects', a, renamed))
    await fails(409, call('erp/subjects', a, { ...renamed, name: 'Number work' }))
    assert.equal((await setup(b)).subjects[0].name, 'Mathematics')
    await fails(400, call('erp/rooms', a, { ...lab, id: randomUUID(), capacity: 0 }))
    await fails(400, call('erp/subjects', a, { ...maths, school: 'cedar' }))

    for (const token of [a, b]) {
      const { periods, version, days } = await setup(token)
      assert.equal(periods.length, 8)
      assert.deepEqual(days, [1, 2, 3, 4, 5, 6])
      const week = { days: everyDay, periods: periods.map((p) => ({ ...p })), version }
      for (const p of week.periods) delete p.number
      const overlapping = week.periods.with(1, { starts: '09:30', ends: '10:20' })
      await fails(
        400,
        call('erp/school-day', token, { ...week, periods: overlapping }),
        /Period 2 must start/,
      )
      await ok(call('erp/school-day', token, week))
      await ok(call('erp/school-day', token, week))
      await fails(409, call('erp/school-day', token, { ...week, days: [1] }))
    }
    const holiday = { action: 'add', day: shift(-1), name: 'Founders day' }
    await ok(call('erp/holidays', a, holiday))
    await ok(call('erp/holidays', a, holiday))
    await fails(409, call('erp/holidays', a, { ...holiday, name: 'Other' }), /Founders/)
    assert.equal((await setup(b)).holidays.length, 0)
  })

  await t.test('The timetable refuses clashes, stale edits and unsuitable staff', async () => {
    const lesson = { subjectId: maths.id, teacher: 'classteacher', roomId: lab.id }
    const slot = { weekday, period: 1, stamp: null, lesson }
    await ok(call('erp/timetable/' + maple.id, a, slot))
    await ok(call('erp/timetable/' + maple.id, a, slot))
    const path = 'erp/timetable/' + second.id
    await fails(409, call(path, a, slot), /teacher is already with/)
    const sameRoom = { ...lesson, teacher: 'otherteacher' }
    await fails(409, call(path, a, { ...slot, lesson: sameRoom }), /room is already with/)
    await ok(call(path, a, { ...slot, lesson: { ...sameRoom, roomId: null } }))
    const cashierLesson = { ...lesson, teacher: 'cashier' }
    await fails(400, call(path, a, { ...slot, period: 2, lesson: cashierLesson }), /school role/)
    await fails(400, call(path, a, { ...slot, period: 11 }), /existing period/)
    const { lessons } = await ok(call('erp/timetable?year=' + year, teacher))
    const saved = lessons.find((x) => x.sectionId === maple.id)
    const free = { ...lesson, roomId: null }
    await fails(409, call('erp/timetable/' + maple.id, a, { ...slot, lesson: free }))
    await ok(call('erp/timetable/' + maple.id, a, { ...slot, stamp: saved.stamp, lesson: free }))
    await fails(
      409,
      call('erp/timetable/' + maple.id, a, { ...slot, stamp: saved.stamp, lesson: null }),
    )
    const { periods, version } = await setup(a)
    const times = periods.map(({ starts, ends }) => ({ starts, ends }))
    const shorter = { days: everyDay.filter((d) => d !== weekday), periods: times, version }
    await fails(409, call('erp/school-day', a, shorter), /Clear it first/)
    await fails(403, call('erp/timetable/' + maple.id, teacher, slot))
    await fails(404, call('erp/timetable/' + maple.id, b, slot))
    assert.equal((await ok(call('erp/timetable?year=' + year, b))).lessons.length, 0)
  })

  const register = (section, token, day = today) =>
    ok(call(`erp/attendance/${section.id}?day=${day}`, token))
  const marks = (section, ...statuses) =>
    section.pupils.map((enrolmentId, i) => ({ enrolmentId, status: statuses[i] }))
  const save = (section, token, body, day = today) =>
    call(`erp/attendance/${section.id}/${day}`, token, body)

  await t.test('Class teachers mark only their own section', async () => {
    await fails(403, save(maple, teacher, { version: 0, marks: marks(maple, 'Present', 'Late') }))
    const assign = { teacher: 'classteacher', version: 0 }
    await fails(403, call(`erp/sections/${maple.id}/teacher`, teacher, assign))
    await ok(call(`erp/sections/${maple.id}/teacher`, a, assign))
    await ok(call(`erp/sections/${maple.id}/teacher`, a, assign))
    await fails(409, call(`erp/sections/${maple.id}/teacher`, a, { teacher: null, version: 0 }))
    const mine = await ok(call('erp/attendance', teacher))
    assert.deepEqual(
      mine.sections.map((s) => s.id),
      [maple.id],
    )
    assert.equal((await ok(call('erp/attendance', other))).sections.length, 0)
    await fails(403, call(`erp/attendance/${maple.id}?day=${today}`, other))
    await fails(403, call('erp/attendance', cashier))
    await fails(403, call('erp/school-day', cashier))
    await fails(404, call(`erp/attendance/${maple.id}?day=${today}`, b))
    await ok(save(maple, teacher, { version: 0, marks: marks(maple, 'Present', 'Absent') }))
  })

  await t.test('Registers cover the whole class and keep every correction', async () => {
    for (const [token, section] of [
      [a, maple],
      [b, cedar],
    ]) {
      const { version } = await register(section, token)
      await ok(save(section, token, { version, marks: marks(section, 'Half day', 'Absent') }))
      const late = { version: version + 1, marks: marks(section, 'Half day', 'Late') }
      assert.deepEqual(await ok(save(section, token, late)), { version: version + 2 })
      assert.deepEqual(await ok(save(section, token, late)), { version: version + 2 })
      const stale = { version, marks: marks(section, 'Present', 'Present') }
      await fails(409, save(section, token, stale))
      const now = { ...stale, version: version + 2 }
      await fails(409, save(section, token, { ...now, marks: now.marks.slice(1) }), /class list/)
      await fails(
        400,
        save(section, token, { ...now, marks: [...now.marks, now.marks[0]] }),
        /once/,
      )
      const summary = await ok(
        call(`erp/attendance/${section.id}/summary?from=${today}&to=${today}`, token),
      )
      assert.equal(summary.registers, 1)
      assert.deepEqual(
        summary.students.map((s) => s.percent),
        [50, 100],
      )
      const overview = (await ok(call('erp/attendance', token))).sections
      const counted = overview.find((s) => s.id === section.id)
      assert.ok(counted.marked && counted.counts['Half day'] === 1 && counted.counts.Late === 1)
    }
    const body = { version: 0, marks: marks(maple, 'Present', 'Present') }
    await fails(400, save(maple, a, body, shift(1)), /future date/)
    await fails(400, save(maple, a, body, `${year - 1}-12-01`), /academic year/)
    if (shift(-1) >= `${year}-04-01`) await fails(400, save(maple, a, body, shift(-1)), /Founders/)
    const marked = { action: 'add', day: today, name: 'Too late' }
    await fails(409, call('erp/holidays', a, marked), /already recorded/)
  })

  await t.test('A student who moves after the register keeps one mark that day', async () => {
    const [pupil] = maple.pupils
    const move = { sectionId: second.id, roll: 9, version: 1 }
    await ok(call(`students/${pupil}/placement`, a, move))
    assert.equal((await register(second, a)).students.length, 0)
    const old = await register(maple, teacher)
    assert.ok(old.students.some((s) => s.enrolmentId === pupil && s.status === 'Half day'))
    await ok(call(`erp/sections/${second.id}/teacher`, a, { teacher: 'otherteacher', version: 0 }))
    assert.equal((await register(second, other)).students.length, 0)
    const back = { sectionId: maple.id, roll: 1, version: 2 }
    await ok(call(`students/${pupil}/placement`, a, back))
  })

  await t.test('Approved leave shows on the register and cannot overlap', async () => {
    const leave = {
      id: randomUUID(),
      enrolmentId: maple.pupils[1],
      from: today,
      to: today,
      reason: 'Family function',
    }
    await ok(call('erp/leave', teacher, leave))
    await ok(call('erp/leave', teacher, leave))
    await fails(409, call('erp/leave', teacher, { ...leave, reason: 'Something else' }))
    await fails(409, call('erp/leave', a, { ...leave, id: randomUUID() }), /already has leave/)
    await fails(400, call('erp/leave', a, { ...leave, id: randomUUID(), to: shift(-1) }))
    await fails(403, call('erp/leave', other, { ...leave, id: randomUUID() }))
    await fails(404, call('erp/leave', b, { ...leave, id: randomUUID() }))
    assert.equal((await ok(call('erp/leave', other))).requests.length, 0)
    assert.equal((await ok(call('erp/leave', b))).requests.length, 0)
    const approve = { status: 'Approved', version: 1 }
    await ok(call('erp/leave/' + leave.id, teacher, approve))
    await ok(call('erp/leave/' + leave.id, teacher, approve))
    await fails(409, call('erp/leave/' + leave.id, a, { status: 'Rejected', version: 1 }))
    await fails(409, call('erp/leave/' + leave.id, a, { status: 'Rejected', version: 2 }))
    assert.deepEqual(
      (await register(maple, teacher)).students.map((s) => s.onLeave),
      [false, true],
    )
    await ok(call('erp/leave/' + leave.id, a, { status: 'Cancelled', version: 2 }))
    await ok(call('erp/leave', a, { ...leave, id: randomUUID() }))
  })

  await t.test('Database rules protect the school day outside the workflow', async () => {
    const as = (user, work) => scoped(db, { school: 'maple', user }, work)
    const rejected = (code, user, statement) =>
      assert.rejects(
        as(user, (tx) => tx.execute(statement)),
        (e) => (e.cause ?? e).code === code,
      )
    const holiday = (school) =>
      sql`INSERT INTO campus.holidays(school_id,day,name) VALUES(${school},'2030-01-01','Direct')`
    await rejected('42501', 'staff-maple', holiday('cedar'))
    await rejected('42501', 'classteacher', holiday('maple'))
    await rejected('42501', 'staff-maple', sql`DELETE FROM campus.attendance_marks`)
    await rejected('42501', 'staff-maple', sql`UPDATE campus.attendance_revisions SET marks='[]'`)
    const [mark] = (
      await as('classteacher', (tx) =>
        tx.execute(sql`SELECT count(*)::int AS n FROM campus.attendance_marks`),
      )
    ).rows
    assert.equal(mark.n, 2)
    const hidden = await as('otherteacher', (tx) =>
      tx.execute(
        sql`SELECT 1 FROM campus.attendance_marks UNION ALL SELECT 1 FROM campus.student_leave`,
      ),
    )
    assert.equal(hidden.rows.length, 0)
    const revisions = await as('staff-maple', (tx) =>
      tx.execute(sql`SELECT version FROM campus.attendance_revisions ORDER BY version`),
    )
    assert.deepEqual(
      revisions.rows.map((r) => r.version),
      [1, 2, 3],
    )
    const clash = sql`INSERT INTO campus.timetable_lessons(school_id,section_id,year,weekday,period,subject_id,teacher)
      VALUES('maple',${second.id},${year},${weekday},2,${maths.id},'classteacher'),('maple',${maple.id},${year},${weekday},2,${maths.id},'classteacher')`
    await rejected('23505', 'staff-maple', clash)
    assert.equal((await db.execute(sql`SELECT * FROM campus.student_leave`)).rows.length, 0)
    await assert.rejects(
      worker.execute(sql`SELECT * FROM campus.attendance_marks`),
      (e) => e.cause?.code === '42501',
    )
  })
}
