import { readFileSync } from 'node:fs'
import { seedStudent } from './seed-student.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const at = (days) =>
  new Date(Date.parse(today + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)
const pdf = (text) => Buffer.from('%PDF-1.4\n' + text + '\n%%EOF\n')
const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')

// Automated admission and KYC onboarding: from a won deal to an active student. See docs/admission-onboarding.md.
export async function onboardingTests({
  t,
  // Comes with the admission fee.
  book,
  call,
  read,
  a,
  b,
  url,
  worker,
  api,
  processEvents,
  scoped,
  sql,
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
    return result.data
  }
  const signIn = async (login, role) => {
    const password = randomUUID()
    await ok(
      call('crm', a, {
        action: 'staff',
        login,
        name: login + ' name',
        active: true,
        password,
        role,
      }),
    )
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  // Runs the worker until nothing more happens, as the background worker would.
  const settle = async (rounds = 12) => {
    for (let i = 0; i < rounds; i++) await processEvents(worker, api)
  }
  const family = (session) => async (path, body, method) => {
    const res = await fetch(url + '/public/onboarding/maple/' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'x-onboarding-session': session ?? '',
        ...(Buffer.isBuffer(body)
          ? { 'Content-Type': 'application/octet-stream' }
          : body !== undefined
            ? { 'Content-Type': 'application/json' }
            : {}),
      },
      body: Buffer.isBuffer(body) ? body : body !== undefined ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }
  const upload = (as, requirement, name, bytes, expires = '') =>
    as(
      'documents?requirement=' +
        requirement +
        '&name=' +
        encodeURIComponent(name) +
        (expires ? '&expires=' + expires : ''),
      bytes,
    )
  const year = Number(today.slice(0, 4)) + 1
  const viewer = await signIn('onboardviewer', 'Viewer')
  const counsellor = await signIn('onboardcounsellor', 'Counsellor')
  const requirement = (fields) => ({
    id: randomUUID(),
    description: '',
    mandatory: true,
    formats: ['pdf', 'jpg', 'png'],
    maxMegabytes: 2,
    needsExpiry: false,
    verification: 'Auto',
    year: null,
    grades: [],
    admissionType: null,
    position: 1,
    active: true,
    version: 0,
    ...fields,
  })
  const birth = requirement({ name: 'Birth certificate', position: 1 })
  const address = requirement({
    name: 'Address proof',
    needsExpiry: true,
    verification: 'Manual',
    position: 2,
  })
  const identity = requirement({ name: 'Identity card', verification: 'Provider', position: 3 })
  const transfer = requirement({
    name: 'Transfer certificate',
    admissionType: 'Transfer',
    grades: [6, 7],
    position: 4,
  })
  const lead = (fields = {}) => ({
    id: randomUUID(),
    student: 'Anaya Kulkarni',
    guardian: 'Meera Kulkarni',
    source: 'Referral',
    phone: '9822200011',
    email: 'meera.kulkarni@example.test',
    grade: 3,
    followUp: null,
    note: '',
    profile: {
      birthDate: '2019-06-02',
      previousSchool: '',
      academicYear: String(year) + '-' + String((year + 1) % 100),
      relationship: 'Mother',
      alternatePhone: '',
      city: 'Pune',
      address: '4 Hill View, Pune',
      temperature: 'Hot',
      campaign: '',
      interests: '',
    },
    ...fields,
  })
  const win = (id) =>
    ok(
      call('crm', a, {
        action: 'deal',
        lead: id,
        stage: 'Won',
        title: 'Admission',
        amount: 0,
        due: at(10),
        probability: 100,
        reason: '',
      }),
    )
  const caseOf = (id, token = a) => ok(call('onboarding/' + id, token))
  const act = (id, body, token = a) => call('onboarding/' + id, token, body)
  const draft = {
    student: {
      name: 'Anaya Kulkarni',
      birthDate: '2019-06-02',
      gender: 'Female',
      identityNumber: 'ID4455667788',
    },
    parents: { mother: 'Meera Kulkarni', father: 'Rohan Kulkarni' },
    guardians: [
      {
        name: 'Meera Kulkarni',
        relationship: 'Mother',
        phone: '9822200011',
        email: 'meera.kulkarni@example.test',
        occupation: 'Architect',
      },
      {
        name: 'Rohan Kulkarni',
        relationship: 'Father',
        phone: '9822200012',
        email: '',
        occupation: '',
      },
    ],
    address: '4 Hill View, Pune',
    previousSchool: { name: 'Little Oaks', lastGrade: 'Class 2', board: 'CBSE' },
    admissionType: 'New',
    medical: '',
  }
  const opened = async (id) => {
    const { link } = await ok(act(id, { action: 'share', version: (await caseOf(id)).version }))
    const token = new URL(link).searchParams.get('t')
    const first = await ok(family()('open', { token }))
    assert.equal(first.needsCode, true)
    assert.match(first.maskedPhone, /^••••••\d{4}$/)
    const code = first.preview.slice(0, 6)
    return { token, code }
  }
  let anaya, session, as

  await t.test(
    'Staff set the Student ID format, document rules and the admission fee',
    async () => {
      await fails(403, call('onboarding-settings', viewer, {}))
      const { settings } = await ok(call('onboarding-settings', a))
      assert.equal(settings.nextStudentId, 'SCH-' + year + '-000001')
      // By default staff check every case before the fee, and the link goes out on Won.
      assert.deepEqual([settings.alwaysReview, settings.autoInvite], [true, true])
      const changed = {
        ...settings,
        idPrefix: 'MGS',
        reminderDays: [2, 4],
        concessionLimit: 50_000,
        // These checks follow the automatic route; staff review is on by default.
        alwaysReview: false,
      }
      delete changed.consentVersion
      delete changed.nextStudentId
      await fails(
        400,
        call('onboarding-settings', a, { ...changed, idPrefix: 'mgs' }),
        /capital letters/,
      )
      await fails(403, call('onboarding-settings', counsellor, changed))
      await ok(call('onboarding-settings', a, changed))
      await fails(409, call('onboarding-settings', a, changed), /changed/)
      assert.equal(
        (await ok(call('onboarding-settings', a))).settings.nextStudentId,
        'MGS-' + year + '-000001',
      )
      for (const r of [birth, address, identity, transfer])
        await ok(call('onboarding-settings/requirements', a, r))
      await fails(
        409,
        call('onboarding-settings/requirements', a, { ...birth, id: randomUUID() }),
        /already exists/,
      )
      // The other school's settings are untouched.
      assert.equal((await ok(call('onboarding-settings', b))).settings.idPrefix, 'SCH')
      assert.equal((await ok(call('onboarding-settings', b))).requirements.length, 0)
      await ok(
        call('erp/fee-plans', a, {
          id: randomUUID(),
          year,
          grade: 3,
          name: 'Admission ' + year,
          items: [
            {
              name: 'Admission fee',
              account: '4000',
              amount: 150_000,
              goods: [{ productId: book.id, quantity: 1 }],
            },
            { name: 'Caution deposit', account: '4090', amount: 50_000 },
          ],
        }),
      )
    },
  )

  await t.test(
    'A won deal starts onboarding once, with a reference and a secure link',
    async () => {
      anaya = lead()
      await ok(call('enquiries', a, anaya))
      await win(anaya.id)
      // Saving the deal as Won again raises nothing new.
      const deal = (await read(a)).crm.deals.find((d) => d.lead === anaya.id)
      await ok(
        call('crm', a, {
          action: 'deal',
          lead: anaya.id,
          id: deal.id,
          revision: deal.revision,
          stage: 'Won',
          title: 'Admission',
          amount: 0,
          due: at(11),
          probability: 100,
          reason: '',
        }),
      )
      await settle()
      const c = await caseOf(anaya.id)
      assert.equal(c.state, 'Invited')
      assert.match(c.reference, new RegExp('^ADM-' + year + '-0000\\d\\d$'))
      assert.deepEqual(
        c.requirements.map((r) => r.name),
        ['Birth certificate', 'Address proof', 'Identity card'],
      )
      // Without a connector the link waits for staff to send by hand.
      assert.deepEqual(
        c.messages.map((m) => [m.purpose, m.channel, m.status]),
        [['Invitation', 'By hand', 'Needs sending']],
      )
      assert.ok(c.timeline.some((h) => /lead\.won/.test(h.summary)))
      const dashboard = await ok(call('onboarding', a))
      assert.equal(dashboard.rows.filter((r) => r.id === anaya.id).length, 1)
      assert.ok(dashboard.metrics.pendingDocuments >= 1)
      // Viewers see the case but not the documents or the family's contact details.
      const seen = await caseOf(anaya.id, viewer)
      assert.deepEqual([seen.documents, seen.email, seen.actions], [[], '', []])
      await fails(403, act(anaya.id, { action: 'share', version: c.version }, viewer))
      await fails(404, call('onboarding/' + anaya.id, b))
    },
  )

  await t.test(
    'New work wakes the worker, and one pass carries a case as far as it goes',
    async () => {
      const { listen } = await import('../packages/database/dist/index.js')
      const heard = []
      const stop = listen('worker', 'campus_work', (what) => heard.push(what))
      try {
        // Give the listener a moment to connect.
        await new Promise((done) => setTimeout(done, 500))
        const child = lead({ student: 'Wake Child', phone: '9822200077', email: '' })
        await ok(call('enquiries', a, child))
        await win(child.id)
        for (let i = 0; i < 50 && !heard.includes('workflows'); i++)
          await new Promise((done) => setTimeout(done, 20))
        // Only the kind of work is announced, never the school or the record.
        assert.deepEqual(
          [...new Set(heard)].filter((x) => !['workflows', 'messages'].includes(x)),
          [],
        )
        assert.ok(heard.includes('workflows'))
        await processEvents(worker, api)
        assert.equal((await caseOf(child.id)).state, 'Invited')
        await ok(
          act(child.id, {
            action: 'cancel',
            version: (await caseOf(child.id)).version,
            reason: 'Made for a test',
          }),
        )
        await processEvents(worker, api)
        assert.equal((await caseOf(child.id)).state, 'Cancelled')
        // With nothing left to do, a pass must not announce work, or the worker would wake itself for ever.
        const { sendPhoneAlerts } = await import('../packages/domain/dist/index.js')
        await settle()
        await sendPhoneAlerts(worker)
        await new Promise((done) => setTimeout(done, 200))
        heard.length = 0
        await processEvents(worker, api)
        await sendPhoneAlerts(worker)
        await new Promise((done) => setTimeout(done, 200))
        assert.deepEqual(heard, [])
        // The listener was still there to hear it.
        const again = lead({ student: 'Wake Again', phone: '9822200078', email: '' })
        await ok(call('enquiries', a, again))
        await win(again.id)
        for (let i = 0; i < 50 && !heard.includes('workflows'); i++)
          await new Promise((done) => setTimeout(done, 20))
        assert.ok(heard.includes('workflows'))
      } finally {
        await stop()
      }
    },
  )

  await t.test('The family proves the mobile number before seeing anything', async () => {
    await fails(410, family()('open', { token: 'x'.repeat(30) }), /no longer works/)
    const { token, code } = await opened(anaya.id)
    // A link signed for one school does not open in another.
    const other = await fetch(url + '/public/onboarding/cedar/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
    assert.equal(other.status, 410)
    const wrong = code === '000000' ? '111111' : '000000'
    await fails(400, family()('verify', { token, code: wrong }), /not right/)
    await fails(401, family('nonsense')('case'))
    ;({ session } = await ok(family()('verify', { token, code })))
    as = family(session)
    // Opening the link again on another device sends a fresh code; the used one does not hold it back.
    assert.ok((await ok(family()('open', { token }))).preview)
    const view = await ok(as('case'))
    assert.equal(view.student, 'Anaya Kulkarni')
    assert.equal(view.prefill.student.birthDate, '2019-06-02')
    assert.equal(view.prefill.guardians[0].phone, '9822200011')
    assert.equal(view.editable, true)
    await settle()
    assert.equal((await caseOf(anaya.id)).state, 'Collecting')
    // The background step does not make the form on the family's screen out of date.
    assert.equal((await ok(as('case'))).version, view.version)
    // With SMS, or in the demo, only the page of the family shows or gets the code.
    const giveCode = async (staff) =>
      act(
        anaya.id,
        { action: 'give_code', version: (await caseOf(anaya.id, staff)).version },
        staff,
      )
    await fails(409, giveCode(a), /by SMS/)
    // A real school without an SMS service: nothing is sent, and staff give the code.
    process.env.TC_STAFF_ONLY = '1'
    try {
      const account = JSON.parse(readFileSync(process.env.TC_HOME + '/accounts.json', 'utf8')).maple
      const { token: staff } = await ok(call('login', null, { school: 'maple', ...account }))
      const blocked = await ok(family()('open', { token }))
      assert.deepEqual(
        [blocked.needsCode, blocked.codeUnavailable, blocked.preview, blocked.session],
        [true, true, undefined, undefined],
      )
      assert.ok((await caseOf(anaya.id, staff)).actions.includes('give_code'))
      const given = (await ok(giveCode(staff))).code
      assert.match(given, /^\d{6}$/)
      // Opening the page again does not replace the code staff have just read out.
      await ok(family()('open', { token }))
      const bad = given === '000000' ? '111111' : '000000'
      await fails(400, family()('verify', { token, code: bad }), /not right/)
      const mine = await ok(family()('verify', { token, code: given }))
      assert.equal((await ok(family(mine.session)('case'))).student, 'Anaya Kulkarni')
      await fails(400, family()('verify', { token, code: given }), /expired/)
      const { timeline } = await caseOf(anaya.id, staff)
      const entry = timeline.find((x) => x.summary === 'One-time code given to the family by staff')
      assert.ok(entry.actorName)
      assert.ok(!JSON.stringify(timeline).includes(given))
    } finally {
      delete process.env.TC_STAFF_ONLY
    }
  })

  await t.test(
    'Drafts save and resume; uploads are typed from their bytes and kept encrypted',
    async () => {
      let view = await ok(as('case'))
      const saved = await ok(
        as('draft', {
          draft: { ...draft, student: { ...draft.student, gender: undefined } },
          version: view.version,
        }),
      )
      await fails(409, as('draft', { draft, version: view.version }), /changed/)
      await ok(as('draft', { draft, version: saved.version }))
      view = await ok(as('case'))
      assert.equal(view.draft.guardians[1].name, 'Rohan Kulkarni')
      const birthReq = view.requirements.find((r) => r.name === 'Birth certificate').id
      const addressReq = view.requirements.find((r) => r.name === 'Address proof').id
      const idReq = view.requirements.find((r) => r.name === 'Identity card').id
      await fails(
        400,
        upload(as, birthReq, 'birth.pdf', Buffer.from('MZ not a pdf')),
        /contents must match/,
      )
      await fails(400, upload(as, birthReq, 'birth.exe', pdf('x')), /contents must match/)
      await fails(400, upload(as, addressReq, 'bill.pdf', pdf('bill')), /expires/)
      await fails(400, upload(as, transfer.id, 'tc.pdf', pdf('tc')), /not needed/)
      await ok(upload(as, birthReq, 'birth.pdf', pdf('birth certificate of Anaya')))
      await ok(upload(as, idReq, 'id.png', png))
      await fails(
        400,
        as('submit', { consent: true, version: (await ok(as('case'))).version }),
        /Upload: Address proof/,
      )
      await ok(upload(as, addressReq, 'bill.pdf', pdf('electricity bill'), at(10)))
      view = await ok(as('case'))
      assert.ok(view.requirements.every((r) => r.document?.status === 'Submitted'))
      await fails(400, as('submit', { consent: false, version: view.version }))
      // Both parents are asked for. "Not available" is an answer, but not for a parent the school calls.
      for (const [parents, message] of [
        [{ mother: 'Meera Kulkarni', father: null }, /Enter the father’s name, or choose/],
        [{ mother: '', father: 'Rohan Kulkarni' }, /Enter the mother’s name, because/],
      ]) {
        const { version } = await ok(as('case'))
        await ok(as('draft', { draft: { ...draft, parents }, version }))
        const now = (await ok(as('case'))).version
        await fails(400, as('submit', { consent: true, version: now }), message)
      }
      await ok(as('draft', { draft, version: (await ok(as('case'))).version }))
      view = await ok(as('case'))
      await ok(as('submit', { consent: true, version: view.version }))
      await fails(
        409,
        as('submit', { consent: true, version: (await ok(as('case'))).version }),
        /already been sent/,
      )
      // The database holds only the key, and the stored bytes are sealed.
      const stored = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
        tx.execute(
          sql`SELECT payload,object_key FROM campus.onboarding_documents WHERE onboarding_id=${anaya.id} AND name='birth.pdf'`,
        ),
      )
      const { connectStorage } = await import('../packages/domain/dist/index.js')
      const { readAll } = await import('../packages/storage/dist/index.js')
      const [{ payload, object_key: key }] = stored.rows
      assert.equal(payload, null)
      const object = await readAll(await (await connectStorage()).download(key))
      assert.ok(!object.includes(Buffer.from('birth certificate of Anaya')))
    },
  )

  await t.test('Checks route exceptions to staff, who decide each document', async () => {
    await settle()
    let c = await caseOf(anaya.id)
    assert.equal(c.state, 'Review')
    assert.equal(c.identityLast4, '7788')
    const kinds = (result) => c.checks.filter((x) => x.result === result).map((x) => x.kind)
    assert.ok(kinds('Review').includes('Expiry'), JSON.stringify(c.checks))
    assert.ok(kinds('Pass').includes('Provider'))
    assert.ok(kinds('Pass').includes('Consistency'))
    const docs = Object.fromEntries(
      c.documents.filter((d) => d.status !== 'Superseded').map((d) => [d.requirement, d]),
    )
    assert.equal(docs['Birth certificate'].status, 'Verified')
    assert.equal(docs['Identity card'].status, 'Verified')
    assert.equal(docs['Address proof'].status, 'Submitted')
    assert.ok(c.tasks.some((x) => x.kind === 'Approval' && x.status === 'Open'))
    // Staff can open the file; the view is audited.
    const file = await fetch(
      url + '/onboarding/' + anaya.id + '/documents/' + docs['Birth certificate'].id + '/file',
      {
        headers: { Authorization: 'Bearer ' + a },
      },
    )
    assert.equal(file.status, 200)
    assert.match(Buffer.from(await file.arrayBuffer()).toString(), /birth certificate of Anaya/)
    const denied = await fetch(
      url + '/onboarding/' + anaya.id + '/documents/' + docs['Birth certificate'].id + '/file',
      {
        headers: { Authorization: 'Bearer ' + viewer },
      },
    )
    assert.equal(denied.status, 403)
    await fails(409, act(anaya.id, { action: 'approve', version: c.version }), /Address proof/)
    await fails(
      400,
      call('onboarding/' + anaya.id + '/documents/' + docs['Address proof'].id, counsellor, {
        decision: 'Correction requested',
        reason: '',
        version: docs['Address proof'].version,
      }),
      /reason/,
    )
    await ok(
      call('onboarding/' + anaya.id + '/documents/' + docs['Address proof'].id, counsellor, {
        decision: 'Correction requested',
        reason: 'Expires too soon. Upload a recent bill.',
        version: docs['Address proof'].version,
      }),
    )
    c = await caseOf(anaya.id)
    await ok(act(anaya.id, { action: 'corrections', version: c.version, note: '' }, counsellor))
    await settle()
    c = await caseOf(anaya.id)
    assert.equal(c.state, 'Corrections')
    assert.ok(c.messages.some((m) => m.purpose === 'Corrections'))
    const view = await ok(as('case'))
    const asked = view.requirements.find((r) => r.name === 'Address proof')
    assert.equal(asked.document.status, 'Correction requested')
    assert.match(asked.document.reason, /recent bill/)
    await ok(upload(as, asked.id, 'new-bill.pdf', pdf('newer bill'), at(200)))
    await ok(as('submit', { consent: true, version: (await ok(as('case'))).version }))
    await settle()
    c = await caseOf(anaya.id)
    assert.equal(c.state, 'Review')
    assert.equal(c.round, 2)
    const fresh = c.documents.find((d) => d.name === 'new-bill.pdf')
    await ok(
      call('onboarding/' + anaya.id + '/documents/' + fresh.id, a, {
        decision: 'Verified',
        reason: '',
        version: fresh.version,
      }),
    )
    c = await caseOf(anaya.id)
    // A counsellor may grant up to the limit; more needs a manager.
    await fails(
      403,
      act(
        anaya.id,
        { action: 'concession', version: c.version, amount: 60_000, reason: 'Sibling' },
        counsellor,
      ),
      /Manager/,
    )
    await ok(
      act(
        anaya.id,
        { action: 'concession', version: c.version, amount: 20_000, reason: 'Staff child' },
        counsellor,
      ),
    )
    c = await caseOf(anaya.id)
    await ok(act(anaya.id, { action: 'approve', version: c.version }, counsellor))
    await settle()
    c = await caseOf(anaya.id)
    assert.equal(c.state, 'AwaitingPayment')
    assert.equal(c.feeNet, 180_000)
    assert.deepEqual(
      c.payments.map((p) => [p.amount, p.status]),
      [[180_000, 'Created']],
    )
    // The fee desk sees the request too, although there is no student or bill yet.
    const { orders } = await ok(call(`erp/fee-reports?from=${today}&to=${today}`, a))
    assert.deepEqual(
      orders.find((o) => o.amount === 180_000).bills.map((b) => [b.student, b.label]),
      [['Anaya Kulkarni', 'Admission fee']],
    )
  })

  await t.test('Only a verified gateway event moves the case on, once', async () => {
    const view = await ok(as('case'))
    assert.equal(view.payment.amount, 180_000)
    // A declined test payment keeps the case waiting and tells the family.
    await ok(as('sandbox-pay', { outcome: 'failure' }))
    await settle()
    let c = await caseOf(anaya.id)
    assert.equal(c.state, 'AwaitingPayment')
    assert.ok(c.messages.some((m) => m.purpose === 'Payment failed'))
    // The next attempt gets a new order, prepared by the worker.
    const again = await ok(as('pay', {}))
    assert.notEqual(again.orderId, view.payment.orderId)
    const paid = await ok(as('sandbox-pay', { outcome: 'success' }))
    assert.equal(paid.outcome, 'Recorded with an advance')
    await settle()
    // A new parent and a new student each get a sign-in. One message to the parent covers both.
    const { rows: invited } = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(sql`SELECT login,used,send FROM campus.account_activations ORDER BY login`),
    )
    assert.deepEqual(
      invited.map((r) => [r.used, r.send]),
      [
        [null, false],
        [null, false],
      ],
    )
    const [pupil, parent] = invited.map((r) => r.login)
    const told = async (purpose) =>
      (
        await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
          tx.execute(sql`SELECT body FROM campus.lead_messages WHERE purpose=${purpose}`),
        )
      ).rows.map((r) => r.body)
    const details = await told('Sign-in details')
    assert.ok(details.length)
    for (const body of details) {
      assert.ok(body.includes('{activation:' + parent + '}'), body)
      assert.ok(!body.includes(pupil), body)
    }
    for (const body of await told('Confirmation'))
      assert.match(body, /sign-in details follow in a separate message/)
    c = await caseOf(anaya.id)
    assert.equal(c.state, 'Completed', JSON.stringify(c.timeline.slice(-5)))
    assert.match(c.studentNumber, new RegExp('^MGS-' + year + '-000001$'))
    assert.match(c.admissionNo, /^TC-\d{4}$/)
    assert.equal(c.idCard.studentNumber, c.studentNumber)
    assert.ok(c.messages.some((m) => m.purpose === 'Confirmation'))
    // The lead is admitted, and the student has one bill paid from the advance after the concession.
    const workspace = await read(a)
    assert.equal(workspace.enquiries.find((e) => e.id === anaya.id).stage, 'Admitted')
    const student = workspace.students.find((s) => s.admissionNo === c.admissionNo)
    assert.deepEqual(
      [student.student, student.grade, student.amount, student.paid],
      ['Anaya Kulkarni', 3, 200_000, true],
    )
    // The student's record leads to the family's papers, for people who may open them.
    const record = 'erp/students/' + student.studentId
    assert.equal((await ok(call(record, a))).admissionCase, anaya.id)
    const office = await signIn('caseoffice', 'ERP Admin')
    assert.equal((await ok(call(record, office))).admissionCase, null)
    const balances = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(sql`SELECT b.amount::float8,b.paid::float8,b.conceded::float8,b.outstanding::float8,s.student_number
        FROM campus.fee_balances b JOIN campus.students s ON (s.school_id,s.id)=(b.school_id,b.student_id)
        WHERE s.student_number=${c.studentNumber}`),
    )
    assert.deepEqual(balances.rows, [
      {
        amount: 200_000,
        paid: 180_000,
        conceded: 20_000,
        outstanding: 0,
        student_number: c.studentNumber,
      },
    ])
    const waiting = await ok(call('erp/shop/bills?view=Waiting&q=Anaya+Kulkarni', a))
    assert.deepEqual(waiting.bills[0].goods, [
      { name: book.name, size: '', quantity: 1, handed: 0 },
    ])
    // Guardians are linked and verified; the second parent is on file too.
    const links = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(sql`SELECT g.name,l.status FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
        JOIN campus.students s ON (s.school_id,s.id)=(l.school_id,l.student_id) WHERE s.student_number=${c.studentNumber} ORDER BY g.name`),
    )
    assert.deepEqual(links.rows, [
      { name: 'Meera Kulkarni', status: 'Verified' },
      { name: 'Rohan Kulkarni', status: 'Verified' },
    ])
    const names = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(sql`SELECT p.mother,p.father FROM campus.students s, campus.student_parents(s.id) p
        WHERE s.student_number=${c.studentNumber}`),
    )
    assert.deepEqual(names.rows, [{ mother: 'Meera Kulkarni', father: 'Rohan Kulkarni' }])
    // A replayed gateway event, a repeated Won and a retried student step change nothing.
    await win(anaya.id).catch(() => {})
    await settle()
    const count = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(sql`SELECT (SELECT count(*)::int FROM campus.onboardings WHERE lead_id=${anaya.id}) AS cases,
        (SELECT count(*)::int FROM campus.enrolments WHERE enquiry_id=${anaya.id}) AS enrolments,
        (SELECT count(*)::int FROM campus.students WHERE student_number LIKE 'MGS-%') AS numbered`),
    )
    assert.deepEqual(count.rows[0], { cases: 1, enrolments: 1, numbered: 1 })
    const done = await ok(as('case'))
    assert.equal(done.result.studentNumber, c.studentNumber)
    assert.equal(done.editable, false)
    const metrics = (await ok(call('onboarding', a))).metrics
    assert.ok(metrics.admitted >= 1 && metrics.studentsCreated >= 1)
    assert.ok(metrics.averageHours !== null)
  })

  await t.test(
    'The Student ID never changes and the family sees its sign-in details once',
    async () => {
      const c = await caseOf(anaya.id)
      await assert.rejects(
        scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
          tx.execute(
            sql`UPDATE campus.students SET student_number='MGS-2099-000009' WHERE student_number=${c.studentNumber}`,
          ),
        ),
      )
      // Twenty numbers taken at once are all different and have no gaps.
      const taken = await Promise.all(
        Array.from({ length: 20 }, () =>
          scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
            tx.execute(sql`SELECT campus.next_number('student','TST',2030)::int AS n`),
          ).then((r) => r.rows[0].n),
        ),
      )
      assert.deepEqual(
        taken.sort((x, y) => x - y),
        Array.from({ length: 20 }, (_, i) => i + 1),
      )
      const { link } = await ok(act(anaya.id, { action: 'activation', version: c.version }))
      const { pathname, searchParams } = new URL(link)
      assert.equal(pathname, '/family/maple/details')
      const token = searchParams.get('t')
      const see = (body) => call('public/family/maple/details', null, { token, ...body })
      const digits = c.idCard.guardianPhone.slice(-4)
      await fails(400, see({}), /last four digits/)
      const details = await ok(see({ digits }))
      assert.deepEqual(
        details.people.map((p) => p.role),
        ['Parent', 'Student'],
      )
      const done = details.people[1]
      const { password } = done
      assert.equal(done.login, c.studentNumber.toLowerCase())
      await fails(410, see({ digits }), /no longer works/)
      const session = await ok(
        call('login', null, { school: 'maple', login: done.login, password }),
      )
      assert.ok(session.token)
      const family = await ok(call('portal', session.token))
      assert.ok(JSON.stringify(family).includes('Anaya Kulkarni'))
      // Refunding the admission payment reopens the bill; the applied advance is not refunded twice.
      const paid = c.payments.find((p) => p.status === 'Paid')
      const refund = { requestId: randomUUID(), scope: 'Advance', reason: 'Family withdrew' }
      await fails(
        409,
        call('erp/payment-orders/' + paid.id + '/refund', a, refund),
        /no advance left/,
      )
      await ok(call('erp/payment-orders/' + paid.id + '/refund', a, { ...refund, scope: 'Full' }))
      await settle()
      const after = await caseOf(anaya.id)
      assert.equal(after.payments.find((p) => p.id === paid.id).status, 'Refunded')
      assert.ok(after.timeline.some((h) => h.summary === 'payment.refunded after the case ended'))
      const [bill] = (
        await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
          tx.execute(sql`SELECT b.outstanding::float8 FROM campus.fee_balances b JOIN campus.students s
          ON (s.school_id,s.id)=(b.school_id,b.student_id) WHERE s.student_number=${c.studentNumber}`),
        )
      ).rows
      assert.equal(bill.outstanding, 180_000)
    },
  )

  await t.test('Failed steps wait for a person, then resume; twins are asked about', async () => {
    // A lead without a mobile number cannot get a secure link.
    const noPhone = lead({
      student: 'Kabir Shah',
      guardian: 'Ritu Shah',
      phone: '',
      email: 'ritu.shah@example.test',
    })
    await ok(call('enquiries', a, noPhone))
    await win(noPhone.id)
    await settle()
    let dashboard = await ok(call('onboarding', a))
    const failed = dashboard.wonWithoutCase.find((r) => r.lead === noPhone.id)
    assert.match(failed.error, /mobile number/)
    assert.ok(dashboard.metrics.failed >= 1)
    const [instance] = (
      await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
        tx.execute(sql`SELECT i.state,i.status,j.attempts FROM campus.workflow_instances i
          JOIN campus.workflow_jobs j ON j.instance_id=i.id WHERE subject_id=${noPhone.id} AND j.action='onboarding.open'`),
      )
    ).rows
    assert.deepEqual(instance, { state: 'Invited', status: 'Failed', attempts: 1 })
    // Staff fix the lead and start again, which retries the failed step.
    const e = (await read(a)).enquiries.find((x) => x.id === noPhone.id)
    const { id: unused, ...fields } = noPhone
    await ok(
      call(
        'enquiries/' + noPhone.id,
        a,
        {
          ...fields,
          phone: '9822200031',
          version: e.version,
          contactRevision: e.contactRevision,
          stage: e.stage,
        },
        'PATCH',
      ),
    )
    await ok(call('onboarding/start', a, { lead: noPhone.id }))
    await settle()
    const fixed = await caseOf(noPhone.id)
    assert.deepEqual([fixed.state, fixed.status, fixed.phone], ['Invited', 'Waiting', '9822200031'])
    assert.ok(fixed.timeline.some((h) => h.summary === 'Retried the failed step'))
    dashboard = await ok(call('onboarding', a))
    assert.equal(dashboard.wonWithoutCase.filter((r) => r.lead === noPhone.id).length, 0)
    // A second child with the same name and birth date is flagged for a manager.
    const twin = lead({ guardian: 'Meera Kulkarni', phone: '9822200011' })
    await ok(call('enquiries', a, twin))
    await win(twin.id)
    await settle()
    const { token, code } = await opened(twin.id)
    const { session: s2 } = await ok(family()('verify', { token, code }))
    const as2 = family(s2)
    const view = await ok(as2('case'))
    await ok(
      as2('draft', {
        draft: { ...draft, student: { ...draft.student, identityNumber: 'ID99880000' } },
        version: view.version,
      }),
    )
    for (const r of view.requirements)
      await ok(
        upload(
          as2,
          r.id,
          r.name.toLowerCase().replaceAll(' ', '-') + '.pdf',
          pdf(r.name + ' twin'),
          r.needsExpiry ? at(300) : '',
        ),
      )
    await ok(as2('submit', { consent: true, version: (await ok(as2('case'))).version }))
    await settle()
    const flagged = await caseOf(twin.id)
    assert.equal(flagged.state, 'Review')
    const dup = flagged.matches.find((x) => x.kind === 'Student')
    assert.match(dup.number, /MGS-/)
    assert.deepEqual(dup.facts, ['Same name', 'Same birth date', 'Same mobile number'])
    assert.equal(flagged.checks.find((x) => x.kind === 'Provider').result, 'Fail')
    // The mother proved her number with a code and gave the same name, so only the father is asked about.
    const parents = flagged.matches.filter((x) => x.kind === 'Parent')
    assert.deepEqual(
      parents.map((x) => [x.name, x.answer]),
      [
        ['Meera Kulkarni', 'Same parent'],
        ['Rohan Kulkarni', null],
      ],
    )
    await fails(
      403,
      act(
        twin.id,
        {
          action: 'answer_match',
          version: flagged.version,
          match: dup.id,
          answer: 'Different child',
          note: 'Twin sister',
        },
        counsellor,
      ),
      /Manager/,
    )
    await ok(
      act(twin.id, {
        action: 'reject',
        version: flagged.version,
        reason: 'Duplicate of an admitted student',
      }),
    )
    await settle()
    const rejected = await caseOf(twin.id)
    assert.equal(rejected.state, 'Rejected')
    assert.ok(rejected.messages.some((m) => m.purpose === 'Cancelled'))
    await fails(410, family()('open', { token }), /no longer works/)
  })

  await t.test('Overdue cases escalate once and managers can pause, move and resume', async () => {
    const late = lead({
      student: 'Ishaan Rao',
      guardian: 'Neha Rao',
      phone: '9822200041',
      email: '',
    })
    await ok(call('enquiries', a, late))
    await win(late.id)
    await settle()
    await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(
        sql`UPDATE campus.workflow_instances SET sla_due=now()-interval '1 hour' WHERE subject_id=${late.id}`,
      ),
    )
    const { checkSla } = await import('../packages/domain/dist/index.js')
    await scoped(api, { school: 'maple', user: 'automation' }, (tx) => checkSla(tx))
    await scoped(api, { school: 'maple', user: 'automation' }, (tx) => checkSla(tx))
    let c = await caseOf(late.id)
    assert.equal(c.escalated, true)
    assert.equal(c.tasks.filter((x) => x.kind === 'Escalation').length, 1)
    await settle(2)
    assert.equal(c.messages.length, 1)
    await fails(403, act(late.id, { action: 'pause', version: c.version }, counsellor))
    await ok(act(late.id, { action: 'pause', version: c.version }))
    c = await caseOf(late.id)
    assert.equal(c.status, 'Paused')
    await ok(act(late.id, { action: 'resume', version: c.version }))
    c = await caseOf(late.id)
    await fails(
      403,
      act(
        late.id,
        { action: 'move', version: c.version, to: 'Collecting', reason: 'Paper form' },
        counsellor,
      ),
    )
    await ok(
      act(late.id, {
        action: 'move',
        version: c.version,
        to: 'Collecting',
        reason: 'Family is filling a paper form',
      }),
    )
    c = await caseOf(late.id)
    assert.deepEqual([c.state, c.status, c.escalated], ['Collecting', 'Waiting', false])
    assert.ok(
      c.timeline.some((h) => h.summary === 'Moved by staff: Family is filling a paper form'),
    )
    await ok(
      act(
        late.id,
        { action: 'cancel', version: c.version, reason: 'Family moved to another city' },
        counsellor,
      ),
    )
    await settle()
    c = await caseOf(late.id)
    assert.equal(c.state, 'Cancelled')
    assert.equal(c.ended, 'Family moved to another city')
  })

  await t.test(
    'Staff send the link by hand, check every case and record a fee paid at the office',
    async () => {
      const { settings } = await ok(call('onboarding-settings', a))
      const manual = { ...settings, autoInvite: false, alwaysReview: true }
      delete manual.consentVersion
      delete manual.nextStudentId
      await ok(call('onboarding-settings', a, manual))
      const ishaan = lead({
        student: 'Ishaan Rao',
        guardian: 'Priya Rao',
        phone: '9822200041',
        email: 'priya.rao@example.test',
      })
      await ok(call('enquiries', a, ishaan))
      // Win on the lead: with no deal yet, one is made as Won and the case opens.
      await ok(call('onboarding/start', a, { lead: ishaan.id }))
      const deals = (await read(a)).crm.deals.filter((d) => d.lead === ishaan.id)
      assert.deepEqual(
        deals.map((d) => [d.title, d.stage]),
        [['Admission', 'Won']],
      )
      // Edit lead cannot admit; the case is the only way to a student.
      const e = (await read(a)).enquiries.find((x) => x.id === ishaan.id)
      const { id: unused, ...fields } = ishaan
      await fails(
        409,
        call(
          'enquiries/' + ishaan.id,
          a,
          { ...fields, stage: 'Admitted', version: e.version, contactRevision: e.contactRevision },
          'PATCH',
        ),
        /Win/,
      )
      await settle()
      let c = await caseOf(ishaan.id)
      // Nothing is sent on Won; the desk shows the link still has to reach the family.
      assert.equal(c.state, 'Invited')
      assert.deepEqual(c.messages, [])
      assert.ok(
        c.timeline.some((h) => /Copy link or Send link/.test(h.summary)),
        JSON.stringify(c.timeline),
      )
      const row = () =>
        ok(call('onboarding', a)).then((d) => d.rows.find((r) => r.id === ishaan.id))
      assert.equal((await row()).linkPending, true)
      assert.deepEqual((await ok(call('onboarding', a))).channels, [])
      // Without a connector, Send link says so instead of pretending to send.
      await fails(409, act(ishaan.id, { action: 'resend', version: c.version }), /Copy link/)
      await ok(act(ishaan.id, { action: 'share', version: c.version }))
      assert.equal((await row()).linkPending, false)
      // The guardian came to the office: staff open the form with them, with no code by SMS.
      c = await caseOf(ishaan.id)
      assert.ok(c.actions.includes('fill_in'))
      await fails(403, act(ishaan.id, { action: 'fill_in', version: c.version }, viewer))
      const office = await ok(act(ishaan.id, { action: 'fill_in', version: c.version }))
      const s3 = new URLSearchParams(new URL(office.link).hash.slice(1)).get('s')
      assert.ok(s3)
      const as3 = family(s3)
      const view = await ok(as3('case'))
      await ok(
        as3('draft', {
          draft: {
            ...draft,
            student: {
              ...draft.student,
              name: 'Ishaan Rao',
              gender: 'Male',
              identityNumber: 'ID12340000',
            },
            parents: { mother: 'Priya Rao', father: '' },
            guardians: [
              {
                ...draft.guardians[0],
                name: 'Priya Rao',
                phone: '9822200041',
                email: 'priya.rao@example.test',
              },
            ],
          },
          version: view.version,
        }),
      )
      for (const r of view.requirements)
        await ok(
          upload(
            as3,
            r.id,
            r.name.toLowerCase().replaceAll(' ', '-') + '.pdf',
            pdf(r.name + ' of Ishaan'),
            r.needsExpiry ? at(300) : '',
          ),
        )
      await ok(as3('submit', { consent: true, version: (await ok(as3('case'))).version }))
      await settle()
      // Staff review is on, so the case waits for a person even though the checks passed.
      c = await caseOf(ishaan.id)
      assert.equal(c.state, 'Review')
      for (const d of c.documents.filter((d) => d.status === 'Submitted'))
        await ok(
          call('onboarding/' + ishaan.id + '/documents/' + d.id, counsellor, {
            decision: 'Verified',
            reason: '',
            version: d.version,
          }),
        )
      c = await caseOf(ishaan.id)
      await ok(act(ishaan.id, { action: 'approve', version: c.version }, counsellor))
      await settle()
      c = await caseOf(ishaan.id)
      assert.equal(c.state, 'AwaitingPayment')
      assert.equal(c.feeNet, 200_000)
      assert.ok(c.actions.includes('record_payment'))
      assert.ok(!(await caseOf(ishaan.id, counsellor)).actions.includes('record_payment'))
      // The family paid by UPI at the office.
      const paid = {
        action: 'record_payment',
        version: c.version,
        requestId: randomUUID(),
        method: 'UPI',
        reference: 'UPI-4471209',
        posted: today,
        amount: 200_000,
      }
      await fails(403, act(ishaan.id, paid, counsellor))
      await fails(400, act(ishaan.id, { ...paid, reference: '' }), /reference/)
      await fails(400, act(ishaan.id, { ...paid, amount: 150_000 }), /full admission fee/)
      await fails(400, act(ishaan.id, { ...paid, posted: at(2) }), /on or before today/)
      await ok(act(ishaan.id, paid))
      // A repeated request after a lost answer records nothing new.
      await ok(act(ishaan.id, paid))
      await fails(409, as3('pay', {}), /nothing to pay/)
      await settle()
      c = await caseOf(ishaan.id)
      assert.equal(c.state, 'Completed', JSON.stringify(c.timeline.slice(-5)))
      assert.ok(
        c.timeline.some((h) => /received at the office by UPI \(UPI-4471209\)/.test(h.summary)),
      )
      assert.ok(c.payments.some((p) => p.gateway === 'Office · UPI' && p.status === 'Paid'))
      const money = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
        tx.execute(sql`SELECT r.method,r.reference,r.advance::float8,r.advance_applied::float8,
            (SELECT count(*)::int FROM campus.fee_receipts x WHERE x.reference='UPI-4471209') AS receipts,
            (SELECT p.method FROM campus.fee_payments p WHERE p.reference='UPI-4471209') AS bill_method
          FROM campus.onboardings o JOIN campus.fee_receipts r ON (r.school_id,r.id)=(o.school_id,o.receipt_id)
          WHERE o.id=${ishaan.id}`),
      )
      assert.deepEqual(money.rows, [
        {
          method: 'UPI',
          reference: 'UPI-4471209',
          advance: 200_000,
          advance_applied: 200_000,
          receipts: 1,
          bill_method: 'UPI',
        },
      ])
      const student = (await read(a)).students.find((s) => s.admissionNo === c.admissionNo)
      assert.deepEqual([student.student, student.paid], ['Ishaan Rao', true])
    },
  )
  await t.test(
    'A walk-in family is admitted at the desk without a lead, into the section staff choose',
    async () => {
      const walkIn = {
        id: randomUUID(),
        student: 'Kabir Desai',
        guardian: 'Neha Desai',
        phone: '9822200051',
        email: '',
        grade: 4,
      }
      // Only staff who work on admissions open a case, and the details are checked first.
      await fails(403, call('onboarding/walk-in', viewer, walkIn))
      await fails(400, call('onboarding/walk-in', a, { ...walkIn, phone: '12345' }), /10 digit/)
      const first = await ok(call('onboarding/walk-in', a, walkIn))
      assert.deepEqual(first, { id: walkIn.id, existing: false })
      // A retry after a lost answer opens nothing new.
      assert.deepEqual(await ok(call('onboarding/walk-in', a, walkIn)), first)
      // A second person at the desk enters the same family: they get the same case.
      assert.deepEqual(
        await ok(
          call('onboarding/walk-in', counsellor, {
            ...walkIn,
            id: randomUUID(),
            student: 'kabir desai',
          }),
        ),
        { id: walkIn.id, existing: true },
      )
      // The case exists at once, so staff go on without waiting for the automation.
      const before = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
        tx.execute(sql`SELECT origin,state FROM campus.onboardings WHERE id=${walkIn.id}`),
      )
      assert.deepEqual(before.rows, [{ origin: 'Desk', state: 'Invited' }])
      // Behind it is a lead from the desk with a won deal, like every other admission.
      const crm = await read(a)
      const made = crm.enquiries.filter((e) => e.phone === walkIn.phone)
      assert.deepEqual(
        made.map((e) => [e.id, e.student, e.source]),
        [[walkIn.id, 'Kabir Desai', 'Walk-in']],
      )
      assert.deepEqual(
        crm.crm.deals.filter((d) => d.lead === walkIn.id).map((d) => d.stage),
        ['Won'],
      )
      await settle()
      let c = await caseOf(walkIn.id)
      assert.equal(c.origin, 'Desk')
      assert.equal(c.state, 'Invited')
      // Nothing is sent to a family who is standing at the desk.
      assert.deepEqual(c.messages, [])
      assert.ok(c.timeline.some((h) => /opened at the desk/.test(h.summary)))
      assert.ok(c.actions.includes('fill_in') && c.actions.includes('place'))
      // The class has no sections yet, so the system will place the student later.
      assert.deepEqual(c.sections, [])
      const section = (name, capacity, grade = 4) => ({
        id: randomUUID(),
        grade,
        year: c.year,
        name,
        capacity,
      })
      const full = section('KA', 1)
      const chosen = section('KB', 30)
      const other = section('KC', 30, 5)
      for (const s of [full, chosen, other]) await ok(call('erp/sections', a, s))
      const filler = lead({ student: 'Seat Holder', phone: '9822200052', grade: 4 })
      await ok(call('enquiries', a, filler))
      await seedStudent({ db: api, scoped, sql }, filler.id)
      const holder = (await read(a)).students.find((x) => x.enquiryId === filler.id)
      await ok(
        call('students/' + holder.id + '/placement', a, {
          sectionId: full.id,
          roll: 1,
          version: 0,
        }),
      )
      c = await caseOf(walkIn.id)
      assert.deepEqual(
        c.sections.map((s) => [s.name, s.filled, s.seats]),
        [
          ['KA', 1, 1],
          ['KB', 0, 30],
        ],
      )
      const place = (section, version = c.version, token = a) =>
        act(walkIn.id, { action: 'place', version, section }, token)
      await fails(403, place(chosen.id, c.version, viewer))
      await fails(409, place(full.id), /full/)
      await fails(409, place(other.id), /Choose a section of Class 4/)
      await ok(place(chosen.id))
      // Someone else saved first, so a stale screen is refused, not silently overwritten.
      await fails(409, place(null, c.version))
      c = await caseOf(walkIn.id)
      assert.equal(c.section, chosen.id)
      assert.ok(c.timeline.some((h) => /Section KB chosen/.test(h.summary)))
      // Staff fill in the form with the family and add the documents they brought.
      const office = await ok(act(walkIn.id, { action: 'fill_in', version: c.version }))
      const desk = family(new URLSearchParams(new URL(office.link).hash.slice(1)).get('s'))
      const view = await ok(desk('case'))
      assert.equal(view.student, 'Kabir Desai')
      // Documents go in the form until it is sent.
      assert.ok(!(await caseOf(walkIn.id)).actions.includes('add_document'))
      await ok(
        desk('draft', {
          draft: {
            ...draft,
            student: {
              name: 'Kabir Desai',
              birthDate: '2017-03-10',
              gender: 'Male',
              identityNumber: 'ID55660000',
            },
            parents: { mother: 'Neha Desai', father: '' },
            guardians: [
              {
                name: 'Neha Desai',
                relationship: 'Mother',
                phone: walkIn.phone,
                email: '',
                occupation: '',
              },
            ],
            previousSchool: { name: '', lastGrade: '', board: '' },
          },
          version: view.version,
        }),
      )
      for (const r of view.requirements)
        await ok(
          upload(
            desk,
            r.id,
            r.name.toLowerCase().replaceAll(' ', '-') + '.pdf',
            pdf(r.name + ' of Kabir'),
            r.needsExpiry ? at(300) : '',
          ),
        )
      await ok(desk('submit', { consent: true, version: (await ok(desk('case'))).version }))
      await settle()
      c = await caseOf(walkIn.id)
      assert.equal(c.state, 'Review', JSON.stringify(c.timeline.slice(-4)))
      for (const d of c.documents.filter((d) => d.status === 'Submitted'))
        await ok(
          call('onboarding/' + walkIn.id + '/documents/' + d.id, a, {
            decision: 'Verified',
            reason: '',
            version: d.version,
          }),
        )
      for (const x of c.checks.filter((x) => x.result !== 'Pass' && !x.resolvedBy))
        await ok(
          act(walkIn.id, {
            action: 'resolve',
            version: (await caseOf(walkIn.id)).version,
            check: x.id,
            note: 'Seen at the desk',
          }),
        )
      // The school asks for one more paper after the form was sent. Staff add it on the case.
      const letter = requirement({
        name: 'Guardian letter',
        needsExpiry: true,
        verification: 'Manual',
        grades: [4],
        position: 9,
      })
      await ok(call('onboarding-settings/requirements', a, letter))
      const complete = (c) => c.checks.find((x) => x.kind === 'Completeness' && x.round === c.round)
      c = await caseOf(walkIn.id)
      assert.deepEqual(c.missingDocuments, ['Guardian letter'])
      assert.deepEqual(
        [complete(c).result, complete(c).detail],
        ['Fail', 'Missing: Guardian letter'],
      )
      assert.ok(c.actions.includes('add_document'))
      await fails(
        409,
        act(walkIn.id, { action: 'approve', version: c.version }),
        /Verify every required document first: Guardian letter/,
      )
      const add = async (bytes, { name = 'letter.pdf', expires = at(300), token = a } = {}) => {
        const query = new URLSearchParams({ requirement: letter.id, name, expires })
        const res = await fetch(`${url}/onboarding/${walkIn.id}/documents?${query}`, {
          method: 'POST',
          headers: {
            Authorization: 'Bearer ' + token,
            'Content-Type': 'application/octet-stream',
          },
          body: bytes,
        })
        return { status: res.status, data: await res.json() }
      }
      await fails(403, add(pdf('letter'), { token: viewer }))
      await fails(400, add(Buffer.from('not a pdf')), /contents must match/)
      await fails(400, add(pdf('letter'), { expires: '' }), /expires/)
      const letterId = (await ok(add(pdf('letter of Kabir'), { token: counsellor }))).id
      // The same file again changes nothing. Another one replaces it.
      assert.equal((await ok(add(pdf('letter of Kabir')))).id, letterId)
      const clearerId = (await ok(add(pdf('clearer letter of Kabir')))).id
      c = await caseOf(walkIn.id)
      assert.equal(c.state, 'Review')
      assert.equal(complete(c).result, 'Pass')
      assert.equal(c.documents.find((d) => d.id === letterId).status, 'Superseded')
      const added = c.documents.find((d) => d.id === clearerId)
      assert.deepEqual([added.status, added.round], ['Submitted', c.round])
      assert.equal(
        c.timeline.filter((h) => h.summary === 'Guardian letter added by the school').length,
        2,
      )
      // It still has to be checked before the admission is approved.
      await fails(409, act(walkIn.id, { action: 'approve', version: c.version }), /Guardian letter/)
      await ok(
        call('onboarding/' + walkIn.id + '/documents/' + added.id, a, {
          decision: 'Verified',
          reason: '',
          version: added.version,
        }),
      )
      // Every check is looked at, so there is nothing to choose under Mark a check as reviewed.
      c = await caseOf(walkIn.id)
      assert.ok(c.checks.every((x) => x.settled))
      assert.ok(!c.actions.includes('resolve') && c.actions.includes('approve'))
      // The class has no admission fee, so that is said before anybody approves by accident.
      await fails(
        409,
        act(walkIn.id, { action: 'approve', version: c.version }),
        /No admission fee is set for/,
      )
      assert.equal(c.feeQuote.plan, null)
      // A plan the school adds now reaches the case by itself, and leaves it again when archived.
      // The person who keeps the plans may see no admissions at all.
      const fee = {
        id: randomUUID(),
        year: c.year,
        grade: c.grade,
        name: 'Admission fee',
        items: [{ name: 'Admission fee', account: '4000', amount: 70_000 }],
      }
      await ok(call('erp/fee-plans', a, fee))
      await settle()
      c = await caseOf(walkIn.id)
      assert.deepEqual([c.state, c.feeQuote.plan, c.feeNet], ['Review', 'Admission fee', 70_000])
      await ok(call('erp/fee-plans/' + fee.id, a, { active: false, version: 1 }))
      await settle()
      c = await caseOf(walkIn.id)
      assert.deepEqual([c.feeQuote.plan, c.feeNet], [null, 0])
      await ok(act(walkIn.id, { action: 'approve', version: c.version, withoutFee: true }))
      // Until the automation picks it up, the case says so and nothing can be decided twice.
      c = await caseOf(walkIn.id)
      assert.deepEqual([c.working.step, c.actions], ['approval', []])
      await fails(
        409,
        act(walkIn.id, { action: 'approve', version: c.version, withoutFee: true }),
        /just decided/,
      )
      await fails(409, add(pdf('too late')), /moving to its next step/)
      await settle()
      assert.equal((await caseOf(walkIn.id)).working, null)
      await fails(409, add(pdf('too late')), /can’t be changed at this stage/)
      await ok(
        call('onboarding-settings/requirements', a, { ...letter, active: false, version: 1 }),
      )
      await settle()
      c = await caseOf(walkIn.id)
      if (c.state === 'AwaitingPayment') {
        await ok(
          act(walkIn.id, {
            action: 'record_payment',
            version: c.version,
            requestId: randomUUID(),
            method: 'Cash',
            reference: '',
            posted: today,
            amount: c.feeNet,
          }),
        )
        await settle()
        c = await caseOf(walkIn.id)
      }
      assert.equal(c.state, 'Completed', JSON.stringify(c.timeline.slice(-5)))
      assert.ok(!c.actions.includes('place'))
      // The student is in the section staff chose, not the emptiest one.
      const placed = await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
        tx.execute(sql`SELECT s.name FROM campus.placements p
          JOIN campus.sections s ON (s.school_id,s.id)=(p.school_id,p.section_id)
          JOIN campus.enrolments e ON (e.school_id,e.id)=(p.school_id,p.enrolment_id)
          WHERE e.enquiry_id=${walkIn.id}`),
      )
      assert.deepEqual(placed.rows, [{ name: 'KB' }])
      // The family is admitted now, so the desk does not open a second case for them.
      await fails(
        409,
        call('onboarding/walk-in', a, { ...walkIn, id: randomUUID() }),
        /already admitted/,
      )
    },
  )
  await t.test('A CRM User opens onboarding only for their own leads', async () => {
    const seller = await signIn('onboardseller', 'CRM User')
    const all = (await ok(call('onboarding', counsellor))).rows
    assert.ok(all.length > 1)
    assert.deepEqual((await ok(call('onboarding', seller))).rows, [])
    const { id, version } = await ok(call('onboarding/' + all[0].id, counsellor))
    await fails(404, call('onboarding/' + id, seller))
    await fails(
      404,
      call('onboarding/' + id, seller, { action: 'cancel', version, reason: 'Not mine' }),
    )
    const hidden = await scoped(api, { school: 'maple', user: 'onboardseller' }, (tx) =>
      tx.execute(sql`SELECT (SELECT count(*)::int FROM campus.onboarding_documents) AS documents,
        (SELECT count(*)::int FROM campus.onboarding_checks) AS checks,
        (SELECT count(*)::int FROM campus.lead_messages) AS messages`),
    )
    assert.deepEqual(hidden.rows, [{ documents: 0, checks: 0, messages: 0 }])
    // The case opens once its lead is theirs.
    const { crm } = await read(a)
    const {
      id: contact,
      revision,
      name,
      phone,
      email,
      org,
      opted,
      consent,
      fields,
    } = crm.contacts.find((c) => c.lead === id)
    await ok(
      call('crm', a, {
        action: 'contact',
        id: contact,
        revision,
        name,
        phone,
        email,
        org,
        opted,
        consent,
        fields,
        owner: 'onboardseller',
      }),
    )
    assert.deepEqual(
      (await ok(call('onboarding', seller))).rows.map((r) => r.id),
      [id],
    )
    assert.equal((await ok(call('onboarding/' + id, seller))).id, id)
  })
}
