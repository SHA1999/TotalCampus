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
    const mail = (id, from, subject, headers = {}) =>
      box.unshift({
        id,
        internalDate: String(Date.now() - 3_600_000),
        payload: {
          mimeType: 'text/plain',
          body: { data: Buffer.from('Hello, about ' + subject).toString('base64url') },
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
      const id = u.pathname.split('/messages/')[1]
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
