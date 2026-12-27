import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
const at = (days) =>
  new Date(Date.parse(today + 'T00:00:00Z') + days * 86_400_000).toISOString().slice(0, 10)
const pdf = (text) => Buffer.from('%PDF-1.4\n' + text + '\n%%EOF\n')

// Answering an email enquiry with a quotation, and the one form that follows from it. See docs/crm.md.
export async function enquiryTests({
  t,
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
  }
  const db = async (query, school = 'maple') =>
    (await scoped(api, { school, user: 'automation' }, (tx) => tx.execute(query))).rows
  const signIn = async (login, role) => {
    const password = randomUUID()
    await ok(call('crm', a, { action: 'staff', login, name: login, active: true, password, role }))
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  const settle = async () => {
    for (let i = 0; i < 12; i++) await processEvents(worker, api)
  }
  const year = Number(today.slice(0, 4)) + 1
  const viewer = await signIn('replyviewer', 'Viewer')
  const counsellor = await signIn('replycounsellor', 'Counsellor')

  // Applications are open for Class 5 while these checks run.
  const [before] = await db(
    sql`SELECT open,year,grades,fee::float8,instructions,version FROM campus.admission_settings`,
  )
  const { version: opened, ...earlier } = before
  const open = (grades, version) =>
    ok(call('admission-settings', a, { ...earlier, open: true, year, grades, version }))
  const versionNow = async () =>
    (await db(sql`SELECT version FROM campus.admission_settings`))[0].version
  await open([5, 6], opened)
  // What a counsellor may take off alone, in paise.
  const limitTo = async (concessionLimit) => {
    const { settings } = await ok(call('onboarding-settings', a))
    const { consentVersion: _, nextStudentId: __, ...kept } = settings
    await ok(call('onboarding-settings', a, { ...kept, concessionLimit }))
    return settings.concessionLimit
  }
  const usualLimit = await limitTo(100_000)

  const enquire = async (n, fields = {}) => {
    const lead = {
      id: randomUUID(),
      student: 'Name not given',
      guardian: 'Ravi Nandan',
      source: 'Website',
      phone: '',
      email: `ravi.nandan${n}@example.test`,
      grade: 5,
      followUp: null,
      note: '',
      ...fields,
    }
    await ok(call('enquiries', a, lead))
    // An email names no class until somebody reads it.
    if (!fields.grade) await db(sql`UPDATE campus.enquiries SET grade=NULL WHERE id=${lead.id}`)
    return lead
  }
  const leadOf = async (id) => await ok(call('crm/records?view=leads&leads=' + id, a))
  const draftOf = (lead, more = '', token = a) =>
    call(`crm/replies/draft?lead=${lead}${more}`, token)
  const reply = (lead, fields = {}) => ({
    lead,
    grade: 5,
    year,
    subject: 'Re: Admission Enquiry for Class 5',
    opening: 'Thank you for writing to us.',
    answers: [{ topic: 'Admission process', text: '1. Fill in the form.\n2. Visit us.' }],
    documents: true,
    quotation: null,
    visit: false,
    apply: true,
    ...fields,
  })
  const send = (body, token = a, id = randomUUID()) =>
    call('crm', token, {
      action: 'answerEnquiry',
      id,
      provider: 'Gmail',
      live: false,
      followUp: at(3),
      ...body,
    })
  const plans = {}
  const concession = 100_000

  await t.test('The school writes its own answers once, for all classes or some', async () => {
    const answer = {
      action: 'enquiryAnswer',
      id: randomUUID(),
      version: 0,
      topic: 'Eligibility',
      words: ['Age Limit'],
      body: 'Children who are 10 years old by 1 June.',
      grades: [5],
      position: 1,
    }
    await fails(403, call('crm', counsellor, answer))
    await fails(403, call('crm', viewer, answer))
    await fails(400, call('crm', a, { ...answer, body: '' }))
    await fails(400, call('crm', a, { ...answer, topic: 'fee quotation' }), /automatically/)
    await ok(call('crm', a, answer))
    await fails(
      400,
      call('crm', a, { ...answer, id: randomUUID(), topic: 'eligibility', grades: [4, 5] }),
      /one of these classes/,
    )
    await ok(call('crm', a, { ...answer, id: randomUUID(), grades: [], body: 'Ask the office.' }))
    // Two desks edit the same answer. The second is told.
    await ok(call('crm', a, { ...answer, version: 1, body: 'Ten years old by 1 June.' }))
    await fails(409, call('crm', a, { ...answer, version: 1, body: 'Other words' }))
    const { answers, answering } = (await ok(call('workspace', a))).crm
    assert.deepEqual(
      answers.map((x) => [x.topic, x.grades, x.body, x.words]),
      [
        ['Eligibility', [], 'Ask the office.', ['age limit']],
        ['Eligibility', [5], 'Ten years old by 1 June.', ['age limit']],
      ],
    )
    assert.deepEqual(answering, { year, unpriced: [5, 6] })
    const other = (await ok(call('workspace', b))).crm
    assert.deepEqual(other.answers, [])
    await ok(call('crm', b, { action: 'removeEnquiryAnswer', id: answer.id }))
    assert.equal((await ok(call('workspace', a))).crm.answers.length, 2)
  })

  let ravi
  await t.test(
    'A quotation takes its amounts from the fee plans, never from the screen',
    async () => {
      ravi = await enquire(1)
      await fails(403, draftOf(ravi.id, '&grade=5', viewer))
      await fails(404, draftOf(ravi.id, '&grade=5', b))
      await fails(400, draftOf(ravi.id, '&grade=50'))
      const nothing = await ok(draftOf(ravi.id))
      assert.deepEqual([nothing.grade, nothing.year, nothing.plans], [null, year, []])
      const bare = await ok(draftOf(ravi.id, '&grade=5'))
      assert.deepEqual([bare.open, bare.apply, bare.plans], [true, true, []])
      const none = { plans: [randomUUID()], concession: 0, reason: '', validUntil: at(14) }
      await fails(409, send(reply(ravi.id, { quotation: none })), /fee plans changed/)

      for (const [key, name, items] of [
        [
          'tuition',
          'Annual fees ' + year,
          [
            ['Tuition', 6_000_000],
            ['Annual charges', 2_000_000],
          ],
        ],
        ['admission', 'Admission 5 ' + year, [['Admission fee', 2_500_000]]],
      ]) {
        plans[key] = randomUUID()
        await ok(
          call('erp/fee-plans', a, {
            id: plans[key],
            year,
            grade: 5,
            name,
            items: items.map(([item, amount]) => ({ name: item, account: '4000', amount })),
          }),
        )
      }
      const draft = await ok(draftOf(ravi.id, '&grade=5', counsellor))
      assert.deepEqual(
        draft.plans.map((p) => [p.id, p.admission, p.total]),
        [
          [plans.admission, true, 2_500_000],
          [plans.tuition, false, 8_000_000],
        ],
      )
      assert.equal(draft.admission, 2_500_000)
      assert.ok(draft.documents.length)
      assert.equal(draft.limit, 100_000)
      assert.equal((await ok(draftOf(ravi.id, '&grade=5'))).limit, null)

      const quote = {
        plans: [plans.admission, plans.tuition],
        concession: draft.limit + 100,
        reason: 'Early admission',
        validUntil: at(14),
      }
      const quoted = (fields) => reply(ravi.id, { quotation: { ...quote, ...fields } })
      // A counsellor stays within the limit the school has set for admissions.
      await fails(403, send(quoted(), counsellor), /CRM Manager/)
      await fails(400, send(quoted({ reason: '' })), /reason/)
      await fails(400, send(quoted({ concession: 2_500_001 })), /more than the admission fee/)
      await fails(400, send(quoted({ validUntil: at(-1) })), /Valid until/)
      await fails(400, send(quoted({ validUntil: at(800) })), /one year/)
      await fails(400, send({ ...quoted(), total: 1 }))
      await fails(403, send(quoted(), viewer))
      await fails(404, send(quoted(), b))

      const shown = await ok(
        call('crm/replies/preview', a, { ...quoted({ concession }), pdf: true }),
      )
      assert.equal(shown.total, 10_400_000)
      assert.match(shown.html, /₹1,04,000/)
      assert.match(shown.html, /Start the application/)
      assert.doesNotMatch(shown.html, /cid:/)
      assert.match(shown.text, /QT-\d{4}-…/)
      assert.equal(Buffer.from(shown.pdf, 'base64').subarray(0, 5).toString(), '%PDF-')
      // A preview uses no number and sends nothing.
      assert.deepEqual(await db(sql`SELECT FROM campus.enquiry_replies`), [])
    },
  )

  let link
  await t.test(
    'One message answers everything, once, and the lead keeps what was settled',
    async () => {
      const id = randomUUID()
      const body = reply(ravi.id, {
        quotation: {
          plans: [plans.admission, plans.tuition],
          concession,
          reason: 'Early admission',
          validUntil: at(14),
        },
      })
      const sent = await ok(send(body, counsellor, id))
      assert.match(sent.number, new RegExp(`^QT-${today.slice(0, 4)}-\\d{6}$`))
      await fails(409, send(body, counsellor, id), /sent already/)
      const records = await leadOf(ravi.id)
      const [lead] = records.enquiries
      assert.deepEqual(
        [lead.grade, lead.followUp, lead.profile.academicYear],
        [5, at(3), String(year)],
      )
      const message = records.log.find((i) => i.id === id)
      assert.deepEqual(
        [message.channel, message.applyLink, message.linkOpened],
        ['Email', true, null],
      )
      // Staff read the message without the family's own link.
      assert.match(message.body, /\[personal link in the email\]/)
      assert.ok(records.media.some((f) => /^Fee quotation Class 5/.test(f.filename)))
      const [stored] = await db(
        sql`SELECT number,admission::float8,concession::float8,total::float8,content FROM campus.enquiry_replies WHERE id=${id}`,
      )
      assert.deepEqual(
        [stored.number, stored.admission, stored.concession, stored.total],
        [sent.number, 2_500_000, concession, 10_400_000],
      )
      // Neither the amounts nor the date can be changed afterwards.
      await assert.rejects(db(sql`UPDATE campus.enquiry_replies SET total=1 WHERE id=${id}`))
      assert.deepEqual(await db(sql`SELECT FROM campus.enquiry_replies`, 'cedar'), [])

      await fails(403, call(`crm/replies/${id}/link`, viewer))
      await fails(404, call(`crm/replies/${id}/link`, b))
      link = new URL((await ok(call(`crm/replies/${id}/link`, counsellor))).url)
      assert.equal(link.pathname, '/apply/maple/start')
    },
  )

  const enquiry = (school, path, body) => call(`public/enquiry/${school}/${path}`, null, body)
  const family = (session) => async (path, body) => {
    const res = await fetch(url + '/public/onboarding/maple/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'x-onboarding-session': session,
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

  await t.test(
    'The link opens one form for the same lead: Applied, approved once, paid, Admitted',
    async () => {
      const token = link.searchParams.get('t')
      await fails(410, enquiry('maple', 'open', { token: token.slice(0, -4) + 'aaaa' }))
      await fails(410, enquiry('cedar', 'open', { token }))
      await fails(400, enquiry('maple', 'open', { token, lead: ravi.id }))
      const found = await ok(enquiry('maple', 'open', { token }))
      assert.deepEqual(
        [found.guardian, found.student, found.grade, found.year, found.phoneEnd, found.form],
        ['Ravi Nandan', '', 5, year, '', undefined],
      )
      assert.ok((await leadOf(ravi.id)).log.some((i) => i.linkOpened))
      await fails(400, enquiry('maple', 'start', { token, student: 'Name not given' }), /child/)
      await fails(400, enquiry('maple', 'start', { token, student: 'Asha Nandan' }), /mobile/)
      await fails(
        400,
        enquiry('maple', 'start', { token, student: 'Asha Nandan', phone: '12345' }),
        /10 digit/,
      )
      const start = { token, student: 'Asha Nandan', phone: '9822200771' }
      // Pressed twice at once: one case, and both presses reach the form.
      const pressed = await Promise.all([
        enquiry('maple', 'start', start),
        enquiry('maple', 'start', start),
      ])
      for (const p of pressed) assert.ok([200, 201].includes(p.status), JSON.stringify(p.data))
      const session = pressed
        .map((p) => new URLSearchParams(new URL(p.data.form).hash.slice(1)).get('s'))
        .find(Boolean)
      assert.ok(session)
      assert.match(
        (await ok(enquiry('maple', 'open', { token }))).form,
        /\/apply\/maple\/onboard\?t=/,
      )

      let [lead] = (await leadOf(ravi.id)).enquiries
      assert.deepEqual(
        [lead.student, lead.phone, lead.stage, lead.caseOpen, lead.won],
        ['Asha Nandan', '9822200771', 'New', true, false],
      )
      const caseOf = () => ok(call('onboarding/' + ravi.id, a))
      let c = await caseOf()
      assert.deepEqual([c.origin, c.linkPending], ['Enquiry', false])
      await settle()
      // The case adds no second invitation to the email the family already has.
      assert.ok(!(await caseOf()).messages.some((m) => m.purpose === 'Invitation'))

      const as = family(session)
      let view = await ok(as('case'))
      const guardian = {
        name: 'Ravi Nandan',
        relationship: 'Father',
        phone: '9822200771',
        email: ravi.email,
        occupation: '',
      }
      await ok(
        as('draft', {
          draft: {
            student: {
              name: 'Asha Nandan',
              birthDate: `${year - 10}-02-03`,
              gender: 'Female',
              identityNumber: 'ID7711223344',
            },
            parents: { mother: '', father: guardian.name },
            guardians: [guardian],
            address: '8 Lake Road, Pune',
            previousSchool: { name: 'Little Oaks', lastGrade: 'Class 4', board: 'CBSE' },
            admissionType: 'New',
            medical: '',
          },
          version: view.version,
        }),
      )
      for (const r of view.requirements)
        if (r.mandatory)
          await ok(
            as(
              `documents?requirement=${r.id}&name=${encodeURIComponent(r.name + '.pdf')}` +
                (r.needsExpiry ? '&expires=' + at(200) : ''),
              pdf(r.name),
            ),
          )
      view = await ok(as('case'))
      await ok(as('submit', { consent: true, version: view.version }))
      ;[lead] = (await leadOf(ravi.id)).enquiries
      assert.deepEqual([lead.stage, lead.won], ['Applied', false])
      await settle()
      c = await caseOf()
      assert.equal(c.state, 'Review', JSON.stringify(c.timeline.slice(-4)))
      assert.deepEqual([c.feeNet, c.linkPending], [2_400_000, false])
      for (const d of c.documents.filter((x) => x.status === 'Submitted'))
        await ok(
          call(`onboarding/${ravi.id}/documents/${d.id}`, a, {
            decision: 'Verified',
            reason: '',
            version: d.version,
          }),
        )
      c = await caseOf()
      // Staff look once. There is no offer for the family to accept.
      await ok(call('onboarding/' + ravi.id, a, { action: 'approve', version: c.version }))
      await settle()
      c = await caseOf()
      assert.deepEqual([c.state, c.feeNet], ['AwaitingPayment', 2_400_000])
      const records = await leadOf(ravi.id)
      assert.equal(records.enquiries[0].won, true)
      assert.deepEqual(
        records.deals.map((d) => [d.stage, d.amount]),
        [['Won', 2_400_000]],
      )
      await ok(as('sandbox-pay', { outcome: 'success' }))
      await settle()
      c = await caseOf()
      assert.equal(c.state, 'Completed', JSON.stringify(c.timeline.slice(-4)))
      assert.equal((await leadOf(ravi.id)).enquiries[0].stage, 'Admitted')
      // A link to a finished admission opens nothing new.
      await fails(410, enquiry('maple', 'open', { token }))
      await fails(409, send(reply(ravi.id, { followUp: null })), /closed/)
    },
  )

  await t.test('Closed classes, expired links and merged leads', async () => {
    const meera = await enquire(2, {
      guardian: 'Meera Joshi',
      student: 'Dev Joshi',
      grade: 5,
      phone: '9822200772',
    })
    const id = randomUUID()
    await ok(send(reply(meera.id), a, id))
    const token = new URL((await ok(call(`crm/replies/${id}/link`, a))).url).searchParams.get('t')
    assert.equal((await ok(enquiry('maple', 'open', { token }))).phoneEnd, '0772')
    await open([6], await versionNow())
    await fails(409, enquiry('maple', 'open', { token }), /closed now/)
    await fails(409, enquiry('maple', 'start', { token, student: 'Dev Joshi' }), /closed now/)
    const closed = await ok(draftOf(meera.id))
    assert.deepEqual([closed.open, closed.apply], [false, false])
    await fails(409, send(reply(meera.id)), /not open/)
    // The answers still go out, without the button.
    const plain = await ok(
      call('crm/replies/preview', a, { ...reply(meera.id, { apply: false }), pdf: false }),
    )
    assert.doesNotMatch(plain.html, /Start the application/)
    await open([5, 6], await versionNow())

    // The same family was entered twice. The reply and its link follow the lead that stays.
    const twin = await enquire(3, {
      guardian: 'Meera Joshi',
      student: 'Dev Joshi',
      grade: 5,
      phone: '9822200772',
    })
    await ok(call('crm', a, { action: 'merge', keep: twin.id, remove: meera.id }))
    const [moved] = await db(sql`SELECT lead FROM campus.enquiry_replies WHERE id=${id}`)
    assert.equal(moved.lead, twin.id)
    assert.equal((await ok(enquiry('maple', 'open', { token }))).guardian, 'Meera Joshi')
    // Lost families cannot start, and an expired link says so.
    await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
      tx.execute(
        sql`UPDATE campus.enquiries SET stage='Lost',lost_reason='Other' WHERE id=${twin.id}`,
      ),
    )
    await fails(410, enquiry('maple', 'open', { token }), /no longer works/)
  })
  await limitTo(usualLimit)
  await ok(call('admission-settings', a, { ...earlier, version: await versionNow() }))
}
