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
    const { main: first, ...fields } = main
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
    const { main: first, ...fields } = now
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
      await ok(act({ action: 'approve' }))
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
}
