import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'

const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format(new Date())

// The parts of an email as Gmail receives it.
function readMail(raw) {
  const source = Buffer.from(raw, 'base64url').toString()
  const part = (kind) =>
    Buffer.from(
      source
        .split(`Content-Type: text/${kind}; charset=UTF-8`)[1]
        .split('\r\n\r\n')[1]
        .split('\r\n--')[0],
      'base64',
    ).toString()
  return {
    text: part('plain'),
    html: part('html'),
    pictures: [...source.matchAll(/Content-ID: <(\w+)>/g)].map((m) => m[1]),
  }
}

// Channels, the SMS service and the rule behind each message to a family. See docs/messaging.md.
export async function messagingTests({
  t,
  call,
  read,
  a,
  b,
  url,
  temp,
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
    if (message) assert.match(JSON.stringify(result.data), message)
  }
  const settle = async (rounds = 8) => {
    for (let i = 0; i < rounds; i++) await processEvents(worker, api)
  }
  let staff = a
  const crm = (body, token = staff) => call('crm', token, body)
  const messaging = async (token = staff) => (await read(token)).crm.messaging
  const channels = async (fields, token = staff) => {
    const { settings } = await messaging(token)
    return crm({ action: 'messaging', ...settings, ...fields }, token)
  }
  const rule = async (kind, fields, token = staff) => {
    const saved = (await messaging(token)).rules.find((r) => r.kind === kind)
    return crm({ action: 'messageRule', ...saved, ...fields }, token)
  }
  let phone = 9811100000
  const won = async (fields = {}, token = staff) => {
    const id = randomUUID()
    await ok(
      call('enquiries', token, {
        id,
        student: 'Tara Bose',
        guardian: 'Mitali Bose',
        source: 'Referral',
        phone: String(++phone),
        email: 'mitali.bose@example.test',
        grade: 3,
        followUp: null,
        note: '',
        ...fields,
      }),
    )
    await ok(
      crm(
        {
          action: 'deal',
          lead: id,
          stage: 'Won',
          title: 'Admission',
          amount: 0,
          due: today,
          probability: 100,
          reason: '',
        },
        token,
      ),
    )
    await settle()
    return id
  }
  // The API connection reads as the school's automation member, like the worker does.
  const rows = async (lead) =>
    (
      await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
        tx.execute(sql`SELECT id,purpose,channel,status,detail,destination,body FROM campus.lead_messages
          WHERE lead_id=${lead} ORDER BY created,id`),
      )
    ).rows
  const tried = async (lead) => (await rows(lead)).map((m) => [m.channel, m.status])
  const change = (query) =>
    scoped(api, { school: 'maple', user: 'automation' }, (tx) => tx.execute(query))
  const waiting = async (token = staff) => (await ok(call('crm/messages', token))).messages
  const password = randomUUID()
  await ok(
    crm({
      action: 'staff',
      login: 'messageviewer',
      name: 'Message viewer',
      active: true,
      password,
      role: 'Viewer',
    }),
  )
  const viewer = (
    await ok(call('login', null, { school: 'maple', login: 'messageviewer', password }))
  ).token

  // Earlier checks left the automatic link off.
  const { settings: onboarding } = await ok(call('onboarding-settings', a))
  delete onboarding.consentVersion
  delete onboarding.nextStudentId
  await ok(call('onboarding-settings', a, { ...onboarding, autoInvite: true }))

  await t.test(
    'Administrators choose channels and wording, and each school keeps its own',
    async () => {
      const { settings, rules } = await messaging()
      assert.deepEqual([settings.version, settings.smsProvider], [0, 'None'])
      assert.equal(rules.find((r) => r.kind === 'Review request').enabled, false)
      await fails(403, channels({ channels: ['Email'] }, viewer))
      await fails(400, channels({ channels: ['Email', 'Email'] }), /once/)
      await fails(400, channels({ reviewUrl: 'http://example.org/r' }), /https/)
      await fails(400, channels({ opens: 20, closes: 9 }), /last sending hour/)
      await ok(channels({ channels: ['Email', 'SMS'] }))
      await fails(409, crm({ action: 'messaging', ...settings, channels: [] }))
      assert.deepEqual((await messaging()).settings.channels, ['Email', 'SMS'])
      assert.deepEqual((await messaging(b)).settings.channels, ['WhatsApp', 'Email', 'SMS'])
      await fails(400, rule('Invitation', { body: 'Dear {guardian}, welcome.' }), /\{link\}/)
      await fails(400, rule('Invitation', { body: '{link} {birth_date}' }), /birth_date/)
      await fails(400, rule('Review request', { enabled: true }), /review link/)
      // The preview shows wording that is not saved, with the school's own name, and only to administrators.
      const draft = {
        kind: 'Reminder',
        subject: 'Hello {first_name}',
        body: 'From {school} {link}',
      }
      await fails(403, call('crm/messages/preview', viewer, draft))
      await fails(400, call('crm/messages/preview', staff, { ...draft, kind: 'Other' }))
      for (const [token, name] of [
        [staff, 'Maple Grove'],
        [b, 'Cedar'],
      ]) {
        const shown = await ok(call('crm/messages/preview', token, draft))
        assert.equal(shown.subject, 'Hello Test')
        assert.match(shown.text, new RegExp(`From ${name}.* https://example.org/test`))
        assert.equal(shown.parts, 1)
        assert.match(shown.html, /<h1[^>]*>Hello Test<.*src="data:image\/png;base64,/s)
        assert.ok(!shown.html.includes('cid:'))
      }
      const before = rules.find((r) => r.kind === 'Reminder')
      await ok(rule('Reminder', { channels: ['Email'] }))
      await fails(409, crm({ action: 'messageRule', ...before }))
      await fails(
        409,
        crm({ action: 'testMessage', kind: 'Reminder', channel: 'SMS', to: '9811100000' }),
      )
    },
  )

  await t.test('Without a connector the message waits for staff to send by hand', async () => {
    const lead = await won()
    assert.deepEqual(await tried(lead), [['By hand', 'Needs sending']])
    const [m] = (await waiting()).filter((x) => x.lead === lead)
    assert.match(
      m.body,
      /Dear Mitali Bose, Tara Bose's place .* https?:\/\/\S+\/apply\/maple\/onboard\?t=/,
    )
    assert.match(m.detail, /Email: not connected\. SMS: no SMS service chosen/)
    assert.ok(!(await rows(lead))[0].body.includes('http'), 'the stored copy has no link')
    assert.ok((await messaging()).waiting > 0)
    await fails(403, call('crm/messages', viewer))
    assert.ok(!(await waiting(b)).some((x) => x.lead === lead))
    await fails(404, crm({ action: 'messageSent', id: m.id }, b))
    await fails(403, crm({ action: 'messageSent', id: m.id }, viewer))
    await ok(crm({ action: 'messageSent', id: m.id }))
    await fails(404, crm({ action: 'messageSent', id: m.id }))
    assert.deepEqual(await tried(lead), [['By hand', 'Sent by hand']])
    // A rule that is off queues nothing.
    await ok(rule('Invitation', { enabled: false }))
    assert.deepEqual(await tried(await won()), [])
    await ok(rule('Invitation', { enabled: true }))
  })

  await t.test('Live messages follow the rules, with mock HTTP', async () => {
    const native = globalThis.fetch
    const hits = []
    let sms = () => Response.json({ type: 'success', message: 'req' + hits.length })
    globalThis.fetch = async (target, opts) => {
      if (String(target).startsWith(url)) return native(target, opts)
      const u = new URL(target)
      const body = opts?.body === undefined ? '' : String(opts.body)
      if (u.hostname === 'oauth2.googleapis.com') return Response.json({ access_token: 'test' })
      if (u.pathname.endsWith('/me/profile'))
        return Response.json({ emailAddress: 'office@example.test' })
      hits.push({ host: u.hostname, body, headers: opts?.headers })
      if (u.hostname === 'gmail.googleapis.com') return Response.json({ id: 'mail' + hits.length })
      if (u.hostname === 'control.msg91.com') return sms()
      if (u.hostname === 'api.twilio.com') return Response.json({ sid: 'tw' + hits.length })
      if (u.hostname === 'graph.facebook.com')
        return Response.json({ messages: [{ id: 'wa' + hits.length }] })
      throw Error('Unexpected destination ' + u.hostname)
    }
    const to = (host) => hits.filter((h) => h.host === host)
    // An earlier check saved accounts under a key it did not keep.
    rmSync(temp + '/maple.providers', { force: true })
    try {
      process.env.TC_STAFF_ONLY = '1'
      process.env.TC_LIVE = '1'
      process.env.TC_CONNECTOR_KEY = randomBytes(32).toString('hex')
      const account = JSON.parse(readFileSync(temp + '/accounts.json', 'utf8')).maple
      staff = (await ok(call('login', null, { school: 'maple', ...account }))).token
      const connect = (provider, values, enabled = true) =>
        crm({ action: 'preference', provider, account: values, enabled, retention: 30 })
      await fails(400, connect('MSG91', { authKey: 'demo-auth-key', reportSecret: 'short' }), /16/)
      const secret = 'report-secret-of-maple'
      await ok(connect('MSG91', { authKey: 'demo-auth-key', reportSecret: secret }))
      await ok(
        connect('Twilio', {
          sid: 'account',
          token: 'token',
          agent: '+919000000001',
          from: '+919000000002',
          callback: 'https://example.org/api/hooks/maple/Twilio',
        }),
      )
      assert.ok(!readFileSync(temp + '/maple.providers').includes('demo-auth-key'))
      // Saving Twilio tried the account once.
      assert.equal(hits.splice(0).length, 1)

      // Twilio is connected for calls, and no SMS leaves through it unless the school says so.
      await ok(channels({ channels: ['SMS'] }))
      assert.deepEqual(await tried(await won()), [['By hand', 'Needs sending']])
      assert.equal(hits.length, 0)

      // MSG91 needs its approved template, and gets only the values the wording names.
      await ok(channels({ smsProvider: 'MSG91', codeTemplate: 'code_1' }))
      assert.match((await rows(await won()))[0].detail, /no approved template/)
      await ok(rule('Invitation', { smsTemplate: 'invite_1' }))
      const first = await won()
      assert.deepEqual(await tried(first), [['SMS', 'Sent']])
      assert.equal(hits.length, 1)
      const sent = JSON.parse(hits[0].body)
      assert.equal(sent.template_id, 'invite_1')
      assert.equal(sent.recipients[0].mobiles, '91' + phone)
      assert.equal(sent.recipients[0].guardian, 'Mitali Bose')
      assert.match(sent.recipients[0].link, /\/apply\/maple\/onboard\?t=/)
      assert.ok(!('first_name' in sent.recipients[0]))
      assert.equal(hits[0].headers.authkey, 'demo-auth-key')
      // The full link counts towards the length, so this one message is three SMS parts.
      assert.equal((await messaging()).smsUsed, 3)

      // Delivery reports need the school's secret. A failed SMS moves on to email.
      const report = (body, key = secret, school = 'maple') =>
        native(url + '/hooks/' + school + '/MSG91', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-report-secret': key },
          body: JSON.stringify(body),
        }).then((r) => r.status)
      assert.equal(await report({ requestId: 'req1', status: '1' }, 'wrong'), 403)
      assert.notEqual(await report({ requestId: 'req1', status: '1' }, secret, 'cedar'), 200)
      assert.equal(await report({ requestId: 'req1', status: '1' }), 200)
      assert.deepEqual(await tried(first), [['SMS', 'Delivered']])
      await ok(connect('Gmail', { clientId: 'd', clientSecret: 'client', refreshToken: 'token' }))
      await ok(channels({ channels: ['SMS', 'Email'] }))
      const second = await won()
      const failed = { requestId: 'req' + hits.length, status: '2', failureReason: 'Switched off' }
      for (let i = 0; i < 2; i++) assert.equal(await report(failed), 200)
      await settle()
      assert.deepEqual(await tried(second), [
        ['SMS', 'Failed'],
        ['Email', 'Sent'],
      ])
      assert.equal(to('gmail.googleapis.com').length, 1)

      // Emails go out designed, with the school's details, and the plain text for apps that show only text.
      const mail = () => readMail(JSON.parse(to('gmail.googleapis.com').at(-1).body).raw)
      const form = mail()
      // The family sees the school's name, whatever the Google account is called.
      const from = Buffer.from(JSON.parse(to('gmail.googleapis.com').at(-1).body).raw, 'base64url')
        .toString()
        .match(/^From: ((?:.|\r\n )*) <office@example\.test>\r$/m)[1]
      assert.equal(
        from.replace(/=\?UTF-8\?B\?(.*?)\?=(\r\n )?/g, (_, w) =>
          Buffer.from(w, 'base64').toString(),
        ),
        (await read(staff)).name,
      )
      assert.match(form.text, /Dear Mitali Bose, .*\/apply\/maple\/onboard\?t=/)
      assert.match(form.html, /<h1[^>]*>Complete Tara&#39;s admission to Maple Grove/)
      assert.match(
        form.html,
        /<a href="[^"]+\/apply\/maple\/onboard\?t=[^"]+"[^>]*>Open the admission form</,
      )
      assert.deepEqual(form.pictures, ['school'])
      await ok(
        crm({
          action: 'interact',
          id: randomUUID(),
          lead: second,
          channel: 'Email',
          provider: 'Gmail',
          direction: 'Outbound',
          subject: 'Your visit',
          body: 'Dear Mitali,\n\nSee you at 10 <am>.',
          record: false,
          live: true,
        }),
      )
      await settle()
      assert.equal(mail().text, 'Dear Mitali,\n\nSee you at 10 <am>.')
      assert.match(mail().html, /See you at 10 &lt;am&gt;\./)
      const notices = { event: 'Notice', channel: 'Email', enabled: true, version: 0 }
      await ok(
        call('erp/notifications/templates', staff, {
          ...notices,
          subject: '{title}',
          body: '{body}',
        }),
      )
      const mails = to('gmail.googleapis.com').length
      await ok(
        call('erp/notices', staff, {
          id: randomUUID(),
          version: 0,
          title: 'Annual day',
          body: 'Gates open at 3:30 pm.',
          audience: 'Families',
          grade: null,
          starts: today,
          ends: null,
          active: true,
        }),
      )
      await settle(20)
      assert.ok(to('gmail.googleapis.com').length > mails, 'the notice went by email')
      assert.match(mail().html, /<h1[^>]*>Annual day</)

      // A service that asks to slow down gets a rest, and the alert waits instead of being lost.
      const smsAlert = { ...notices, channel: 'SMS', providerTemplate: 'notice_1' }
      await ok(
        call('erp/notifications/templates', staff, {
          ...{ ...smsAlert, subject: 'Notice', body: '{title}' },
        }),
      )
      const alert = async (title) => {
        await ok(
          call('erp/notices', staff, {
            ...{ id: randomUUID(), version: 0, title, body: 'Please read.', grade: null },
            ...{ audience: 'Families', starts: today, ends: null, active: true },
          }),
        )
        await settle(20)
        const { log } = await ok(call('erp/notifications', staff))
        return log.filter((x) => x.channel === 'SMS' && x.subject === 'Notice')
      }
      const usual = sms
      sms = () => new Response('busy', { status: 429 })
      const held = await alert('Rain holiday')
      assert.ok(held.length > 0)
      assert.ok(held.every((x) => x.status === 'Queued'))
      const tries = to('control.msg91.com').length
      sms = usual
      await settle()
      assert.equal(to('control.msg91.com').length, tries, 'it rests for a minute')
      const later = Date.now
      Date.now = () => later() + 61000
      try {
        await settle(20)
      } finally {
        Date.now = later
      }
      const { log } = await ok(call('erp/notifications', staff))
      const texted = log.filter((x) => x.channel === 'SMS' && x.subject === 'Notice')
      assert.ok(texted.every((x) => x.status === 'Sent'))
      assert.equal(to('control.msg91.com').length, tries + texted.length)
      await ok(
        call('erp/notifications/templates', staff, {
          ...{ ...smsAlert, subject: 'Notice', body: '{title}', enabled: false, version: 1 },
        }),
      )
      assert.deepEqual(mail().pictures, ['notices'])

      // A refusal moves on too. An unclear answer never does, so no family gets a message twice.
      sms = () => Response.json({ type: 'error', message: 'Template not approved' })
      assert.deepEqual(await tried(await won()), [
        ['SMS', 'Refused'],
        ['Email', 'Sent'],
      ])
      sms = () => new Response('gateway', { status: 502 })
      assert.deepEqual(await tried(await won()), [['SMS', 'Review']])
      sms = () => new Response('busy', { status: 429 })
      const busy = await won()
      assert.deepEqual(await tried(busy), [['SMS', 'Queued']])
      sms = () => Response.json({ type: 'success', message: 'req' + hits.length })
      await change(sql`UPDATE campus.lead_messages SET send_after=now() WHERE lead_id=${busy}`)
      await settle()
      assert.deepEqual(await tried(busy), [['SMS', 'Sent']])

      // A message can name its own channels, and the monthly limit stops SMS.
      await ok(rule('Invitation', { channels: ['Email'] }))
      assert.deepEqual(await tried(await won()), [['Email', 'Sent']])
      await ok(rule('Invitation', { channels: [] }))
      await ok(channels({ smsLimit: 0 }))
      assert.deepEqual(await tried(await won()), [['Email', 'Sent']])
      await ok(channels({ smsLimit: 1000 }))

      // WhatsApp sends the approved template any time, with named values.
      await ok(
        connect('WhatsApp', {
          phoneId: '123',
          token: 'token',
          appSecret: 'secret',
          verifyToken: 'check',
          version: 'v23.0',
          language: 'en',
        }),
      )
      await ok(channels({ channels: ['WhatsApp', 'Email'] }))
      assert.deepEqual(await tried(await won()), [['Email', 'Sent']])
      await ok(rule('Invitation', { whatsappTemplate: 'admission_form' }))
      assert.deepEqual(await tried(await won()), [['WhatsApp', 'Sent']])
      const wa = JSON.parse(to('graph.facebook.com').at(-1).body)
      assert.equal(wa.template.name, 'admission_form')
      assert.ok(
        wa.template.components[0].parameters.some(
          (p) => p.parameter_name === 'guardian' && p.text === 'Mitali Bose',
        ),
      )

      // The review request goes once, days after the admission, and by SMS only with consent.
      await ok(
        channels({
          channels: ['SMS'],
          reviewUrl: 'https://example.org/review',
          opens: 0,
          closes: 24,
        }),
      )
      await ok(rule('Review request', { enabled: true, delayDays: 3, smsTemplate: 'review_1' }))
      await fails(400, channels({ reviewUrl: '' }), /Turn off the review request/)
      const admit = async (lead) => {
        await change(sql`UPDATE campus.enquiries SET stage='Admitted' WHERE id=${lead}`)
        const all = (await rows(lead)).filter((m) => m.purpose === 'Review request')
        await settle()
        return all
      }
      const due = async (lead) => {
        await change(sql`UPDATE campus.lead_messages SET send_after=now() WHERE lead_id=${lead}`)
        await settle()
        return (await rows(lead))
          .filter((m) => m.purpose === 'Review request' && m.status !== 'Cancelled')
          .map((m) => [m.channel, m.status])
      }
      const happy = await won()
      const person = (await read(staff)).crm.contacts.find((c) => c.lead === happy)
      assert.equal(person.smsOpted, false)
      const contact = {
        action: 'contact',
        id: person.id,
        revision: person.revision,
        name: person.name,
        phone: person.phone,
        email: person.email,
        org: person.org,
        owner: person.owner,
        opted: person.opted,
        consent: person.consent,
        fields: person.fields,
        smsOpted: true,
      }
      await ok(crm(contact))
      assert.deepEqual(
        (await admit(happy)).map((m) => m.status),
        ['Scheduled'],
      )
      assert.deepEqual(await due(happy), [['SMS', 'Sent']])
      const review = JSON.parse(hits.at(-1).body)
      assert.equal(review.template_id, 'review_1')
      assert.equal(review.recipients[0].review_link, 'https://example.org/review')
      const sibling = await won({ phone: person.phone, student: 'Rahul Bose' })
      assert.deepEqual(await admit(sibling), [])
      const quiet = await won()
      await admit(quiet)
      assert.deepEqual(await due(quiet), [['By hand', 'Needs sending']])

      // A test uses made-up details, and tells the administrator what the service said.
      const trial = {
        action: 'testMessage',
        kind: 'Review request',
        channel: 'SMS',
        to: '+91 98111 00000',
      }
      await fails(
        403,
        crm(trial, viewer).then((r) => (r.status === 401 ? { ...r, status: 403 } : r)),
      )
      await ok(crm(trial))
      assert.equal(JSON.parse(hits.at(-1).body).recipients[0].guardian, 'Test Parent')
      // It uses the wording on screen, saved or not, and refuses wording that could not be saved.
      const draft = {
        subject: 'How was it?',
        body: 'Hello {guardian} {review_link}',
        smsTemplate: 'review_2',
        whatsappTemplate: '',
      }
      await ok(crm({ ...trial, draft }))
      assert.equal(JSON.parse(hits.at(-1).body).template_id, 'review_2')
      await fails(400, crm({ ...trial, draft: { ...draft, body: 'Hello' } }), /review_link/)
      sms = () => Response.json({ type: 'error', message: 'Template not approved' })
      await fails(502, crm(trial), /Template not approved/)
      assert.equal(to('api.twilio.com').length, 0)

      // Twilio sends SMS only once the school picks it.
      await ok(channels({ smsProvider: 'Twilio' }))
      assert.deepEqual(await tried(await won()), [['SMS', 'Sent']])
      assert.equal(to('api.twilio.com').length, 1)

      // Codes go by the first of the school's channels that is SMS or email and works.
      const post = (path, body) => call('public/onboarding/maple/' + path, null, body)
      const letters = () =>
        to('gmail.googleapis.com').map((h) => {
          const raw = Buffer.from(JSON.parse(h.body).raw, 'base64url').toString()
          // A designed email carries its plain text in a part of its own.
          const [, text] = /text\/plain[\s\S]*?\r\n\r\n([\w+/=\r\n]+)/.exec(raw)
          return {
            to: /^To: (.*)$/m.exec(raw)[1].trim(),
            text: Buffer.from(text, 'base64').toString(),
          }
        })
      const proved = async (lead) =>
        (
          await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
            tx.execute(sql`SELECT phone_proved FROM campus.onboardings WHERE lead_id=${lead}`),
          )
        ).rows[0].phone_proved
      await ok(channels({ channels: ['Email', 'SMS'] }))
      const invited = await won()
      const link = /onboard\?t=(\S+)/.exec(letters().at(-1).text)[1]
      const token = decodeURIComponent(link)
      const texts = to('api.twilio.com').length
      const opened = await ok(post('open', { token }))
      assert.equal(opened.maskedEmail, 'm•••@example.test')
      assert.equal(opened.preview, undefined)
      assert.equal(opened.codeUnavailable, undefined)
      const letter = letters().at(-1)
      assert.equal(letter.to, 'mitali.bose@example.test')
      const code = /^(\d{6}) is your code/.exec(letter.text)[1]
      assert.equal(to('api.twilio.com').length, texts)
      assert.match(
        mail().html,
        new RegExp('<h1[^>]*>Your code for the admission form<[^]*>' + code + '<'),
      )
      assert.ok(!mail().html.includes('/apply/'), 'a code email carries no link')
      await fails(400, post('verify', { token, code: code === '000000' ? '111111' : '000000' }))
      assert.ok((await ok(post('verify', { token, code }))).session)
      // A code by email does not show whose mobile number it is.
      assert.equal(await proved(invited), null)

      // With SMS first, the same family gets an SMS, which does prove the number.
      await ok(channels({ channels: ['SMS', 'Email'] }))
      const mailed = letters().length
      assert.equal((await ok(post('open', { token }))).maskedEmail, undefined)
      assert.equal(letters().length, mailed)
      const bySms = new URLSearchParams(String(to('api.twilio.com').at(-1).body)).get('Body')
      await ok(post('verify', { token, code: bySms.slice(0, 6) }))
      assert.ok(await proved(invited))

      // A connector that is turned off is skipped. With nothing left, staff give the code.
      const google = { clientId: 'd', clientSecret: 'client', refreshToken: 'token' }
      await ok(channels({ channels: ['Email'] }))
      await ok(connect('Gmail', google, false))
      assert.equal((await ok(post('open', { token }))).codeUnavailable, true)
      await ok(connect('Gmail', google))

      // A parent's sign-in code goes to the email on the guardian record.
      const pupil = (await read(staff)).students.at(-1).studentId
      const record = (body) =>
        ok(call('erp/students/' + pupil, staff, { requestId: randomUUID(), ...body }))
      const member = { login: 'codeparent', password: randomUUID() }
      await ok(
        call('crm', staff, {
          action: 'staff',
          name: 'Code Parent',
          active: true,
          role: 'Parent',
          additional: [],
          ...member,
        }),
      )
      const kin = { name: 'Code Guardian', phone: '9822277001', email: '' }
      const made = await record({ action: 'create', ...kin, relationship: 'Mother' })
      const parent = made.guardians.find((g) => g.name === kin.name)
      const { id: guardianId, linkVersion } = parent
      const verified = { relationship: 'Mother', status: 'Verified' }
      await record({ action: 'relationship', guardianId, linkVersion, ...verified })
      await record({ action: 'portal', guardianId, login: member.login, current: null })
      const address = (email) =>
        scoped(api, { school: 'maple', user: 'staff-maple' }, (tx) =>
          tx.execute(sql`UPDATE campus.guardians SET email=${email} WHERE id=${parent.id}`),
        )
      const reset = () => call('password/reset', null, { school: 'maple', login: member.login })
      const audited = async () =>
        (await ok(call('auth/audit', staff))).entries.find((e) => /^Code /.test(e.action))
      await address('parent@example.test')
      await ok(reset())
      assert.equal(letters().at(-1).to, 'parent@example.test')
      assert.match(letters().at(-1).text, /^\d{6} is your CampusWeave password reset code/)
      assert.match(mail().html, /Enter this code to choose a new password/)
      assert.equal((await audited()).action, 'Code sent')
      // Without an address nothing is sent, and the log says so.
      await address('')
      const before = hits.length
      await ok(reset())
      assert.equal(hits.length, before)
      assert.equal((await audited()).action, 'Code not sent')

      // New sign-in details go to the parent they belong to, through the school's Gmail.
      await address('parent@example.test')
      const details = async () => {
        const { guardians } = await record({ action: 'invite', guardianId })
        await settle()
        const { signIn } = (await ok(call('erp/students/' + pupil, staff))).guardians.find(
          (g) => g.id === guardianId,
        )
        return { link: guardians.find((g) => g.id === guardianId).signIn.link, ...signIn }
      }
      const mailedDetails = await details()
      assert.deepEqual([mailedDetails.state, mailedDetails.channel], ['Sent', 'Email'])
      const welcome = mail()
      assert.equal(letters().at(-1).to, 'parent@example.test')
      assert.match(welcome.text, /Dear Code Guardian, your sign-in for Maple Grove/)
      assert.ok(welcome.text.includes(mailedDetails.link))
      assert.ok(welcome.html.includes(`href="${mailedDetails.link}"`))
      assert.doesNotMatch(welcome.text + welcome.html, /[A-Z][a-z]+-[A-Z][a-z]+-\d{4}-[A-Z]/)
      // The username is a mobile number that only this parent has, not written in full.
      assert.match(welcome.html, /Your username/)
      assert.match(welcome.html, /98222XXXXX/)
      // A refused SMS moves on to the same parent's email, not to the main contact of the admission.
      await new Promise((resolve) => setTimeout(resolve, 1100))
      await ok(channels({ channels: ['SMS', 'Email'], smsProvider: 'MSG91' }))
      await ok(rule('Sign-in details', { smsTemplate: 'details_1' }))
      sms = () => Response.json({ type: 'error', message: 'Template not approved' })
      const moved = await details()
      assert.deepEqual([moved.state, moved.channel], ['Sent', 'Email'])
      const asked = JSON.parse(to('control.msg91.com').at(-1).body).recipients[0]
      assert.equal(asked.mobiles, '919822277001')
      assert.equal(letters().at(-1).to, 'parent@example.test')
    } finally {
      globalThis.fetch = native
      delete process.env.TC_LIVE
      delete process.env.TC_STAFF_ONLY
      delete process.env.TC_CONNECTOR_KEY
    }
  })
}
