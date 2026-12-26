import { seedStudent } from './seed-student.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Campaign spend, referrals, campus visits and nurture sequences.
export async function growthTests({ t, call, read, a, b, worker, db, scoped, sql }) {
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
  // Edit lead cannot admit, so admission comes from the student fixture (the case does it for real).
  const move = (e, stage, extra = {}) =>
    stage === 'Admitted'
      ? seedStudent({ db, scoped, sql }, e.id).then(() => ({ status: 200, data: {} }))
      : moveTo(e, stage, extra)
  const moveTo = (e, stage, extra = {}) =>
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

  await t.test('Staff can record a first reply made outside the CRM once', async () => {
    const e = await lead()
    const reply = { action: 'replied', lead: e.id }
    await fails(404, crm(b, reply))
    await fails(404, crm(seller, reply))
    await ok(crm(a, reply))
    assert.ok((await read(a)).crm.contacts.find((c) => c.lead === e.id).responded)
    await fails(409, crm(a, reply))
    const lost = await lead()
    await ok(move(lost, 'Lost', { lostReason: 'Moved away' }))
    await fails(409, crm(a, { action: 'replied', lead: lost.id }))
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
    // A visit cannot be marked before its day. A family that came early gets the real date.
    await fails(400, crm(host, { ...visit, version: 1, status: 'Attended' }))
    await fails(400, crm(host, { ...visit, version: 1, status: 'No show' }))
    const came = new Date().toISOString()
    await ok(crm(host, { ...visit, version: 1, starts: came, status: 'Attended' }))
    await fails(409, crm(a, { ...visit, version: 1, starts: came, status: 'No show' }))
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
              from: { emailAddress: { address: 'Parent@Example.com', name: 'Asha' } },
              subject: 'Bus route',
              body: { content: 'Is there a bus from Baner?' },
              receivedDateTime: '2026-12-20T05:00:00Z',
            },
            { id: 'm0', from: { emailAddress: { address: 'old@example.com' } } },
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
      assert.deepEqual(await pullOutlook(c, async (ids) => ids.filter((id) => id !== 'm0')), [
        {
          id: 'm1',
          from: 'parent@example.com',
          name: 'Asha',
          subject: 'Bus route',
          body: 'Is there a bus from Baner?',
          received: '2026-12-20T05:00:00Z',
          automatic: false,
        },
      ])
      await assert.rejects(
        sendOutlook({ destination: 'x', subject: '', body: '' }, { ...c, tenant: '../evil' }),
      )
    } finally {
      globalThis.fetch = real
    }
  })

  await t.test('Reports count the leads, deals and spend a person may see', async () => {
    const year = 'Report test'
    const get = async (query = '', token = a) => await ok(call('crm/reports?' + query, token))
    const tested = 'period=' + encodeURIComponent('year:' + year)
    const add = (fields = {}) => {
      const { campaign = '', temperature = 'Unrated', ...rest } = fields
      const profile = {
        birthDate: '',
        previousSchool: '',
        academicYear: year,
        relationship: '',
        alternatePhone: '',
        city: '',
        address: '',
        temperature,
        campaign,
        interests: '',
      }
      return lead({ source: 'Website', ...rest, profile })
    }
    const step = async (e, ...stages) => {
      for (const [stage, extra] of stages) {
        await ok(move(e, stage, extra))
        e = (await read(a)).enquiries.find((x) => x.id === e.id)
      }
      return e
    }
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())
    const month = (offset) => {
      const [y, m] = today.split('-').map(Number)
      return new Date(Date.UTC(y, m - 1 + offset, 15)).toISOString().slice(0, 10)
    }

    // One lost lead got as far as Applied, one never moved and one was lost in bulk.
    await step(
      await add(),
      ['Contacted'],
      ['Applied'],
      ['Contacted'],
      ['Lost', { lostReason: 'Fees too high' }],
    )
    const early = await add()
    await ok(
      crm(a, { action: 'bulkStage', leads: [early.id], stage: 'Lost', lostReason: 'Moved away' }),
    )
    const hot = await add({ source: 'Referral', temperature: 'Hot', referredBy: 'Asha Nair' })
    const joined = await add({ source: 'Facebook ads', campaign: ' report FAIR ' })
    const deal = (e, stage, amount, due, probability) => ({
      action: 'deal',
      lead: e.id,
      title: 'Report deal',
      amount,
      due,
      probability,
      reason: '',
      stage,
    })
    await ok(crm(a, deal(joined, 'Proposal', 4500000, '2030-01-31', 40)))
    await ok(crm(a, deal(hot, 'Qualified', 2000000, month(-3), 25)))
    let r = await get(tested)
    assert.equal(r.total, 4)
    assert.deepEqual(
      r.funnel.map((f) => [f.count, f.lost]),
      [
        [4, 1],
        [1, 0],
        [1, 0],
        [1, 1],
        [0, 0],
      ],
    )
    assert.deepEqual(r.lostReasons, [
      { name: 'Fees too high', leads: 1 },
      { name: 'Moved away', leads: 1 },
    ])
    // A deal past its closing date counts this month, and one years away counts as later.
    assert.deepEqual(r.money, {
      won: 0,
      open: 6500000,
      likely: 2300000,
      later: 4500000,
      laterDeals: 1,
    })
    assert.equal(r.months[2].key, today.slice(0, 7))
    assert.deepEqual([r.months[2].open, r.months[2].likely, r.months[2].late], [2000000, 500000, 1])
    assert.ok(r.years.includes(year))

    // The win counts today although the deal was due to close in 2030.
    const saved = (await read(a)).crm.deals.find((d) => d.lead === joined.id)
    await ok(
      crm(a, {
        ...deal(joined, 'Won', 4500000, '2030-01-31', 100),
        id: saved.id,
        revision: saved.revision,
      }),
    )
    r = await get(tested)
    assert.equal(r.money.won, 4500000)
    assert.equal(r.months[2].won, 4500000)
    assert.deepEqual(
      r.dealStages.filter((d) => d.deals).map((d) => [d.stage, d.likely]),
      [
        ['Qualified', 500000],
        ['Won', 4500000],
      ],
    )

    // Admission makes the referral reward due.
    await step(hot, ['Admitted'])
    r = await get(tested)
    assert.equal(r.admitted, 1)
    assert.deepEqual(r.referrals, [{ name: 'Asha Nair', leads: 1, due: 1 }])
    assert.equal(r.rewardsDue, 1)

    // Spend belongs to a whole campaign, so only the full report shows it.
    await ok(
      crm(a, {
        action: 'campaign',
        id: randomUUID(),
        version: 0,
        name: 'Report fair',
        source: 'facebook ADS',
        starts: today,
        ends: null,
        spend: 25000,
        active: true,
      }),
    )
    r = await get(tested)
    assert.equal(r.spend, null)
    assert.ok([...r.sources, ...r.campaigns].every((x) => x.spend === null))
    assert.equal(r.campaigns.find((c) => c.name === 'Report fair').leads, 1)
    r = await get()
    assert.equal(r.campaigns.find((c) => c.name === 'Report fair').spend, 2500000)
    assert.ok(r.sources.find((s) => s.name === 'Facebook ads').spend >= 2500000)
    const { enquiries, crm: all } = await read(a)
    const kept = enquiries.filter(
      (e) => !(e.stage === 'Lost' && e.lostReason?.startsWith('Duplicate of ')),
    )
    assert.equal(r.total, kept.length)
    assert.equal(
      r.sources.reduce((n, s) => n + s.leads, 0),
      kept.length,
    )

    // The SQL score gives the same points as the score on the lead.
    const { leadScore } = await import('../apps/crm/src/features/crm/score.ts')
    const scores = kept
      .flatMap((e) => leadScore(e, { enquiries, crm: all })?.score ?? [])
      .sort((x, y) => y - x)
    assert.ok(r.prospects.length)
    assert.deepEqual(
      r.prospects.map((p) => p.score),
      scores.slice(0, 5),
    )
    for (const p of r.prospects)
      assert.equal(
        p.score,
        leadScore(
          enquiries.find((e) => e.id === p.id),
          { enquiries, crm: all },
        ).score,
      )

    // Another school, a CRM User and people outside the CRM.
    assert.equal((await get(tested, b)).total, 0)
    const own = await member('report-user', 'CRM User')
    assert.equal((await get('', own)).total, 0)
    await ok(crm(a, { action: 'reassign', leads: [early.id], owner: 'report-user', note: '' }))
    assert.equal((await get('', own)).total, 1)
    assert.equal((await get(tested + '&owner=report-user')).total, 1)
    const rows = await ok(
      call('crm/reports/download', a, {
        ...Object.fromEntries(new URLSearchParams(tested)),
        owner: 'report-user',
      }),
    )
    assert.deepEqual(
      rows.map((x) => [x.student, x.stage, x.owner, x.deals, x.openTasks]),
      [['Growth Student', 'Lost', 'report-user', 0, 0]],
    )
    await fails(403, call('crm/reports/download', own, { period: 'all' }))
    // A CRM Manager reads the report but cannot take it away.
    const manager = await member('report-manager', 'CRM Manager')
    assert.ok((await get('', manager)).total)
    await fails(403, call('crm/reports/download', manager, { period: 'all' }))
    const { entries } = await ok(call('auth/audit?category=Download', a))
    const entry = entries.find((e) => e.entity === 'Lead report')
    assert.deepEqual([entry.actor, entry.detail.rows, entry.ip], ['staff-maple', 1, '127.0.0.1'])
    assert.match(entry.detail.filters, /owner report-user$/)
    assert.ok(!(await ok(call('auth/audit?category=Download', b))).entries.length)
    await fails(403, call('crm/reports', await member('report-hr', 'HR User')))
    await fails(400, call('crm/reports?period=week', a))
    await fails(400, call('crm/reports?owner=' + encodeURIComponent("x' OR 1=1"), a))

    // A lead and its deal close together, whichever side is lost, and reopen from the deal.
    const paired = await add()
    const pair = async () => {
      const now = await read(a)
      return [
        now.enquiries.find((x) => x.id === paired.id),
        now.crm.deals.find((d) => d.lead === paired.id),
      ]
    }
    const dealAt = async (stage, reason = '') => {
      const [, d] = await pair()
      await ok(
        crm(a, {
          action: 'deal',
          lead: paired.id,
          title: 'Paired',
          amount: 100,
          due: '2030-01-31',
          probability: 50,
          stage,
          reason,
          ...(d && { id: d.id, revision: d.revision }),
        }),
      )
    }
    await dealAt('Qualified')
    await dealAt('Lost', 'Fees too high')
    let [pairedLead, pairedDeal] = await pair()
    assert.deepEqual([pairedLead.stage, pairedLead.lostReason], ['Lost', 'Fees too high'])
    await dealAt('Qualified')
    ;[pairedLead] = await pair()
    assert.deepEqual([pairedLead.stage, pairedLead.lostReason], ['Contacted', ''])
    await ok(move(pairedLead, 'Lost', { lostReason: 'Moved away' }))
    ;[pairedLead, pairedDeal] = await pair()
    assert.deepEqual([pairedDeal.stage, pairedDeal.reason], ['Lost', 'Moved away'])
  })
}
