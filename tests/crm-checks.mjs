import assert from 'node:assert/strict'
import { readFileSync, readdirSync, rmSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { randomUUID, randomBytes, createHmac } from 'node:crypto'

export async function crmTests({
  url,
  api,
  scoped,
  sql,
  t,
  call,
  a,
  b,
  read,
  original,
  form,
  temp,
  worker,
  processEvents,
}) {
  const crm = (token, cmd) => call('crm', token, cmd)
  const lead = original.enquiries[0].id
  const item = {
    action: 'interact',
    lead,
    channel: 'WhatsApp',
    direction: 'Outbound',
    provider: 'WhatsApp',
    subject: '',
    body: 'Hello',
    record: false,
    live: false,
    id: randomUUID(),
  }
  const { id, revision, name, phone, owner, org, fields } = original.crm.contacts.find(
    (c) => c.lead === lead,
  )
  const profile = {
    action: 'contact',
    id,
    revision,
    name,
    phone,
    owner,
    org,
    fields,
    email: 'family@example.org',
    opted: true,
    consent: true,
  }
  let file
  await t.test(
    'contact permissions, call consent, recording playback and foreign school denial',
    async () => {
      const demo = { ...item, channel: 'Call', provider: 'Exotel', record: true }
      assert.equal((await crm(a, item)).status, 400)
      assert.equal((await crm(a, demo)).status, 400)
      assert.equal((await crm(b, profile)).status, 400)
      assert.equal((await crm(a, profile)).status, 201)
      assert.equal((await crm(a, profile)).status, 409)
      assert.equal((await crm(a, demo)).status, 201)
      const end = { action: 'call', id: demo.id, status: 'Completed', seconds: 21 }
      assert.equal((await crm(a, end)).status, 201)
      assert.equal((await crm(a, end)).status, 409)
      file = (await read(a)).crm.media.find((m) => m.call_id === demo.id)
      assert.ok(file.expires)
      assert.equal((await call('media/' + file.id, b)).status, 404)
      const audio = (await call('media/' + file.id, a)).data
      assert.equal(Buffer.from(audio.base64, 'base64').subarray(0, 4).toString(), 'RIFF')
      assert.equal((await crm(b, { action: 'deleteFile', id: file.id })).status, 404)
    },
  )
  await t.test(
    'Website lead capture accepts either contact method, persists both and protects newer contact edits',
    async () => {
      const id = randomUUID()
      for (const token of [a, b]) {
        const base = {
          id,
          source: 'Website',
          student: 'Website Student',
          guardian: 'Web Guardian',
          grade: 5,
        }
        const email = token === a ? 'one@example.org' : 'two@example.org'
        assert.equal((await call('enquiries', token, base)).status, 400)
        assert.equal((await call('enquiries', token, { ...base, email: 'bad' })).status, 400)
        assert.equal(
          (await call('enquiries', token, { ...base, email, phone: 'invalid' })).status,
          400,
        )
        assert.equal(
          (await call('enquiries', token, { ...base, email, contact: { opted: true } })).status,
          400,
        )
        for (let i = 0; i < 2; i++)
          assert.equal((await call('enquiries', token, { ...base, email })).status, 201)
        const data = await read(token)
        const lead = data.enquiries.find((x) => x.id === id)
        assert.equal(lead.email, email)
        assert.equal(lead.phone, '')
        assert.equal(data.crm.contacts.find((c) => c.lead === id).email, email)
        assert.equal(
          (
            await crm(token, {
              ...item,
              id: randomUUID(),
              lead: id,
              channel: 'Call',
              provider: 'Twilio',
            })
          ).status,
          400,
        )
        const { id: unused, ...fields } = base
        const change = {
          ...fields,
          version: lead.version,
          contactRevision: lead.contactRevision,
          stage: 'Contacted',
          note: '',
          followUp: null,
          phone: '',
          email: '',
        }
        const patch = (body) => call('enquiries/' + id, token, body, 'PATCH')
        assert.equal((await patch(change)).status, 400)
        assert.equal(
          (await patch({ ...change, contactRevision: 99, email: 'stale@example.org' })).status,
          409,
        )
        assert.equal(
          (await patch({ ...change, email: 'updated@example.org', phone: '+91 98765 43210' }))
            .status,
          200,
        )
        const updated = (await read(token)).crm.contacts.find((c) => c.lead === id)
        assert.equal(updated.phone, '9876543210')
        assert.equal(updated.email, 'updated@example.org')
        for (const details of [
          { phone: '9876543210' },
          { email, phone: '9876543210' },
          { contact: { email } },
        ]) {
          const input = { ...base, ...details, id: randomUUID() }
          assert.equal((await call('enquiries', token, input)).status, 201)
          const saved = (await read(token)).enquiries.find((x) => x.id === input.id)
          assert.equal(saved.email, details.email ?? details.contact?.email ?? '')
          assert.equal(saved.phone, details.phone ?? '')
        }
      }
    },
  )
  await t.test('One conversion per lead per school, including concurrent requests', async () => {
    const id = randomUUID()
    const deal = {
      action: 'deal',
      lead: id,
      stage: 'Qualified',
      title: 'School visit',
      amount: 120000,
      due: '2030-10-01',
      probability: 40,
      reason: '',
    }
    for (const token of [a, b]) {
      assert.equal((await call('enquiries', token, { ...form, id })).status, 201)
      const results = await Promise.all([crm(token, deal), crm(token, deal)])
      assert.deepEqual(results.map((r) => r.status).sort(), [201, 409])
      const rows = (await read(token)).crm.deals.filter((d) => d.lead === id)
      assert.equal(rows.length, 1)
      assert.equal(
        (await crm(token, { ...deal, id: rows[0].id, revision: rows[0].revision, stage: 'Won' }))
          .status,
        201,
      )
      assert.equal((await crm(token, deal)).status, 409)
    }
  })
  await t.test('assignment, stage automation, SLA and stale role revocation', async () => {
    const rule = {
      action: 'rule',
      id: randomUUID(),
      version: 0,
      name: 'Referrals',
      priority: 10,
      active: true,
      sources: ['Referral'],
      gradeFrom: -4,
      gradeTo: 12,
      campaign: '',
      days: [],
      hourFrom: 0,
      hourTo: 24,
      method: 'Fixed',
      pool: ['admissions'],
      cap: null,
      hours: 5,
      fallback: null,
      escalation: 'None',
    }
    const automation = {
      action: 'stageTask',
      id: randomUUID(),
      version: 0,
      stage: 'New',
      title: 'Check documents',
      sources: ['Referral'],
      priority: 'Normal',
      dueDays: 0,
      active: true,
    }
    assert.equal((await crm(a, rule)).status, 201)
    assert.equal((await crm(a, rule)).status, 409)
    assert.equal((await crm(a, automation)).status, 201)
    assert.equal((await crm(a, { ...rule, id: randomUUID(), pool: ['observer'] })).status, 400)
    assert.equal((await crm(b, { ...rule, version: 1 })).status, 409)
    const newId = randomUUID()
    assert.equal(
      (await call('enquiries', a, { ...form, id: newId, phone: '9000000777' })).status,
      201,
    )
    const snapshot = await read(a)
    const contact = snapshot.crm.contacts.find((c) => c.lead === newId)
    assert.equal(contact.owner, 'admissions')
    assert.equal(
      Date.parse(contact.deadline) -
        Date.parse(snapshot.enquiries.find((c) => c.id === newId).created),
      18000000,
    )
    assert.equal(snapshot.crm.tasks.filter((t) => t.lead === newId).length, 1)
    const log = snapshot.crm.assignments.find((x) => x.lead === newId)
    assert.equal(log.reason, 'Rule')
    assert.equal(log.rule, 'Referrals')
    const staff = {
      action: 'staff',
      login: 'reader',
      name: 'CRM Reader',
      role: 'Viewer',
      active: true,
      password: randomUUID(),
    }
    assert.equal((await crm(a, staff)).status, 201)
    const login = { school: 'maple', login: staff.login, password: staff.password }
    const token = (await call('login', null, login)).data.token
    assert.ok(token)
    assert.equal((await crm(token, rule)).status, 403)
    assert.equal((await call('media/' + file.id, token)).status, 403)
    assert.deepEqual((await read(token)).students, [])
    assert.equal((await crm(a, { ...staff, active: false, password: '' })).status, 201)
    assert.equal((await call('workspace', token)).status, 403)
    assert.equal((await call('login', null, login)).status, 401)
    const upload = await crm(a, {
      action: 'upload',
      lead,
      call_id: null,
      kind: 'text/plain',
      filename: 'hello.txt',
      base64: Buffer.from('Sample').toString('base64'),
    })
    const doc = upload.data.id
    const actor = { school: 'maple', user: 'staff-maple' }
    await scoped(api.db, actor, (tx) =>
      tx.execute(sql`UPDATE campus.media SET expires=now()-interval '1 minute' WHERE id=${doc}`),
    )
    await processEvents(worker)
    assert.equal(
      await scoped(
        api.db,
        actor,
        async (tx) => (await tx.execute(sql`SELECT FROM campus.media WHERE id=${doc}`)).rowCount,
      ),
      0,
    )
    assert.equal((await crm(a, { action: 'deleteFile', id: file.id })).status, 201)
    assert.equal((await call('media/' + file.id, a)).status, 404)
  })
  await t.test(
    'staff login, encrypted connectors, worker delivery and authenticated inbound events with mock HTTP',
    async () => {
      const native = globalThis.fetch
      const hits = []
      globalThis.fetch = async (url, opts) => {
        if (String(url).startsWith('http://127.0.0.1:')) return native(url, opts)
        const u = new URL(url)
        hits.push(u.hostname)
        if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'test' })
        if (u.hostname === 'gmail.googleapis.com') return Response.json({ id: 'mail1' })
        if (u.hostname === 'graph.facebook.com') return Response.json({ messages: [{ id: 'wa1' }] })
        if (u.hostname === 'api.twilio.com') return Response.json({ sid: 'tw1' })
        if (u.hostname === 'api.in.exotel.com') return Response.json({ Call: { Sid: 'ex1' } })
        throw Error('Unexpected destination')
      }
      try {
        process.env.TC_STAFF_ONLY = '1'
        process.env.TC_LIVE = '1'
        process.env.TC_CONNECTOR_KEY = randomBytes(32).toString('hex')
        const callback = 'https://example.org/api/hooks/maple/'
        const tel = {
          sid: 'account',
          token: 'token',
          agent: '+919000000001',
          from: '+919000000002',
        }
        const config = {
          Gmail: { clientId: 'demo', clientSecret: 'client', refreshToken: 'token' },
          WhatsApp: {
            phoneId: '123',
            token: 'token',
            appSecret: 'secret',
            verifyToken: 'check',
            version: 'v23.0',
          },
          Twilio: { ...tel, callback: callback + 'Twilio' },
          Exotel: {
            ...tel,
            callback: callback + 'Exotel',
            key: 'key',
            secret: 'secret',
            region: 'in',
          },
        }
        execFileSync(process.execPath, ['tools/connectors.mjs', 'maple'], {
          input: JSON.stringify({ Exotel: config.Exotel }),
        })
        assert.equal((await call('demo', null, { school: 'maple' })).status, 403)
        assert.equal((await call('workspace', a)).status, 401)
        const login = JSON.parse(readFileSync(temp + '/accounts.json', 'utf8')).maple
        const auth = (await call('login', null, { school: 'maple', ...login })).data.token
        assert.ok(auth)
        const configure = (provider, account) =>
          crm(auth, { action: 'preference', provider, account, enabled: true, retention: 30 })
        assert.equal(
          (
            await configure('Twilio', {
              ...tel,
              callback: 'https://example.org/api/hooks/cedar/Twilio',
            })
          ).status,
          400,
        )
        for (const provider of ['Gmail', 'WhatsApp', 'Twilio']) {
          const account =
            provider === 'WhatsApp' ? { ...config.WhatsApp, language: 'en' } : config[provider]
          assert.equal((await configure(provider, account)).status, 201)
        }
        // Each account was tried with its provider, and nothing was sent.
        assert.deepEqual(hits.splice(0), [
          'oauth2.googleapis.com',
          'graph.facebook.com',
          'api.twilio.com',
        ])
        const saved = (await read(auth)).crm.connections
        const set = ['Gmail', 'WhatsApp', 'Twilio', 'Exotel']
        assert.ok(
          saved
            .filter((p) => set.includes(p.provider))
            .every((p) => p.live && p.configured && !p.account),
        )
        // Outlook was not set up, so it stays off.
        assert.ok(saved.some((p) => p.provider === 'Outlook' && !p.live && !p.configured))
        assert.ok(!readFileSync(temp + '/maple.providers').includes('refreshToken'))
        for (const [provider, channel] of [
          ['Gmail', 'Email'],
          ['WhatsApp', 'WhatsApp'],
          ['Exotel', 'Call'],
          ['Twilio', 'Call'],
        ]) {
          const cmd = { ...item, id: randomUUID(), live: true, provider, channel, subject: 'visit' }
          assert.equal((await crm(auth, cmd)).status, 201)
          await Promise.all([processEvents(worker), processEvents(worker)])
        }
        assert.equal(hits.length, 5)
        const log = (await read(auth)).crm.log
        assert.equal(log.filter((l) => l.status === 'Sent').length, 2)
        assert.equal(log.filter((l) => l.status === 'Dialling').length, 2)

        const wa = JSON.stringify({
          entry: [
            {
              changes: [
                {
                  value: {
                    metadata: { phone_number_id: '123' },
                    messages: [
                      {
                        id: 'incoming-1',
                        from: '91' + original.enquiries[1].phone,
                        text: { body: 'Tour enquiry' },
                      },
                    ],
                  },
                },
              ],
            },
          ],
        })
        const inbound = (signature) =>
          native(url + '/hooks/maple/WhatsApp', {
            method: 'POST',
            body: wa,
            headers: { 'Content-Type': 'application/json', 'x-hub-signature-256': signature },
          })
        assert.equal((await inbound('invalid')).status, 403)
        const sig = 'sha256=' + createHmac('sha256', 'secret').update(wa).digest('hex')
        for (let i = 0; i < 2; i++) assert.equal((await inbound(sig)).status, 200)
        assert.equal((await read(auth)).crm.log.filter((l) => l.body === 'Tour enquiry').length, 1)
        const twilio = async (id, fields) => {
          const signed =
            callback +
            'Twilio/' +
            id +
            Object.keys(fields)
              .sort()
              .map((k) => k + fields[k])
              .join('')
          const signature = createHmac('sha1', 'token').update(signed).digest('base64')
          const res = await native(url + '/hooks/maple/Twilio/' + id, {
            method: 'POST',
            body: new URLSearchParams(fields),
            headers: { 'x-twilio-signature': signature },
          })
          assert.equal(res.status, 200)
          return res.text()
        }
        const xml = await twilio('incoming', {
          From: '+91' + original.enquiries[1].phone,
          To: tel.from,
          CallSid: 'in1',
        })
        const incoming = (await read(auth)).crm.log.find((x) => x.status === 'Incoming')
        assert.ok(xml.includes(incoming.id))
        await twilio(incoming.id, {
          CallSid: 'in1',
          DialCallStatus: 'completed',
          DialCallDuration: '75',
        })
        assert.equal((await read(auth)).crm.log.find((x) => x.id === incoming.id).seconds, 75)
        const { verifyMeta, verifyCall } = await import('../packages/domain/dist/index.js')
        const bytes = Buffer.from('example')
        assert.equal(verifyMeta(config.WhatsApp, bytes, 'bad'), false)
        assert.ok(
          verifyMeta(
            config.WhatsApp,
            bytes,
            'sha256=' + createHmac('sha256', 'secret').update(bytes).digest('hex'),
          ),
        )
        assert.equal(verifyCall(config.Twilio, 'Twilio', 'call', {}, 'bad'), false)
      } finally {
        globalThis.fetch = native
        delete process.env.TC_LIVE
        delete process.env.TC_STAFF_ONLY
        delete process.env.TC_CONNECTOR_KEY
      }
    },
  )

  await t.test(
    'A school adds its own accounts on a server with no connector settings',
    async () => {
      const domain = await import('../packages/domain/dist/index.js')
      const files = () => readdirSync(temp)
      const native = globalThis.fetch
      let google = () => Response.json({ access_token: 'test' })
      globalThis.fetch = (url, opts) =>
        String(url).startsWith('http://127.0.0.1:') ? native(url, opts) : google()
      const gmail = { clientId: 'demo', clientSecret: 'client-of-school', refreshToken: 'token' }
      try {
        process.env.TC_STAFF_ONLY = '1'
        // Accounts sealed with a lost key read as not set up, and are set aside by the next save.
        assert.ok(files().includes('maple.providers') && !files().includes('connectors.key'))
        const auth = {}
        for (const school of ['maple', 'cedar']) {
          const login = JSON.parse(readFileSync(temp + '/accounts.json', 'utf8'))[school]
          auth[school] = (await call('login', null, { school, ...login })).data.token
        }
        const gmailOf = async (school) =>
          (await read(auth[school])).crm.connections.find((c) => c.provider === 'Gmail')
        const add = (school, account) =>
          crm(auth[school], {
            action: 'preference',
            provider: 'Gmail',
            account,
            enabled: true,
            retention: 30,
          })
        const before = await gmailOf('maple')
        assert.deepEqual([before.canConfigure, before.configured], [true, false])
        assert.equal((await add('maple', { ...gmail, clientSecret: '' })).status, 400)
        // A wrong key is named at once, and a silent provider is told apart from it. Neither is saved.
        google = () => Response.json({ error: 'invalid_grant' }, { status: 400 })
        const wrong = await add('maple', gmail)
        assert.equal(wrong.status, 400)
        assert.match(JSON.stringify(wrong.data), /Gmail refused the account/)
        google = () => Response.json({}, { status: 500 })
        assert.equal((await add('maple', gmail)).status, 502)
        assert.ok(!files().includes('connectors.key'))
        google = () => Response.json({ access_token: 'test' })
        assert.equal((await add('maple', gmail)).status, 201)
        // It works at once, for this school only, and nothing readable is stored.
        const after = await gmailOf('maple')
        assert.deepEqual([after.live, after.configured], [true, true])
        assert.equal(domain.account('maple', 'Gmail').clientSecret, 'client-of-school')
        assert.equal((await gmailOf('cedar')).configured, false)
        assert.ok(!readFileSync(temp + '/maple.providers').includes('client-of-school'))
        assert.equal(files().filter((f) => f.startsWith('maple.providers.unread-')).length, 1)
        // Windows keeps no owner-only mode bits.
        if (process.platform !== 'win32')
          assert.equal(statSync(temp + '/connectors.key').mode & 0o777, 0o600)
        // An account withdrawn later is named when the school fetches its mail.
        google = () => Response.json({ error: 'invalid_grant' }, { status: 400 })
        const sync = await call('gmail/sync', auth.maple, {})
        assert.equal(sync.status, 400)
        assert.match(JSON.stringify(sync.data), /Gmail refused the account/)
        google = () => Response.json({ access_token: 'test' })
        // A second school shares the server's key. A key given to the server later still opens both.
        assert.equal((await add('cedar', gmail)).status, 201)
        process.env.TC_CONNECTOR_KEY = randomBytes(32).toString('hex')
        assert.ok((await gmailOf('maple')).live && (await gmailOf('cedar')).live)
        process.env.TC_CONNECTOR_KEY = 'too short'
        assert.equal((await gmailOf('maple')).canConfigure, false)
        assert.equal((await add('maple', gmail)).status, 400)
        delete process.env.TC_CONNECTOR_KEY
        // The whole server can still be held back from outside services.
        process.env.TC_LIVE = '0'
        const held = await gmailOf('maple')
        assert.deepEqual([held.live, held.configured], [false, true])
        assert.equal(domain.account('maple', 'Gmail'), undefined)
      } finally {
        delete process.env.TC_LIVE
        delete process.env.TC_STAFF_ONLY
        delete process.env.TC_CONNECTOR_KEY
        globalThis.fetch = native
        for (const f of files())
          if (f === 'connectors.key' || /^(maple|cedar)\.providers/.test(f)) rmSync(temp + '/' + f)
      }
    },
  )
}
