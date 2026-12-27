import { seedStudent } from './seed-student.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const indiaToday = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

// Several branches inside one school. Cedar keeps its single branch, so nothing changes there.
export async function branchTests({
  t,
  call,
  read,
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
  const branches = (token) => ok(call('school/branches', token))
  const branch = (fields = {}) => ({
    id: randomUUID(),
    name: 'Kondapur',
    address: '4 Lake View Road, Kondapur',
    phone: '040 5550 1234',
    active: true,
    version: 0,
    ...fields,
  })
  const save = (token, body) => call('school/branches', token, body)
  let phone = 9_700_000_000
  const lead = (fields = {}) => ({
    id: randomUUID(),
    student: 'Branch Child',
    guardian: 'Branch Parent',
    phone: String(++phone),
    source: 'Referral',
    grade: 6,
    followUp: null,
    note: '',
    ...fields,
  })
  const leadOf = async (token, id) => (await read(token)).enquiries.find((e) => e.id === id)
  const student = async (token, fields) => {
    const enquiry = lead(fields)
    await ok(call('enquiries', token, enquiry))
    await seedStudent({ db, scoped, sql }, enquiry.id, token === b ? 'cedar' : 'maple')
    return (await read(token)).students.find((s) => s.enquiryId === enquiry.id)
  }
  const year = 2041
  const section = (fields) => ({
    id: randomUUID(),
    year,
    grade: 6,
    name: 'A',
    capacity: 10,
    ...fields,
  })
  const kondapur = branch()
  const password = randomUUID()
  await ok(
    call('crm', a, {
      action: 'staff',
      login: 'branchcounsellor',
      name: 'Branch Counsellor',
      active: true,
      password,
      role: 'Counsellor',
    }),
  )
  const counsellor = (
    await ok(call('login', null, { school: 'maple', login: 'branchcounsellor', password }))
  ).token
  let main

  await t.test('A school starts with one branch, and nobody has to choose it', async () => {
    for (const token of [a, b]) {
      const list = await branches(token)
      assert.deepEqual(
        list.map((x) => [x.name, x.main, x.active, x.version]),
        [['Main branch', true, true, 1]],
      )
    }
    main = (await branches(a))[0]
    const enquiry = lead()
    await ok(call('enquiries', a, enquiry))
    assert.equal((await leadOf(a, enquiry.id)).branchId, main.id)
    const everyone = await read(a)
    assert.ok(everyone.enquiries.every((e) => e.branchId === main.id))
    assert.ok(everyone.students.every((s) => s.branchId === main.id))
    assert.ok(everyone.sections.every((s) => s.branchId === main.id && s.label === s.name))
    for (const kind of ['admissions', 'enquiries'])
      assert.deepEqual(
        (await ok(call(`public/${kind}/maple`))).branches.map((x) => x.id),
        [main.id],
      )
  })

  await t.test('Only an administrator adds a branch, once, with a name of its own', async () => {
    await fails(403, save(counsellor, kondapur))
    await fails(400, save(a, { ...kondapur, name: ' ' }))
    await fails(400, save(a, { ...kondapur, phone: 'call us' }))
    await fails(400, save(a, { ...kondapur, school: 'cedar' }))
    await fails(409, save(a, { ...kondapur, name: 'main  BRANCH' }), /already has this name/)
    // Two clicks at the same moment add one branch.
    const twice = await Promise.all([save(a, kondapur), save(a, kondapur)])
    assert.ok(
      twice.every((r) => [200, 201].includes(r.status)),
      JSON.stringify(twice),
    )
    await fails(409, save(a, branch()), /already has this name/)
    assert.deepEqual(
      (await branches(a)).map((x) => x.name),
      ['Main branch', 'Kondapur'],
    )
    const edit = { ...kondapur, phone: '040 5550 9999', version: 1 }
    await ok(save(a, edit))
    await ok(save(a, edit))
    await fails(409, save(a, { ...edit, phone: '1' }), /changed/)
    const { main: first, mine, ...fields } = main
    await ok(save(a, { ...fields, name: 'Baner' }))
    await fails(
      409,
      save(a, { ...fields, name: 'Baner', active: false, version: 2 }),
      /first branch/,
    )
  })

  await t.test('The other school cannot see or use the branch', async () => {
    assert.deepEqual(
      (await branches(b)).map((x) => x.name),
      ['Main branch'],
    )
    await fails(409, save(b, { ...kondapur, version: 1 }), /changed/)
    // The same local ID can exist in both schools without meeting.
    await ok(save(b, { ...branch({ id: kondapur.id }), name: 'Hill campus' }))
    assert.equal((await branches(a)).find((x) => x.id === kondapur.id).name, 'Kondapur')
    await ok(
      save(b, { ...branch({ id: kondapur.id }), name: 'Hill campus', active: false, version: 1 }),
    )
    await fails(400, call('enquiries', b, lead({ branchId: main.id })), /branch of this school/)
    await fails(409, call('enquiries', b, lead({ branchId: kondapur.id })), /closed/)
    // With one open branch left, cedar goes back to filling it in by itself.
    const enquiry = lead()
    await ok(call('enquiries', b, enquiry))
    assert.equal((await leadOf(b, enquiry.id)).branchId, (await branches(b))[0].id)
  })

  await t.test('Two branches each have their own section with the same name', async () => {
    const inMain = section()
    const inKondapur = section({ branchId: kondapur.id })
    await ok(call('erp/sections', a, inMain))
    await ok(call('erp/sections', a, inKondapur))
    await fails(409, call('erp/sections', a, { ...inKondapur, branchId: main.id }))
    await fails(409, call('erp/sections', a, section({ branchId: kondapur.id })), /and branch/)
    await fails(400, call('erp/sections', a, section({ branchId: randomUUID() })), /of this school/)
    const labels = (await read(a)).sections.filter((s) => s.year === year).map((s) => s.label)
    assert.deepEqual(labels.sort(), ['A, Baner', 'A, Kondapur'])
    // A student starts at the branch of the lead, and follows the section they are placed in.
    const me = await student(a, { student: 'Moves Branch', branchId: main.id })
    assert.equal(me.branchId, main.id)
    const place = (sectionId, version) =>
      call(`students/${me.id}/placement`, a, { sectionId, roll: 1, version })
    await ok(place(inKondapur.id, 0))
    const at = async (id) =>
      (await ok(call(`students?branch=${id}&q=Moves%20Branch`, a))).rows.map((s) => s.id)
    assert.deepEqual(await at(kondapur.id), [me.id])
    assert.deepEqual(await at(main.id), [])
    // A branch with students stays open.
    const now = (await branches(a)).find((x) => x.id === kondapur.id)
    const { main: first, mine, ...fields } = now
    await fails(409, save(a, { ...fields, active: false }), /still has 1 student/)
  })

  await t.test('A lead can wait for its branch, and the list finds it', async () => {
    const open = lead({ student: 'Undecided Child' })
    const chosen = lead({ student: 'Kondapur Child', branchId: kondapur.id })
    for (const e of [open, chosen]) await ok(call('enquiries', a, e))
    assert.equal((await leadOf(a, open.id)).branchId, null)
    const listed = async (which) =>
      (await ok(call(`leads?branch=${which}`, a))).rows.map((e) => e.id)
    assert.ok((await listed('none')).includes(open.id))
    assert.ok(!(await listed('none')).includes(chosen.id))
    assert.ok((await listed(kondapur.id)).includes(chosen.id))
    await fails(400, call('leads?branch=elsewhere', a))
    await fails(400, call('enquiries', a, lead({ branchId: randomUUID() })), /of this school/)
  })

  await t.test('Families choose the branch on the public forms', async () => {
    const { version } = (await read(a)).crm.capture
    await ok(call('crm', a, { action: 'capture', version, open: true, grades: [6], intro: '' }))
    const form = await ok(call('public/enquiries/maple'))
    assert.deepEqual(
      form.branches.map((x) => x.name),
      ['Baner', 'Kondapur'],
    )
    assert.equal(form.branches[0].phone, undefined)
    const enquiry = (fields) => ({
      id: randomUUID(),
      student: 'Web Child',
      guardian: 'Web Parent',
      phone: String(++phone),
      email: '',
      grade: form.grades[0],
      note: '',
      campaign: '',
      utmSource: '',
      utmMedium: '',
      ...fields,
    })
    await fails(400, call('public/enquiries/maple', null, enquiry()), /Choose a branch/)
    await fails(400, call('public/enquiries/maple', null, enquiry({ branch: randomUUID() })))
    const sent = enquiry({ branch: kondapur.id })
    await ok(call('public/enquiries/maple', null, sent))
    const made = (await read(a)).enquiries.find((e) => e.phone === sent.phone)
    assert.equal(made.branchId, kondapur.id)
  })

  await t.test('The desk admits a walk-in to a branch, and can still change it', async () => {
    const walkIn = {
      id: randomUUID(),
      student: 'Desk Child',
      guardian: 'Desk Parent',
      phone: String(++phone),
      email: '',
      grade: 6,
    }
    await fails(400, call('onboarding/walk-in', a, walkIn), /Choose the branch/)
    await ok(call('onboarding/walk-in', a, { ...walkIn, branch: kondapur.id }))
    assert.equal((await leadOf(a, walkIn.id)).branchId, kondapur.id)
    for (let i = 0; i < 6; i++) await processEvents(worker, db)
    const caseOf = () => ok(call('onboarding/' + walkIn.id, a))
    const act = (body) => call('onboarding/' + walkIn.id, a, body)
    let c = await caseOf()
    assert.equal(c.branch, kondapur.id)
    const inMain = section({ year: c.year, name: 'BRA' })
    const inKondapur = section({ year: c.year, name: 'BRB', branchId: kondapur.id })
    for (const s of [inMain, inKondapur]) await ok(call('erp/sections', a, s))
    await ok(act({ action: 'place', version: c.version, section: inKondapur.id }))
    c = await caseOf()
    assert.deepEqual([c.branch, c.section], [kondapur.id, inKondapur.id])
    // Another branch clears the section, because it belongs to the first one.
    const move = { action: 'branch', version: c.version, branch: main.id }
    await ok(act(move))
    await fails(409, act(move))
    c = await caseOf()
    assert.deepEqual([c.branch, c.section], [main.id, null])
    // Choosing a section somewhere else moves the case there.
    await ok(act({ action: 'place', version: c.version, section: inKondapur.id }))
    c = await caseOf()
    assert.deepEqual([c.branch, c.section], [kondapur.id, inKondapur.id])
    await fails(400, act({ action: 'branch', version: c.version, branch: randomUUID() }))
    await fails(404, call('onboarding/' + walkIn.id, b))
  })

  await t.test(
    'An admission is finished only at a branch, in a section of that branch',
    async () => {
      const enquiry = lead({ student: 'Joins Kondapur' })
      await ok(call('enquiries', a, enquiry))
      await ok(call('onboarding/start', a, { lead: enquiry.id }))
      const settle = async () => {
        for (let i = 0; i < 12; i++) await processEvents(worker, db)
        return ok(call('onboarding/' + enquiry.id, a))
      }
      const act = async (body) => {
        const { version } = await ok(call('onboarding/' + enquiry.id, a))
        return call('onboarding/' + enquiry.id, a, { version, ...body })
      }
      let c = await settle()
      assert.equal(c.branch, null)
      // The section with the most room is at the other branch.
      const roomy = section({ year: c.year, name: 'BRC', capacity: 200 })
      const theirs = section({ year: c.year, name: 'BRD', capacity: 100, branchId: kondapur.id })
      for (const s of [roomy, theirs]) await ok(call('erp/sections', a, s))
      // Staff fill in the form with the family.
      const { link } = await ok(act({ action: 'fill_in' }))
      const session = new URLSearchParams(new URL(link).hash.slice(1)).get('s')
      const desk = async (path, body) => {
        const file = Buffer.isBuffer(body)
        const res = await fetch(url + '/public/onboarding/maple/' + path, {
          method: body ? 'POST' : 'GET',
          headers: {
            'x-onboarding-session': session,
            ...(body && { 'Content-Type': file ? 'application/octet-stream' : 'application/json' }),
          },
          body: file ? body : body && JSON.stringify(body),
        })
        return ok({ status: res.status, data: await res.json() })
      }
      const view = await desk('case')
      await desk('draft', {
        version: view.version,
        draft: {
          student: {
            name: enquiry.student,
            birthDate: '2015-03-10',
            gender: 'Female',
            identityNumber: 'ID99110000',
          },
          parents: { mother: enquiry.guardian, father: '' },
          guardians: [
            {
              name: enquiry.guardian,
              relationship: 'Mother',
              phone: enquiry.phone,
              email: '',
              occupation: '',
            },
          ],
          address: '4 Lake View Road',
          previousSchool: { name: '', lastGrade: '', board: '' },
          admissionType: 'New',
          medical: '',
        },
      })
      for (const r of view.requirements)
        await desk(
          `documents?requirement=${r.id}&name=paper.pdf` +
            (r.needsExpiry ? `&expires=${new Date().getFullYear() + 1}-12-31` : ''),
          Buffer.from('%PDF-1.4\n' + r.name + ' for Kondapur\n%%EOF\n'),
        )
      await desk('submit', { consent: true, version: (await desk('case')).version })
      c = await settle()
      // Nobody has said which branch, so it waits for staff.
      assert.equal(c.state, 'Review', JSON.stringify(c.timeline.slice(-4)))
      await fails(409, act({ action: 'approve' }), /Choose the branch/)
      await ok(act({ action: 'branch', branch: kondapur.id }))
      for (const d of c.documents.filter((d) => d.status === 'Submitted'))
        await ok(
          call(`onboarding/${enquiry.id}/documents/${d.id}`, a, {
            decision: 'Verified',
            reason: '',
            version: d.version,
          }),
        )
      for (const x of c.checks.filter((x) => x.result !== 'Pass' && !x.resolvedBy))
        await ok(act({ action: 'resolve', check: x.id, note: 'Seen at the desk' }))
      await ok(act({ action: 'approve', withoutFee: true }))
      c = await settle()
      if (c.state === 'AwaitingPayment') {
        const paid = { method: 'Cash', reference: '', posted: indiaToday(), amount: c.feeNet }
        await ok(act({ action: 'record_payment', requestId: randomUUID(), ...paid }))
        c = await settle()
      }
      assert.equal(c.state, 'Completed', JSON.stringify(c.timeline.slice(-5)))
      const me = (await read(a)).students.find((s) => s.enquiryId === enquiry.id)
      const { branchId } = (await read(a)).sections.find((s) => s.id === me.placement.sectionId)
      assert.deepEqual([me.branchId, branchId], [kondapur.id, kondapur.id])
      await fails(409, act({ action: 'branch', branch: main.id }), /already being created/)
    },
  )

  await t.test('An uploaded student list says which branch each student is at', async () => {
    const row = {
      student: 'Listed Child',
      birthDate: '14/02/2015',
      grade: 'Class 6',
      guardian: 'Listed Parent',
      relationship: 'Father',
      phone: String(++phone),
      email: '',
    }
    const requestId = randomUUID()
    const send = (rows, commit) => call('imports', a, { kind: 'students', rows, commit, requestId })
    const checked = await ok(send([row, { ...row, branch: 'Elsewhere' }], false))
    assert.equal(JSON.stringify(checked).match(/branch must be Baner or Kondapur/g).length, 2)
    await ok(send([{ ...row, branch: ' kondapur ' }], true))
    const made = (await read(a)).students.find((s) => s.student === 'Listed Child')
    assert.equal(made.branchId, kondapur.id)
  })

  await t.test('A closed branch takes nobody new and keeps its records', async () => {
    const hill = branch({ name: 'Hill road' })
    await ok(save(a, hill))
    const enquiry = lead({ branchId: hill.id })
    await ok(call('enquiries', a, enquiry))
    await ok(save(a, { ...hill, active: false, version: 1 }))
    await fails(409, call('enquiries', a, lead({ branchId: hill.id })), /closed/)
    await fails(409, call('erp/sections', a, section({ name: 'H', branchId: hill.id })), /closed/)
    assert.equal((await leadOf(a, enquiry.id)).branchId, hill.id)
    const names = (await ok(call('public/admissions/maple'))).branches.map((x) => x.name)
    assert.deepEqual(names, ['Baner', 'Kondapur'])
    // The database refuses it too, whatever the screen sends.
    await assert.rejects(
      scoped(db, { school: 'maple', user: 'branchcounsellor' }, (tx) =>
        tx.execute(
          sql`INSERT INTO campus.branches(school_id,id,name) VALUES('maple',${randomUUID()},'Sneaky')`,
        ),
      ),
    )
  })

  await t.test('Staff who work at one branch open only its records', async () => {
    const enter = async (login) =>
      (await ok(call('login', null, { school: 'maple', login, password }))).token
    const hired = async (login, role, fields = {}) => {
      const person = { action: 'staff', login, name: login, active: true, password, role }
      await ok(call('crm', a, { ...person, ...fields }))
      return enter(login)
    }
    const limit = (login, role, ids) =>
      call('crm', a, {
        action: 'staff',
        login,
        name: login,
        active: true,
        password: '',
        role,
        branches: ids,
      })
    const child = { grade: 5 }
    const here = lead({ ...child, student: 'Scope Kondapur', branchId: kondapur.id })
    const there = lead({ ...child, student: 'Scope Baner', branchId: main.id })
    const open = lead({ ...child, student: 'Scope Open' })
    for (const e of [here, there, open]) await ok(call('enquiries', a, e))
    let manager = await hired('branchmanager', 'CRM Manager')
    // Without a choice, new staff see the whole school.
    const names = async (token) =>
      (await ok(call('leads?q=Scope', token))).rows.map((e) => e.student).sort()
    assert.deepEqual(await names(manager), ['Scope Baner', 'Scope Kondapur', 'Scope Open'])
    await fails(400, limit('branchmanager', 'CRM Manager', [randomUUID()]), /branches of this/)
    await fails(
      403,
      call('crm', manager, {
        action: 'staff',
        login: 'branchmanager',
        name: 'x',
        active: true,
        password: '',
        role: 'CRM Manager',
        branches: [],
      }),
    )
    await ok(limit('branchmanager', 'CRM Manager', [kondapur.id]))
    // A change to a person signs them out.
    manager = await enter('branchmanager')
    assert.deepEqual(await names(manager), ['Scope Kondapur', 'Scope Open'])
    // Saving the person from a screen without branches keeps the limit.
    await ok(limit('branchmanager', 'CRM Manager', undefined))
    manager = await enter('branchmanager')
    assert.deepEqual(await names(manager), ['Scope Kondapur', 'Scope Open'])
    const team = (await read(a)).crm.team
    assert.deepEqual(team.find((p) => p.login === 'branchmanager').branches, [kondapur.id])
    assert.deepEqual((await branches(manager)).map((x) => [x.name, x.mine]).slice(0, 2), [
      ['Baner', false],
      ['Kondapur', true],
    ])
    // They cannot reach the other branch by ID, or add to it.
    const { version } = await leadOf(a, there.id)
    const edit = { ...there, stage: 'Contacted', version }
    delete edit.id
    await fails(404, call('enquiries/' + there.id, manager, edit, 'PATCH'))
    await fails(
      403,
      call('enquiries', manager, lead({ branchId: main.id })),
      /do not work at Baner/,
    )
    // Without a branch the lead goes to the only one they work at.
    const added = lead({ student: 'Scope Added' })
    await ok(call('enquiries', manager, added))
    assert.equal((await leadOf(a, added.id)).branchId, kondapur.id)
    const desk = (fields) =>
      call('onboarding/walk-in', manager, {
        id: randomUUID(),
        student: 'Scope Desk',
        guardian: 'Branch Parent',
        phone: String(++phone),
        email: '',
        grade: 6,
        ...fields,
      })
    // The desk is told about a lead at another branch instead of making a second one.
    await fails(
      409,
      desk({ student: there.student, phone: there.phone }),
      /already a lead with .* at another branch/,
    )
    const { twin } = await ok(
      call('leads/twin', manager, { student: there.student, phone: there.phone, email: '' }),
    )
    assert.deepEqual([twin.student, twin.id], [there.student, null])
    await ok(desk())
    // Cases follow their lead.
    for (const id of [here.id, there.id]) await ok(call('onboarding/start', a, { lead: id }))
    for (let i = 0; i < 6; i++) await processEvents(worker, db)
    const seen = await ok(call('onboarding/' + here.id, manager))
    await fails(404, call('onboarding/' + there.id, manager))
    await fails(
      403,
      call('onboarding/' + here.id, manager, {
        action: 'branch',
        version: seen.version,
        branch: main.id,
      }),
      /do not work at Baner/,
    )
    await fails(404, call('onboarding/' + there.id, manager, { action: 'approve', version: 1 }))

    // Owners: nobody holds a lead they cannot open.
    const give = (id, owner) => call('crm', a, { action: 'reassign', leads: [id], owner, note: '' })
    await fails(409, give(there.id, 'branchmanager'), /does not work at the branch/)
    await ok(give(open.id, 'branchmanager'))
    const ownerOf = async (id) => (await read(a)).crm.contacts.find((c) => c.lead === id).owner
    const now = await leadOf(a, open.id)
    const move = { ...open, branchId: main.id, stage: now.stage, version: now.version }
    delete move.id
    await ok(call('enquiries/' + open.id, a, move, 'PATCH'))
    assert.notEqual(await ownerOf(open.id), 'branchmanager')
    assert.deepEqual((await names(manager)).includes('Scope Open'), false)
    // The same when a person is limited later.
    await ok(give(there.id, 'branchcounsellor'))
    await ok(limit('branchcounsellor', 'Counsellor', [kondapur.id]))
    assert.notEqual(await ownerOf(there.id), 'branchcounsellor')

    // Students, sections and their records in the ERP.
    const erp = await hired('brancherp', 'ERP Admin', { branches: [kondapur.id] })
    const mine = await student(a, { ...child, student: 'Scoped Kid One', branchId: kondapur.id })
    const other = await student(a, { ...child, student: 'Scoped Kid Two', branchId: main.id })
    const kids = async (token) =>
      (await ok(call('students?q=Scoped%20Kid', token))).rows.map((s) => s.id)
    assert.deepEqual(await kids(erp), [mine.id])
    assert.equal((await kids(a)).length, 2)
    await ok(call('erp/students/' + mine.studentId, erp))
    await fails(404, call('erp/students/' + other.studentId, erp))
    const sections = (await read(erp)).sections
    assert.ok(sections.length && sections.every((s) => s.branchId === kondapur.id))
    await fails(403, call('erp/sections', erp, section({ name: 'ZZ', branchId: main.id })))
    const made = section({ name: 'ZY' })
    await ok(call('erp/sections', erp, made))
    assert.equal((await read(a)).sections.find((s) => s.id === made.id).branchId, kondapur.id)
    const foreign = (await read(a)).sections.find((s) => s.branchId === main.id)
    const placing = { sectionId: foreign.id, roll: 1, version: 0 }
    await fails(404, call(`students/${mine.id}/placement`, erp, placing))
    const talk = await ok(call('erp/messages/students?q=Scoped%20Kid', erp))
    assert.ok(!JSON.stringify(talk).includes('Scoped Kid Two'))

    // An administrator always sees the whole school, whatever is ticked.
    const boss = await hired('branchboss', 'Admin', { branches: [kondapur.id] })
    assert.ok((await names(boss)).includes('Scope Baner'))
    // No ticks means every branch again.
    await ok(limit('branchmanager', 'CRM Manager', []))
    manager = await enter('branchmanager')
    assert.ok((await names(manager)).includes('Scope Baner'))
    await ok(limit('branchmanager', 'CRM Manager', [kondapur.id]))
    // A change to a person signs them out.
    manager = await enter('branchmanager')
    // The other school's branches cannot be used, even with the same ID.
    await fails(
      400,
      call('crm', b, {
        action: 'staff',
        login: 'hillstaff',
        name: 'Hill',
        active: true,
        password,
        role: 'Counsellor',
        branches: [main.id],
      }),
    )
  })

  await t.test('A fee plan is for one branch or for all, and nobody is billed twice', async () => {
    const year = 2043
    for (const [name, branchId] of [
      ['Fee Baner', main.id],
      ['Fee Kondapur', kondapur.id],
    ]) {
      const s = await student(a, { student: name, grade: 8, branchId })
      const room = section({ year, grade: 8, branchId })
      await ok(call('erp/sections', a, room))
      const place = { sectionId: room.id, roll: 1, version: 0 }
      await ok(call(`students/${s.id}/placement`, a, place))
    }
    const plan = (amount, branchId = null) => ({
      id: randomUUID(),
      name: 'Branch term fee',
      year,
      grade: 8,
      items: [{ name: 'Tuition', account: '4000', amount }],
      instalments: [],
      lateFee: null,
      lateAfter: 0,
      branchId,
    })
    const everyone = plan(100000)
    const local = plan(80000, kondapur.id)
    const add = (body, token = a) => call('erp/fee-plans', token, body)
    await ok(add(everyone))
    await ok(add(local))
    await ok(add(local))
    await fails(409, add({ ...local, branchId: main.id }))
    await fails(409, add(plan(1000)))
    await fails(409, add(plan(1000, kondapur.id)))
    await fails(400, add(plan(1000, randomUUID())), /of this school/)
    await fails(400, call('erp/fee-plans', b, plan(1000, main.id)), /of this school/)
    const issue = (p, label, token = a) =>
      call(`erp/fee-plans/${p.id}/issue`, token, {
        requestId: randomUUID(),
        label,
        posted: indiaToday(),
        due: indiaToday(),
      })
    const billed = async (label, token = a) =>
      Object.fromEntries(
        (await ok(call('erp/billing?q=' + encodeURIComponent(label), token))).bills
          .filter((x) => x.student.startsWith('Fee '))
          .map((x) => [x.student, x.amount]),
      )
    await ok(issue(everyone, 'Shared term'))
    assert.deepEqual(await billed('Shared term').then((x) => x['Fee Kondapur']), undefined)
    assert.equal((await billed('Shared term'))['Fee Baner'], 100000)
    await ok(issue(local, 'Shared term'))
    assert.deepEqual(await billed('Shared term'), { 'Fee Baner': 100000, 'Fee Kondapur': 80000 })
    await fails(409, issue(local, 'Shared term'), /already has/)

    // An accountant of one branch collects there, and sees no bill of another branch.
    await ok(
      call('crm', a, {
        action: 'staff',
        login: 'branchaccounts',
        name: 'Branch Accounts',
        active: true,
        password,
        role: 'Accounts Manager',
        branches: [kondapur.id],
      }),
    )
    const { token } = await ok(
      call('login', null, { school: 'maple', login: 'branchaccounts', password }),
    )
    assert.deepEqual(await billed('Shared term', token), { 'Fee Kondapur': 80000 })
    const all = (await ok(call('erp/billing?q=Shared%20term', a))).bills
    const theirs = all.find((x) => x.student === 'Fee Baner')
    await fails(404, call('erp/bills/' + theirs.id, token))
    const pay = (id, by) =>
      call(`erp/bills/${id}/payments`, by, {
        requestId: randomUUID(),
        amount: 50000,
        kind: 'Payment',
        method: 'Cash',
        reference: '',
        posted: indiaToday(),
      })
    const reached = await pay(theirs.id, token)
    assert.equal(reached.status, 404, JSON.stringify(reached.data))
    const own = all.find((x) => x.student === 'Fee Kondapur')
    const paid = await pay(own.id, token)
    assert.ok([200, 201].includes(paid.status), JSON.stringify(paid.data))
    await fails(400, add({ ...plan(1000), name: 'Everywhere' }, token), /one of your branches/)
    await fails(403, add({ ...plan(1000, main.id), name: 'Elsewhere' }, token))
    // The accounts stay together: both amounts are in one income account.
    const { accounts } = await ok(call(`erp/ledger?year=${new Date().getFullYear()}`, token))
    assert.ok(accounts.find((x) => x.code === '4000'))
  })

  await t.test('The admission fee is the one of the branch, also after a change', async () => {
    const enquiry = lead({ student: 'Fee By Branch', grade: 7, branchId: kondapur.id })
    await ok(call('enquiries', a, enquiry))
    await ok(call('onboarding/start', a, { lead: enquiry.id }))
    for (let i = 0; i < 6; i++) await processEvents(worker, db)
    const caseNow = () => ok(call('onboarding/' + enquiry.id, a))
    const { year } = await caseNow()
    const plan = (amount, branchId) => ({
      id: randomUUID(),
      name: 'Admission fee by branch',
      year,
      grade: 7,
      items: [{ name: 'Admission', account: '4000', amount }],
      instalments: [],
      lateFee: null,
      lateAfter: 0,
      branchId,
    })
    await ok(call('erp/fee-plans', a, plan(310000, kondapur.id)))
    await ok(call('erp/fee-plans', a, plan(290000, main.id)))
    // The case has sent its form and has a fee.
    await scoped(db, { school: 'maple', user: 'automation' }, async (tx) => {
      const quoted = JSON.stringify({ plan: 'x', total: 310000, net: 310000, lines: [] })
      await tx.execute(
        sql`UPDATE campus.onboardings SET fee_quote=${quoted}::jsonb,version=version+1 WHERE id=${enquiry.id}`,
      )
      await tx.execute(
        sql`UPDATE campus.workflow_instances SET state='Review' WHERE subject_id=${enquiry.id}`,
      )
    })
    const c = await caseNow()
    await ok(
      call('onboarding/' + enquiry.id, a, {
        action: 'branch',
        version: c.version,
        branch: main.id,
      }),
    )
    for (let i = 0; i < 6; i++) await processEvents(worker, db)
    assert.equal((await caseNow()).feeNet, 290000)
    const back = await caseNow()
    await ok(
      call('onboarding/' + enquiry.id, a, {
        action: 'branch',
        version: back.version,
        branch: kondapur.id,
      }),
    )
    for (let i = 0; i < 6; i++) await processEvents(worker, db)
    assert.equal((await caseNow()).feeNet, 310000)
  })
}
