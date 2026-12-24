import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Leads from outside the CRM: the public enquiry form, webhooks, unknown numbers, and bulk actions.
export async function captureTests({ t, call, read, a, b, url, db, scoped, sql }) {
  const domain = await import('../packages/domain/dist/index.js')
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise, pattern) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    if (pattern) assert.match(JSON.stringify(result.data), pattern)
    return result.data
  }
  const crm = (token, cmd) => call('crm', token, cmd)
  const post = async (path, body, headers = {}) => {
    const res = await fetch(url + '/' + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
    return { status: res.status, data: await res.json() }
  }
  let phone = 9300000000
  const enquiry = (fields = {}) => ({
    id: randomUUID(),
    student: 'Form Child',
    guardian: 'Form Parent',
    phone: String(++phone),
    email: '',
    grade: 4,
    note: 'Is there a bus from Baner?',
    campaign: 'Spring open day',
    utmSource: 'facebook',
    utmMedium: 'paid',
    ...fields,
  })

  await t.test('Ad lead answers become a lead with a clean mobile number and class', () => {
    assert.equal(domain.mobileNumber('+91 98765-43210'), '9876543210')
    assert.equal(domain.mobileNumber('098765 43210'), '9876543210')
    assert.equal(domain.mobileNumber('12345'), '')
    const google = domain.googleLead({
      google_key: 'k',
      campaign_id: 42,
      user_column_data: [
        { column_id: 'FULL_NAME', string_value: 'Meera Shah' },
        { column_id: 'PHONE_NUMBER', string_value: '+919812345678' },
        { column_id: 'EMAIL', string_value: 'MEERA@example.com' },
        { column_name: 'Which class?', string_value: 'Class 6' },
        { column_name: 'Preferred branch', string_value: 'Baner' },
      ],
    })
    assert.equal(google.key, 'k')
    assert.deepEqual(
      [google.lead.guardian, google.lead.student, google.lead.phone, google.lead.email],
      ['Meera Shah', 'Child of Meera Shah', '9812345678', 'meera@example.com'],
    )
    assert.equal(google.lead.grade, 6)
    assert.equal(google.lead.source, 'Google ads')
    assert.equal(google.lead.campaign, 'Google campaign 42')
    assert.match(google.lead.note, /Preferred branch: Baner/)
    const site = domain.webhookLead({
      name: 'Ravi K',
      phone: '9811111111',
      grade: 9,
      source: 'Facebook ads',
    })
    assert.deepEqual([site.grade, site.source, site.note], [9, 'Facebook ads', ''])
    assert.deepEqual(
      ['Class VI', 'X', '10th', 'LKG', 'Std. IX'].map(domain.classFrom),
      [6, 10, 10, -2, 9],
    )
    const unknown = domain.webhookLead({ name: 'Ravi K', phone: '9811111111', source: 'Billboard' })
    assert.deepEqual([unknown.grade, unknown.source], [null, 'Website'])
    assert.equal(unknown.note, '')
  })

  let formLead
  await t.test(
    'The public enquiry form opens, saves a lead with its campaign and refuses bots',
    async () => {
      await fails(404, call('public/enquiries/elm'))
      const closed = await ok(call('public/enquiries/maple'))
      assert.equal(closed.open, false)
      // The thank-you page offers the full application only when the school takes them.
      assert.equal(typeof closed.applications, 'boolean')
      await fails(409, post('public/enquiries/maple', enquiry()), /closed/)
      const settings = (await read(a)).crm.capture
      await ok(
        crm(a, {
          action: 'capture',
          version: settings.version,
          open: true,
          grades: [3, 4, 5],
          intro: 'Ask us anything.',
        }),
      )
      const open = await ok(call('public/enquiries/maple'))
      assert.deepEqual([open.open, open.grades, open.intro], [true, [3, 4, 5], 'Ask us anything.'])
      assert.equal((await ok(call('public/enquiries/cedar'))).open, false)
      await fails(409, post('public/enquiries/maple', enquiry({ grade: 9 })), /closed/)
      await fails(400, post('public/enquiries/maple', enquiry({ website: 'http://spam' })))
      await fails(400, post('public/enquiries/maple', enquiry({ phone: '', email: '' })))
      const sent = enquiry()
      assert.deepEqual(await ok(post('public/enquiries/maple', sent)), { received: true })
      const data = await read(a)
      formLead = data.enquiries.find((e) => e.id === sent.id)
      assert.deepEqual(
        [
          formLead.source,
          formLead.stage,
          formLead.profile.campaign,
          formLead.utmSource,
          formLead.utmMedium,
        ],
        ['Website', 'New', 'Spring open day', 'facebook', 'paid'],
      )
      assert.ok(data.crm.contacts.find((c) => c.lead === sent.id).owner)
      assert.ok(!(await read(b)).enquiries.some((e) => e.id === sent.id))
      // The same family again: no second lead, the counsellor is told instead.
      const again = enquiry({ phone: sent.phone, student: 'Form Child' })
      assert.deepEqual(await ok(post('public/enquiries/maple', again)), { received: true })
      const after = await read(a)
      assert.ok(!after.enquiries.some((e) => e.id === again.id))
    },
  )

  await t.test('Webhooks need the school key, and test data only checks it', async () => {
    await fails(403, post('hooks/maple/leads', { name: 'Hook Parent', phone: '9822222222' }))
    const { key } = await ok(crm(a, { action: 'captureKey' }))
    assert.match(key, /^[0-9a-f]{40}$/)
    assert.equal((await read(a)).crm.capture.keySet, true)
    assert.equal((await read(b)).crm.capture.keySet, false)
    await fails(
      403,
      post(
        'hooks/maple/leads',
        { name: 'Hook Parent', phone: '9822222222' },
        { 'x-lead-key': 'wrong' },
      ),
    )
    await fails(
      403,
      post(
        'hooks/cedar/leads',
        { name: 'Hook Parent', phone: '9822222222' },
        { 'x-lead-key': key },
      ),
    )
    const saved = await ok(
      post(
        'hooks/maple/leads',
        {
          name: 'Hook Parent',
          student_name: 'Hook Child',
          phone: '+91 98222 22222',
          grade: 8,
          source: 'Facebook ads',
          utm_campaign: 'Diwali',
        },
        { 'x-lead-key': key },
      ),
    )
    assert.equal(saved.created, true)
    const hooked = (await read(a)).enquiries.find((e) => e.id === saved.id)
    assert.deepEqual(
      [
        hooked.student,
        hooked.guardian,
        hooked.phone,
        hooked.grade,
        hooked.source,
        hooked.profile.campaign,
      ],
      ['Hook Child', 'Hook Parent', '9822222222', 8, 'Facebook ads', 'Diwali'],
    )
    const repeat = await ok(
      post(
        'hooks/maple/leads',
        { name: 'Hook Parent', phone: '9822222222' },
        { 'x-lead-key': key },
      ),
    )
    assert.deepEqual(repeat, { id: saved.id, created: false })
    const google = (fields) => ({
      google_key: key,
      campaign_id: 7,
      user_column_data: [
        { column_id: 'FULL_NAME', string_value: 'Google Parent' },
        { column_id: 'PHONE_NUMBER', string_value: '+919833333333' },
      ],
      ...fields,
    })
    const before = (await read(a)).enquiries.length
    assert.deepEqual(await ok(post('hooks/maple/google-ads', google({ is_test: true }))), {
      ok: true,
      test: true,
    })
    await fails(403, post('hooks/maple/google-ads', google({ is_test: true, google_key: 'nope' })))
    assert.equal((await read(a)).enquiries.length, before)
    const g = await ok(post('hooks/maple/google-ads', google({})))
    const gl = (await read(a)).enquiries.find((e) => e.id === g.id)
    assert.deepEqual(
      [gl.source, gl.utmSource, gl.profile.campaign],
      ['Google ads', 'google', 'Google campaign 7'],
    )
    // A replaced key stops the old one.
    await ok(crm(a, { action: 'captureKey' }))
    await fails(
      403,
      post(
        'hooks/maple/leads',
        { name: 'Late Parent', phone: '9844444444' },
        { 'x-lead-key': key },
      ),
    )
  })

  await t.test('A call or WhatsApp from an unknown number starts a lead', async () => {
    const hook = { school: 'maple', user: 'staff-maple' }
    const first = await scoped(db, hook, (tx) =>
      domain.unknownNumber(tx, 'maple', '+919855555555', 'Phone'),
    )
    const second = await scoped(db, hook, (tx) =>
      domain.unknownNumber(tx, 'maple', '9855555555', 'WhatsApp'),
    )
    assert.equal(second, first)
    assert.equal(
      await scoped(db, hook, (tx) => domain.unknownNumber(tx, 'maple', '12', 'Phone')),
      null,
    )
    const lead = (await read(a)).enquiries.find((e) => e.id === first)
    assert.deepEqual(
      [lead.source, lead.guardian, lead.phone],
      ['Phone', 'New caller', '9855555555'],
    )
    // Outside a provider hook, the database refuses the shortcut.
    await assert.rejects(
      scoped(db, { school: 'maple', user: 'admin-maple' }, (tx) =>
        domain.unknownNumber(tx, 'maple', '9866666666', 'Phone'),
      ),
    )
  })

  await t.test('Bulk actions move, reassign and message the selected leads', async () => {
    const data = await read(a)
    const picks = data.enquiries
      .filter((e) => !['Admitted', 'Lost'].includes(e.stage))
      .slice(0, 3)
      .map((e) => e.id)
    const admitted = data.enquiries.find((e) => e.stage === 'Admitted')
    await fails(
      400,
      crm(a, { action: 'bulkStage', leads: picks, stage: 'Admitted', lostReason: '' }),
    )
    await fails(400, crm(a, { action: 'bulkStage', leads: picks, stage: 'Lost', lostReason: '' }))
    const moved = await ok(
      crm(a, {
        action: 'bulkStage',
        leads: [...picks, admitted.id],
        stage: 'Contacted',
        lostReason: '',
      }),
    )
    assert.equal(moved.changed + moved.skipped.filter((s) => /Already/.test(s.reason)).length, 3)
    assert.ok(moved.skipped.some((s) => s.lead === admitted.id && /locked/.test(s.reason)))
    const after = await read(a)
    for (const id of picks)
      assert.equal(after.enquiries.find((e) => e.id === id).stage, 'Contacted')
    await fails(
      409,
      crm(a, { action: 'bulkStage', leads: [picks[0]], stage: 'Contacted', lostReason: '' }),
    )
    // Cedar cannot touch Maple leads.
    const foreign = await ok(
      crm(b, { action: 'bulkStage', leads: picks.slice(0, 2), stage: 'New', lostReason: '' }),
    )
    assert.equal(foreign.changed, 0)
    const sent = await ok(
      crm(a, {
        action: 'broadcast',
        leads: picks,
        channel: 'Email',
        subject: 'Open day for {{student}}',
        body: 'Dear {{guardian}}, join us on Saturday.',
        live: false,
      }),
    )
    assert.equal(sent.sent + sent.skipped.length, 3)
    const log = (await read(a)).crm.log.filter(
      (l) => picks.includes(l.lead) && l.subject.startsWith('Open day for'),
    )
    assert.equal(log.length, sent.sent)
    for (const l of log) {
      const e = after.enquiries.find((x) => x.id === l.lead)
      assert.equal(l.subject, 'Open day for ' + e.student)
      assert.ok(l.body.startsWith('Dear ' + e.guardian))
    }
    assert.ok(sent.skipped.every((s) => /email/i.test(s.reason)))
  })
}
