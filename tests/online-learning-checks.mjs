import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

const mib = 1024 * 1024
// The start of an MP4 file is enough for the server to recognise it.
const video = (bytes) =>
  Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), randomBytes(bytes - 12)])

// Files, online classes, discussion, timed quizzes, the question bank and self-paced courses.
export async function onlineLearningTests({
  t,
  call,
  ok,
  fails,
  db,
  scoped,
  sql,
  url,
  schools,
  year,
  today,
  shift,
  clean,
}) {
  const owner = new pg.Client({
    host: '127.0.0.1',
    port: Number(process.env.TC_DB_PORT),
    database: JSON.parse(readFileSync(join(process.env.TC_HOME, 'api.json'))).database,
    user: 'tc_owner',
    password: readFileSync(join(process.env.TC_HOME, 'owner.key'), 'utf8').trim(),
  })
  await owner.connect()
  const sendPart = async (token, id, part, bytes) => {
    const res = await fetch(`${url}/learning/files/${id}/parts/${part}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', Authorization: 'Bearer ' + token },
      body: bytes,
    })
    return { status: res.status, data: await res.json() }
  }
  const upload = async (token, name, bytes, id = randomUUID()) => {
    const { parts } = await ok(call('learning/files', token, { id, name, bytes: bytes.length }))
    for (let i = 0; i < parts; i++)
      await ok(sendPart(token, id, i, bytes.subarray(i * 4 * mib, (i + 1) * 4 * mib)))
    return id
  }
  const open = async (token, id, range) => {
    const { path } = await ok(call('learning/files/' + id, token))
    return fetch(url + '/' + path, { headers: range ? { Range: range } : {} })
  }
  const [maple, cedar] = schools
  const text = Buffer.from('Bring a torch and a ruler.')

  try {
    await t.test('Files upload in parts and open only for the right people', async () => {
      const id = randomUUID()
      for (const s of schools) {
        const course = `${s.student}/subjects/${s.subject}`
        const film = video(5 * mib)
        const create = (token, name, bytes) =>
          call('learning/files', token, { id: randomUUID(), name, bytes })
        await fails(403, create(s.parent, 'a.pdf', 10))
        await fails(400, create(s.teacher, 'a.mp4', 201 * mib))
        await fails(400, create(s.pupil, 'a.mp4', 26 * mib), /25 MB/)
        await fails(400, create(s.teacher, '../a.mp4', 10))

        // A page renamed as a picture is refused, and so is a part of the wrong size.
        const page = Buffer.from('<script>alert(1)</script>')
        for (const name of ['a.png', 'a.html', 'a']) {
          const bad = await ok(create(s.teacher, name, page.length))
          await fails(400, sendPart(s.teacher, bad.id, 0, page), /Upload a PDF/)
        }
        const start = { id, name: 'Shadows film.mp4', bytes: film.length }
        for (let i = 0; i < 2; i++) await ok(call('learning/files', s.teacher, start))
        await fails(409, call('learning/files', s.teacher, { ...start, bytes: 9 }))
        await fails(400, sendPart(s.teacher, id, 0, film.subarray(0, 100)), /incomplete/)
        await fails(404, sendPart(s.outsider, id, 0, film.subarray(0, 4 * mib)))
        await ok(sendPart(s.teacher, id, 1, film.subarray(4 * mib)))
        await fails(404, call('learning/files/' + id, s.teacher))
        const lesson = { ...s.lesson, published: true, version: 2 }
        await fails(
          400,
          call('learning/lessons', s.teacher, { ...lesson, files: [id] }),
          /did not finish/,
        )
        for (let i = 0; i < 2; i++) await ok(sendPart(s.teacher, id, 0, film.subarray(0, 4 * mib)))
        await fails(404, call('learning/files/' + id, s.pupil))
        for (let i = 0; i < 2; i++)
          await ok(call('learning/lessons', s.teacher, { ...lesson, files: [id] }))

        for (const token of [s.pupil, s.parent]) {
          const { units } = await ok(call(course, token))
          const [file] = units.flatMap((u) => u.lessons).find((x) => x.id === lesson.id).files
          assert.deepEqual(file, {
            id,
            name: start.name,
            kind: 'video/mp4',
            bytes: film.length,
          })
        }
        const whole = await open(s.pupil, id)
        assert.equal(whole.headers.get('content-type'), 'video/mp4')
        assert.equal(whole.headers.get('x-content-type-options'), 'nosniff')
        assert.ok(film.equals(Buffer.from(await whole.arrayBuffer())))
        const part = await open(s.parent, id, `bytes=${4 * mib - 10}-`)
        assert.equal(part.status, 206)
        assert.equal(
          part.headers.get('content-range'),
          `bytes ${4 * mib - 10}-${4 * mib - 1}/${film.length}`,
        )
        assert.ok(
          film.subarray(4 * mib - 10, 4 * mib).equals(Buffer.from(await part.arrayBuffer())),
        )
        const tail = Buffer.from(await (await open(s.pupil, id, 'bytes=-5')).arrayBuffer())
        assert.ok(film.subarray(-5).equals(tail))
        assert.equal((await open(s.pupil, id, `bytes=${film.length}-`)).status, 416)

        // Another teacher can keep a file they did not upload, but cannot add one.
        const note = await upload(s.creator, 'Notes.txt', text)
        await ok(call('learning/lessons', s.creator, { ...lesson, files: [note, id], version: 3 }))
        const other = await upload(s.creator, 'Private.txt', text)
        await fails(
          400,
          call('learning/lessons', s.teacher, { ...lesson, files: [other], version: 4 }),
        )
        await ok(call('learning/lessons', s.teacher, { ...lesson, files: [id], version: 4 }))
        s.lesson = { ...lesson, files: [id], version: 5 }

        // A ticket stops working once the person loses access.
        const { path } = await ok(call('learning/files/' + id, s.pupil))
        assert.equal((await fetch(`${url}/${path.slice(0, -3)}abc`)).status, 401)
        const draft = { ...s.lesson, published: false }
        await ok(call('learning/lessons', s.teacher, draft))
        assert.equal((await fetch(`${url}/${path}`)).status, 404)
        s.lesson = { ...draft, published: true, version: 6 }
        await ok(call('learning/lessons', s.teacher, s.lesson))
        s.lesson.version = 7
        assert.equal(
          (await fetch(`${url}/${path}`, { headers: { Range: 'bytes=0-9' } })).status,
          206,
        )
        s.film = film
      }
      // Both schools use the same file ID for different contents.
      const own = Buffer.from(await (await open(cedar.pupil, id)).arrayBuffer())
      assert.ok(cedar.film.equals(own) && !maple.film.equals(own))
    })

    await t.test('An uploaded video has captions that its viewers can read', async () => {
      const srt =
        '1\r\n00:00:01,000 --> 00:00:03,500 X1:40 X2:600\r\nछाया क्या है?\r\n\r\n2\r\n0:01:04,000 --> 0:01:05,000\r\nA shadow.\r\n'
      const vtt = 'WEBVTT - Shadows\n\n00:01.000 --> 00:03.500 align:start\nA shadow is dark.\n'
      const holder = async (s) =>
        (
          await owner.query(
            'SELECT object_key FROM campus.learning_captions WHERE school_id=$1 AND file_id=$2',
            [s.school, s.lesson.files[0]],
          )
        ).rows[0]?.object_key
      const read = async (token, id) => {
        const { captions } = await ok(call('learning/files/' + id, token))
        const res = captions && (await fetch(url + '/' + captions.path))
        return res && { ...captions, type: res.headers.get('content-type'), text: await res.text() }
      }
      for (const s of schools) {
        const [id] = s.lesson.files
        const path = `learning/files/${id}/captions`
        const save = (token, name, text) => call(path, token, { name, text })
        assert.equal(await read(s.pupil, id), null)
        for (const token of [s.pupil, s.parent, s.outsider])
          await fails(403, save(token, 'a.srt', srt))
        for (const text of ['Hello', 'WEBVTT\n\nHello', '<script>alert(1)</script>'])
          await fails(400, save(s.teacher, 'a.vtt', text), /not a captions file/)
        await fails(400, save(s.teacher, '../a.srt', srt))
        await fails(400, save(s.teacher, 'a.srt', srt + 'x'.repeat(500_000)))
        const note = await upload(s.teacher, 'Plain.txt', text)
        await fails(
          400,
          call(`learning/files/${note}/captions`, s.teacher, { name: 'a.srt', text: srt }),
          /Only a video/,
        )
        // Sending it again changes nothing.
        for (let i = 0; i < 2; i++) await ok(save(s.teacher, 'Shadows.srt', srt))
        for (const token of [s.pupil, s.parent]) {
          const found = await read(token, id)
          assert.equal(found.name, 'Shadows.srt')
          assert.equal(found.type, 'text/vtt; charset=utf-8')
          assert.equal(
            found.text,
            'WEBVTT\n\n1\n00:00:01.000 --> 00:00:03.500\nछाया क्या है?\n\n2\n00:01:04.000 --> 00:01:05.000\nA shadow.\n',
          )
        }
        // A colleague who may change the lesson may also replace its captions.
        const old = await holder(s)
        await ok(save(s.creator, 'Shadows.vtt', vtt))
        const now = await read(s.pupil, id)
        assert.match(now.text, /^WEBVTT - Shadows\n\n00:00:01\.000 --> 00:00:03\.500 align:start/)
        const { rows } = await owner.query(
          'SELECT 1 FROM campus.object_deletions WHERE object_key=$1',
          [old],
        )
        assert.equal(rows.length, 1)
        // The address stops working with the lesson.
        const { captions } = await ok(call('learning/files/' + id, s.pupil))
        await ok(call('learning/lessons', s.teacher, { ...s.lesson, published: false }))
        assert.equal((await fetch(url + '/' + captions.path)).status, 404)
        s.lesson.version++
        await ok(call('learning/lessons', s.teacher, s.lesson))
        s.lesson.version++
      }
      // Both schools have the same file ID, and each removes only its own captions.
      const [id] = maple.lesson.files
      await fails(403, call(`learning/files/${id}/captions/remove`, maple.pupil, {}))
      for (let i = 0; i < 2; i++)
        await ok(call(`learning/files/${id}/captions/remove`, maple.teacher, {}))
      assert.equal(await read(maple.pupil, id), null)
      assert.equal((await read(cedar.pupil, id)).name, 'Shadows.vtt')
    })

    await t.test('Students hand in files that only their teachers can open', async () => {
      for (const s of schools) {
        const sheet = await upload(s.teacher, 'Sheet.txt', text)
        const work = {
          id: randomUUID(),
          sectionId: s.section.id,
          subjectId: s.subject,
          kind: 'Assignment',
          title: 'Photo of a shadow',
          instructions: '',
          due: today,
          maximum: 10,
          questions: [],
          files: [sheet],
          published: true,
          version: 0,
        }
        for (let i = 0; i < 2; i++) await ok(call('learning/work', s.teacher, work))
        const task = `${s.student}/work/${work.id}`
        assert.equal((await ok(call(task, s.pupil))).files[0].id, sheet)
        const photo = await upload(s.pupil, 'Photo.txt', text)
        const answer = { body: '', link: '', answers: [], version: 0 }
        await fails(400, call(task, s.pupil, answer))
        await fails(400, call(task, s.pupil, { ...answer, files: [sheet] }), /did not finish/)
        for (let i = 0; i < 2; i++) await ok(call(task, s.pupil, { ...answer, files: [photo] }))
        const { roster } = await ok(call('learning/work/' + work.id, s.teacher))
        assert.equal(roster[0].submission.files[0].name, 'Photo.txt')
        for (const token of [s.teacher, s.parent, s.evaluator])
          assert.equal((await open(token, photo)).status, 200)
        for (const token of [s.outsider, s.creator])
          await fails(404, call('learning/files/' + photo, token))
      }
    })

    await t.test('Only students receive the link to join, on the day', async () => {
      for (const s of schools) {
        const at = { sectionId: s.section.id, subjectId: s.subject }
        const room = {
          ...at,
          meeting: 'https://meet.example.com/abc',
          discussion: true,
          version: 0,
        }
        await fails(403, call('learning/rooms', s.creator, room))
        await fails(403, call('learning/rooms', s.outsider, room))
        await fails(400, call('learning/rooms', s.teacher, { ...room, meeting: 'http://x.com' }))
        for (let i = 0; i < 2; i++) await ok(call('learning/rooms', s.teacher, room))
        await fails(409, call('learning/rooms', s.teacher, { ...room, discussion: false }))
        const ahead = shift(today, 7)
        for (const day of [today, ahead]) {
          const staff = await ok(call(`${s.path}?week=${day}`, s.teacher))
          for (const x of staff.week.lectures) assert.equal(x.join, room.meeting)
          for (const token of [s.pupil, s.parent]) {
            const { week } = await ok(call(`${s.student}?week=${day}`, token))
            for (const x of week.lectures.filter((l) => l.subjectId === s.subject)) {
              assert.equal(x.online, true)
              assert.equal(x.meeting, '')
              assert.equal(x.join, token === s.pupil && x.day === today ? room.meeting : '')
            }
          }
        }
        const { week } = await ok(call(`${s.path}?week=${ahead}`, s.teacher))
        const slot = week.lectures.find((x) => x.day <= `${year + 1}-03-31`)
        if (!slot) continue
        const slides = await upload(s.teacher, 'Slides.txt', text)
        const lecture = {
          ...at,
          day: slot.day,
          period: slot.period,
          lessonId: slot.lessonId,
          topic: 'Recorded',
          note: '',
          meeting: 'https://meet.example.com/once',
          recording: 'https://video.example.com/1',
          files: [slides],
          version: slot.version,
        }
        for (let i = 0; i < 2; i++) await ok(call('learning/lectures', s.teacher, lecture))
        const raw = await call(`${s.student}?week=${ahead}`, s.parent)
        const seen = raw.data.week.lectures.find(
          (x) => x.day === slot.day && x.topic === 'Recorded',
        )
        assert.equal(seen.recording, lecture.recording)
        assert.equal(seen.files[0].id, slides)
        assert.ok(!JSON.stringify(raw.data).includes('meet.example.com'))
        assert.equal((await open(s.pupil, slides)).status, 200)
      }
    })

    await t.test('Students ask, teachers answer and parents see announcements', async () => {
      const question = { id: randomUUID(), parentId: null, body: 'Why is my shadow long?' }
      for (const s of schools) {
        const path = `${s.student}/subjects/${s.subject}/posts`
        await fails(403, call(path, s.parent, question))
        for (let i = 0; i < 2; i++) await ok(call(path, s.pupil, question))
        await fails(409, call(path, s.pupil, { ...question, body: 'Other' }))
        const home = await ok(call('learning/teaching', s.teacher))
        assert.deepEqual(
          home.questions.map((x) => x.id),
          [question.id],
        )
        const at = { sectionId: s.section.id, subjectId: s.subject }
        const reply = {
          ...at,
          id: randomUUID(),
          parentId: question.id,
          announcement: false,
          body: 'The sun is low.',
        }
        await fails(403, call('learning/posts', s.outsider, reply))
        await fails(400, call('learning/posts', s.teacher, { ...reply, announcement: true }))
        for (let i = 0; i < 2; i++) await ok(call('learning/posts', s.teacher, reply))
        assert.deepEqual((await ok(call('learning/teaching', s.teacher))).questions, [])
        const news = { ...reply, id: randomUUID(), parentId: null, announcement: true }
        await ok(call('learning/posts', s.teacher, { ...news, body: 'Test on Friday.' }))
        const own = await ok(call(path, s.pupil))
        assert.equal(own.post, true)
        assert.deepEqual(
          own.posts.map((x) => [x.staff, x.mine]),
          [
            [false, true],
            [true, false],
            [true, false],
          ],
        )
        const parent = await ok(call(path, s.parent))
        assert.equal(parent.post, false)
        assert.deepEqual(
          parent.posts.map((x) => x.body),
          ['Test on Friday.'],
        )
        assert.equal((await ok(call(s.student, s.parent))).announcements[0].id, news.id)

        await fails(404, call(`${s.student}/posts/${reply.id}/remove`, s.pupil, {}))
        await fails(404, call(`learning/posts/${question.id}/remove`, s.outsider, {}))
        await ok(call(`${s.student}/posts/${question.id}/remove`, s.pupil, {}))
        const after = (await ok(call(s.path + '/posts', s.teacher))).posts
        assert.deepEqual([after[0].removed, after[0].body], [true, ''])
        await fails(
          404,
          call(path, s.pupil, { ...question, id: randomUUID(), parentId: question.id }),
        )
        const room = { ...at, meeting: '', discussion: false, version: 1 }
        await ok(call('learning/rooms', s.teacher, room))
        await fails(409, call(path, s.pupil, { ...question, id: randomUUID() }), /turned off/)
        assert.equal((await ok(call(path, s.pupil))).post, false)
      }
      await fails(404, call(`${maple.student}/subjects/${maple.subject}/posts`, cedar.pupil))
    })

    const questions = [
      { prompt: 'Two plus two', options: ['3', '4'], answer: 1, marks: 2 },
      { prompt: 'Ten less one', options: ['9', '8'], answer: 0, marks: 2 },
    ]
    await t.test('The question bank is shared by the people who write the subject', async () => {
      for (const s of schools) {
        const at = { sectionId: s.section.id, subjectId: s.subject }
        const entry = { ...at, id: randomUUID(), topic: 'Sums', question: questions[0], version: 0 }
        await fails(403, call('learning/questions', s.outsider, entry))
        await fails(403, call('learning/questions', s.evaluator, entry))
        for (let i = 0; i < 2; i++) await ok(call('learning/questions', s.teacher, entry))
        await ok(call('learning/questions', s.creator, { ...entry, topic: 'Adding', version: 1 }))
        await fails(
          409,
          call('learning/questions', s.teacher, { ...entry, topic: 'x', version: 1 }),
        )
        const [saved] = await ok(call(s.path + '/questions', s.teacher))
        assert.deepEqual([saved.topic, saved.version], ['Adding', 2])
        const remove = { kind: 'question', id: entry.id, version: 2 }
        // Someone who cannot see the question cannot delete it either.
        await ok(call('learning/remove', s.outsider, remove))
        assert.equal((await ok(call(s.path + '/questions', s.teacher))).length, 1)
        for (let i = 0; i < 2; i++) await ok(call('learning/remove', s.teacher, remove))
        assert.deepEqual(await ok(call(s.path + '/questions', s.teacher)), [])
      }
    })

    await t.test('A timed quiz starts once and hands itself in', async () => {
      for (const s of schools) {
        const quiz = {
          id: randomUUID(),
          sectionId: s.section.id,
          subjectId: s.subject,
          kind: 'Quiz',
          title: 'Timed sums',
          instructions: '',
          // An attempt ends at the close of its due day, so due today would cut the
          // five minutes short when the checks run just before midnight in India.
          due: shift(today, 1),
          maximum: 1,
          questions,
          minutes: 5,
          shuffle: true,
          published: true,
          version: 0,
        }
        const late = { ...quiz, id: randomUUID(), title: 'Unfinished sums' }
        for (const work of [quiz, late]) await ok(call('learning/work', s.teacher, work))
        const path = (work, rest = '') => `${s.student}/work/${work.id}${rest}`
        const before = await ok(call(path(quiz), s.pupil))
        assert.deepEqual([before.questions, before.count, before.attempt], [[], 2, null])
        const answer = { body: '', link: '', answers: [1, 1], version: 0 }
        await fails(409, call(path(quiz), s.pupil, answer), /time/i)
        await fails(403, call(path(quiz, '/start'), s.parent, {}))
        for (const work of [quiz, quiz, late]) await ok(call(path(work, '/start'), s.pupil, {}))
        const during = await ok(call(path(quiz), s.pupil))
        assert.deepEqual(during.questions.map((q) => q.at).sort(), [0, 1])
        assert.ok(during.questions.every((q) => q.answer === null))
        assert.ok(during.attempt.seconds > 280 && during.attempt.seconds <= 300)
        for (const work of [quiz, late])
          await ok(call(path(work, '/answers'), s.pupil, { answers: [1, null] }))
        assert.deepEqual((await ok(call(path(quiz), s.pupil))).attempt.answers, [1, null])
        await fails(
          409,
          call('learning/work', s.teacher, { ...quiz, minutes: 9, version: 1 }),
          /already answered/,
        )
        for (let i = 0; i < 2; i++) await ok(call(path(quiz), s.pupil, answer))
        assert.equal((await ok(call(path(quiz), s.pupil))).marks, 2)
        await fails(409, call(path(quiz, '/answers'), s.pupil, { answers: [1, 0] }))

        // The second quiz runs out with one saved answer.
        await owner.query(
          `UPDATE campus.learning_attempts SET started=now()-interval '1 hour',ends=now()-interval '2 minutes'
            WHERE school_id=$1 AND work_id=$2`,
          [s.school, late.id],
        )
        await fails(409, call(path(late, '/answers'), s.pupil, { answers: [1, 0] }), /time/i)
        const { roster } = await ok(call('learning/work/' + late.id, s.teacher))
        assert.deepEqual([roster[0].submission.answers, roster[0].submission.marks], [[1, null], 2])
      }
    })

    await t.test('A self-paced course ends with a test and a certificate', async () => {
      for (const s of schools) {
        const grade = s.section.grade
        const course = {
          id: randomUUID(),
          title: 'Study skills',
          summary: 'Plan your week.',
          firstGrade: grade,
          lastGrade: grade,
          published: false,
          questions,
          pass: 60,
          version: 0,
        }
        await fails(403, call('learning/courses', s.evaluator, course))
        await fails(403, call('learning/courses', s.pupil, course))
        await fails(400, call('learning/courses', s.teacher, { ...course, lastGrade: 0 }))
        for (let i = 0; i < 2; i++) await ok(call('learning/courses', s.teacher, course))
        await fails(403, call('learning/courses', s.outsider, { ...course, version: 1 }))
        const unit = { id: randomUUID(), title: 'Start', courseId: course.id, version: 0 }
        await fails(403, call('learning/units', s.outsider, unit))
        await ok(call('learning/units', s.teacher, unit))
        await fails(
          400,
          call('learning/courses', s.teacher, { ...course, published: true, version: 1 }),
          /lesson/,
        )
        const lessons = ['Plan', 'Review'].map((title) => ({
          id: randomUUID(),
          unitId: unit.id,
          title,
          body: 'Read this.',
          link: '',
          published: true,
          version: 0,
        }))
        for (const lesson of lessons) await ok(call('learning/lessons', s.teacher, lesson))
        await ok(
          call('learning/move', s.teacher, { kind: 'lesson', id: lessons[1].id, direction: 'up' }),
        )
        assert.deepEqual(await ok(call(s.student + '/courses', s.pupil)), [])
        const path = `${s.student}/courses/${course.id}`
        await fails(404, call(path, s.pupil))
        await ok(call('learning/courses', s.teacher, { ...course, published: true, version: 1 }))
        const first = await ok(call(path, s.pupil))
        assert.deepEqual(
          first.units[0].lessons.map((x) => x.title),
          ['Review', 'Plan'],
        )
        assert.deepEqual(first.questions, [])
        const test = path + '/test'
        await fails(409, call(test, s.pupil, { answers: [1, 0] }), /every lesson/)
        for (const lesson of lessons)
          await ok(call(`${s.student}/lessons/${lesson.id}`, s.pupil, { done: true }))
        assert.ok((await ok(call(path, s.pupil))).questions.every((q) => q.answer === null))
        await fails(403, call(test, s.parent, { answers: [1, 0] }))
        assert.equal((await ok(call(test, s.pupil, { answers: [1, 1] }))).percent, 50)
        const [tried] = await ok(call(s.student + '/courses', s.pupil))
        assert.deepEqual([tried.best, tried.certificate], [50, null])
        for (let i = 0; i < 2; i++)
          assert.equal((await ok(call(test, s.pupil, { answers: [1, 0] }))).percent, 100)
        const [passed] = await ok(call(s.student + '/courses', s.parent))
        assert.equal(passed.attempts, 2)
        assert.equal(passed.certificate.course, 'Study skills')
        const { completed } = await ok(call('learning/courses/' + course.id, s.teacher))
        const learners = `learning/courses/${course.id}/learners`
        const { rows } = await ok(call(learners, s.teacher))
        assert.deepEqual(
          [completed, rows[0].finished, rows[0].certificate],
          [1, 2, passed.certificate.code],
        )
        assert.deepEqual(await ok(call(learners, s.outsider)), { rows: [], total: 0 })
        await fails(
          409,
          call('learning/remove', s.teacher, { kind: 'course', id: course.id, version: 2 }),
        )
        s.course = course.id
      }
      await fails(404, call('learning/courses/' + maple.course, cedar.teacher))
    })

    await t.test('A new year starts from last year’s lessons', async () => {
      for (const s of schools) {
        const subject = randomUUID()
        const named = { id: subject, name: 'Learning Maths', active: true, version: 0 }
        await ok(call('erp/subjects', s.token, named))
        const { lessons } = await ok(call('erp/timetable?year=' + year, s.token))
        const old = lessons.find(
          (x) => x.sectionId === s.section.id && x.weekday === s.days[0] && x.period === s.period,
        )
        await ok(
          call('erp/timetable/' + s.section.id, s.token, {
            weekday: s.days[0],
            period: s.period,
            stamp: old.stamp,
            lesson: { subjectId: subject, teacher: s.login, roomId: null },
          }),
        )
        const at = { sectionId: s.section.id, subjectId: subject }
        await fails(409, call('learning/copy', s.teacher, at), /no lessons/)
        const [unit, lesson] = [randomUUID(), randomUUID()]
        await owner.query(
          'INSERT INTO campus.academic_periods(school_id,year) VALUES($1,$2) ON CONFLICT DO NOTHING',
          [s.school, year - 1],
        )
        await owner.query(
          `INSERT INTO campus.learning_units(school_id,id,year,grade,subject_id,title,position)
            VALUES($1,$2,$3,$4,$5,'Numbers',1)`,
          [s.school, unit, year - 1, s.section.grade, subject],
        )
        await owner.query(
          `INSERT INTO campus.learning_lessons(school_id,id,unit_id,title,body,position,published,actor)
            VALUES($1,$2,$3,'Counting','One, two.',1,true,$4)`,
          [s.school, lesson, unit, s.login],
        )
        await owner.query(
          `INSERT INTO campus.learning_attachments(school_id,file_id,lesson_id,position) VALUES($1,$2,$3,0)`,
          [s.school, s.lesson.files[0], lesson],
        )
        const path = `learning/classes/${s.section.id}/${subject}`
        assert.equal((await ok(call(path, s.teacher))).previous, 1)
        await fails(403, call('learning/copy', s.outsider, at))
        assert.equal((await ok(call('learning/copy', s.teacher, at))).lessons, 1)
        await fails(409, call('learning/copy', s.teacher, at), /already has/)
        const detail = await ok(call(path, s.teacher))
        assert.equal(detail.previous, 0)
        assert.notEqual(detail.units[0].lessons[0].id, lesson)
        assert.deepEqual(
          detail.units[0].lessons[0].files.map((f) => f.id),
          s.lesson.files,
        )
      }
    })

    await t.test('Direct queries keep the new records private', async () => {
      const as = (user, statement) =>
        scoped(db, { school: 'maple', user }, (tx) => tx.execute(sql.raw(statement)))
      const rows = async (user, table, where = 'true') =>
        (await as(user, `SELECT count(*)::int AS n FROM campus.learning_${table} WHERE ${where}`))
          .rows[0].n
      const teacher = maple.login
      const staffOnly = ['courses', 'joins', 'rooms', 'posts', 'attempts', 'attachments']
      for (const table of staffOnly) {
        assert.ok(await rows(teacher, table), table)
        assert.equal(await rows(teacher, table, "school_id='cedar'"), 0, table)
        for (const user of ['lmspupil', 'lmsparent'])
          assert.equal(await rows(user, table), 0, table)
      }
      for (const table of ['files', 'file_parts', 'captions'])
        assert.equal(await rows(teacher, table, "school_id='cedar'"), 0, table)
      const denied = (user, statement) =>
        assert.rejects(as(user, statement), (e) => (e.cause ?? e).code === '42501')
      const student = maple.child.studentId
      await denied('lmspupil', `SELECT campus.complete_course('${student}','${maple.course}')`)
      await denied('lmspupil', 'SELECT campus.clean_files()')
      await denied('lmspupil', `UPDATE campus.learning_attempts SET ends=now()+interval '1 day'`)
      await denied(
        teacher,
        `INSERT INTO campus.learning_file_parts(school_id,file_id,part,payload)
          SELECT 'maple',id,9,'x' FROM campus.learning_files WHERE ready LIMIT 1`,
      )
    })

    await t.test('The worker clears uploads that nothing uses', async () => {
      const kept = maple.lesson.files[0]
      const loose = await upload(maple.teacher, 'Loose.txt', text)
      const fresh = await upload(maple.teacher, 'Fresh.txt', text)
      await owner.query(
        `UPDATE campus.learning_files SET created=now()-interval '2 days' WHERE id=ANY($1)`,
        [[kept, loose]],
      )
      await clean()
      const { rows } = await owner.query(
        `SELECT id FROM campus.learning_files WHERE school_id='maple' AND id=ANY($1)`,
        [[kept, loose, fresh]],
      )
      assert.deepEqual(rows.map((x) => x.id).sort(), [kept, fresh].sort())
    })
  } finally {
    await owner.end()
  }
}
