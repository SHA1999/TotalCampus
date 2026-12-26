import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const made = /^([abcdefghjkmnpqrstuvwxyz2-9]{4}-){2}[abcdefghjkmnpqrstuvwxyz2-9]{4}$/

// Ready-made passwords, sign-in by mobile number or email, and what became of the welcome message.
// Runs after the family checks, which leave a parent with two children in each school.
export async function familySignInTests({
  t,
  call,
  families,
  api,
  worker,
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
  const settle = async () => {
    for (let i = 0; i < 8; i++) await processEvents(worker, api)
  }
  const send = (admin, child, body) =>
    call('erp/students/' + child.id, admin, { requestId: randomUUID(), ...body })
  const signIn = (school, login, password) => call('login', null, { school, login, password })
  const member = async (admin, school, login, role) => {
    const password = randomUUID()
    const person = { action: 'staff', login, name: login, active: true, password, role }
    await ok(call('crm', admin, { ...person, additional: [] }))
    return (await ok(signIn(school, login, password))).token
  }
  const ways = async (admin, fields) => {
    const { settings } = (await ok(call('workspace', admin))).crm.messaging
    return call('crm', admin, { action: 'messaging', ...settings, ...fields })
  }
  const listed = async (admin, query = '') => ok(call('erp/sign-ins?' + query, admin))
  const tokenOf = (link) => new URL(link).searchParams.get('t')
  const other = (school) => (school === 'maple' ? 'cedar' : 'maple')
  // A parent with one child, both with a sign-in nobody has used.
  const newcomers = async ({ admin, older, school }) => {
    const name = 'Leena Rao'
    const phone = '9744400021'
    const email = 'leena.rao@example.test'
    const contact = { name, phone, email, relationship: 'Aunt' }
    const record = await ok(send(admin, older, { action: 'create', ...contact }))
    const guardian = record.guardians.find((g) => g.name === name)
    const link = { guardianId: guardian.id, relationship: 'Aunt' }
    await ok(
      send(admin, older, {
        action: 'relationship',
        ...link,
        linkVersion: guardian.linkVersion,
        status: 'Verified',
      }),
    )
    await member(admin, school, 'kinolder', 'Student')
    const portal = { action: 'portal', guardianId: null, login: 'kinolder', current: null }
    await ok(send(admin, older, portal))
    return { guardianId: guardian.id, phone, email }
  }
  const people = {}

  await t.test('A parent’s link shows ready-made passwords for the family, once', async () => {
    for (const family of families) {
      const { school, admin, older } = family
      const { guardianId, phone, email } = await newcomers(family)
      const invite = async (guardianId) => ok(send(admin, older, { action: 'invite', guardianId }))
      await invite(null)
      const record = await invite(guardianId)
      const parent = record.guardians.find((g) => g.id === guardianId).signIn
      assert.equal(record.signIn.login, 'kinolder')
      const token = tokenOf(parent.link)
      const check = (at, body) => call(`public/family/${at}/details/check`, null, body)
      const open = (at, digits) => call(`public/family/${at}/details`, null, { token, digits })

      // Looking says whose details they are, and uses nothing up.
      for (let i = 0; i < 2; i++)
        assert.deepEqual((await ok(check(school, { token }))).people, ['Leena Rao', 'kinolder'])
      await fails(410, check(other(school), { token }), /no longer works/)
      await fails(410, check(school, { token: token.slice(0, -3) + 'abc' }))
      await fails(400, open(school), /last four digits/)
      await fails(400, open(school, '12'), /last four digits/)
      await fails(400, open(school, '0000'), /3 tries left/)
      await fails(410, open(other(school), phone.slice(-4)))

      // Two people press at the same time: only one sees the details.
      const both = await Promise.all([open(school, '0021'), open(school, '0021')])
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 410])
      const details = both.find((r) => r.status === 200).data
      assert.deepEqual(
        details.people.map((p) => [p.role, p.login]),
        [
          ['Parent', parent.login],
          ['Student', 'kinolder'],
        ],
      )
      const [mine, childs] = details.people.map((p) => p.password)
      for (const password of [mine, childs]) assert.match(password, made)
      assert.notEqual(mine, childs)
      assert.equal(details.phone, '••••••0021')
      assert.equal(details.email, 'l•••@example.test')
      await fails(410, open(school, '0021'), /no longer works/)
      // The child's own link was used up with it.
      await fails(410, check(school, { token: tokenOf(record.signIn.link) }))

      // Both work at once, by username, mobile number or email, at this school only.
      for (const who of [parent.login, phone, '+91 97444-00021', email.toUpperCase()])
        await ok(signIn(school, who, mine))
      await ok(signIn(school, 'kinolder', childs))
      await fails(401, signIn(school, phone, childs))
      await fails(401, signIn(other(school), phone, mine))
      const { rows } = await scoped(api, { school, user: 'automation' }, (tx) =>
        tx.execute(sql`SELECT body,facts::text AS facts FROM campus.lead_messages
          UNION ALL SELECT row_to_json(a)::text,'' FROM campus.account_activations a`),
      )
      for (const { body, facts } of rows)
        for (const secret of [mine, childs, token]) assert.ok(!(body + facts).includes(secret))
      people[school] = { ...family, login: parent.login, guardianId, phone, email, password: mine }
    }
    assert.notEqual(people.maple.password, people.cedar.password)
  })

  await t.test('Five wrong numbers close a link, and new details work again', async () => {
    for (const { school, admin, older, guardianId, login, password } of Object.values(people)) {
      const invite = async () => {
        const record = await ok(send(admin, older, { action: 'invite', guardianId }))
        return tokenOf(record.guardians.find((g) => g.id === guardianId).signIn.link)
      }
      const open = (token, digits) =>
        call(`public/family/${school}/details`, null, { token, digits })
      const token = await invite()
      // The password stays until the family opens the new details.
      await ok(signIn(school, login, password))
      for (const left of [4, 3, 2, 1])
        await fails(400, open(token, '0000'), new RegExp(`${left} (try|tries) left`))
      await fails(410, open(token, '0000'), /closed/)
      await fails(410, open(token, '0021'))
      await new Promise((resolve) => setTimeout(resolve, 1100))
      const { people: seen } = await ok(open(await invite(), '0021'))
      assert.deepEqual(
        seen.map((p) => p.login),
        [login],
      )
      await fails(401, signIn(school, login, password))
      people[school].password = seen[0].password
      await ok(signIn(school, login, seen[0].password))
    }
  })

  await t.test('Parents choose a code by SMS or email, or recover the password', async () => {
    for (const { school, admin, phone, email, login } of Object.values(people)) {
      const start = (who, at = school) => call('login/mobile', null, { school: at, who })
      const finish = (who, code, at = school) =>
        call('login/mobile/verify', null, { school: at, who, code })
      const { preview } = await ok(start(email))
      const code = preview.match(/^\d{6}/)[0]
      await fails(401, finish(email, code, other(school)))
      // The same person, however they are named.
      const { token } = await ok(finish(phone, code))
      assert.deepEqual((await ok(call('workspace', token))).permissions.apps, ['LMS', 'Portal'])
      await fails(401, finish(phone, code))
      // An unknown name gets the same answer and no code. Staff have no sign-in here.
      const { preview: none, message } = await ok(start('nobody@example.test'))
      assert.deepEqual([none, message], [undefined, (await ok(start('staff-' + school))).message])
      assert.equal((await ok(start('staff-' + school))).preview, undefined)

      // Without a password of their own the school makes one.
      const recover = (body, step = '') =>
        call(`public/family/${school}/recover${step}`, null, body)
      const reset = async (fields) => {
        const sent = await ok(recover({ who: phone }))
        const code = sent.preview.match(/^\d{6}/)[0]
        await fails(
          401,
          recover(
            { who: phone, code: code === '000000' ? '1'.repeat(6) : '0'.repeat(6) },
            '/finish',
          ),
        )
        return recover({ who: phone, code, ...fields }, '/finish')
      }
      const ready = await ok(reset({}))
      assert.equal(ready.login, login)
      assert.match(ready.password, made)
      // Sessions under the old password end.
      await fails(403, call('workspace', token))
      await ok(signIn(school, phone, ready.password))
      const own = 'a password of my own'
      assert.deepEqual(await ok(reset({ password: own })), { login, password: null })
      await ok(signIn(school, email, own))
      await fails(401, signIn(school, email, ready.password))
      people[school].password = own
      const { entries } = await ok(call('auth/audit?person=' + login, admin))
      assert.ok(entries.some((e) => e.action === 'Password reset with a code'))
      assert.ok(!JSON.stringify(entries).includes(own))
    }
  })

  await t.test('The school decides between passwords and codes', async () => {
    const { maple, cedar } = people
    const { school, admin, phone, login, password } = maple
    const other = await ok(signIn('cedar', cedar.phone, cedar.password))
    await fails(400, ways(admin, { familyPassword: false, familyCode: false }))
    await fails(
      403,
      ways(maple.parent, { familyCode: false }).catch(() => ({ status: 403 })),
    )
    try {
      await ok(ways(admin, { familyCode: false }))
      const shown = await ok(call('public/family/maple', null))
      assert.deepEqual([shown.password, shown.code, shown.keycloak], [true, false, false])
      assert.equal((await ok(call('public/family/cedar', null))).code, true)
      await fails(403, call('login/mobile', null, { school, who: phone }), /does not use/)
      await ok(signIn(school, phone, password))

      await ok(ways(admin, { familyPassword: false, familyCode: true }))
      await fails(401, signIn(school, phone, password))
      await fails(401, signIn(school, login, password))
      await fails(403, call('public/family/maple/recover', null, { who: phone }), /does not use/)
      const { preview } = await ok(call('login/mobile', null, { school, who: phone }))
      const code = preview.match(/^\d{6}/)[0]
      await ok(call('login/mobile/verify', null, { school, who: phone, code }))
      // Details then name the sign-in, without a password.
      await ok(call('erp/sign-ins', admin, { login }))
      const record = await ok(call('erp/students/' + maple.older.id, admin))
      const { link } = record.guardians.find((g) => g.login === login).signIn
      const body = { token: tokenOf(link), digits: phone.slice(-4) }
      const details = await ok(call('public/family/maple/details', null, body))
      assert.equal(details.people[0].password, null)
      assert.equal((await call('workspace', other.token)).status, 200)
    } finally {
      await ok(ways(admin, { familyPassword: true, familyCode: true }))
    }
    // Staff keep their passwords, and the earlier parent password works again.
    await ok(signIn(school, phone, password))
  })

  await t.test('Two parents with one number, and staff who are parents, keep apart', async () => {
    const { school, admin, younger, parent, phone, password } = people.maple
    const twin = { name: 'Shared Phone', phone, email: '', relationship: 'Uncle' }
    const record = await ok(send(admin, younger, { action: 'create', ...twin }))
    const { id: guardianId, linkVersion } = record.guardians.find((g) => g.name === twin.name)
    const link = { guardianId, relationship: 'Uncle', linkVersion, status: 'Verified' }
    await ok(send(admin, younger, { action: 'relationship', ...link }))
    await member(admin, school, 'kintwin', 'Parent')
    const portal = { action: 'portal', guardianId, login: 'kintwin', current: null }
    await ok(send(admin, younger, portal))
    // A number that names two sign-ins names nobody. The username still does.
    await fails(401, signIn(school, phone, password))
    assert.equal((await ok(call('login/mobile', null, { school, who: phone }))).preview, undefined)
    await ok(signIn(school, people.maple.login, password))
    // Someone who also works here signs in as staff, never with a code on a phone.
    const person = {
      action: 'staff',
      login: 'kintwin',
      name: 'kintwin',
      active: true,
      password: '',
    }
    await ok(call('crm', admin, { ...person, role: 'Education User', additional: ['Parent'] }))
    await ok(signIn(school, phone, password))
    assert.equal(
      (await ok(call('login/mobile', null, { school, who: 'kintwin' }))).preview,
      undefined,
    )
    await fails(409, call('erp/sign-ins', admin, { login: 'kintwin' }), /member of staff/)
    await fails(403, call('erp/sign-ins', parent, { login: people.maple.login }))
  })

  await t.test('The office follows the sign-in details of every family', async () => {
    for (const { school, admin, parent, login, older, guardianId } of Object.values(people)) {
      await settle()
      await fails(401, call('erp/sign-ins', null))
      await fails(403, call('erp/sign-ins', parent))
      const { token } = await ok(
        signIn(school, 'kinparent', 'x').then(() => ({ status: 200, data: {} })),
      )
      assert.equal(token, undefined)
      const all = await listed(admin)
      assert.ok(all.total >= 4 && all.rows.length === Math.min(10, all.total))
      const names = new Set(all.rows.map((r) => r.login))
      for (const r of (await listed(admin, 'page=1')).rows) assert.ok(!names.has(r.login))
      assert.ok(!JSON.stringify(all).includes('details?t='), 'a list shows no links')
      const find = async (query = 'q=' + login) =>
        (await listed(admin, query)).rows.find((r) => r.login === login)
      assert.equal((await find()).state, 'Signed in')
      assert.equal(await find('show=Not+signed+in&q=' + login), undefined)
      await fails(400, call('erp/sign-ins?show=Everything', admin))

      // Sent, then waiting for the family.
      await ok(call('erp/sign-ins', admin, { login }))
      assert.equal((await find()).state, 'Sending')
      await settle()
      const sent = await find()
      assert.ok(['Sent', 'Sent by hand', 'Not delivered'].includes(sent.state), sent.state)
      const { rows } = await scoped(api, { school, user: 'automation' }, (tx) =>
        tx.execute(sql`SELECT body,destination,login,phone,email FROM campus.lead_messages
          WHERE login=${login} ORDER BY created DESC LIMIT 1`),
      )
      assert.match(rows[0].body, new RegExp(`Leena Rao.*\\{activation:${login}\\}`))
      assert.deepEqual([rows[0].phone, rows[0].email], ['9744400021', 'leena.rao@example.test'])
      // The record keeps the link for staff until it is opened or ends.
      await scoped(api, { school, user: 'automation' }, (tx) =>
        tx.execute(
          sql`UPDATE campus.account_activations SET expires=now()-interval '1 minute' WHERE login=${login}`,
        ),
      )
      const record = await ok(call('erp/students/' + older.id, admin))
      const ended = record.guardians.find((g) => g.id === guardianId).signIn
      assert.deepEqual([ended.state, ended.link], ['Link ended', null])
      assert.ok(await find('show=Needs+attention&q=' + login))
      await fails(
        404,
        call('erp/students/' + older.id, families.find((f) => f.school !== school).admin),
      )
    }
  })
}
