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
}
