import { seedStudent } from './seed-student.mjs'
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
    await seedStudent({ db, scoped, sql }, id, token === b ? 'cedar' : 'maple')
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
    // With one branch the section is simply in it, and its name says nothing about branches.
    const { branches, sections } = await read(a)
    assert.deepEqual(sections, [
      { ...section, branchId: branches[0].id, label: 'A', enrolled: 0, archived: 0, version: 1 },
    ])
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
    'Sections are edited, filled, emptied and deleted with their history kept',
    async () => {
      const make = async (name, capacity, fields = {}) => {
        const id = randomUUID()
        assert.equal((await create(admin, { id, name, capacity, ...fields })).status, 201)
        return id
      }
      const find = async (id) => (await read(a)).sections.find((s) => s.id === id)
      const edit = (id, fields, token = admin) => call('erp/sections/' + id, token, fields)
      const erase = (id, version, token = admin) =>
        call(`erp/sections/${id}/delete`, token, { version })
      const change = (id, body, token = admin) => call(`erp/sections/${id}/students`, token, body)
      const from = await make('EDIT', 3)
      const to = await make('NEXT', 2)
      const names = ['Pupil Chandra', 'Pupil Asha', 'Pupil Bala']
      const pupils = []
      for (const name of names) pupils.push(await admit(a, name))
      const [chandra, asha, bala] = pupils
      const seat = async (pupil) =>
        (await read(a)).students.find((s) => s.id === pupil.id).placement
      const pick = async (...list) =>
        Promise.all(list.map(async (s) => ({ id: s.id, version: (await seat(s)).version })))
      const refused = async (result, status, text) => {
        const { status: got, data } = await result
        assert.equal(got, status)
        if (text) assert.match(data.message, text)
      }

      // Everyone at once, numbered in name order. A retry changes nothing.
      const all = { action: 'add', students: pupils.map((s) => s.id) }
      await refused(change(to, all), 409, /2 free seats, and you chose 3 students/)
      assert.equal(await seat(asha), undefined)
      assert.equal((await change(from, all)).status, 201)
      assert.equal((await change(from, all)).status, 201)
      assert.deepEqual(
        [await seat(asha), await seat(bala), await seat(chandra)].map((p) => [p.roll, p.version]),
        [
          [1, 1],
          [2, 1],
          [3, 1],
        ],
      )
      await refused(change(to, { action: 'add', students: [asha.id] }), 409, /another section/)
      await refused(change(from, { action: 'add', students: [asha.id, asha.id] }), 400)
      await refused(change(from, { action: 'add', students: [other.id] }), 404)

      // Details: seats cannot go below the students, and stale or duplicate edits are refused.
      await refused(edit(from, { name: 'EDIT', capacity: 2, version: 1 }), 409, /at least 3 seats/)
      await refused(edit(from, { name: 'NEXT', capacity: 3, version: 1 }), 409, /already has/)
      for (const name of ['A?', 'RED  HOUSE', 'RED-', 'A NAME TOO LONG'])
        await refused(edit(from, { name, capacity: 3, version: 1 }), 400)
      await refused(edit(from, { name: 'EDIT', capacity: 3, version: 1, year: 2027 }), 400)
      await refused(edit(from, { name: 'EDIT', capacity: 9, version: 1 }, b), 404)
      const renamed = { name: ' lotus pond ', capacity: 5, version: 1 }
      assert.equal((await edit(from, renamed)).status, 201)
      assert.equal((await edit(from, renamed)).status, 201)
      await refused(edit(from, { ...renamed, capacity: 6 }), 409)
      const saved = await find(from)
      assert.deepEqual(
        [saved.name, saved.capacity, saved.version, saved.enrolled],
        ['LOTUS POND', 5, 2, 3],
      )

      // Moving keeps a free roll number and otherwise gives the next one.
      assert.equal(
        (await assign(admin, bala.id, { sectionId: to, roll: 1, version: 1 })).status,
        201,
      )
      const stale = [{ id: asha.id, version: 7 }]
      await refused(change(from, { action: 'move', sectionId: to, students: stale }), 409)
      const move = { action: 'move', sectionId: to, students: await pick(asha) }
      assert.equal((await change(from, move)).status, 201)
      assert.equal((await change(from, move)).status, 201)
      assert.equal((await seat(asha)).roll, 2)
      await refused(
        change(from, { action: 'move', sectionId: to, students: await pick(chandra) }),
        409,
        /NEXT is full/,
      )
      const later = await make('NEXT', 5, { year: 2028 })
      await refused(
        change(from, { action: 'move', sectionId: later, students: await pick(chandra) }),
        400,
      )

      // Removed students wait for a section of the same year and can join one again.
      const list = (year) =>
        call(`students?section=pending&grade=7&year=${year}&size=200`, admin).then((r) =>
          r.data.rows.map((s) => s.id),
        )
      const out = { action: 'remove', students: await pick(asha, bala) }
      assert.equal((await change(to, out)).status, 201)
      assert.equal((await change(to, out)).status, 201)
      assert.equal(await seat(asha), undefined)
      assert.ok((await list(2026)).includes(asha.id))
      assert.ok(!(await list(2028)).includes(asha.id))
      await refused(change(later, { action: 'add', students: [asha.id] }), 400, /academic year/)
      assert.equal((await change(from, { action: 'add', students: [asha.id] })).status, 201)
      assert.deepEqual(await seat(asha), { sectionId: from, roll: 4, version: 4 })

      // Only an empty, unused section can go.
      await refused(erase(from, 2), 409, /2 students/)
      await refused(erase(to, 9), 409)
      await refused(erase(to, 1, b), 404)
      const teacher = { teacher: 'staff-maple', version: 0 }
      assert.equal((await call(`erp/sections/${to}/teacher`, admin, teacher)).status, 201)
      assert.equal((await erase(to, 1)).status, 201)
      assert.equal(await find(to), undefined)
      await refused(erase(to, 1), 404)
      assert.equal((await erase(later, 1)).status, 201)
      const { rows } = await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
        tx.execute(sql`SELECT action,detail FROM campus.academic_events
          WHERE section_id IN (${from},${to}) AND enrolment_id IS NULL ORDER BY created,action`),
      )
      assert.deepEqual(
        rows.filter((e) => e.detail),
        [
          { action: 'Section changed', detail: 'EDIT, 3 seats to LOTUS POND, 5 seats' },
          { action: 'Section deleted', detail: 'Class 7 NEXT, 2026, 2 seats' },
        ],
      )

      const viewer = await grant('Education User')
      await refused(edit(from, { name: 'LOTUS', capacity: 9, version: 2 }, viewer), 403)
      await refused(erase(from, 2, viewer), 403)
      await refused(change(from, { action: 'add', students: [bala.id] }, viewer), 403)
      const again = await grant('ERP Admin')
      const rest = await pick(asha, chandra)
      assert.equal((await change(from, { action: 'remove', students: rest }, again)).status, 201)
      assert.equal((await erase(from, 2, again)).status, 201)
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
