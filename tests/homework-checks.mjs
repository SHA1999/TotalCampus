import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Homework that goes to school, and a parent who hands in for a small child.
export async function homeworkTests({ t, call, ok, fails, db, scoped, sql, url, schools, today }) {
  const homework = (s, fields) => ({
    id: randomUUID(),
    sectionId: s.section.id,
    subjectId: s.subject,
    kind: 'Assignment',
    title: 'Colour the map',
    instructions: '',
    due: today,
    maximum: 10,
    questions: [],
    published: true,
    version: 0,
    ...fields,
  })
  const answer = { body: 'Our map', link: '', answers: [], version: 0 }

  await t.test('The teacher ticks who brought homework to school', async () => {
    for (const s of schools) {
      const work = homework(s, { handIn: 'School' })
      await fails(
        400,
        call('learning/work', s.teacher, {
          ...work,
          kind: 'Quiz',
          questions: [{ prompt: 'Which?', options: ['A', 'B'], answer: 0, marks: 1 }],
        }),
        /answered in the app/,
      )
      await ok(call('learning/work', s.teacher, work))
      const task = `learning/students/${s.child.studentId}/work/${work.id}`
      const open = await ok(call(task, s.pupil))
      assert.deepEqual([open.handIn, open.answers, open.submission], ['School', false, null])
      await fails(409, call(task, s.pupil, answer), /goes to school/)

      const path = `learning/work/${work.id}/brought`
      const tick = { enrolmentIds: [s.child.id], brought: true }
      await fails(404, call(path, s.outsider, tick))
      await fails(403, call(path, s.pupil, tick))
      await fails(409, call(path, s.teacher, { ...tick, enrolmentIds: [randomUUID()] }), /changed/)
      for (let i = 0; i < 2; i++) await ok(call(path, s.teacher, tick))
      const row = async () =>
        (await ok(call('learning/teaching', s.teacher))).work.find((x) => x.id === work.id)
      const { submitted, toMark, handIn } = await row()
      assert.deepEqual([submitted, toMark, handIn], [1, 0, 'School'])
      const seen = await ok(call(task, s.parent))
      assert.deepEqual([seen.submission.by, seen.late, seen.marks], ['School', false, null])
      // The place to hand in stays once somebody brought it.
      const moved = { ...work, handIn: 'App', version: 1 }
      await fails(409, call('learning/work', s.teacher, moved), /already answered/)

      await ok(call(path, s.teacher, { ...tick, brought: false }))
      assert.equal((await row()).submitted, 0)
      await ok(call(path, s.teacher, tick))
      const marks = { enrolmentId: s.child.id, marks: 9, feedback: 'Neat.', version: 1 }
      await ok(call(`learning/work/${work.id}/marks`, s.teacher, marks))
      await fails(409, call(path, s.teacher, { ...tick, brought: false }), /marks/)
      assert.equal((await ok(call(task, s.parent))).submission.feedback, 'Neat.')

      // A tick is only for homework that goes to school.
      const online = homework(s)
      await ok(call('learning/work', s.teacher, online))
      await fails(409, call(`learning/work/${online.id}/brought`, s.teacher, tick))
      const forged = `INSERT INTO campus.learning_submissions(school_id,work_id,enrolment_id,late,handed_in_by)
        VALUES('${s.school}','${online.id}','${s.child.id}',false,'School')`
      await assert.rejects(
        scoped(db, { school: s.school, user: s.login }, (tx) => tx.execute(sql.raw(forged))),
        (e) => (e.cause ?? e).code === '42501',
      )
      await ok(call('learning/remove', s.teacher, { kind: 'work', id: online.id, version: 1 }))
    }
  })

  await t.test('A parent hands in for a child up to the class the school set', async () => {
    for (const s of schools) {
      const profile = await ok(call('school/profile', s.token))
      assert.equal(profile.parentsHelpTo, 5)
      let version = profile.version
      const upTo = async (parentsHelpTo) => {
        await ok(call('school/profile', s.token, { ...profile, parentsHelpTo, version }))
        version++
      }
      const work = homework(s, { title: 'Family tree' })
      await ok(call('learning/work', s.teacher, work))
      const task = `learning/students/${s.child.studentId}/work/${work.id}`
      const file = { id: randomUUID(), name: 'tree.txt', bytes: 4 }
      await upTo(null)
      assert.equal((await ok(call(task, s.parent))).answers, false)
      await fails(403, call(task, s.parent, answer))
      await fails(403, call('learning/files', s.parent, file))

      await upTo(s.section.grade)
      assert.equal((await ok(call(task, s.parent))).answers, true)
      await ok(call('learning/files', s.parent, file))
      const part = await fetch(`${url}/learning/files/${file.id}/parts/0`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          Authorization: 'Bearer ' + s.parent,
        },
        body: Buffer.from('tree'),
      })
      assert.ok(part.ok, String(part.status))
      await ok(call(task, s.parent, { ...answer, files: [file.id] }))
      const { roster } = await ok(call('learning/work/' + work.id, s.teacher))
      const mine = roster.find((x) => x.enrolmentId === s.child.id).submission
      assert.deepEqual([mine.by, mine.files.length], ['Parent', 1])
      // The student can change it and keep the file their parent added.
      const change = { ...answer, body: 'My tree', files: [file.id], version: 1 }
      await ok(call(task, s.pupil, change))
      assert.equal((await ok(call(task, s.pupil))).submission.by, 'Student')

      // A quiz, a lesson and another child stay closed to a parent.
      const quiz = homework(s, {
        kind: 'Quiz',
        questions: [{ prompt: 'Which?', options: ['A', 'B'], answer: 0, marks: 1 }],
      })
      await ok(call('learning/work', s.teacher, quiz))
      const test = `learning/students/${s.child.studentId}/work/${quiz.id}`
      assert.equal((await ok(call(test, s.parent))).answers, false)
      await fails(403, call(test, s.parent, { ...answer, body: '', answers: [0] }))
      await fails(404, call(task.replace(s.child.studentId, s.other.studentId), s.parent, answer))
      await ok(call('learning/remove', s.teacher, { kind: 'work', id: quiz.id, version: 1 }))
      await upTo(5)
    }
  })
}
