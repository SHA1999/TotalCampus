import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

// Runs after the learning checks, with the same teacher, student and parent in both schools.
export async function aiTests({ t, call, ok, fails, db, scoped, sql, schools, today, shift }) {
  const place = (s) => ({ sectionId: s.section.id, subjectId: s.subjectId })
  const ask = (s, more = {}) => ({
    id: randomUUID(),
    ...place(s),
    topic: 'Echoes',
    lessonId: null,
    count: 5,
    level: 'Medium',
    avoid: [],
    ...more,
  })
  const work = (s, more = {}) => ({
    id: randomUUID(),
    ...place(s),
    kind: 'Quiz',
    title: 'Echo check',
    instructions: '',
    due: shift(today, 3),
    maximum: 1,
    questions: [],
    minutes: null,
    shuffle: false,
    files: [],
    published: true,
    version: 0,
    ...more,
  })
  for (const s of schools) {
    const { classes } = await ok(call('learning/teaching', s.teacher))
    s.subjectId = classes.find((x) => x.mine && x.sectionId === s.section.id).subjectId
    const { roster } = await ok(call(`learning/classes/${s.section.id}/${s.subjectId}`, s.teacher))
    s.names = roster.map((x) => x.student)
    s.path = 'learning/students/' + s.child.studentId
  }
  const [maple, cedar] = schools
  const body =
    'Sound travels through the air as waves. A hard wall reflects these waves back to our ears. ' +
    'We hear the reflected sound as an echo when the wall is far away.'

  await t.test(
    'A teacher drafts a quiz with AI, and nothing is saved until they save it',
    async () => {
      for (const s of schools) {
        assert.deepEqual(await ok(call('ai/status', s.teacher)), {
          ready: true,
          sample: true,
          provider: 'Sample',
          features: ['Quiz', 'Lesson', 'Class advice'],
        })
        const before = (await ok(call('learning/teaching', s.teacher))).work.length
        const request = ask(s)
        const { questions } = await ok(call('ai/quiz', s.teacher, request))
        assert.equal(questions.length, 5)
        for (const q of questions) {
          assert.equal(q.options[q.answer], 'The right answer')
          assert.ok(q.why)
        }
        assert.equal((await ok(call('learning/teaching', s.teacher))).work.length, before)
        await fails(409, call('ai/quiz', s.teacher, request), /already sent/)
        const { questions: more } = await ok(
          call('ai/quiz', s.teacher, ask(s, { count: 2, avoid: questions.map((q) => q.prompt) })),
        )
        assert.ok(more.every((q) => !questions.some((old) => old.prompt === q.prompt)))
      }
      for (const wrong of [
        { count: 0 },
        { count: 21 },
        { topic: '' },
        { level: 'Impossible' },
        { school: 'cedar' },
      ])
        await fails(400, call('ai/quiz', maple.teacher, ask(maple, wrong)))
      await fails(404, call('ai/quiz', maple.teacher, ask(cedar)))
      await fails(403, call('ai/quiz', maple.outsider, ask(maple)))
      for (const token of [maple.pupil, maple.parent]) {
        await fails(403, call('ai/quiz', token, ask(maple)))
        await fails(403, call('ai/status', token))
      }
    },
  )

  await t.test('A quiz belongs to a lesson and finishes it', async () => {
    for (const s of schools) {
      const unitId = randomUUID()
      await ok(
        call('learning/units', s.teacher, { id: unitId, ...place(s), title: 'AI', version: 0 }),
      )
      const draft = { id: randomUUID(), unitId, title: 'Echoes', notes: '' }
      assert.match((await ok(call('ai/lesson', s.teacher, draft))).body, /sample text/)
      s.lesson = randomUUID()
      const lesson = { id: s.lesson, unitId, title: 'Echoes', body, link: '', files: [] }
      await ok(call('learning/lessons', s.teacher, { ...lesson, published: true, version: 0 }))
      const { questions } = await ok(
        call('ai/quiz', s.teacher, ask(s, { topic: '', lessonId: s.lesson, count: 3 })),
      )
      assert.match(questions[0].prompt, /_____/)
      s.quiz = work(s, { lessonId: s.lesson, reveal: true, questions })
      await ok(call('learning/work', s.teacher, s.quiz))
      await ok(call('learning/work', s.teacher, s.quiz))
      const lessonOf = async (token) => {
        const { units } = await ok(call(`${s.path}/subjects/${s.subjectId}`, token))
        return units.flatMap((x) => x.lessons).find((x) => x.id === s.lesson)
      }
      const open = await lessonOf(s.pupil)
      assert.equal(open.finished, false)
      assert.deepEqual([open.quiz.id, open.quiz.count, open.quiz.submitted], [s.quiz.id, 3, null])

      // Neither the answer nor its reason leaves the server before the student hands in.
      const asked = await ok(call(`${s.path}/work/${s.quiz.id}`, s.pupil))
      assert.equal(asked.lesson.id, s.lesson)
      for (const q of asked.questions) assert.deepEqual([q.answer, q.why], [null, null])

      const answers = questions.map((q, i) =>
        i === 0 ? (q.answer + 1) % 4 : i === 1 ? null : q.answer,
      )
      const paper = { body: '', link: '', answers, files: [], version: 0 }
      await fails(403, call(`${s.path}/work/${s.quiz.id}`, s.parent, paper))
      await ok(call(`${s.path}/work/${s.quiz.id}`, s.pupil, paper))
      const done = await lessonOf(s.parent)
      assert.equal(done.finished, true)
      assert.equal(Number(done.quiz.marks), 1)
      const shown = await ok(call(`${s.path}/work/${s.quiz.id}`, s.pupil))
      assert.deepEqual(
        shown.questions.map((q) => [q.answer, q.why]),
        questions.map((q) => [q.answer, q.why]),
      )

      const { results, lesson: linked } = await ok(call('learning/work/' + s.quiz.id, s.teacher))
      assert.equal(linked.title, 'Echoes')
      assert.deepEqual([results.taken, results.average], [1, 33.3])
      assert.deepEqual(results.spread, [0, 1, 0, 0, 0])
      assert.deepEqual(
        results.questions.map((q) => [q.correct, q.blank]),
        [
          [0, 0],
          [0, 1],
          [1, 0],
        ],
      )
      assert.equal(results.questions[0].chosen[answers[0]], 1)
      const advice = await ok(call(`ai/work/${s.quiz.id}/advice`, s.teacher, { id: randomUUID() }))
      assert.equal(advice.steps.length, 2)
    }
    const s = maple
    const { questions } = s.quiz
    await fails(
      409,
      call('learning/work', s.teacher, work(s, { lessonId: s.lesson, questions })),
      /already has/,
    )
    await fails(
      400,
      call('learning/work', s.teacher, work(s, { lessonId: cedar.lesson, questions })),
      /lesson from this class/,
    )
    await fails(
      400,
      call('learning/work', s.teacher, work(s, { kind: 'Assignment', reveal: true })),
      /Only a quiz/,
    )
    // The lesson is fixed once a student has answered. Showing the answers is not.
    await fails(409, call('learning/work', s.teacher, { ...s.quiz, lessonId: null, version: 1 }))
    await ok(call('learning/work', s.teacher, { ...s.quiz, reveal: false, version: 1 }))
    const hidden = await ok(call(`${s.path}/work/${s.quiz.id}`, s.pupil))
    assert.ok(hidden.questions.every((q) => q.answer === null && q.why === null))
    await fails(
      409,
      call('learning/remove', s.teacher, { kind: 'lesson', id: s.lesson, version: 1 }),
    )
    const empty = work(s, { questions })
    await ok(call('learning/work', s.teacher, empty))
    assert.equal((await ok(call('learning/work/' + empty.id, s.teacher))).results, null)
    await fails(
      409,
      call(`ai/work/${empty.id}/advice`, s.teacher, { id: randomUUID() }),
      /No student/,
    )
    await fails(404, call(`ai/work/${s.quiz.id}/advice`, cedar.teacher, { id: randomUUID() }))
  })

  await t.test('Administrators choose the provider and the daily limit', async () => {
    for (const s of schools) {
      await fails(403, call('ai/settings', s.teacher))
      const start = await ok(call('ai/settings', s.token))
      assert.deepEqual([start.provider, start.version, start.ready], ['Sample', 0, false])
      assert.ok(start.used.today >= 4)
      assert.ok(start.recent.every((x) => !JSON.stringify(x).includes('Echoes')))
      // The log names the teachers, not only the administrator who reads it.
      assert.ok(start.recent.some((x) => x.feature === 'Lesson'))
      const settings = {
        provider: 'Sample',
        model: '',
        backup: null,
        features: ['Quiz', 'Lesson', 'Class advice'],
        guidance: '',
        dailyLimit: start.used.today,
        version: 0,
      }
      await ok(call('ai/settings', s.token, settings))
      await ok(call('ai/settings', s.token, settings))
      await fails(409, call('ai/settings', s.token, { ...settings, dailyLimit: 9 }))
      await fails(429, call('ai/quiz', s.teacher, ask(s)), /all its AI requests for today/)
      await ok(call('ai/settings', s.token, { ...settings, dailyLimit: 200, version: 1 }))
      await ok(call('ai/quiz', s.teacher, ask(s)))
      await fails(
        400,
        call('ai/settings', s.token, { ...settings, provider: 'Claude', version: 2 }),
      )
      await fails(
        400,
        call('ai/settings', s.token, { ...settings, provider: 'Claude', model: 'x', version: 2 }),
      )
      await fails(403, call('ai/connect', s.teacher, { provider: 'Claude', key: 'sample-key-1' }))
      await fails(
        400,
        call('ai/connect', s.token, { provider: 'Claude', key: 'sample-key-1' }),
        /demo does not contact/,
      )
      // Each feature can be switched off by itself, and its instructions can be read.
      assert.match(start.instructions.Quiz, /exactly one right answer/)
      const fewer = {
        ...settings,
        dailyLimit: 200,
        features: ['Lesson'],
        guidance: 'Use British spelling.',
      }
      await ok(call('ai/settings', s.token, { ...fewer, version: 2 }))
      await ok(call('ai/settings', s.token, { ...fewer, version: 2 }))
      const saved = await ok(call('ai/settings', s.token))
      assert.deepEqual(
        [saved.features, saved.guidance, saved.version],
        [['Lesson'], fewer.guidance, 3],
      )
      assert.deepEqual((await ok(call('ai/status', s.teacher))).features, ['Lesson'])
      await fails(409, call('ai/quiz', s.teacher, ask(s)), /switched this off/)
      const attempt = { id: randomUUID(), provider: 'Gemini', model: 'gemini-a' }
      await fails(403, call('ai/try', s.teacher, attempt))
      await fails(400, call('ai/try', s.token, attempt), /demo does not contact/)
      await fails(400, call('ai/settings', s.token, { ...fewer, features: ['Marks'], version: 3 }))
      await ok(call('ai/settings', s.token, { ...settings, provider: null, version: 3 }))
      await fails(409, call('ai/quiz', s.teacher, ask(s)), /not set up/)
      assert.equal((await ok(call('ai/status', s.teacher))).ready, false)
    }
  })

  await t.test('A key is checked, sealed and used for its own school only', async () => {
    const domain = await import('../packages/domain/dist/index.js')
    const native = globalThis.fetch
    const sent = []
    let answer = () => Response.json({}, { status: 500 })
    try {
      process.env.TC_STAFF_ONLY = '1'
      process.env.TC_LIVE = '1'
      process.env.TC_CONNECTOR_KEY = randomBytes(32).toString('hex')
      globalThis.fetch = async (url, init) => {
        sent.push({ url: String(url), init })
        return answer(String(url))
      }
      const as = (school, user) => (step) => scoped(db, { school, user }, step)
      const admin = as('maple', 'staff-maple')
      const teacher = as('maple', maple.login)
      const key = 'sample-key-' + randomUUID()
      answer = () => Response.json({ error: { message: key } }, { status: 401 })
      const connect = () => domain.connectAi(admin, 'maple', { provider: 'Claude', key })
      await assert.rejects(
        connect(),
        (err) => /refused the key/.test(err.message) && err.status === 502,
      )
      assert.deepEqual((await admin((tx) => domain.aiSettings(tx, 'maple'))).accounts, [])
      answer = () =>
        Response.json({ data: [{ id: 'claude-opus-5-6', display_name: 'Claude Opus 5.6' }] })
      assert.deepEqual((await connect()).models, [
        { id: 'claude-opus-5-6', name: 'Claude Opus 5.6' },
      ])
      const sealed = readFileSync(join(process.env.TC_HOME, 'maple.ai'))
      assert.ok(!sealed.includes(key))
      const settings = await admin((tx) => domain.aiSettings(tx, 'maple'))
      assert.deepEqual(settings.accounts, [
        { provider: 'Claude', hint: '•••• ' + key.slice(-4), address: '' },
      ])
      const choose = {
        provider: 'Claude',
        model: 'claude-opus-5-6',
        backup: null,
        features: ['Quiz', 'Lesson', 'Class advice'],
        guidance: 'Use British spelling.',
        dailyLimit: 200,
        version: settings.version,
      }
      // A real school never gets sample text.
      await assert.rejects(
        admin((tx) => domain.saveAiSettings(tx, 'maple', { ...choose, provider: 'Sample' })),
        /only for the demo/,
      )
      await admin((tx) => domain.saveAiSettings(tx, 'maple', choose))
      assert.equal((await teacher((tx) => domain.aiStatus(tx, 'maple'))).provider, 'Claude')

      const question = (n) => ({
        question: 'Why do we hear an echo? ' + n,
        options: ['The sound comes back', 'The air is warm', 'The ear is tired', 'The wall sings'],
        why: 'A hard wall reflects sound.',
        right: 0,
      })
      const reply = (questions, more = {}) =>
        Response.json({
          stop_reason: 'end_turn',
          content: [{ type: 'thinking' }, { type: 'text', text: JSON.stringify({ questions }) }],
          usage: { input_tokens: 700, output_tokens: 90 },
          ...more,
        })
      // One repeats another and one has two equal options, so neither reaches the teacher.
      answer = () =>
        reply([
          question(1),
          question(1),
          { ...question(2), options: ['a', 'a', 'b', 'c'] },
          question(3),
        ])
      const quiz = () =>
        domain.writeQuiz(teacher, 'maple', ask(maple, { lessonId: maple.lesson, topic: '' }))
      const { questions } = await quiz()
      assert.equal(questions.length, 2)
      for (const q of questions) assert.equal(q.options[q.answer], 'The sound comes back')
      const { url, init } = sent.at(-1)
      assert.equal(url, 'https://api.anthropic.com/v1/messages')
      assert.equal(init.headers['x-api-key'], key)
      assert.match(init.body, /hard wall reflects/)
      assert.match(init.body, /Use British spelling/)
      for (const name of maple.names)
        assert.ok(!init.body.includes(name), 'no student name is sent')

      for (const [make, message] of [
        [() => reply([], { stop_reason: 'refusal' }), /declined/],
        [() => reply([question(1)], { stop_reason: 'max_tokens' }), /too long/],
        [() => reply([]), /usable answer/],
        [() => Response.json({ error: 'secret text' }, { status: 429 }), /no credit left/],
        [() => Response.json({}, { status: 404 }), /does not accept this model/],
        [() => Response.json({ content: null }), /usable answer/],
      ]) {
        answer = make
        await assert.rejects(quiz(), (err) => err.status === 502 && message.test(err.message))
      }
      const { rows } = await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(
          sql`SELECT status,trouble,tokens_in FROM campus.ai_runs WHERE provider='Claude' ORDER BY created`,
        ),
      )
      assert.deepEqual(
        rows.map((x) => x.status),
        ['Done', ...Array(6).fill('Failed')],
      )
      assert.deepEqual(
        rows.map((x) => x.trouble),
        [null, 'Declined', 'Long', 'Unreadable', 'Busy', 'Model', 'Unreadable'],
      )
      assert.equal(rows[0].tokens_in, 700)

      const cedarAdmin = as('cedar', 'staff-cedar')
      assert.deepEqual((await cedarAdmin((tx) => domain.aiSettings(tx, 'cedar'))).accounts, [])

      // The second provider answers when the first does not. A request it would decline too is not repeated.
      answer = () => Response.json({ models: [] })
      await domain.connectAi(admin, 'maple', { provider: 'Gemini', key: 'sample-gemini-key' })
      const backup = { provider: 'Gemini', model: 'gemini-a' }
      await assert.rejects(
        admin((tx) =>
          domain.saveAiSettings(tx, 'maple', {
            ...choose,
            backup: { provider: 'ChatGPT', model: 'gpt-a' },
            version: choose.version + 1,
          }),
        ),
        /Add a key for this provider first/,
      )
      await admin((tx) =>
        domain.saveAiSettings(tx, 'maple', { ...choose, backup, version: choose.version + 1 }),
      )
      const gemini = () =>
        Response.json({
          candidates: [
            {
              finishReason: 'STOP',
              content: { parts: [{ text: JSON.stringify({ questions: [question(5)] }) }] },
            },
          ],
          usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 8 },
        })
      const crowded = () => Response.json({}, { status: 503 })
      answer = (url) => (url.includes('anthropic') ? crowded() : gemini())
      sent.length = 0
      assert.equal((await quiz()).questions.length, 1)
      assert.deepEqual(
        sent.map((x) => new URL(x.url).host),
        ['api.anthropic.com', 'generativelanguage.googleapis.com'],
      )
      const last = async () => (await admin((tx) => domain.aiSettings(tx, 'maple'))).recent[0]
      let run = await last()
      assert.deepEqual([run.provider, run.model, run.status], ['Gemini', 'gemini-a', 'Done'])
      answer = crowded
      await assert.rejects(quiz(), /too many requests right now/)
      run = await last()
      assert.deepEqual([run.provider, run.status, run.trouble], ['Gemini', 'Failed', 'Crowded'])
      answer = () => reply([], { stop_reason: 'refusal' })
      sent.length = 0
      await assert.rejects(quiz(), /declined/)
      assert.equal(sent.length, 1)

      // A try-out asks only the model it names, and only for an administrator.
      answer = gemini
      sent.length = 0
      const attempt = () => ({ id: randomUUID(), ...backup })
      const tried = await domain.tryAi(admin, 'maple', attempt())
      assert.match(tried.question.prompt, /echo/)
      assert.equal(sent.length, 1)
      assert.equal((await last()).feature, 'Try-out')
      await assert.rejects(domain.tryAi(teacher, 'maple', attempt()), (err) => err.status === 403)
      await assert.rejects(
        domain.tryAi(as('cedar', 'staff-cedar'), 'cedar', attempt()),
        /Add a key for this provider first/,
      )

      // Without the first key the backup still answers, and other settings can still be saved.
      const path = join(process.env.TC_HOME, 'maple.ai')
      const both = readFileSync(path)
      rmSync(path)
      assert.equal((await teacher((tx) => domain.aiStatus(tx, 'maple'))).ready, false)
      await admin((tx) =>
        domain.saveAiSettings(tx, 'maple', {
          ...choose,
          backup,
          dailyLimit: 150,
          version: choose.version + 2,
        }),
      )
      writeFileSync(path, both)
      await admin((tx) => domain.disconnectAi(tx, 'maple', { provider: 'Gemini' }))
      const after = await admin((tx) => domain.aiSettings(tx, 'maple'))
      assert.deepEqual([after.provider, after.backup], ['Claude', null])
      await admin((tx) => domain.disconnectAi(tx, 'maple', { provider: 'Claude' }))
      assert.equal((await teacher((tx) => domain.aiStatus(tx, 'maple'))).ready, false)
    } finally {
      globalThis.fetch = native
      delete process.env.TC_LIVE
      delete process.env.TC_STAFF_ONLY
      delete process.env.TC_CONNECTOR_KEY
    }
  })

  await t.test('Direct queries keep AI records and lesson quizzes inside the school', async () => {
    const as = (user, step, school = 'maple') => scoped(db, { school, user }, step)
    const count = async (user, table) =>
      Number(
        (await as(user, (tx) => tx.execute(sql`SELECT count(*) AS n FROM ${sql.raw(table)}`)))
          .rows[0].n,
      )
    assert.equal(await count(maple.login, 'campus.ai_runs'), 0)
    assert.equal(await count('lmspupil', 'campus.ai_settings'), 0)
    assert.equal(await count(maple.login, 'campus.recent_ai()'), 0)
    assert.ok(await count('staff-maple', 'campus.recent_ai()'))
    const own = await as(
      'staff-cedar',
      (tx) => tx.execute(sql`SELECT name FROM campus.recent_ai()`),
      'cedar',
    )
    assert.ok(own.rows.length && own.rows.every((x) => x.name !== maple.login + ' name'))
    assert.equal(await count('staff-maple', 'campus.ai_settings'), 1)
    const denied = (user, query) =>
      assert.rejects(
        as(user, (tx) => tx.execute(query)),
        (err) => err.cause?.code === '42501',
      )
    await denied(
      'staff-maple',
      sql`INSERT INTO campus.ai_runs(school_id,id,actor,feature,provider,model)
      VALUES('maple',gen_random_uuid(),'staff-maple','Quiz','Sample','')`,
    )
    await denied(maple.login, sql`SELECT campus.lesson_quiz(${maple.lesson}::uuid,NULL,NULL)`)
    const none = await as(maple.login, (tx) =>
      tx.execute(sql`UPDATE campus.ai_settings SET daily_limit=5000`),
    )
    assert.equal(none.rowCount, 0)
    const { rows } = await as('lmspupil', (tx) =>
      tx.execute(sql`SELECT campus.start_ai(gen_random_uuid(),'Quiz','Sample','') AS result`),
    )
    assert.equal(rows[0].result, 'Denied')
    // A teacher cannot record a try-out. A request that never ended stops counting after five minutes.
    const start = (user, purpose) =>
      as(user, async (tx) => {
        const { rows } = await tx.execute(
          sql`SELECT campus.start_ai(gen_random_uuid(),${purpose}::text,'Sample','') AS result`,
        )
        return rows[0].result
      })
    assert.equal(await start(maple.login, 'Try-out'), 'Denied')
    assert.equal(await start('staff-maple', 'Try-out'), 'Started')
    const file = (name) => readFileSync(join(process.env.TC_HOME, name), 'utf8').trim()
    const owner = new pg.Client({
      host: '127.0.0.1',
      port: Number(file('port')),
      database: 'postgres',
      user: 'tc_owner',
      password: file('owner.key'),
    })
    await owner.connect()
    await owner
      .query('BEGIN')
      .then(() => owner.query('ALTER TABLE campus.ai_runs NO FORCE ROW LEVEL SECURITY'))
      .then(() =>
        owner.query(
          "UPDATE campus.ai_runs SET created=now()-interval '6 minutes' WHERE status='Running'",
        ),
      )
      .then(() => owner.query('ALTER TABLE campus.ai_runs FORCE ROW LEVEL SECURITY'))
      .then(() => owner.query('COMMIT'))
      .finally(() => owner.end())
    assert.equal(await start('staff-maple', 'Try-out'), 'Started')
    const { rows: old } = await as('staff-maple', (tx) =>
      tx.execute(
        sql`SELECT status,trouble FROM campus.ai_runs WHERE created<now()-interval '5 minutes'`,
      ),
    )
    assert.deepEqual(old, [{ status: 'Failed', trouble: 'Down' }])
  })
}
