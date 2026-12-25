import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { onlineLearningTests } from './online-learning-checks.mjs'
import { courseTests } from './course-checks.mjs'
import { homeworkTests } from './homework-checks.mjs'
import { aiTests } from './ai-checks.mjs'
import { libraryTests } from './library-checks.mjs'

const dates = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' })
const today = dates.format(new Date())
const year = Number(today.slice(0, 4)) - (Number(today.slice(5, 7)) < 4 ? 1 : 0)
const shift = (day, count) =>
  new Date(Date.parse(day + 'T00:00:00Z') + count * 86400000).toISOString().slice(0, 10)
const weekday = (day) => new Date(day + 'T00:00:00Z').getUTCDay() || 7

// Runs after the portal checks, which leave two students in section DAY of each school.
export async function learningTests({ t, call, read, a, b, db, scoped, sql, url, clean }) {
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
    const pupils = students
      .filter((s) => s.placement?.sectionId === section.id)
      .sort((x, y) => x.placement.roll - y.placement.roll)
    // The same usernames are used in both schools.
    const s = { token, school, section, child: pupils[0], other: pupils[1] }
    s.teacher = await member(token, school, 'lmsteacher', 'Education User')
    s.outsider = await member(token, school, 'lmsoutsider', 'Education User')
    s.creator = await member(token, school, 'lmscreator', 'Course Creator')
    s.evaluator = await member(token, school, 'lmsevaluator', 'Batch Evaluator')
    s.pupil = await member(token, school, 'lmspupil', 'Student')
    s.parent = await member(token, school, 'lmsparent', 'Parent')
    const change = (body) =>
      ok(call('erp/students/' + s.child.studentId, token, { requestId: randomUUID(), ...body }))
    const { login } = await ok(call('erp/students/' + s.child.studentId, token))
    if (login) await change({ action: 'portal', guardianId: null, login: null, current: login })
    await change({ action: 'portal', guardianId: null, login: 'lmspupil', current: null })
    const contact = { name: 'Learning Guardian', phone: '', email: '', relationship: 'Uncle' }
    const { guardians } = await change({ action: 'create', ...contact })
    const guardian = guardians.find((g) => g.name === contact.name)
    const link = { guardianId: guardian.id, relationship: 'Uncle' }
    await change({
      action: 'relationship',
      ...link,
      linkVersion: guardian.linkVersion,
      status: 'Verified',
    })
    await change({ action: 'portal', guardianId: guardian.id, login: 'lmsparent', current: null })
    schools.push(s)
  }
  const [maple, cedar] = schools

  await t.test('Classes and dated lectures come from the timetable', async () => {
    for (const s of schools) {
      const before = await ok(call('learning/teaching', s.teacher))
      assert.deepEqual([before.classes, before.lectures, before.work], [[], [], []])
      const setup = await ok(call('erp/school-day', s.token))
      // The same subject ID is used in both schools.
      s.subject = maple.subject ?? randomUUID()
      const subject = { id: s.subject, name: 'Learning Science', active: true, version: 0 }
      await ok(call('erp/subjects', s.token, subject))
      const { lessons } = await ok(call('erp/timetable?year=' + year, s.token))
      s.period = setup.periods.at(-1).number
      const set = async (day, teacher) => {
        const old = lessons.find(
          (x) => x.sectionId === s.section.id && x.weekday === day && x.period === s.period,
        )
        const lesson = { subjectId: s.subject, teacher, roomId: null }
        const slot = { weekday: day, period: s.period, stamp: old?.stamp ?? null, lesson }
        await ok(call('erp/timetable/' + s.section.id, s.token, slot))
      }
      for (const day of setup.days) await set(day, 'lmsteacher')
      const home = await ok(call('learning/teaching', s.teacher))
      assert.equal(home.classes.length, 1)
      const [card] = home.classes
      assert.equal(card.subject, 'Learning Science')
      assert.deepEqual([card.mine, card.students, card.lessons], [true, 2, 0])
      assert.deepEqual(card.teachers, ['lmsteacher name'])
      assert.ok(card.next.day >= today)
      const closed =
        !setup.days.includes(weekday(today)) || setup.holidays.some((h) => h.day === today)
      assert.equal(home.lectures.length, closed ? 0 : 1)
      assert.equal(!!home.closed, closed)

      s.path = `learning/classes/${s.section.id}/${s.subject}`
      const detail = await ok(call(s.path, s.teacher))
      const monday = shift(today, 1 - weekday(today))
      assert.equal(detail.week.monday, monday)
      const open = setup.days
        .map((day) => shift(monday, day - 1))
        .filter((day) => !setup.holidays.some((h) => h.day === day))
      assert.deepEqual(detail.week.lectures.map((x) => x.day).sort(), open.sort())
      assert.deepEqual([detail.teach, detail.author, detail.mark], [true, true, true])
      assert.equal(detail.roster.length, 2)
      s.days = setup.days
      s.holidays = setup.holidays

      await fails(404, call(s.path, s.outsider))
      assert.ok((await ok(call('learning/teaching', s.token))).classes.length >= 1)
      await fails(403, call('learning/teaching', s.pupil))
      await fails(403, call('learning/students', s.teacher))
    }
    await fails(404, call(maple.path, cedar.teacher))
  })

  await t.test('Teachers of the subject share units and lessons', async () => {
    const unit = { id: randomUUID(), title: 'Light' }
    const lesson = { id: randomUUID(), title: 'Shadows', body: 'Light travels straight.', link: '' }
    for (const s of schools) {
      const at = { sectionId: s.section.id, subjectId: s.subject }
      s.unit = { ...unit, ...at, version: 0 }
      await fails(403, call('learning/units', s.outsider, s.unit))
      await fails(403, call('learning/units', s.evaluator, s.unit))
      for (let i = 0; i < 2; i++) await ok(call('learning/units', s.teacher, s.unit))
      await fails(409, call('learning/units', s.teacher, { ...s.unit, title: 'Other' }), /changed/)
      s.lesson = { ...lesson, unitId: unit.id, published: false, version: 0 }
      for (let i = 0; i < 2; i++) await ok(call('learning/lessons', s.teacher, s.lesson))
      await fails(403, call('learning/lessons', s.outsider, { ...s.lesson, version: 1 }))
      for (const link of ['http://example.com/a', 'javascript:alert(1)', 'https://nodot'])
        await fails(400, call('learning/lessons', s.teacher, { ...s.lesson, version: 1, link }))
      const empty = { ...s.lesson, id: randomUUID(), title: 'Empty', body: '', published: true }
      await fails(400, call('learning/lessons', s.teacher, empty), /link or a file/)

      // A draft stays hidden from the student.
      s.student = 'learning/students/' + s.child.studentId
      const course = `${s.student}/subjects/${s.subject}`
      assert.deepEqual((await ok(call(course, s.pupil))).units, [])
      await fails(404, call(`${s.student}/lessons/${lesson.id}`, s.pupil, { done: true }))
      await ok(call('learning/lessons', s.creator, { ...s.lesson, published: true, version: 1 }))
      await fails(
        409,
        call('learning/lessons', s.teacher, { ...s.lesson, version: 1, title: 'Late' }),
        /changed/,
      )
      const second = { ...s.lesson, id: randomUUID(), title: 'Mirrors', published: true }
      await ok(call('learning/lessons', s.teacher, second))
      await ok(call('learning/move', s.teacher, { kind: 'lesson', id: second.id, direction: 'up' }))
      const { units } = await ok(call(course, s.pupil))
      assert.deepEqual(
        units[0].lessons.map((x) => x.title),
        ['Mirrors', 'Shadows'],
      )
      const up = { kind: 'lesson', id: second.id, direction: 'up' }
      await ok(call('learning/move', s.teacher, up))
      await fails(403, call('learning/move', s.outsider, up))

      const remove = (kind, id, version) => ({ kind, id, version })
      await fails(409, call('learning/remove', s.teacher, remove('unit', unit.id, 1)), /lessons/)
      for (let i = 0; i < 2; i++)
        await ok(call('learning/remove', s.teacher, remove('lesson', second.id, 1)))

      const finish = `${s.student}/lessons/${lesson.id}`
      await fails(403, call(finish, s.parent, { done: true }))
      for (let i = 0; i < 2; i++) await ok(call(finish, s.pupil, { done: true }))
      const [subject] = (await ok(call(s.student, s.parent))).subjects.filter(
        (x) => x.subjectId === s.subject,
      )
      assert.deepEqual([subject.lessons, subject.finished], [1, 1])
      const { roster } = await ok(call(s.path, s.teacher))
      assert.deepEqual(
        roster.map((x) => x.finished),
        [1, 0],
      )
      await fails(
        409,
        call('learning/remove', s.teacher, remove('lesson', lesson.id, 2)),
        /already uses/,
      )
    }
    await fails(404, call('learning/students/' + maple.child.studentId, cedar.pupil))
    await fails(404, call('learning/students/' + maple.other.studentId, maple.pupil))
  })

  await t.test('A teacher records what a lecture covered', async () => {
    for (const s of schools) {
      // The next open school day in this academic year, or the last one before today.
      const open = (day) => s.days.includes(weekday(day)) && !s.holidays.some((h) => h.day === day)
      const range = Array.from({ length: 15 }, (_, i) => i)
      const days = [...range.map((i) => shift(today, i)), ...range.map((i) => shift(today, -i))]
      const inYear = (d) => d >= `${year}-04-01` && d <= `${year + 1}-03-31`
      const day = days.find((d) => open(d) && inYear(d))
      const lecture = {
        sectionId: s.section.id,
        subjectId: s.subject,
        day,
        period: s.period,
        lessonId: s.lesson.id,
        topic: 'How shadows form',
        note: 'Bring a torch.',
        version: 0,
      }
      await fails(403, call('learning/lectures', s.outsider, lecture))
      await fails(403, call('learning/lectures', s.creator, lecture))
      await fails(400, call('learning/lectures', s.teacher, { ...lecture, lessonId: randomUUID() }))
      const gap = s.period === 1 ? 2 : s.period - 1
      const { lessons } = await ok(call('erp/timetable?year=' + year, s.token))
      if (!lessons.some((x) => x.period === gap && x.subjectId === s.subject))
        await fails(
          409,
          call('learning/lectures', s.teacher, { ...lecture, period: gap }),
          /timetable/,
        )
      const closed = days.find((d) => !open(d) && inYear(d))
      if (closed)
        await fails(409, call('learning/lectures', s.teacher, { ...lecture, day: closed }))
      for (let i = 0; i < 2; i++) await ok(call('learning/lectures', s.teacher, lecture))
      await fails(
        409,
        call('learning/lectures', s.teacher, { ...lecture, topic: 'Stale' }),
        /changed/,
      )
      const { week } = await ok(call(`${s.student}?week=${day}`, s.pupil))
      const seen = week.lectures.find((x) => x.day === day && x.subjectId === s.subject)
      assert.equal(seen.topic, lecture.topic)
      assert.equal(seen.lessonId, s.lesson.id)
      assert.equal(seen.teacher, 'lmsteacher name')
    }
  })

  await t.test('An assignment is set, answered and marked', async () => {
    const id = randomUUID()
    for (const s of schools) {
      const work = {
        id,
        sectionId: s.section.id,
        subjectId: s.subject,
        kind: 'Assignment',
        title: 'Draw a shadow',
        instructions: 'Use a torch.',
        due: today,
        maximum: 10,
        questions: [],
        published: false,
        version: 0,
      }
      await fails(403, call('learning/work', s.outsider, work))
      await fails(403, call('learning/work', s.evaluator, work))
      await fails(400, call('learning/work', s.teacher, { ...work, due: shift(today, -1) }), /due/)
      await fails(400, call('learning/work', s.teacher, { ...work, kind: 'Quiz' }), /question/)
      await ok(call('learning/work', s.teacher, work))
      const task = `${s.student}/work/${id}`
      await fails(404, call(task, s.pupil))
      for (let i = 0; i < 2; i++)
        await ok(call('learning/work', s.teacher, { ...work, published: true, version: 1 }))
      const answer = { body: 'My drawing', link: '', answers: [], version: 0 }
      await fails(403, call(task, s.parent, answer))
      await fails(400, call(task, s.pupil, { ...answer, body: '' }), /answer/)
      for (let i = 0; i < 2; i++) await ok(call(task, s.pupil, answer))
      await fails(409, call(task, s.pupil, { ...answer, body: 'Stale' }), /changed/)
      await ok(call(task, s.pupil, { ...answer, body: 'Better drawing', version: 1 }))
      await fails(
        409,
        call('learning/work', s.teacher, { ...work, published: true, maximum: 20, version: 2 }),
        /already answered/,
      )
      const home = await ok(call('learning/teaching', s.teacher))
      const row = home.work.find((x) => x.id === id)
      assert.deepEqual([row.students, row.submitted, row.toMark], [2, 1, 1])
      await fails(404, call('learning/work/' + id, s.outsider))
      await fails(404, call('learning/work/' + id, s.creator))
      const { roster } = await ok(call('learning/work/' + id, s.evaluator))
      assert.equal(roster[0].submission.body, 'Better drawing')
      assert.equal(roster[1].submission, null)

      const marks = { enrolmentId: s.child.id, marks: 8.5, feedback: 'Clear work.', version: 2 }
      const path = `learning/work/${id}/marks`
      await fails(404, call(path, s.outsider, marks))
      await fails(400, call(path, s.teacher, { ...marks, marks: 11 }), /more than 10/)
      await fails(409, call(path, s.teacher, { ...marks, version: 1 }), /changed/)
      await fails(404, call(path, s.teacher, { ...marks, enrolmentId: s.other.id }))
      for (let i = 0; i < 2; i++) await ok(call(path, s.evaluator, marks))
      const result = await ok(call(task, s.parent))
      assert.equal(result.marks, 8.5)
      assert.equal(result.submission.feedback, 'Clear work.')
      await fails(409, call(task, s.pupil, { ...answer, body: 'More', version: 3 }), /marked/)
      const remove = { kind: 'work', id, version: 2 }
      await fails(409, call('learning/remove', s.teacher, remove), /already answered/)
    }
  })

  await t.test('A quiz marks itself and keeps its answers until it closes', async () => {
    for (const s of schools) {
      const id = randomUUID()
      const questions = [
        { prompt: 'Light travels in', options: ['Curves', 'Straight lines'], answer: 1, marks: 2 },
        { prompt: 'A mirror', options: ['Reflects', 'Absorbs', 'Bends'], answer: 0, marks: 3 },
      ]
      const quiz = {
        id,
        sectionId: s.section.id,
        subjectId: s.subject,
        kind: 'Quiz',
        title: 'Light check',
        instructions: '',
        due: today,
        maximum: 1,
        questions,
        published: true,
        version: 0,
      }
      const wrong = [{ ...questions[0], answer: 4 }]
      await fails(400, call('learning/work', s.teacher, { ...quiz, questions: wrong }))
      await ok(call('learning/work', s.teacher, quiz))
      const task = `${s.student}/work/${id}`
      const open = await ok(call(task, s.pupil))
      assert.equal(open.maximum, 5)
      assert.ok(open.questions.every((q) => q.answer === null))
      const answer = { body: '', link: '', answers: [1, null], version: 0 }
      await fails(400, call(task, s.pupil, { ...answer, answers: [1] }))
      for (let i = 0; i < 2; i++) await ok(call(task, s.pupil, answer))
      await fails(409, call(task, s.pupil, { ...answer, answers: [1, 0] }), /already answered/)
      const seen = await ok(call(task, s.pupil))
      assert.equal(seen.marks, 2)
      // Classmates may still be answering, so the correct choices stay hidden today.
      assert.ok(seen.questions.every((q) => q.answer === null))
      s.quiz = id
      const { roster } = await ok(call(s.path, s.teacher))
      assert.deepEqual([roster[0].submitted, roster[0].percent], [2, 62.5])
    }
  })

  await t.test('The database keeps the same boundaries', async () => {
    const as = (user, statement, school = 'maple') =>
      scoped(db, { school, user }, (tx) => tx.execute(sql.raw(statement)))
    const count = async (user, table, school) =>
      (await as(user, `SELECT count(*)::int AS n FROM campus.${table}`, school)).rows[0].n
    const tables = ['units', 'lessons', 'lectures', 'progress', 'work', 'submissions']
    for (const name of tables) {
      assert.ok(await count('lmsteacher', 'learning_' + name), name)
      assert.equal(await count('lmspupil', 'learning_' + name), 0, name)
      assert.equal(await count('lmsparent', 'learning_' + name), 0, name)
      const other = `SELECT count(*)::int AS n FROM campus.learning_${name} WHERE school_id='cedar'`
      assert.equal((await as('lmsteacher', other)).rows[0].n, 0, name)
    }
    for (const user of ['lmsoutsider', 'lmscreator']) {
      assert.equal(await count(user, 'learning_work'), 0)
      assert.equal(await count(user, 'learning_submissions'), 0)
    }
    const forged = `UPDATE campus.learning_submissions SET marks=10,marked_by='lmspupil'`
    assert.equal((await as('lmspupil', forged)).rowCount, 0)
    const insert = `INSERT INTO campus.learning_work(school_id,id,section_id,subject_id,kind,title,due,maximum,actor)
      VALUES('maple',gen_random_uuid(),'${maple.section.id}','${maple.subject}','Assignment','Direct','${today}',5,'lmsoutsider')`
    await assert.rejects(as('lmsoutsider', insert), (e) => (e.cause ?? e).code === '42501')
    const direct = `SELECT campus.submit_work('${maple.child.studentId}','${maple.quiz}','','','[1,0]','{}',0) AS r`
    assert.equal((await as('lmsparent', direct)).rows[0].r, 'Denied')
    const hidden = `SELECT campus.learner_record('${maple.other.studentId}','${today}') AS r`
    assert.equal((await as('lmspupil', hidden)).rows[0]?.r ?? null, null)
  })

  await t.test('A timetable change moves access to the new teacher', async () => {
    const { lessons } = await ok(call('erp/timetable?year=' + year, a))
    for (const x of lessons.filter((l) => l.subjectId === maple.subject)) {
      const lesson = { subjectId: x.subjectId, teacher: 'lmsoutsider', roomId: null }
      const slot = { weekday: x.weekday, period: x.period, stamp: x.stamp, lesson }
      await ok(call('erp/timetable/' + x.sectionId, a, slot))
    }
    assert.deepEqual((await ok(call('learning/teaching', maple.teacher))).classes, [])
    await fails(404, call(maple.path, maple.teacher))
    const { units, roster } = await ok(call(maple.path, maple.outsider))
    assert.equal(units[0].lessons.length, 1)
    assert.equal(roster[0].submitted, 2)
    assert.equal((await ok(call('learning/teaching', cedar.teacher))).classes.length, 1)
  })

  // The maple timetable now names the other teacher.
  const { teacher, outsider } = maple
  Object.assign(maple, { teacher: outsider, outsider: teacher, login: 'lmsoutsider' })
  cedar.login = 'lmsteacher'
  const shared = { t, call, ok, fails, db, scoped, sql, url, clean }
  await homeworkTests({ ...shared, schools, today })
  await onlineLearningTests({ ...shared, schools, year, today, shift })
  await courseTests({ ...shared, schools, today, shift })
  await libraryTests({ ...shared, schools })
  await aiTests({ ...shared, schools, today, shift })
}
