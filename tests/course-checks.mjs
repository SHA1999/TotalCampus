import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { courseReach } from '../packages/contracts/dist/index.js'

const film = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(500)])
const page = Buffer.from('%PDF-1.4\n%%EOF\n')
const picture = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(60),
])

// Mandatory and optional courses, their videos, slides and questions, and who is behind.
export async function courseTests({
  t,
  call,
  ok,
  fails,
  db,
  scoped,
  sql,
  url,
  schools,
  today,
  shift,
}) {
  const owner = new pg.Client({
    host: '127.0.0.1',
    port: Number(process.env.TC_DB_PORT),
    database: JSON.parse(readFileSync(join(process.env.TC_HOME, 'api.json'))).database,
    user: 'tc_owner',
    password: readFileSync(join(process.env.TC_HOME, 'owner.key'), 'utf8').trim(),
  })
  await owner.connect()
  const upload = async (token, name, bytes, id = randomUUID()) => {
    await ok(call('learning/files', token, { id, name, bytes: bytes.length }))
    const res = await fetch(`${url}/learning/files/${id}/parts/0`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + token },
      body: bytes,
    })
    assert.equal(res.status, 201)
    return id
  }
  const question = (id, at = null) => ({
    id,
    kind: 'Question',
    prompt: 'Is this message safe?',
    options: ['Yes', 'No'],
    answer: 1,
    why: 'It asks for a password.',
    at,
  })
  // The same IDs are used in both schools.
  const ids = Object.fromEntries(
    ['course', 'unit', 'video', 'slides', 'read', 'slide', 'q1', 'q2'].map((x) => [
      x,
      randomUUID(),
    ]),
  )
  const [maple, cedar] = schools
  const card = async (s, token = s.pupil) =>
    (await ok(call(s.student + '/courses', token))).find((x) => x.id === ids.course)

  try {
    await t.test('Teachers write lessons with videos, slides and questions', async () => {
      for (const s of schools) {
        const grade = s.section.grade
        const course = {
          id: ids.course,
          title: 'Stay safe online',
          summary: 'Keep your accounts safe.',
          firstGrade: grade,
          lastGrade: grade,
          published: false,
          questions: [],
          pass: 60,
          required: true,
          due: shift(today, 7),
          sectionIds: null,
          inOrder: true,
          category: 'Safety',
          outcomes: ['Spot an unsafe message'],
          coverId: null,
          version: 0,
        }
        const save = (fields, token = s.teacher) =>
          call('learning/courses', token, { ...course, ...fields })
        await fails(400, save({ required: false }))
        await fails(400, save({ due: shift(today, -1) }), /has not passed/)
        await fails(400, save({ sectionIds: [randomUUID()] }), /sections/)
        await fails(400, save({ outcomes: ['x'] }))
        await fails(403, save({}, s.pupil))
        await fails(403, save({}, s.evaluator))
        const cover = await upload(s.teacher, 'Cover.png', picture)
        await fails(400, save({ coverId: randomUUID() }), /cover/)
        await fails(400, save({ coverId: cover }, s.creator), /cover/)
        for (let i = 0; i < 2; i++) await ok(save({ coverId: cover }))
        await fails(409, save({ coverId: cover, title: 'Other' }), /changed/)
        await fails(403, save({ coverId: cover, version: 1 }, s.outsider))
        s.training = { ...course, coverId: cover, version: 1 }
        await ok(
          call('learning/units', s.teacher, {
            id: ids.unit,
            title: 'Messages',
            courseId: course.id,
            version: 0,
          }),
        )

        const movie = await upload(s.teacher, 'Messages.mp4', film)
        const deck = await upload(s.teacher, 'Deck.pdf', page)
        const base = { unitId: ids.unit, body: '', link: '', files: [], version: 0 }
        const lesson = (fields) => ({ ...base, id: randomUUID(), published: true, ...fields })
        const send = (fields, token = s.teacher) => call('learning/lessons', token, lesson(fields))
        await fails(400, send({ title: 'Film', kind: 'Video' }), /Add a video/)
        await fails(400, send({ title: 'Deck', kind: 'Slides' }), /Add a slide/)
        await fails(400, send({ title: 'Film', kind: 'Video', mediaId: movie }), /finish uploading/)
        await fails(
          400,
          send({ title: 'Film', kind: 'Video', mediaId: deck, files: [deck] }),
          /MP4/,
        )
        await fails(
          400,
          send({ title: 'Deck', kind: 'Slides', mediaId: movie, files: [movie] }),
          /PDF/,
        )
        await fails(400, send({ title: 'Deck', kind: 'Slides', steps: [{ kind: 'Slide' }] }))
        await fails(
          400,
          send({ title: 'Read', body: 'x', steps: [{ ...question(ids.q1), answer: 5 }] }),
        )
        // A lesson of a subject stays a page.
        await fails(
          400,
          send({ title: 'Film', unitId: s.unit.id, kind: 'Video', link: 'https://example.com/a' }),
          /belong in a course/,
        )
        const lessons = [
          {
            id: ids.video,
            title: 'Unsafe messages',
            kind: 'Video',
            minutes: 4,
            mediaId: movie,
            files: [movie],
            steps: [question(ids.q1, 30)],
          },
          {
            id: ids.slides,
            title: 'Strong passwords',
            kind: 'Slides',
            minutes: 6,
            steps: [
              {
                id: ids.slide,
                kind: 'Slide',
                title: 'Three words',
                body: '',
                fileId: null,
                look: 'Green',
              },
              question(ids.q2),
            ],
          },
          { id: ids.read, title: 'Who to tell', body: 'Tell a teacher.' },
        ]
        for (const x of lessons) for (let i = 0; i < 2; i++) await ok(send(x))
        await fails(403, send({ ...lessons[2], version: 1 }, s.outsider))
        const open = await ok(call('learning/courses/' + course.id, s.teacher))
        assert.deepEqual(
          open.units[0].lessons.map((x) => [x.kind, x.minutes, x.steps.length]),
          [
            ['Video', 4, 1],
            ['Slides', 6, 2],
            ['Page', null, 0],
          ],
        )
        assert.equal(open.minutes, 10)
        assert.ok(open.sections.some((x) => x.id === s.section.id))
        assert.equal(await card(s), undefined)
      }
      await fails(404, call('learning/courses/' + randomUUID(), cedar.teacher))
    })

    await t.test('A mandatory course reaches the chosen students and keeps its order', async () => {
      for (const s of schools) {
        const save = (fields) => call('learning/courses', s.teacher, { ...s.training, ...fields })
        // For no section, and then for the student's own.
        await ok(save({ published: true, sectionIds: [] }))
        assert.equal(await card(s), undefined)
        await fails(404, call(`${s.student}/courses/${ids.course}`, s.pupil))
        const chosen = { published: true, sectionIds: [s.section.id], version: 2 }
        for (let i = 0; i < 2; i++) await ok(save(chosen))
        s.training = { ...s.training, ...chosen, version: 3 }
        const mine = await card(s)
        assert.deepEqual(
          [mine.required, mine.due, mine.late, mine.lessons, mine.videos, mine.slides, mine.joined],
          [true, shift(today, 7), false, 3, 1, 1, null],
        )
        const shown = await fetch(`${url}/${mine.cover}`)
        assert.equal(shown.headers.get('content-type'), 'image/png')

        const learners = `learning/courses/${ids.course}/learners`
        const { rows, total } = await ok(call(learners, s.teacher))
        assert.ok(total >= 2)
        assert.ok(rows.every((x) => x.status === 'Not started' && x.finished === 0))
        assert.deepEqual(await ok(call(learners, s.outsider)), { rows: [], total: 0 })
        await fails(403, call(learners, s.pupil))
        await fails(400, call(learners + '?size=500', s.teacher))
        assert.equal((await ok(call(learners + '?size=1&page=1', s.teacher))).rows.length, 1)

        const path = `${s.student}/courses/${ids.course}`
        const [first, second] = (await ok(call(path, s.pupil))).units[0].lessons
        assert.equal(first.locked, false)
        assert.deepEqual([first.steps[0].answer, first.steps[0].why], [null, undefined])
        // A locked lesson shows its title only.
        assert.deepEqual(
          [second.title, second.locked, second.steps],
          ['Strong passwords', true, []],
        )
        const at = (id, rest = '') => `${s.student}/lessons/${id}${rest}`
        const done = { done: true }
        await fails(409, call(at(ids.slides), s.pupil, done), /before this one/)
        await fails(404, call(at(ids.slides, '/place'), s.pupil, { place: '1', percent: 100 }))
        await fails(404, call(at(ids.slides, '/answer'), s.pupil, { stepId: ids.q2, choice: 1 }))
        await fails(409, call(at(ids.video), s.pupil, done), /every question/)

        const answer = (choice, token = s.pupil) =>
          call(at(ids.video, '/answer'), token, { stepId: ids.q1, choice })
        await fails(403, answer(1, s.parent))
        await fails(400, answer(9))
        await fails(404, call(at(ids.video, '/answer'), s.pupil, { stepId: ids.q2, choice: 1 }))
        assert.deepEqual(await ok(answer(0)), { right: false })
        const right = { right: true, answer: 1, why: 'It asks for a password.' }
        for (let i = 0; i < 2; i++) assert.deepEqual(await ok(answer(1)), right)
        // A right answer is never lost.
        assert.deepEqual(await ok(answer(0)), { right: false })
        await fails(409, call(at(ids.video), s.pupil, done), /whole lesson/)

        const keep = (place, percent, token = s.pupil) =>
          call(at(ids.video, '/place'), token, { place, percent })
        await fails(403, keep('9', 9, s.parent))
        await fails(400, keep('9', 101))
        for (const [place, percent] of [
          ['200', 95],
          ['12', 5],
          ['', 0],
        ])
          await ok(keep(place, percent))
        const [seen] = (await ok(call(path, s.parent))).units[0].lessons
        assert.deepEqual([seen.place, seen.seen, seen.steps[0].done], ['12', 95, true])
        for (let i = 0; i < 2; i++) await ok(call(at(ids.video), s.pupil, done))
        const started = await ok(call(learners + '?status=In%20progress', s.teacher))
        assert.deepEqual([started.total, started.rows[0].finished], [1, 1])

        await ok(call(at(ids.slides, '/answer'), s.pupil, { stepId: ids.q2, choice: 1 }))
        await ok(call(at(ids.slides, '/place'), s.pupil, { place: '1', percent: 100 }))
        await ok(call(at(ids.slides), s.pupil, done))
        assert.equal((await card(s)).certificate, null)

        // One day late, for the student and in the teacher's list.
        await owner.query(
          'UPDATE campus.learning_courses SET due=$3 WHERE school_id=$1 AND id=$2',
          [s.school, ids.course, shift(today, -1)],
        )
        assert.equal((await card(s)).late, true)
        const behind = await ok(call(learners + '?status=Overdue', s.teacher))
        assert.equal(behind.total, total)
        assert.equal((await ok(call('learning/courses/' + ids.course, s.teacher))).overdue, total)
        // A date that has passed stays when something else changes.
        await ok(save({ due: shift(today, -1), summary: 'Changed' }))

        // Without a final test, the last lesson brings the certificate.
        await ok(call(at(ids.read), s.pupil, done))
        const passed = await card(s, s.parent)
        assert.equal(passed.certificate.course, 'Stay safe online')
        const [row] = (await ok(call(learners + '?status=Completed', s.teacher))).rows
        assert.deepEqual(
          [row.finished, row.late, row.certificate],
          [3, true, passed.certificate.code],
        )
        const open = await ok(call('learning/courses/' + ids.course, s.teacher))
        assert.deepEqual([open.learners, open.completed, open.overdue], [total, 1, total - 1])
      }
    })

    await t.test('A course can be for a section of next year', async () => {
      for (const s of schools) {
        const { year, grade, name } = s.section
        // Next year's section has the same class and name as the one of this year.
        const next = { id: randomUUID(), year: year + 1, grade, name, capacity: 5 }
        const past = { ...next, id: randomUUID(), year: year - 1 }
        for (const x of [next, past]) await ok(call('erp/sections', s.token, x))
        const path = 'learning/courses/' + ids.course
        const course = await ok(call(path, s.teacher))
        const listed = course.sections.filter((x) => x.grade === grade && x.name === name)
        assert.deepEqual(
          listed.map((x) => [x.id, x.year]),
          [
            [s.section.id, year],
            [next.id, year + 1],
          ],
        )
        assert.ok(!course.sections.some((x) => x.id === past.id))
        const inSection = course.sizes.find((x) => x.sectionId === s.section.id).students
        assert.ok(inSection > 0)
        assert.deepEqual(courseReach(course, [s.section.id]).students, inSection)
        const save = (sectionIds, version) =>
          call('learning/courses', s.teacher, { ...s.training, due: null, sectionIds, version })
        await ok(save([next.id], course.version))
        const saved = await ok(call(path, s.teacher))
        assert.deepEqual(saved.sectionIds, [next.id])

        // `other` never opened the course, so only the class and section decide.
        const takes = async () => {
          const { rows } = await owner.query('SELECT campus.takes_course($1,$2,$3) AS ok', [
            s.other.studentId,
            grade,
            ids.course,
          ])
          return rows[0].ok
        }
        await owner.query('BEGIN')
        try {
          await owner.query("SELECT set_config('tc.school_id',$1,true)", [s.school])
          assert.equal(await takes(), false)
          // The same student, admitted to next year's section. Undone below.
          await owner.query('SET LOCAL session_replication_role=replica')
          const moved = await owner.query(
            `WITH e AS (UPDATE campus.annual_enrolments SET year=$3 WHERE school_id=$1 AND student_id=$2 AND active RETURNING id)
            UPDATE campus.placements p SET section_id=$4 FROM e WHERE p.school_id=$1 AND p.enrolment_id=e.id`,
            [s.school, s.other.studentId, year + 1, next.id],
          )
          assert.equal(moved.rowCount, 1)
          assert.equal(await takes(), true)
          // The form counts the moved student, and warns while only this year's section is chosen.
          await owner.query("SELECT set_config('tc.user_id',$1,true)", [s.login])
          const { rows: sizes } = await owner.query(
            'SELECT year,grade,section AS "sectionId",students FROM campus.class_sizes()',
          )
          const now = { ...course, sizes }
          assert.deepEqual(courseReach(now, [s.section.id]), {
            students: inSection - 1,
            leftOut: [{ year: year + 1, grade, students: 1 }],
          })
          assert.deepEqual(courseReach(now, [next.id]), { students: 1, leftOut: [] })
          assert.deepEqual(courseReach(now, [s.section.id, next.id]), {
            students: inSection,
            leftOut: [],
          })
          assert.ok(courseReach(now, null).students >= inSection)
        } finally {
          await owner.query('ROLLBACK')
        }
        await ok(save([s.section.id], saved.version))
      }
    })

    await t.test('Direct queries keep course records private', async () => {
      const as = (user, statement) =>
        scoped(db, { school: 'maple', user }, (tx) => tx.execute(sql.raw(statement)))
      const denied = (user, statement) =>
        assert.rejects(as(user, statement), (e) => (e.cause ?? e).code === '42501')
      const count = async (user, from) =>
        (await as(user, `SELECT count(*)::int AS n FROM campus.${from}`)).rows[0].n
      assert.ok(await count(maple.login, 'learning_course_sections'))
      assert.equal(await count(maple.login, "learning_course_sections WHERE school_id='cedar'"), 0)
      const learners = `course_learners('${ids.course}')`
      assert.ok(await count(maple.login, learners))
      for (const user of ['lmspupil', 'lmsparent']) {
        assert.equal(await count(user, 'learning_course_sections'), 0)
        assert.equal(await count(user, learners), 0)
        assert.equal(await count(user, 'class_sizes()'), 0)
        await denied(user, 'SELECT * FROM campus.learning_lesson_states')
      }
      await denied(maple.login, 'SELECT * FROM campus.learning_lesson_states')
      await denied('lmspupil', `SELECT * FROM campus.course_audience('${ids.course}')`)
    })
  } finally {
    await owner.end()
  }
}
