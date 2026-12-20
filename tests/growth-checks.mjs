import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Campaign spend, referrals, campus visits and nurture sequences.
export async function growthTests({ t, call, read, a, b, worker }) {
  const { runSequences } = await import('../packages/domain/dist/index.js')
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    return result.data
  }
  const crm = (token, cmd) => call('crm', token, cmd)
  const member = async (login, role) => {
    const password = randomUUID()
    await ok(
      crm(a, { action: 'staff', login, name: login + ' name', active: true, password, role }),
    )
    return (await ok(call('login', null, { school: 'maple', login, password }))).token
  }
  let phone = 9400000000
  const lead = async (fields = {}) => {
    const id = randomUUID()
    await ok(
      call('enquiries', a, {
        id,
        student: 'Growth Student',
        guardian: 'Growth Parent',
        phone: String(++phone),
        grade: 3,
        source: 'Referral',
        followUp: null,
        note: '',
        ...fields,
      }),
    )
    return (await read(a)).enquiries.find((e) => e.id === id)
  }
  const move = (e, stage, extra = {}) =>
    call(
      'enquiries/' + e.id,
      a,
      {
        student: e.student,
        guardian: e.guardian,
        phone: e.phone,
        grade: e.grade,
        source: e.source,
        followUp: null,
        note: '',
        stage,
        version: e.version,
        ...extra,
      },
      'PATCH',
    )
  const host = await member('host1', 'Counsellor')
  const seller = await member('seller1', 'CRM User')

  await t.test('Campaigns record spend, and only managers change them', async () => {
    const campaign = {
      action: 'campaign',
      id: randomUUID(),
      version: 0,
      name: 'Open day 2027',
      source: 'Facebook ads',
      starts: '2026-12-01',
      ends: null,
      spend: 25000,
      active: true,
    }
    await fails(403, crm(seller, campaign))
    await fails(400, crm(a, { ...campaign, ends: '2026-11-01' }))
    await ok(crm(a, campaign))
    await fails(409, crm(a, { ...campaign, id: randomUUID(), name: 'open DAY 2027' }))
    await fails(409, crm(a, { ...campaign, version: 3 }))
    await ok(crm(a, { ...campaign, version: 1, spend: 30000 }))
    const saved = (await read(a)).crm.campaigns.find((c) => c.id === campaign.id)
    assert.deepEqual([saved.spend, saved.version, saved.ends], [30000, 2, null])
    assert.ok(!(await read(b)).crm.campaigns.some((c) => c.id === campaign.id))
    await fails(404, crm(b, { action: 'removeCampaign', id: campaign.id }))
  })

  await t.test('An admitted referral makes the reward due, then records it given', async () => {
    const e = await lead({ referredBy: 'Asha Nair, Class 5 parent' })
    assert.deepEqual([e.referredBy, e.referralReward], ['Asha Nair, Class 5 parent', 'None'])
    await fails(409, crm(a, { action: 'referralPaid', lead: e.id }))
    await ok(move(e, 'Admitted'))
    const admitted = (await read(a)).enquiries.find((x) => x.id === e.id)
    assert.equal(admitted.referralReward, 'Due')
    assert.ok((await read(a)).crm.alerts.some((x) => x.lead === e.id && x.kind === 'Referral'))
    // A CRM user who does not own the lead cannot see it.
    await fails(404, crm(seller, { action: 'referralPaid', lead: e.id }))
    await ok(crm(a, { action: 'referralPaid', lead: e.id }))
    assert.equal((await read(a)).enquiries.find((x) => x.id === e.id).referralReward, 'Paid')
    await fails(409, crm(a, { action: 'referralPaid', lead: e.id }))
  })

  await t.test('Booking a visit moves the lead on and tells the host', async () => {
    const e = await lead({ source: 'Website' })
    const starts = new Date(Date.now() + 2 * 86400000).toISOString()
    const visit = {
      action: 'visit',
      id: randomUUID(),
      version: 0,
      lead: e.id,
      kind: 'Campus tour',
      starts,
      host: 'host1',
      status: 'Scheduled',
      note: 'Bring the birth certificate',
    }
    await fails(400, crm(a, { ...visit, starts: '2020-01-01T10:00:00+05:30' }))
    await fails(400, crm(a, { ...visit, host: 'nobody' }))
    await fails(400, crm(b, visit))
    await ok(crm(a, visit))
    const data = await read(a)
    assert.equal(data.enquiries.find((x) => x.id === e.id).stage, 'Visit scheduled')
    assert.equal(data.crm.visits.find((v) => v.id === visit.id).host, 'host1')
    const alerts = (await read(host)).crm.alerts
    assert.ok(alerts.some((x) => x.lead === e.id && x.kind === 'Visit'))
    await ok(crm(host, { ...visit, version: 1, status: 'Attended' }))
    await fails(409, crm(a, { ...visit, version: 1, status: 'No show' }))
    assert.equal((await read(a)).crm.visits.find((v) => v.id === visit.id).status, 'Attended')
  })

  await t.test('A sequence sends timed steps and stops when the family replies', async () => {
    const sequence = {
      action: 'sequence',
      id: randomUUID(),
      version: 0,
      name: 'After first call',
      stage: 'Contacted',
      sources: ['Referral'],
      steps: [
        {
          days: 0,
          channel: 'Email',
          subject: 'Welcome {{student}}',
          body: 'Dear {{guardian}}, thank you.',
        },
        { days: 0, channel: 'Task', subject: 'Call {{guardian}} back', body: '' },
        { days: 2, channel: 'WhatsApp', subject: '', body: 'Any questions, {{guardian}}?' },
      ],
      active: true,
    }
    await fails(
      400,
      crm(a, { ...sequence, steps: [{ ...sequence.steps[2] }, { ...sequence.steps[0] }] }),
    )
    await fails(400, crm(a, { ...sequence, steps: [{ ...sequence.steps[0], subject: '' }] }))
    await fails(403, crm(seller, sequence))
    await ok(crm(a, sequence))
    const e = await lead({ email: 'growth@example.com' })
    await ok(move(e, 'Contacted'))
    const other = await lead({ source: 'Website' })
    await ok(move(other, 'Contacted'))
    let data = await read(a)
    const run = data.crm.runs.find((r) => r.lead === e.id)
    assert.deepEqual([run.status, run.step], ['Active', 0])
    assert.ok(!data.crm.runs.some((r) => r.lead === other.id))
    assert.ok((await runSequences(worker, 'maple')) >= 1)
    // Steps on the same day go out one a minute.
    assert.ok((await runSequences(worker, 'maple')) >= 1)
    data = await read(a)
    const mail = data.crm.log.find((l) => l.lead === e.id && l.channel === 'Email')
    assert.deepEqual(
      [mail.subject, mail.body, mail.status],
      ['Welcome Growth Student', 'Dear Growth Parent, thank you.', 'Demo sent'],
    )
    assert.ok(data.crm.tasks.some((x) => x.lead === e.id && x.title === 'Call Growth Parent back'))
    const later = data.crm.runs.find((r) => r.lead === e.id)
    assert.equal(later.step, 2)
    assert.ok(Date.parse(later.due) > Date.now() + 86400000)
    await ok(
      crm(a, {
        action: 'interact',
        lead: e.id,
        id: randomUUID(),
        channel: 'WhatsApp',
        direction: 'Inbound',
        provider: 'WhatsApp',
        subject: '',
        body: 'Yes, is there a bus?',
        record: false,
        live: false,
      }),
    )
    const stopped = (await read(a)).crm.runs.find((r) => r.lead === e.id)
    assert.deepEqual([stopped.status, stopped.reason], ['Stopped', 'Family replied'])
    // Staff can stop one by hand.
    const third = await lead()
    await ok(move(third, 'Contacted'))
    await fails(404, crm(b, { action: 'stopSequence', lead: third.id }))
    await ok(crm(a, { action: 'stopSequence', lead: third.id }))
    await fails(409, crm(a, { action: 'stopSequence', lead: third.id }))
  })

  await t.test('Saved views belong to the person who saved them', async () => {
    const view = {
      action: 'view',
      id: randomUUID(),
      page: 'Leads',
      name: 'My hot website leads',
      filters: {
        q: '',
        stage: 'New',
        grade: 'All classes',
        source: 'Website',
        owner: 'All owners',
        rows: 25,
      },
    }
    await ok(crm(a, view))
    await fails(409, crm(a, { ...view, id: randomUUID(), name: 'MY HOT website leads' }))
    await fails(400, crm(a, { ...view, id: randomUUID(), filters: { ...view.filters, rows: 5 } }))
    assert.deepEqual(
      (await read(a)).crm.views.map((v) => v.name),
      ['My hot website leads'],
    )
    assert.deepEqual((await read(host)).crm.views, [])
    await fails(404, crm(host, { action: 'removeView', id: view.id }))
    await ok(crm(host, { ...view, id: randomUUID() }))
    await ok(crm(a, { action: 'removeView', id: view.id }))
    assert.deepEqual((await read(a)).crm.views, [])
  })

  await t.test('Outlook mail is sent and read through Microsoft Graph', async () => {
    const { sendOutlook, pullOutlook } = await import('../packages/integrations/dist/index.js')
    const real = globalThis.fetch
    const seen = []
    globalThis.fetch = async (url, init = {}) => {
      seen.push({ url: String(url), init })
      if (String(url).includes('/oauth2/v2.0/token'))
        return new Response(JSON.stringify({ access_token: 'token' }), { status: 200 })
      if (String(url).endsWith('/sendMail')) return new Response(null, { status: 202 })
      return new Response(
        JSON.stringify({
          value: [
            {
              id: 'm1',
              from: { emailAddress: { address: 'Parent@Example.com' } },
              subject: 'Bus route',
              body: { content: 'Is there a bus from Baner?' },
            },
          ],
        }),
        { status: 200 },
      )
    }
    try {
      const c = { tenant: 'school.example', clientId: 'id', clientSecret: 's', refreshToken: 'r' }
      const receipt = await sendOutlook(
        { destination: 'parent@example.com', subject: 'Hello', body: 'Welcome' },
        c,
      )
      assert.match(receipt, /^outlook-/)
      const sent = JSON.parse(seen[1].init.body)
      assert.deepEqual(sent.message.toRecipients, [
        { emailAddress: { address: 'parent@example.com' } },
      ])
      assert.equal(seen[1].init.headers.Authorization, 'Bearer token')
      assert.deepEqual(await pullOutlook(c), [
        {
          id: 'm1',
          from: 'parent@example.com',
          subject: 'Bus route',
          body: 'Is there a bus from Baner?',
        },
      ])
      await assert.rejects(
        sendOutlook({ destination: 'x', subject: '', body: '' }, { ...c, tenant: '../evil' }),
      )
    } finally {
      globalThis.fetch = real
    }
  })
}
