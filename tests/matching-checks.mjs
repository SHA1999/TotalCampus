import { seedStudent } from './seed-student.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

// One child is one student, and one parent is one record. See docs/admission-onboarding.md, section 1.8.
// Cedar asks for no documents and no fee here, so each case goes from the form to the student.
export async function matchingTests({
  t,
  call,
  a,
  b,
  db,
  scoped,
  sql,
  url,
  worker,
  processEvents,
}) {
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
  const signIn = async (login, role) => {
    const password = randomUUID()
    await ok(call('crm', b, { action: 'staff', login, name: login, active: true, password, role }))
    return (await ok(call('login', null, { school: 'cedar', login, password }))).token
  }
  const settle = async (rounds = 6) => {
    for (let i = 0; i < rounds; i++) await processEvents(worker, db)
  }
  const query = async (statement) =>
    (await scoped(db, { school: 'cedar', user: 'automation' }, (tx) => tx.execute(statement))).rows
  const desk = await signIn('matchdesk', 'Counsellor')
  const viewer = await signIn('matchviewer', 'Viewer')
  const year = Number(today.slice(0, 4)) + 1
  const caseOf = (id) => ok(call('onboarding/' + id, b))
  const act = async (id, body, token = b) =>
    call('onboarding/' + id, token, { version: (await caseOf(id)).version, ...body })

  const suresh = { name: 'Suresh Verma', relationship: 'Father', phone: '9833300001' }
  // A family at the desk, with the form filled in and sent.
  const family = async (student, birthDate, guardians, fields = {}) => {
    const id = randomUUID()
    const [first] = guardians
    await ok(
      call('onboarding/walk-in', b, {
        id,
        student,
        guardian: first.name,
        phone: first.phone,
        grade: 3,
        year,
        ...fields,
      }),
    )
    await settle()
    await send(id, student, birthDate, guardians)
    return id
  }
  const send = async (id, student, birthDate, guardians) => {
    const { link } = await ok(act(id, { action: 'fill_in' }))
    const session = decodeURIComponent(link.split('#s=')[1])
    const form = async (path, body) => {
      const res = await fetch(url + '/public/onboarding/cedar/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-onboarding-session': session, 'Content-Type': 'application/json' },
        body: body && JSON.stringify(body),
      })
      const data = await res.json()
      assert.ok(res.ok, JSON.stringify(data))
      return data
    }
    await form('draft', {
      version: (await form('case')).version,
      draft: {
        student: { name: student, birthDate, gender: 'Male', identityNumber: '' },
        parents: {
          mother: guardians.find((g) => g.relationship === 'Mother')?.name ?? '',
          father: guardians.find((g) => g.relationship === 'Father')?.name ?? '',
        },
        guardians: guardians.map((g) => ({ email: '', occupation: '', ...g })),
        address: '12 Lake Road, Pune',
        previousSchool: { name: '', lastGrade: '', board: '' },
        admissionType: 'New',
        medical: '',
      },
    })
    await form('submit', { consent: true, version: (await form('case')).version })
    await settle()
  }
  const open = (c) => c.matches.filter((m) => !m.answer)
  const answer = async (id, kind, reply, token) => {
    const m = (await caseOf(id)).matches.find((x) => x.kind === kind)
    return act(id, { action: 'answer_match', match: m.id, answer: reply }, token)
  }
  const admit = async (id) => {
    await ok(act(id, { action: 'approve', withoutFee: true }))
    await settle()
    const c = await caseOf(id)
    assert.equal(c.state, 'Completed', JSON.stringify([c.state, c.error, open(c)]))
    const [row] = await query(
      sql`SELECT student_id AS student FROM campus.onboardings WHERE id=${id}`,
    )
    return { ...c, student: row.student }
  }
  const parentsOf = async (student) =>
    (await ok(call('erp/students/' + student, b))).guardians.map((g) => ({
      id: g.id,
      name: g.name,
      phone: g.phone,
      relationship: g.relationship,
      status: g.status,
      login: g.login,
    }))
  let ravi, asha

  await t.test('Names are compared by their words, not by the first name', async () => {
    const same = async (x, y) => {
      const [r] = await query(
        sql`SELECT campus.same_name(${x},${y}) AS same,campus.like_name(${x},${y}) AS alike`,
      )
      return [r.same, r.alike]
    }
    assert.deepEqual(await same('Ravi Verma', 'Verma,  ravi'), [true, true])
    assert.deepEqual(await same('Ravi', 'Ravi Verma'), [false, true])
    assert.deepEqual(await same('R. Verma', 'Ravi Verma'), [false, true])
    assert.deepEqual(await same('Ravi K Verma', 'Ravi Kumar Verma'), [false, true])
    assert.deepEqual(await same('Ravi Verma', 'Ravi Reddy'), [false, false])
    assert.deepEqual(await same('test offline', 'test adm student'), [false, false])
    assert.deepEqual(await same('రవి వర్మ', 'రవి రెడ్డి'), [false, false])
    assert.deepEqual(await same('-', '.'), [false, false])
  })

  await t.test('Children with the same first name are admitted without a question', async () => {
    const first = await family('Ravi Verma', '2018-04-11', [suresh])
    assert.deepEqual((await caseOf(first)).matches, [])
    ravi = await admit(first)
    const reddy = await family('Ravi Reddy', '2018-09-02', [
      { name: 'Anil Reddy', relationship: 'Father', phone: '9833300002' },
    ])
    assert.deepEqual((await caseOf(reddy)).matches, [])
    await admit(reddy)
  })

  await t.test('A brother or sister joins the same parent, after staff confirm it', async () => {
    const id = await family('Asha Verma', '2020-01-19', [suresh])
    let c = await caseOf(id)
    assert.equal(c.state, 'Review')
    const [m] = open(c)
    assert.equal(c.matches.length, 1)
    assert.deepEqual(
      [m.kind, m.name, m.given, m.phone, m.facts, m.children.map((x) => x.name)],
      [
        'Parent',
        'Suresh Verma',
        'Suresh Verma',
        suresh.phone,
        ['Same name', 'Same mobile number'],
        ['Ravi Verma'],
      ],
    )
    await fails(
      409,
      act(id, { action: 'approve', withoutFee: true }),
      /a question about this family/,
    )
    await fails(400, answer(id, 'Parent', 'Different child'), /one of the answers/)
    await ok(answer(id, 'Parent', 'Same parent', desk))
    asha = await admit(id)
    const [one, two] = [await parentsOf(ravi.student), await parentsOf(asha.student)]
    assert.equal(one.length, 1)
    assert.deepEqual(one, two)
    assert.equal(two[0].status, 'Verified')
    assert.ok(two[0].login)
    assert.deepEqual(
      asha.siblings.map((s) => [s.name, s.number]),
      [['Ravi Verma', ravi.studentNumber]],
    )
    const record = await ok(call('erp/students/' + ravi.student, b))
    assert.deepEqual(
      record.siblings.map((s) => s.name),
      ['Asha Verma'],
    )
  })

  await t.test(
    'The parent shows while the number is entered, and can be chosen there',
    async () => {
      const found = await ok(
        call('families/find', desk, { phone: suresh.phone, student: 'Ravi V' }),
      )
      assert.deepEqual(
        found.parents.map((p) => [p.name, p.children.map((x) => x.name)]),
        [['Suresh Verma', ['Asha Verma', 'Ravi Verma']]],
      )
      assert.deepEqual(
        found.same.map((x) => [x.name, x.number]),
        [['Ravi Verma', ravi.studentNumber]],
      )
      // Only what staff need to recognise the family.
      assert.doesNotMatch(JSON.stringify(found), /2018|Lake Road|9833300001/)
      await fails(403, call('families/find', viewer, { phone: suresh.phone }))
      await fails(400, call('families/find', desk, { phone: '98333' }))
      assert.deepEqual(await ok(call('families/find', a, { phone: suresh.phone })), {
        parents: [],
        same: [],
        cases: [],
      })
      const [parent] = found.parents
      await fails(
        409,
        call('onboarding/walk-in', b, {
          id: randomUUID(),
          student: 'Dev Verma',
          guardian: 'Suresh Verma',
          phone: '9833300009',
          grade: 3,
          knownParent: parent.id,
        }),
        /no longer has this mobile number/,
      )
      const id = await family('Dev Verma', '2021-07-30', [suresh], { knownParent: parent.id })
      const c = await caseOf(id)
      assert.deepEqual(
        c.matches.map((m) => [m.answer, /chose this parent/.test(m.note)]),
        [['Same parent', true]],
      )
      const dev = await admit(id)
      assert.equal(dev.siblings.length, 2)
      assert.equal((await parentsOf(dev.student))[0].id, parent.id)
      // The same choice on a new lead.
      const lead = {
        id: randomUUID(),
        student: 'Mira Verma',
        guardian: 'Suresh Verma',
        phone: suresh.phone,
        source: 'Referral',
        grade: 2,
        followUp: null,
        note: '',
        knownParent: parent.id,
      }
      await ok(call('enquiries', desk, lead))
      const [saved] = await query(
        sql`SELECT known_parent AS parent FROM campus.enquiries WHERE id=${lead.id}`,
      )
      assert.equal(saved.parent, parent.id)
    },
  )

  await t.test('Twins are asked about, and only a manager answers', async () => {
    const id = await family('Arun Verma', '2020-01-19', [suresh])
    const c = await caseOf(id)
    const m = c.matches.find((x) => x.kind === 'Student')
    assert.deepEqual(
      [m.name, m.facts],
      ['Asha Verma', ['Different name', 'Same birth date', 'Same mobile number']],
    )
    await fails(403, answer(id, 'Student', 'Different child', desk), /Manager/)
    await ok(answer(id, 'Student', 'Different child'))
    await ok(answer(id, 'Parent', 'Same parent'))
    await admit(id)
  })

  await t.test('The same child under another number is not added twice', async () => {
    const id = await family('Verma Ravi', '2018-04-11', [
      { name: 'Kiran Verma', relationship: 'Mother', phone: '9833300003' },
    ])
    const [m] = open(await caseOf(id))
    assert.deepEqual(m.facts, ['Same name', 'Same birth date', 'Different mobile number'])
    await ok(answer(id, 'Student', 'Same child'))
    await settle()
    const c = await caseOf(id)
    assert.equal(c.state, 'Cancelled')
    assert.match(c.ended, new RegExp('Already here: Ravi Verma, ' + ravi.studentNumber))
    const [lead] = await query(sql`SELECT stage FROM campus.enquiries WHERE id=${id}`)
    assert.equal(lead.stage, 'Lost')
  })

  await t.test('An answer ends when what it was based on changes', async () => {
    const id = await family('Asha', '2020-01-20', [suresh])
    await ok(answer(id, 'Student', 'Different child'))
    await ok(answer(id, 'Parent', 'Same parent'))
    await ok(act(id, { action: 'corrections', note: 'Check the birth date.' }))
    await settle()
    await send(id, 'Asha', '2020-01-19', [suresh])
    const c = await caseOf(id)
    assert.deepEqual(
      c.matches.map((m) => [m.kind, m.name, m.answer]),
      [
        ['Student', 'Asha Verma', null],
        ['Student', 'Arun Verma', null],
        ['Parent', 'Suresh Verma', 'Same parent'],
      ].sort((x, y) => (x[0] === y[0] ? 0 : x[0] === 'Student' ? -1 : 1)),
    )
    await ok(act(id, { action: 'cancel', reason: 'Entered by mistake' }))
    await settle()
  })

  await t.test('A mother who gives the father’s number becomes a parent of her own', async () => {
    const kiran = { name: 'Kiran Verma', relationship: 'Mother', phone: suresh.phone }
    const id = await family('Leela Verma', '2022-03-03', [kiran])
    const [m] = open(await caseOf(id))
    assert.deepEqual(m.facts, ['Different name', 'Same mobile number'])
    // Somebody else's number stops the case until it is corrected.
    await ok(answer(id, 'Parent', 'Not related'))
    await fails(409, act(id, { action: 'approve', withoutFee: true }))
    await ok(answer(id, 'Parent', 'Same family'))
    const leela = await admit(id)
    const parents = await parentsOf(leela.student)
    const [father] = await parentsOf(ravi.student)
    assert.deepEqual(parents.map((g) => [g.name, g.phone, g.relationship]).sort(), [
      ['Kiran Verma', '', 'Mother'],
      ['Suresh Verma', suresh.phone, 'Father'],
    ])
    assert.ok(parents.some((g) => g.id === father.id))
  })

  await t.test('Two children admitted at the same moment still get one parent', async () => {
    const mother = { name: 'Nila Das', relationship: 'Mother', phone: '9833300004' }
    const one = await family('Om Das', '2019-02-02', [mother])
    const two = await family('Uma Das', '2021-02-02', [mother])
    assert.deepEqual((await caseOf(two)).matches, [])
    // Both are approved before either student exists.
    await ok(act(one, { action: 'approve', withoutFee: true }))
    await ok(act(two, { action: 'approve', withoutFee: true }))
    await settle()
    const states = [await caseOf(one), await caseOf(two)]
    const back = states.find((c) => c.state !== 'Completed')
    assert.equal(back.state, 'Review')
    assert.equal(open(back)[0].kind, 'Parent')
    await ok(answer(back.id, 'Parent', 'Same parent'))
    await admit(back.id)
    const [{ n }] = await query(
      sql`SELECT count(*)::int AS n FROM campus.guardians WHERE phone=${mother.phone}`,
    )
    assert.equal(n, 1)
  })

  await t.test('Two open cases of one child are asked about once', async () => {
    const pia = { name: 'Rosa Pinto', relationship: 'Mother', phone: '9833300005' }
    const one = await family('Pia Pinto', '2019-05-05', [pia])
    const two = await family('Pia  A Pinto', '2019-05-05', [pia])
    const [m] = open(await caseOf(two))
    assert.deepEqual(
      [m.kind, m.name, m.reference],
      ['Student', 'Pia Pinto', (await caseOf(one)).reference],
    )
    await admit(one)
    // The question now names the student whom the first case made.
    assert.match((await caseOf(two)).matches.find((x) => x.kind === 'Student').number, /-/)
    await ok(answer(two, 'Student', 'Same child'))
    await settle()
    assert.equal((await caseOf(two)).state, 'Cancelled')
  })

  await t.test('Repeated records of a parent are found and joined', async () => {
    const lead = (student, guardian) => ({
      id: randomUUID(),
      student,
      guardian,
      phone: '9833300006',
      source: 'Referral',
      grade: 4,
      followUp: null,
      note: '',
    })
    const ids = [
      lead('Ira Bose', 'Tara Bose'),
      lead('Neel Bose', 'Tara'),
      lead('Zoya Khan', 'Sana Khan'),
    ]
    for (const x of ids) {
      await ok(call('enquiries', b, x))
      await seedStudent({ db, scoped, sql }, x.id, 'cedar')
    }
    await fails(403, call('erp/guardians/repeated', desk))
    const list = await ok(call('erp/guardians/repeated', b))
    const [group] = list.filter((x) => x.phone === '9833300006')
    assert.deepEqual(group.records.map((r) => r.name).sort(), ['Tara', 'Tara Bose'])
    const [keep, gone] = group.records
    assert.equal(keep.name, 'Tara Bose')
    const [sana] = await query(sql`SELECT id FROM campus.guardians WHERE name='Sana Khan'`)
    await fails(
      409,
      call('erp/guardians/join', b, { keep: keep.id, join: [sana.id] }),
      /same parent/,
    )
    await fails(403, call('erp/guardians/join', desk, { keep: keep.id, join: [gone.id] }))
    await fails(409, call('erp/guardians/join', a, { keep: keep.id, join: [gone.id] }))
    await ok(call('erp/guardians/join', b, { keep: keep.id, join: [gone.id] }))
    await fails(409, call('erp/guardians/join', b, { keep: keep.id, join: [gone.id] }))
    const [neel] = await query(sql`SELECT id FROM campus.students WHERE name='Neel Bose'`)
    const record = await ok(call('erp/students/' + neel.id, b))
    assert.deepEqual(
      record.guardians.map((g) => [g.id, g.studentCount]),
      [[keep.id, 2]],
    )
    assert.deepEqual(
      record.siblings.map((s) => s.name),
      ['Ira Bose'],
    )
    assert.ok(!(await ok(call('erp/guardians/repeated', b))).some((x) => x.phone === '9833300006'))
    assert.ok(!(await ok(call('erp/guardians?q=tara', b))).some((g) => g.id === gone.id))
  })

  await t.test('A student list stops the same child and lets twins share a parent', async () => {
    const row = (student, dob, phone = '9833300007', guardian = 'Vijay Rao') => ({
      student,
      guardian,
      phone,
      grade: '5',
      birthDate: dob,
    })
    const send = (rows, commit = false) =>
      call('imports', b, { kind: 'students', requestId: randomUUID(), commit, rows })
    const blocked = await ok(
      send([
        row('Ravi Verma', '2018-04-11', '9833300008'),
        row('Asha', '2011-01-01', suresh.phone),
      ]),
    )
    assert.deepEqual(
      blocked.errors.map((e) => e.row),
      [2, 3],
    )
    assert.match(blocked.errors[0].message, /already a student/)
    const twins = [row('Anu Rao', '2015-08-08'), row('Balu Rao', '2015-08-08')]
    assert.equal((await ok(send(twins, true))).saved, 2)
    const parents = await query(sql`SELECT count(l.*)::int AS children FROM campus.guardians g
      JOIN campus.student_guardians l ON l.guardian_id=g.id WHERE g.phone='9833300007' GROUP BY g.id`)
    assert.deepEqual(parents, [{ children: 2 }])
  })

  await t.test('A child who left comes back under the same student record', async () => {
    const leave = (extra = {}) =>
      call('erp/withdrawals', b, {
        studentId: ravi.student,
        leftOn: today,
        reason: 'Moved to another city',
        conduct: 'Good',
        ...extra,
      })
    // A student needs a year before leaving can be recorded.
    const section = async (y, grade) => {
      const id = randomUUID()
      await ok(call('erp/sections', b, { id, year: y, grade, name: 'MATCH', capacity: 30 }))
      return id
    }
    const first = await section(year, 3)
    await section(year + 1, 4)
    const [annual] = await query(
      sql`SELECT id FROM campus.annual_enrolments WHERE student_id=${ravi.student} AND active`,
    )
    await ok(
      call('students/' + annual.id + '/placement', b, {
        sectionId: first,
        roll: 1,
        version: 0,
      }),
    )
    await ok(leave())
    const id = await family('Ravi Verma', '2018-04-11', [suresh], { grade: 4, year: year + 1 })
    let c = await caseOf(id)
    const m = c.matches.find((x) => x.kind === 'Student')
    assert.equal(m.left, today)
    await ok(answer(id, 'Student', 'Same child'))
    c = await caseOf(id)
    assert.deepEqual([c.state, c.returning], ['Review', true])
    // They are his parents already, so nobody is asked about them, unless he is another child after all.
    assert.deepEqual(open(c), [])
    await ok(answer(id, 'Student', 'Different child'))
    c = await caseOf(id)
    assert.deepEqual([c.returning, open(c).map((x) => x.kind)], [false, ['Parent']])
    await ok(answer(id, 'Student', 'Same child'))
    assert.deepEqual(open(await caseOf(id)), [])
    const back = await admit(id)
    assert.equal(back.student, ravi.student)
    assert.equal(back.studentNumber, ravi.studentNumber)
    assert.equal(back.admissionNo, ravi.admissionNo)
    const years = await query(sql`SELECT year,grade,kind,active FROM campus.annual_enrolments
      WHERE student_id=${ravi.student} ORDER BY year`)
    assert.deepEqual(years, [
      { year, grade: 3, kind: 'Admission', active: false },
      { year: year + 1, grade: 4, kind: 'Readmission', active: true },
    ])
    assert.equal((await parentsOf(ravi.student)).length, 1)
    const [{ away, returns }] = await query(sql`SELECT
      (SELECT count(*)::int FROM campus.student_withdrawals WHERE student_id=${ravi.student}) AS away,
      (SELECT count(*)::int FROM campus.student_returns WHERE student_id=${ravi.student}) AS returns`)
    assert.deepEqual([away, returns], [0, 1])
    // He can leave and come back once more in the same year, to the same class.
    await ok(leave())
    const again = await family('Ravi Verma', '2018-04-11', [suresh], { grade: 4, year: year + 1 })
    await ok(answer(again, 'Student', 'Same child'))
    assert.equal((await admit(again)).student, ravi.student)
  })
}
