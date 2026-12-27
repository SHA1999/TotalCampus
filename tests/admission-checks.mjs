import { seedStudent } from './seed-student.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const at = (days) =>
  new Date(Date.parse(today + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)

export async function admissionTests({ t, call, read, a, b, db, scoped, sql }) {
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
    const person = { action: 'staff', login, name: login + ' name', active: true, password, role }
    await ok(call('crm', a, person))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const year = Number(today.slice(0, 4)) + 1
  const form = (fields = {}) => ({
    id: randomUUID(),
    student: 'Ira Menon',
    birthDate: '2018-04-12',
    grade: 3,
    guardian: 'Leela Menon',
    relationship: 'Mother',
    phone: '9811100001',
    email: 'leela.menon@example.test',
    address: '12 Lake Road',
    previousSchool: 'Little Steps',
    previousAdmission: '',
    documents: [{ kind: 'Birth certificate', name: 'birth-certificate.pdf' }],
    note: '',
    ...fields,
  })
  const desk = (token) => ok(call('applications', token))
  const find = async (token, id) => await ok(call('applications/' + id, token))
  const act = (token, id, body) => call('applications/' + id, token, body)
  const settings = {
    open: true,
    year,
    grades: [3, 4],
    fee: 50_000,
    instructions: 'Bring the original birth certificate to the interview.',
  }
  const viewer = await signIn('admissionviewer', 'Viewer')
  const counsellor = await signIn('admissioncounsellor', 'Counsellor')
  let admitted

  await t.test('Families apply online only while the school is open for their class', async () => {
    await fails(404, call('public/admissions/elm'))
    const closed = await ok(call('public/admissions/maple'))
    assert.equal(closed.open, false)
    assert.equal(closed.school, 'Maple Grove School')
    await fails(409, call('public/admissions/maple', null, form()), /closed/)
    await fails(403, call('admission-settings', viewer, { ...settings, version: 0 }))
    await fails(
      400,
      call('admission-settings', a, { ...settings, grades: [], version: 0 }),
      /at least one class/,
    )
    await ok(call('admission-settings', a, { ...settings, version: 0 }))
    await fails(409, call('admission-settings', a, { ...settings, version: 0 }), /changed/)
    const open = await ok(call('public/admissions/maple'))
    assert.deepEqual([open.open, open.grades, open.fee], [true, [3, 4], 50_000])
    // The other school stays closed.
    assert.equal((await ok(call('public/admissions/cedar'))).open, false)
    await fails(
      400,
      call('public/admissions/maple', null, form({ phone: '12345' })),
      /10 digit mobile/,
    )
    await fails(
      400,
      call('public/admissions/maple', null, form({ birthDate: at(3) })),
      /date of birth/,
    )
    await fails(400, call('public/admissions/maple', null, { ...form(), school: 'cedar' }))
    await fails(409, call('public/admissions/maple', null, form({ grade: 9 })), /closed/)
  })

  const first = form()
  let saved
  await t.test('A family checks progress with its reference and access code', async () => {
    saved = await ok(call('public/admissions/maple', null, first))
    assert.match(saved.reference, new RegExp(`^APP-${year}-\\d+$`))
    assert.match(saved.code, /^[A-Z2-9]{8}$/)
    assert.equal(saved.fee, 50_000)
    await fails(
      409,
      call('public/admissions/maple', null, form({ student: 'IRA MENON' })),
      /already has an open application/,
    )
    const lookup = { reference: saved.reference, code: saved.code }
    const status = await ok(call('public/admissions/maple/status', null, lookup))
    assert.deepEqual(
      [status.status, status.feeStatus, status.student],
      ['Submitted', 'Due', 'Ira Menon'],
    )
    await fails(404, call('public/admissions/maple/status', null, { ...lookup, code: 'AAAAAAAA' }))
    await fails(404, call('public/admissions/cedar/status', null, lookup))
    await fails(
      409,
      call('public/admissions/maple/answer', null, { ...lookup, answer: 'Accepted' }),
      /cannot be changed/,
    )
    // Staff see it in their school only, without the access code.
    const list = await desk(a)
    const row = list.applications.find((x) => x.id === first.id)
    assert.equal(row.reference, saved.reference)
    assert.equal(JSON.stringify(row).includes(saved.code), false)
    assert.equal((await desk(viewer)).canWrite, false)
    assert.equal(
      (await desk(b)).applications.some((x) => x.id === first.id),
      false,
    )
    await fails(404, call('applications/' + first.id, b))
  })

  await t.test('Interviews, fees, offers and acceptance lead to admission', async () => {
    const slot = {
      id: randomUUID(),
      kind: 'Interview',
      starts: `${at(5)}T10:30`,
      place: 'Room 4',
      capacity: 1,
      active: true,
      version: 0,
    }
    await fails(403, call('admission-slots', viewer, slot))
    const past = { ...slot, id: randomUUID(), starts: `${at(-1)}T10:30` }
    await fails(400, call('admission-slots', counsellor, past), /future/)
    await ok(call('admission-slots', counsellor, slot))
    let app = await find(a, first.id)
    await fails(403, act(viewer, first.id, { action: 'waitlist', version: app.version }))
    await ok(act(a, first.id, { action: 'slot', slotId: slot.id, version: app.version }))
    app = await find(a, first.id)
    assert.equal(app.status, 'Interview')
    // The slot holds one applicant.
    const second = form({ student: 'Kian Menon', birthDate: '2017-02-02', grade: 4 })
    await ok(call('public/admissions/maple', null, second))
    const other = await find(a, second.id)
    await fails(
      409,
      act(a, second.id, { action: 'slot', slotId: slot.id, version: other.version }),
      /full/,
    )
    await fails(409, act(a, first.id, { action: 'waitlist', version: app.version - 1 }), /changed/)
    await fails(
      409,
      act(a, first.id, { action: 'offer', expires: at(7), version: app.version }),
      /application fee/,
    )
    await fails(
      400,
      act(a, first.id, { action: 'fee', feeStatus: 'Paid', reference: '', version: app.version }),
      /reference/,
    )
    await ok(
      act(a, first.id, {
        action: 'fee',
        feeStatus: 'Paid',
        reference: 'RCPT-77',
        version: app.version,
      }),
    )
    app = await find(a, first.id)
    await ok(
      act(a, first.id, {
        action: 'assess',
        assessment: 'Reads well, confident.',
        version: app.version,
      }),
    )
    app = await find(a, first.id)
    await fails(
      400,
      act(a, first.id, { action: 'offer', expires: at(-1), version: app.version }),
      /today or later/,
    )
    await fails(409, act(a, first.id, { action: 'admit', version: app.version }), /not available/)
    await ok(act(counsellor, first.id, { action: 'offer', expires: at(7), version: app.version }))
    const lookup = { reference: saved.reference, code: saved.code }
    const offered = await ok(call('public/admissions/maple/status', null, lookup))
    assert.deepEqual(
      [offered.status, offered.offerExpires, offered.slot.place],
      ['Offered', at(7), 'Room 4'],
    )
    const accepted = await ok(
      call('public/admissions/maple/answer', null, { ...lookup, answer: 'Accepted' }),
    )
    assert.equal(accepted.status, 'Accepted')
    await fails(
      409,
      call('public/admissions/maple/answer', null, { ...lookup, answer: 'Declined' }),
    )
    app = await find(a, first.id)
    assert.ok(app.history.some((h) => h.action === 'Family accepted the offer' && h.actor === null))
    assert.ok(app.history.some((h) => /Interview booked/.test(h.action) && h.actor))
    // Accepting opens the family's admission case: the lead's deal is won, with the same id.
    const opened = await ok(act(a, first.id, { action: 'admit', version: app.version }))
    assert.equal(opened.case, first.id)
    await fails(409, act(a, first.id, { action: 'admit', version: app.version }), /changed/)
    let workspace = await read(a)
    assert.equal(workspace.crm.deals.find((d) => d.lead === first.id).stage, 'Won')
    const raised = await scoped(db, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(sql`SELECT kind FROM campus.workflow_events WHERE subject_id=${first.id}`),
    )
    assert.deepEqual(
      raised.rows.map((r) => r.kind),
      ['lead.won'],
    )
    assert.ok((await find(a, first.id)).history.some((h) => h.action === 'Admission case opened'))
    // The case creates the student (tests/onboarding-checks.mjs); here a fixture stands in for it.
    await seedStudent({ db, scoped, sql }, first.id)
    workspace = await read(a)
    const student = workspace.students.find((s) => s.enquiryId === first.id)
    admitted = { studentId: student.studentId }
    assert.equal(student.student, 'Ira Menon')
  })

  await t.test('The waitlist keeps its order and families can withdraw', async () => {
    const apps = []
    for (const student of ['Noor Das', 'Omar Das']) {
      const f = form({ student, phone: '9811100009', birthDate: `2018-01-0${apps.length + 1}` })
      const s = await ok(call('public/admissions/maple', null, f))
      const row = await find(a, f.id)
      await ok(act(a, f.id, { action: 'waitlist', version: row.version }))
      apps.push({ ...f, ...s })
    }
    const list = (await desk(a)).applications
    assert.deepEqual(
      apps.map((x) => list.find((y) => y.id === x.id).waitlist),
      [1, 2],
    )
    await ok(
      call('public/admissions/maple/answer', null, {
        reference: apps[0].reference,
        code: apps[0].code,
        answer: 'Withdrawn',
      }),
    )
    const second = await ok(
      call('public/admissions/maple/status', null, {
        reference: apps[1].reference,
        code: apps[1].code,
      }),
    )
    assert.equal(second.waitlist, 1)
    const row = await find(a, apps[1].id)
    await fails(400, act(a, apps[1].id, { action: 'reject', reason: '', version: row.version }))
    await ok(
      act(a, apps[1].id, { action: 'reject', reason: 'Class is full', version: row.version }),
    )
  })

  await t.test('Certificates, withdrawal and returning students', async () => {
    const certs = async () => {
      const issued = await ok(call('erp/certificates?view=Issued&size=200', a))
      const found = await ok(call('erp/certificates?size=200&q=ira+menon', a))
      return { ...found, certificates: issued.certificates }
    }
    await fails(403, call('erp/certificates', counsellor))
    let desk1 = await certs()
    const me = desk1.students.find((s) => s.id === admitted.studentId)
    assert.equal(me.birthDate, '2018-04-12')
    const bonafide = {
      id: randomUUID(),
      studentId: me.id,
      kind: 'Bonafide',
      purpose: 'Bank account',
    }
    // An official paper names only people whom the office verified, and only a parent as a parent.
    const record = () => ok(call('erp/students/' + me.id, a))
    const change = (body) => call('erp/students/' + me.id, a, { requestId: randomUUID(), ...body })
    const namesNow = async () => (await certs()).students.find((s) => s.id === me.id).names
    const link = async (relationship, status) => {
      const [g] = (await record()).guardians
      const { id: guardianId, linkVersion } = g
      return change({ action: 'relationship', guardianId, relationship, status, linkVersion })
    }
    const name = async (mother, father) => {
      const { name, birthDate, version } = await record()
      const parents = { mother, father }
      return change({ action: 'student', name, birthDate, parents, version })
    }
    const wasLinked = (await record()).guardians[0]
    await ok(link('Grandmother', 'Pending'))
    assert.deepEqual(await namesNow(), { mother: null, father: null, guardian: null })
    await ok(link('Grandmother', 'Verified'))
    const grandmother = { name: wasLinked.name, relationship: 'Grandmother' }
    assert.deepEqual(await namesNow(), { mother: null, father: null, guardian: grandmother })
    await ok(link('Mother', 'Pending'))
    await ok(link('Mother', 'Verified'))
    assert.deepEqual(await namesNow(), { mother: wasLinked.name, father: null, guardian: null })
    await fails(400, name('L', null))
    await ok(name('', ''))
    assert.deepEqual(await namesNow(), { mother: '', father: '', guardian: null })
    await ok(name('Leela R Menon', 'Hari Menon'))
    assert.deepEqual((await record()).parents, { mother: 'Leela R Menon', father: 'Hari Menon' })
    // The school may name one parent, and then the other is left out.
    const profile = await ok(call('school/profile', a))
    const print = async (certificateParents) =>
      ok(
        call('school/profile', a, {
          ...profile,
          certificateParents,
          version: (await ok(call('school/profile', a))).version,
        }),
      )
    await print('Father')
    assert.deepEqual(await namesNow(), { father: 'Hari Menon', guardian: null })
    await print('Both')
    await ok(call('erp/certificates', a, bonafide))
    await ok(call('erp/certificates', a, bonafide))
    // It keeps the names it was issued with.
    await ok(name('Leela Menon', 'Hari Menon'))
    const [paper] = (await certs()).certificates.filter((c) => c.id === bonafide.id)
    assert.deepEqual(paper.details.names, {
      mother: 'Leela R Menon',
      father: 'Hari Menon',
      guardian: null,
    })
    await fails(
      409,
      call('erp/certificates', a, { ...bonafide, purpose: 'Passport' }),
      /request ID/,
    )
    await fails(
      409,
      call('erp/certificates', a, { ...bonafide, id: randomUUID(), kind: 'Transfer' }),
      /left/,
    )
    const leave = {
      studentId: me.id,
      leftOn: today,
      reason: 'Family moved to Pune',
      conduct: 'Good',
    }
    await fails(409, call('erp/withdrawals', a, leave), /section/)
    // Place the student, then record that they left.
    const section = {
      id: randomUUID(),
      year: Number(today.slice(0, 4)),
      grade: 3,
      name: 'APPLY',
      capacity: 30,
    }
    await ok(call('erp/sections', a, section))
    const enrolment = (await read(a)).students.find((s) => s.studentId === me.id)
    await ok(
      call(`students/${enrolment.id}/placement`, a, { sectionId: section.id, roll: 1, version: 0 }),
    )
    await fails(400, call('erp/withdrawals', a, { ...leave, leftOn: at(1) }), /future/)
    await ok(call('erp/withdrawals', a, leave))
    await ok(call('erp/withdrawals', a, leave))
    await fails(409, call('erp/withdrawals', a, { ...leave, reason: 'Other' }), /already left/)
    await fails(
      409,
      call('erp/certificates', a, { ...bonafide, id: randomUUID() }),
      /current student/,
    )
    const tc = { id: randomUUID(), studentId: me.id, kind: 'Transfer', purpose: '' }
    await fails(409, call('erp/certificates', a, tc), /outstanding fees/)
    await ok(call(`students/${enrolment.id}/demo-receipt`, a, undefined, 'POST'))
    await ok(call('erp/certificates', a, tc))
    await fails(
      409,
      call('erp/certificates', a, { ...tc, id: randomUUID() }),
      /already has a transfer/,
    )
    desk1 = await certs()
    const issued = desk1.certificates.find((c) => c.id === tc.id)
    assert.match(issued.serial, /^TC\/\d{4}\/0001$/)
    assert.deepEqual(
      [issued.details.leftOn, issued.details.section, issued.details.dues],
      [today, 'APPLY', 0],
    )
    assert.equal(desk1.students.find((s) => s.id === me.id).leftOn, today)
    await fails(400, call(`erp/certificates/${tc.id}/cancel`, a, { reason: '', version: 1 }))
    await ok(
      call(`erp/certificates/${tc.id}/cancel`, a, { reason: 'Wrong conduct entry', version: 1 }),
    )
    await fails(409, call(`erp/certificates/${tc.id}/cancel`, a, { reason: 'Again', version: 1 }))
    await ok(call('erp/certificates', a, { ...tc, id: randomUUID() }))
    // Same IDs in the other school find nothing.
    await fails(404, call('erp/certificates', b, { ...tc, id: randomUUID() }))
    assert.equal((await ok(call('erp/certificates?view=Issued', b))).certificates.length, 0)
    // The student comes back and applies again.
    const again = form({
      student: 'Ira Menon',
      previousAdmission: me.admissionNo,
      grade: 4,
      phone: '9811100002',
    })
    await ok(call('public/admissions/maple', null, again))
    const match = (await find(counsellor, again.id)).matches
    assert.deepEqual(
      match.map((m) => [m.studentId, m.reason, m.leftOn]),
      [[me.id, 'Admission number', today]],
    )
  })

  await t.test('Student and staff lists import with a preview and error rows', async () => {
    const good = {
      student: 'Asha Pillai',
      birthDate: '14/02/2016',
      grade: 'Class 5',
      guardian: 'Mohan Pillai',
      relationship: 'Father',
      phone: '+91 98111 00003',
      email: '',
    }
    const rows = [good, { ...good, student: 'Bela Pillai', phone: '123' }, { ...good }]
    const requestId = randomUUID()
    const preview = await ok(
      call('imports', a, { kind: 'students', rows, commit: false, requestId }),
    )
    assert.deepEqual([preview.total, preview.valid, preview.saved], [3, 1, 0])
    assert.deepEqual(
      preview.errors.map((e) => e.row),
      [3, 4],
    )
    assert.match(preview.errors[0].message, /10 digit/)
    assert.match(preview.errors[1].message, /earlier in the file/)
    await fails(
      400,
      call('imports', a, { kind: 'students', rows, commit: true, requestId }),
      /Fix the rows/,
    )
    const bela = { ...good, student: 'Bela Pillai', birthDate: '2017-03-01' }
    const fixed = [good, { ...bela, motherName: 'Latha Pillai', fatherName: 'NA' }]
    const done = await ok(
      call('imports', a, { kind: 'students', rows: fixed, commit: true, requestId }),
    )
    assert.equal(done.saved, 2)
    assert.equal(
      (await ok(call('imports', a, { kind: 'students', rows: fixed, commit: true, requestId })))
        .saved,
      2,
    )
    const names = (await read(a)).students.map((s) => s.student)
    // The guardian of the list is the father, unless the list names the parents itself.
    for (const [student, parents] of [
      ['Asha Pillai', { mother: null, father: 'Mohan Pillai' }],
      ['Bela Pillai', { mother: 'Latha Pillai', father: '' }],
    ]) {
      const { studentId } = (await read(a)).students.find((s) => s.student === student)
      assert.deepEqual((await ok(call('erp/students/' + studentId, a))).parents, parents)
    }
    assert.equal(names.filter((n) => n === 'Asha Pillai').length, 1)
    assert.equal(
      (await read(b)).students.some((s) => s.student === 'Asha Pillai'),
      false,
    )
    const again = await ok(
      call('imports', a, {
        kind: 'students',
        rows: [good],
        commit: false,
        requestId: randomUUID(),
      }),
    )
    assert.match(again.errors[0].message, /already exists/)
    await fails(
      403,
      call('imports', viewer, { kind: 'students', rows: [good], commit: false, requestId }),
    )

    const staff = [
      {
        code: 'IMP-01',
        name: 'Farah Qureshi',
        designation: 'Teacher',
        department: 'Science',
        joined: '2024-06-01',
      },
      {
        code: 'imp-02',
        name: 'Gopal Rao',
        designation: 'Clerk',
        department: 'Office',
        joined: '01-07-2024',
      },
      {
        code: 'IMP-01',
        name: 'Copy Person',
        designation: 'Teacher',
        department: 'Science',
        joined: '2024-06-01',
      },
      {
        code: 'IMP 03',
        name: 'X',
        designation: 'Teacher',
        department: 'Science',
        joined: '2024-13-01',
      },
    ]
    await fails(
      403,
      call('imports', counsellor, { kind: 'staff', rows: staff, commit: false, requestId }),
    )
    const checked = await ok(
      call('imports', a, { kind: 'staff', rows: staff, commit: false, requestId }),
    )
    assert.deepEqual(
      checked.errors.map((e) => e.row),
      [4, 5],
    )
    assert.match(checked.errors[1].message, /staff number.*name.*joining date|staff number/)
    const staffId = randomUUID()
    const saved2 = await ok(
      call('imports', a, {
        kind: 'staff',
        rows: staff.slice(0, 2),
        commit: true,
        requestId: staffId,
      }),
    )
    assert.equal(saved2.saved, 2)
    await ok(
      call('imports', a, {
        kind: 'staff',
        rows: staff.slice(0, 2),
        commit: true,
        requestId: staffId,
      }),
    )
    const directory = await ok(call('hrms/staff', a))
    assert.equal(directory.staff.filter((s) => s.code.startsWith('IMP-')).length, 2)
  })
}
