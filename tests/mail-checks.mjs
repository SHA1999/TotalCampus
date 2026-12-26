import assert from 'node:assert/strict'
import { randomBytes, randomUUID } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'

// Incoming email: known senders join their lead, anyone else waits for staff. See docs/crm.md.
export async function mailTests({
  t,
  call,
  read,
  url,
  temp,
  worker,
  api,
  checkMailboxes,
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
  await t.test('Mail from new senders waits for staff, who add a lead with one click', async () => {
    const native = globalThis.fetch
    const box = []
    let refused = false
    let read1 = 0
    let sent = 0
    const mail = (id, from, subject, headers = {}, text = 'Hello, about ' + subject, thread = id) =>
      box.unshift({
        id,
        threadId: thread,
        internalDate: String(Date.now() - 3_600_000),
        payload: {
          mimeType: 'text/plain',
          body: { data: Buffer.from(text).toString('base64url') },
          headers: Object.entries({ From: from, Subject: subject, ...headers }).map(
            ([name, value]) => ({ name, value }),
          ),
        },
      })
    globalThis.fetch = async (target, opts) => {
      if (String(target).startsWith(url)) return native(target, opts)
      const u = new URL(target)
      if (u.hostname === 'oauth2.googleapis.com')
        return refused
          ? Response.json({ error: 'invalid_grant' }, { status: 400 })
          : Response.json({ access_token: 'test' })
      assert.equal(u.hostname, 'gmail.googleapis.com')
      if (u.pathname.endsWith('/me/profile'))
        return Response.json({ emailAddress: 'office@example.test' })
      const id = u.pathname.split('/messages/')[1]
      if (id === 'send') return Response.json({ id: 'sent' + ++sent })
      if (!id) return Response.json({ messages: box.map((m) => ({ id: m.id })) })
      read1++
      return Response.json(box.find((m) => m.id === id))
    }
    rmSync(temp + '/maple.providers', { force: true })
    rmSync(temp + '/cedar.providers', { force: true })
    let clock = Date.now()
    const check = () => checkMailboxes(worker, api, (clock += 200_000))
    try {
      process.env.TC_STAFF_ONLY = '1'
      process.env.TC_LIVE = '1'
      process.env.TC_CONNECTOR_KEY = randomBytes(32).toString('hex')
      const accounts = JSON.parse(readFileSync(temp + '/accounts.json', 'utf8'))
      const enter = async (school) =>
        (await ok(call('login', null, { school, ...accounts[school] }))).token
      const maple = await enter('maple')
      const cedar = await enter('cedar')
      const google = { clientId: 'd', clientSecret: 'client', refreshToken: 'token' }
      const connect = (token, enabled = true) =>
        call('crm', token, {
          action: 'preference',
          provider: 'Gmail',
          account: google,
          enabled,
          retention: 30,
        })
      await ok(connect(maple))
      const lead = (email, phone, student = 'Mail Child') => ({
        id: randomUUID(),
        student,
        guardian: 'Mail Parent',
        source: 'Referral',
        phone,
        email,
        grade: 3,
        followUp: null,
        note: '',
      })
      const known = lead('known.parent@example.test', '9822290001')
      await ok(call('enquiries', maple, known))

      mail('m1', 'Known Parent <Known.Parent@example.test>', 'our visit')
      mail('m2', '"Asha Nair" <asha.nair@example.test>', 'Class 3 seats')
      mail('m3', 'Shop <offers@shop.test>', 'Sale', { 'List-Unsubscribe': '<https://shop.test>' })
      mail('m4', 'Google <no-reply@accounts.test>', 'Security alert')
      await check()
      const list = (token = maple) => ok(call('crm/mail', token))
      const log = async (id, token = maple) =>
        (await read(token)).crm.log.filter((i) => i.lead === id && i.provider === 'Gmail')
      assert.deepEqual(
        (await log(known.id)).map((i) => [i.direction, i.subject]),
        [['Inbound', 'our visit']],
      )
      // It keeps the time it arrived, not the time of the check.
      const [visit] = await log(known.id)
      assert.ok(Date.now() - Date.parse(visit.created) > 3_000_000)
      let waiting = await list()
      assert.deepEqual(
        waiting.mail.map((m) => [m.name, m.sender, m.subject, m.body]),
        [['Asha Nair', 'asha.nair@example.test', 'Class 3 seats', 'Hello, about Class 3 seats']],
      )
      assert.equal(waiting.automatic, 2)
      assert.equal(waiting.checks[0].problem, '')
      assert.equal((await ok(call('workspace', maple))).crm.newSenders, 1)
      // The other school sees nothing, and cannot act on it.
      assert.deepEqual((await list(cedar)).mail, [])
      const asha = waiting.mail[0].id
      await fails(404, call('crm', cedar, { action: 'mailLead', id: asha }))
      // Messages already stored are not downloaded again.
      const before = read1
      await check()
      assert.equal(read1, before)

      // Both of her emails move to the new lead.
      mail('m5', 'asha.nair@example.test', 'Fees')
      await check()
      assert.equal((await list()).mail.length, 2)
      const added = await ok(call('crm', maple, { action: 'mailLead', id: asha }))
      const [made] = (await read(maple)).enquiries.filter((e) => e.id === added.id)
      assert.deepEqual(
        [made.guardian, made.student, made.source, made.grade, made.stage],
        ['Asha Nair', 'Name not given', 'Email', null, 'New'],
      )
      assert.match(made.note, /^Class 3 seats: Hello/)
      assert.equal((await log(added.id)).length, 2)
      // One alert, however many emails came with the sender.
      const alerts = async (lead, kind) =>
        (await read(maple)).crm.alerts.filter((x) => x.lead === lead && x.kind === kind)
      assert.equal((await alerts(added.id, 'Reply')).length, 1)
      assert.deepEqual((await list()).mail, [])
      await fails(409, call('crm', maple, { action: 'mailLead', id: asha }), /already dealt/)
      mail('m6', 'asha.nair@example.test', 'Thanks')
      await check()
      assert.equal((await log(added.id)).length, 3)

      // A dismissed sender stays away, and nothing they wrote is kept.
      mail('m7', 'Vendor <vendor@example.test>', 'Uniforms')
      await check()
      const [vendor] = (await list()).mail
      await ok(call('crm', maple, { action: 'dismissMail', id: vendor.id }))
      mail('m8', 'Vendor <vendor@example.test>', 'Uniforms again')
      await check()
      assert.deepEqual((await list()).mail, [])
      const rows = (
        await scoped(api, { school: 'maple', user: 'staff-maple' }, (tx) =>
          tx.execute(
            sql`SELECT status,subject,body FROM campus.unknown_mail WHERE sender='vendor@example.test'`,
          ),
        )
      ).rows
      assert.equal(rows.length, 2)
      assert.ok(rows.every((r) => r.status === 'Dismissed' && !r.subject && !r.body))

      // Staff may also add the family by hand. Their waiting mail then joins that lead.
      mail('m9', 'Ravi <ravi@example.test>', 'Hostel')
      await check()
      const ravi = lead('ravi@example.test', '9822290002', 'Ravi Child')
      await ok(call('enquiries', maple, ravi))
      await check()
      assert.equal((await log(ravi.id)).length, 1)
      assert.deepEqual((await list()).mail, [])
      // With the address on two leads, staff decide.
      await ok(call('enquiries', maple, lead('ravi@example.test', '9822290003', 'Second Child')))
      mail('m10', 'Ravi <ravi@example.test>', 'Which child')
      await check()
      const [unclear] = (await list()).mail
      assert.equal(unclear.subject, 'Which child')
      const pick = (lead) => call('crm', maple, { action: 'mailLead', id: unclear.id, lead })
      await fails(409, pick(), /more than one/)
      await fails(409, pick(known.id), /no longer has this address/)
      assert.deepEqual(
        unclear.leads.map((l) => l.student),
        ['Ravi Child', 'Second Child'],
      )
      const [, second] = unclear.leads
      await ok(pick(second.id))
      assert.deepEqual(
        (await log(second.id)).map((i) => i.subject),
        ['Which child'],
      )
      assert.equal((await log(ravi.id)).length, 1)

      // A reply joins the lead whose email it answers, though the address is on two leads.
      const settle = async () => {
        for (let i = 0; i < 8; i++) await processEvents(worker, api)
      }
      const write = async (lead, subject) => {
        await ok(
          call('crm', maple, {
            action: 'interact',
            id: randomUUID(),
            lead,
            channel: 'Email',
            provider: 'Gmail',
            direction: 'Outbound',
            subject,
            body: 'Dear Ravi, please write back.',
            record: false,
            live: true,
          }),
        )
        await settle()
        return 'sent' + sent
      }
      const reply = (id, subject, thread) =>
        mail(id, 'Ravi <ravi@example.test>', subject, {}, 'Yes please', thread)
      // The alerts below belong to the owner, so the lead goes to the person who reads them here.
      const { contacts } = (await read(maple)).crm
      const contact = contacts.find((c) => c.lead === ravi.id)
      await ok(
        call('crm', maple, {
          action: 'contact',
          id: contact.id,
          revision: contact.revision,
          name: contact.name,
          phone: contact.phone,
          email: contact.email,
          opted: contact.opted,
          consent: contact.consent,
          fields: contact.fields,
          org: contact.org,
          owner: contacts.find((c) => c.lead === added.id).owner,
        }),
      )
      const visit1 = await write(ravi.id, 'Plan a visit')
      await write(second.id, 'Plan a visit')
      await write(second.id, 'Hostel rooms')
      reply('m20', 'Re: Plan a visit', visit1)
      reply('m21', 'Re: Hostel rooms')
      reply('m22', 'Re: Plan a visit')
      await check()
      const replies = async (id) =>
        (await log(id)).filter((i) => i.body === 'Yes please').map((i) => i.subject)
      assert.deepEqual(await replies(ravi.id), ['Re: Plan a visit'])
      assert.deepEqual(await replies(second.id), ['Re: Hostel rooms'])
      // Both children were sent this subject, and the conversation is not known.
      assert.deepEqual(
        (await list()).mail.map((m) => m.subject),
        ['Re: Plan a visit'],
      )

      // Staff learn that an email came back. A delay is not a failure.
      const notice = (id, thread, action, code) =>
        mail(
          id,
          'Mail Delivery Subsystem <mailer-daemon@googlemail.com>',
          'Delivery Status Notification',
          { 'X-Failed-Recipients': 'ravi@example.test' },
          `Address not found\nAction: ${action}\nStatus: ${code}\n`,
          thread,
        )
      notice('m23', visit1, 'delayed', '4.4.1')
      await check()
      const outgoing = async () =>
        (await log(ravi.id)).find((i) => i.direction === 'Outbound' && i.subject === 'Plan a visit')
      assert.equal((await outgoing()).status, 'Sent')
      notice('m24', visit1, 'failed', '5.1.1')
      await check()
      const back = await outgoing()
      assert.deepEqual([back.status, back.detail], ['Failed', 'This email address does not exist.'])
      const [alert, ...more] = await alerts(ravi.id, 'Not delivered')
      assert.match(alert.body, /^Email not delivered to .*does not exist\.$/)
      assert.equal(more.length, 0)
      assert.ok((await log(second.id)).every((i) => i.status !== 'Failed'))

      // Outlook's notice names only the subject and the address.
      mail(
        'm26',
        'postmaster@example.test',
        'Undeliverable: Hostel rooms',
        {},
        "Your message to ravi@example.test couldn't be delivered. 550 5.7.1",
      )
      delete box[0].threadId
      await check()
      const refused1 = (await log(second.id)).filter((i) => i.status === 'Failed')
      assert.deepEqual(
        refused1.map((i) => [i.subject, i.detail]),
        [['Hostel rooms', 'The family’s mail service refused the email.']],
      )

      // An automatic message that comes back goes on to the next channel, here by hand.
      const messaging = (await read(maple)).crm.messaging
      await ok(
        call('crm', maple, { action: 'messaging', ...messaging.settings, channels: ['Email'] }),
      )
      await ok(
        call('crm', maple, {
          action: 'deal',
          lead: ravi.id,
          stage: 'Won',
          title: 'Admission',
          amount: 0,
          due: new Date().toISOString().slice(0, 10),
          probability: 100,
          reason: '',
        }),
      )
      await settle()
      const tried = async () =>
        (
          await scoped(api, { school: 'maple', user: 'automation' }, (tx) =>
            tx.execute(
              sql`SELECT channel,status,external_id FROM campus.lead_messages WHERE lead_id=${ravi.id} ORDER BY created,id`,
            ),
          )
        ).rows
      const [invite] = await tried()
      assert.deepEqual([invite.channel, invite.status], ['Email', 'Sent'])
      notice('m25', invite.external_id, 'failed', '5.2.2')
      await check()
      assert.deepEqual(
        (await tried()).map((m) => [m.channel, m.status]),
        [
          ['Email', 'Failed'],
          ['By hand', 'Needs sending'],
        ],
      )
      const [unread] = (await list()).mail
      await ok(call('crm', maple, { action: 'dismissMail', id: unread.id }))

      // Someone limited to their own contacts, or who only reads, does not see this mail.
      for (const [role, status] of [
        ['Viewer', 403],
        ['CRM User', 200],
      ]) {
        const person = {
          login: 'mail' + role.replace(/\W/g, '').toLowerCase(),
          password: randomUUID(),
        }
        await ok(
          call('crm', maple, {
            action: 'staff',
            name: 'Mail person',
            active: true,
            role,
            ...person,
          }),
        )
        const { token } = await ok(call('login', null, { school: 'maple', ...person }))
        const seen = await call('crm/mail', token)
        assert.equal(seen.status, status)
        if (status === 200) assert.deepEqual(seen.data.mail, [])
        assert.equal((await ok(call('workspace', token))).crm.newSenders, 0)
      }

      // A refused account is named, and a mailbox that is turned off is not read.
      refused = true
      const log1 = console.error
      console.error = () => {}
      await check()
      console.error = log1
      assert.match((await list()).checks[0].problem, /Gmail refused the account/)
      refused = false
      await ok(connect(maple, false))
      mail('m11', 'late@example.test', 'Late')
      await check()
      assert.ok(!(await list()).mail.some((m) => m.subject === 'Late'))
      await ok(connect(maple))
      await check()
      assert.ok((await list()).mail.some((m) => m.subject === 'Late'))
      assert.equal((await list()).checks[0].problem, '')
    } finally {
      globalThis.fetch = native
      delete process.env.TC_LIVE
      delete process.env.TC_STAFF_ONLY
      delete process.env.TC_CONNECTOR_KEY
      rmSync(temp + '/maple.providers', { force: true })
    }
  })
  await t.test('A first email is thanked once, and unopened emails are counted', async () => {
    const native = globalThis.fetch
    const boxes = { maple: [], cedar: [] }
    const sent = []
    let busy = false
    let clock = Date.now() + 10_000_000
    let count = 0
    const mail = (from, subject, headers = {}, { school = 'maple', age = 60_000 } = {}) => {
      const id = 'first' + ++count
      boxes[school].unshift({
        id,
        threadId: id,
        internalDate: String(Date.now() - age),
        payload: {
          mimeType: 'text/plain',
          body: { data: Buffer.from('About ' + subject).toString('base64url') },
          headers: Object.entries({ From: from, Subject: subject, ...headers }).map(
            ([name, value]) => ({ name, value }),
          ),
        },
      })
    }
    globalThis.fetch = async (target, opts) => {
      if (String(target).startsWith(url)) return native(target, opts)
      const u = new URL(target)
      // Each school's token names its mailbox.
      if (u.hostname === 'oauth2.googleapis.com')
        return Response.json({ access_token: new URLSearchParams(opts.body).get('refresh_token') })
      assert.equal(u.hostname, 'gmail.googleapis.com')
      const school = new Headers(opts.headers).get('authorization').replace('Bearer ', '')
      if (u.pathname.endsWith('/me/profile'))
        return Response.json({ emailAddress: school + '@example.test' })
      const id = u.pathname.split('/messages/')[1]
      if (id === 'send') {
        if (busy) return Response.json({}, { status: 429 })
        const raw = Buffer.from(JSON.parse(opts.body).raw, 'base64url').toString()
        const text = Buffer.from(
          raw
            .split('Content-Type: text/plain; charset=UTF-8')[1]
            .split('\r\n\r\n')[1]
            .split('\r\n--')[0],
          'base64',
        ).toString()
        sent.push({ school, raw, text, to: raw.match(/^To: (.*)$/m)[1].trim() })
        return Response.json({ id: 'thanks' + sent.length })
      }
      if (!id) return Response.json({ messages: boxes[school].map((m) => ({ id: m.id })) })
      return Response.json(boxes[school].find((m) => m.id === id))
    }
    const address = process.env.TC_PUBLIC_URL
    for (const s of ['maple', 'cedar']) rmSync(`${temp}/${s}.providers`, { force: true })
    try {
      process.env.TC_STAFF_ONLY = '1'
      process.env.TC_LIVE = '1'
      process.env.TC_CONNECTOR_KEY = randomBytes(32).toString('hex')
      process.env.TC_PUBLIC_URL = 'https://campus.example.test'
      const accounts = JSON.parse(readFileSync(temp + '/accounts.json', 'utf8'))
      const tokens = {}
      for (const school of ['maple', 'cedar']) {
        const login = await ok(call('login', null, { school, ...accounts[school] }))
        tokens[school] = login.token
        await ok(
          call('crm', login.token, {
            action: 'preference',
            provider: 'Gmail',
            account: { clientId: 'd', clientSecret: 'client', refreshToken: school },
            enabled: true,
            retention: 30,
          }),
        )
      }
      const { maple, cedar } = tokens
      const crm = (body, token = maple) => call('crm', token, body)
      const settings = async (token) => (await ok(call('workspace', token))).crm.messaging
      const channels = async (list, token = maple) =>
        crm({ action: 'messaging', ...(await settings(token)).settings, channels: list }, token)
      const thank = async (fields, token = maple) => {
        const rule = (await settings(token)).rules.find((r) => r.kind === 'Enquiry')
        return crm({ action: 'messageRule', ...rule, ...fields }, token)
      }
      const apply = async (open, token = maple) => {
        const { settings: now } = await ok(call('applications', token))
        await ok(
          call('admission-settings', token, {
            year: 2027,
            fee: 0,
            instructions: '',
            ...now,
            open,
            grades: [3],
            version: now?.version ?? 0,
          }),
        )
      }
      const check = async () => {
        await checkMailboxes(worker, api, (clock += 200_000))
        for (let i = 0; i < 4; i++) await processEvents(worker, api)
      }
      const list = async (token = maple) => (await ok(call('crm/mail', token))).mail
      const from = async (sender, token) => (await list(token)).find((m) => m.sender === sender)
      const unopened = async (token = maple) => (await ok(call('crm/unread', token))).emails

      // Nothing goes out until the school turns it on, and it needs email.
      await ok(channels(['WhatsApp']))
      mail('Early <early@example.test>', 'Seats')
      await check()
      assert.equal(sent.length, 0)
      assert.equal((await from('early@example.test')).thanks, null)
      await fails(400, thank({ enabled: true }), /Add Email/)
      await ok(channels(['WhatsApp', 'Email']))
      await ok(thank({ enabled: true }))
      await fails(400, channels(['WhatsApp']), /Turn off the thank-you/)
      await apply(false)

      // One thank-you, however often they write, marked so that no other system answers it.
      mail('Leela Rao <Leela.Rao@example.test>', 'Class 3 seats')
      mail('Leela Rao <leela.rao@example.test>', 'And the fees')
      await check()
      mail('Leela Rao <leela.rao@example.test>', 'Anyone there')
      await check()
      assert.deepEqual(
        sent.map((s) => [s.school, s.to]),
        [['maple', 'leela.rao@example.test']],
      )
      const { name } = await ok(call('workspace', maple))
      assert.match(sent[0].raw, /^Auto-Submitted: auto-replied\r$/m)
      assert.ok(sent[0].text.startsWith(`Dear Leela Rao, thank you for contacting ${name}.`))
      assert.match(sent[0].text, /within two working days\.$/)
      assert.deepEqual((await from('leela.rao@example.test')).thanks, {
        status: 'Sent',
        detail: '',
      })

      // Machines, answers, old mail and people the school already knows are not thanked.
      const known = {
        id: randomUUID(),
        student: 'Known Child',
        guardian: 'Known Two',
        source: 'Referral',
        phone: '9822290041',
        email: 'known.two@example.test',
        grade: 3,
        followUp: null,
        note: '',
      }
      await ok(call('enquiries', maple, known))
      mail('Shop <deals@shop.test>', 'Sale', { 'List-Unsubscribe': '<https://shop.test>' })
      mail('Ticket desk <desk@example.test>', 'Your ticket', { 'Auto-Submitted': 'auto-replied' })
      mail('Away <away@example.test>', 'Hello', { 'X-Autoreply': 'yes' })
      mail('Office <office2@example.test>', 'Out of office: Class 3')
      mail('Answer <answer@example.test>', 'Re: Your visit')
      mail('Older <older@example.test>', 'Seats', {}, { age: 3 * 86_400_000 })
      mail('Known Two <known.two@example.test>', 'Our visit')
      await check()
      assert.equal(sent.length, 1)

      // A made-up name is not repeated. The form is offered only while applications are open.
      await apply(true)
      const [plain] = (await settings(maple)).rules.filter((r) => r.kind === 'Enquiry')
      assert.ok(!plain.body.includes('apply_online'))
      await ok(thank({ body: plain.body + ' {apply_online}' }))
      mail('"Win at http://evil.test" <odd@example.test>', 'Hello')
      await check()
      assert.ok(sent[1].text.startsWith('Dear Parent, '))
      assert.ok(sent[1].text.includes('https://campus.example.test/apply/maple'))
      assert.ok(!sent[1].raw.includes('evil.test'))

      // The other school has its own switch and its own list.
      mail('Leela Rao <leela.rao@example.test>', 'Seats', {}, { school: 'cedar' })
      await check()
      assert.equal(sent.length, 2)
      await ok(channels(['Email'], cedar))
      await ok(thank({ enabled: true }, cedar))
      mail('Leela Rao <leela.rao@example.test>', 'Seats again', {}, { school: 'cedar' })
      await check()
      assert.deepEqual([sent[2].school, sent[2].to], ['cedar', 'leela.rao@example.test'])
      assert.ok(!sent[2].text.includes(name))

      // A busy mail service is tried again. Turning the message off stops what has not left yet.
      busy = true
      mail('Busy <busy@example.test>', 'Seats')
      await check()
      assert.equal((await from('busy@example.test')).thanks.status, 'Queued')
      const now = () =>
        scoped(api, { school: 'maple', user: 'staff-maple' }, (tx) =>
          tx.execute(sql`UPDATE campus.email_thanks SET send_after=now() WHERE status='Queued'`),
        )
      await now()
      busy = false
      await check()
      assert.equal((await from('busy@example.test')).thanks.status, 'Sent')
      busy = true
      mail('Later <later@example.test>', 'Seats')
      await check()
      busy = false
      await ok(thank({ enabled: false }))
      await now()
      await check()
      assert.equal((await from('later@example.test')).thanks, null)
      assert.equal(sent.length, 4)

      // Every email nobody opened is counted once, for the whole school.
      const before = await unopened()
      const theirs = await unopened(cedar)
      const leela = (await list()).filter((m) => m.sender === 'leela.rao@example.test')
      assert.deepEqual(
        leela.map((m) => m.seen),
        [false, false, false],
      )
      const opened = { action: 'seen', mail: [leela[0].id] }
      await ok(crm(opened, cedar))
      assert.equal(await unopened(), before)
      await ok(crm(opened))
      await ok(crm(opened))
      assert.equal(await unopened(), before - 1)
      assert.equal(await unopened(cedar), theirs)
      await fails(400, crm({ action: 'seen', mail: ['x'] }))
      // Adding the sender keeps the count, and their conversation shows the thank-you they got.
      const { id: lead } = await ok(crm({ action: 'mailLead', id: leela[0].id }))
      assert.equal(await unopened(), before - 1)
      const talk = async () => (await read(maple)).crm.log.filter((i) => i.lead === lead)
      assert.deepEqual(
        (await talk()).map((i) => [i.direction, i.status, i.actor]).sort(),
        [
          ['Inbound', 'Received'],
          ['Inbound', 'Received'],
          ['Inbound', 'Received'],
          ['Outbound', 'Sent'],
        ].map((x) => [...x, x[0] === 'Outbound' ? 'automation' : accounts.maple.login]),
      )
      // The thank-you is not the first reply that staff owe the family.
      const contact = (await read(maple)).crm.contacts.find((c) => c.lead === lead)
      assert.ok(!contact.responded)
      // Nor is any other message the automation member sends. A colleague's message is.
      const deliver = async (user) => {
        const id = randomUUID()
        await scoped(api, { school: 'maple', user }, (tx) =>
          tx.execute(sql`INSERT INTO campus.interactions(school_id,id,lead,actor,channel,direction,provider,destination,status)
            VALUES('maple',${id},${lead},${user},'Email','Outbound','Gmail','leela.rao@example.test','Sending')`),
        )
        await scoped(worker, { school: 'maple', user }, (tx) =>
          tx.execute(sql`SELECT campus.finish_delivery(${id},${id})`),
        )
        return !!(await read(maple)).crm.contacts.find((c) => c.lead === lead).responded
      }
      assert.equal(await deliver('automation'), false)
      assert.equal(await deliver(accounts.maple.login), true)
      const viewer = { login: 'mailviewer2', password: randomUUID() }
      await ok(crm({ action: 'staff', name: 'Reader', active: true, role: 'Viewer', ...viewer }))
      const reader = (await ok(call('login', null, { school: 'maple', ...viewer }))).token
      await fails(403, crm({ action: 'seen', lead }, reader))
      await ok(crm({ action: 'seen', lead }))
      assert.equal(await unopened(), before - 3)
      assert.equal((await ok(call('workspace', maple))).waiting.emails, before - 3)

      // Their answer to the thank-you joins the conversation, and is new again.
      mail('Leela Rao <leela.rao@example.test>', 'Re: Thank you')
      await check()
      assert.equal(await unopened(), before - 2)
      assert.equal(sent.length, 4)
    } finally {
      globalThis.fetch = native
      if (address === undefined) delete process.env.TC_PUBLIC_URL
      else process.env.TC_PUBLIC_URL = address
      delete process.env.TC_LIVE
      delete process.env.TC_STAFF_ONLY
      delete process.env.TC_CONNECTOR_KEY
      for (const s of ['maple', 'cedar']) rmSync(`${temp}/${s}.providers`, { force: true })
    }
  })
}
