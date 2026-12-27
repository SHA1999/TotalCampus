import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

// Sign-in, sessions, lockout, two-step codes, mobile codes and the audit log.
export async function securityTests({ t, call, read, a, b, db, scoped, sql, totp }) {
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise, message) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    if (message) assert.match(result.data.message, message)
    return result.data
  }
  const member = async (admin, school, login, role, password = randomUUID()) => {
    await ok(
      call('crm', admin, {
        action: 'staff',
        login,
        name: login + ' name',
        active: true,
        password,
        role,
      }),
    )
    return { school, login, password }
  }
  const signIn = async (person) => (await ok(call('login', null, person))).token
  const audit = async (token, query = '') => (await ok(call('auth/audit' + query, token))).entries
  const step = () => Math.floor(Date.now() / 30000)
  // Waits for a fresh 30 second step so a code is not refused as a replay.
  const freshCode = async (secret, used) => {
    while (step() === used) await new Promise((r) => setTimeout(r, 500))
    return { code: totp(secret, step()), step: step() }
  }

  await t.test('A password sign-in opens a session that sign-out ends', async () => {
    const person = await member(a, 'maple', 'secclerk', 'Viewer')
    const token = await signIn(person)
    const other = await signIn(person)
    const mine = await ok(call('auth/security', token))
    assert.equal(mine.login, 'secclerk')
    assert.equal(mine.sessions.length, 2)
    assert.equal(mine.sessions.filter((s) => s.current).length, 1)
    assert.equal(mine.sessions[0].method, 'Password')
    await ok(call('auth/logout', token, {}))
    await fails(401, call('workspace', token), /renew your session/)
    await ok(call('workspace', other))
    // A session from another login, or a tampered token, is refused.
    const parts = other.split('.')
    parts[5] = randomUUID()
    await fails(401, call('workspace', parts.join('.')))
    await fails(401, call('workspace', other.replace('maple', 'cedar')))
    await ok(call('auth/sessions/end-others', await signIn(person), {}))
    await fails(401, call('workspace', other))
  })

  await t.test('Requests sent together do not wait for each other to renew a session', async () => {
    const token = await signIn(await member(a, 'maple', 'secscreen', 'Viewer'))
    const id = token.split('.')[5]
    const as = (op) => scoped(db, { school: 'maple', user: 'secscreen' }, op)
    const old = sql`UPDATE campus.sessions SET seen=now()-interval '2 minutes' WHERE id=${id}`
    assert.equal((await as((tx) => tx.execute(old))).rowCount, 1)
    // One request is still renewing the session. The next one is answered meanwhile.
    await as(async (tx) => {
      await tx.execute(sql`UPDATE campus.sessions SET seen=now() WHERE id=${id}`)
      const late = new Promise((_, no) => setTimeout(no, 5000, Error('It waited.')).unref())
      await ok(Promise.race([call('auth/session', token), late]))
    })
    // Alone, a request renews it.
    await as((tx) => tx.execute(old))
    await ok(call('auth/session', token))
    const seen = sql`SELECT seen>now()-interval '1 minute' AS fresh FROM campus.sessions WHERE id=${id}`
    assert.ok((await as((tx) => tx.execute(seen))).rows[0].fresh)
  })

  await t.test(
    'Five wrong passwords lock a sign-in until an administrator unlocks it',
    async () => {
      const person = await member(a, 'maple', 'seclocked', 'Viewer')
      for (let i = 0; i < 5; i++)
        await fails(
          i < 4 ? 401 : 429,
          call('login', null, { ...person, password: 'wrong password ' + i }),
        )
      // The right password is refused while the lock lasts.
      await fails(429, call('login', null, person), /15 minutes/)
      const entries = await audit(a, '?person=seclocked')
      assert.ok(entries.some((e) => e.action === 'Account locked'))
      assert.ok(entries.filter((e) => e.action === 'Sign-in failed').length >= 4)
      const admin = await ok(call('auth/admin', a))
      assert.ok(admin.accounts.find((x) => x.login === 'seclocked').lockedUntil)
      // Another school's administrator cannot see or unlock it.
      await fails(404, call('auth/accounts/seclocked', b, { change: 'unlock' }))
      assert.equal((await audit(b, '?person=seclocked')).length, 0)
      await ok(call('auth/accounts/seclocked', a, { change: 'unlock' }))
      assert.equal(
        (await ok(call('auth/admin', a))).accounts.find((x) => x.login === 'seclocked').lockedUntil,
        null,
      )
    },
  )

  await t.test(
    'Only administrators read the audit log and end other people’s sessions',
    async () => {
      const viewer = await signIn(await member(a, 'maple', 'secviewer', 'Viewer'))
      await fails(403, call('auth/audit', viewer))
      await fails(403, call('auth/admin', viewer))
      await fails(403, call('auth/accounts/secclerk', viewer, { change: 'endSessions' }))
      const { sessions } = await ok(call('auth/admin', a))
      const target = sessions.find((s) => s.login === 'secviewer')
      assert.ok(target && !target.current)
      await fails(404, call('auth/sessions/' + target.id + '/end', b, {}))
      await ok(call('auth/sessions/' + target.id + '/end', a, {}))
      await fails(401, call('workspace', viewer))
      const ended = (await audit(a, '?category=Account')).find((e) => e.action === 'Session ended')
      assert.equal(ended.subject, 'secviewer')
      assert.equal(ended.actor, 'staff-maple')
      await fails(400, call('auth/audit?category=Nope', a))
    },
  )

  await t.test('Changing a password ends old sessions and needs the current one', async () => {
    const person = await member(a, 'maple', 'secchange', 'Viewer')
    const first = await signIn(person)
    const second = await signIn(person)
    const next = randomUUID()
    await fails(
      400,
      call('auth/password', first, { current: 'not my password', password: next }),
      /current password/,
    )
    await fails(400, call('auth/password', first, { current: person.password, password: 'short' }))
    const { token } = await ok(
      call('auth/password', first, { current: person.password, password: next }),
    )
    await fails(403, call('workspace', second))
    await fails(403, call('workspace', first))
    await ok(call('workspace', token))
    await fails(401, call('login', null, person))
    await signIn({ ...person, password: next })
    const change = (await audit(a, '?person=secchange')).find(
      (e) => e.action === 'Password changed',
    )
    assert.equal(change.actor, 'secchange')
    // An administrator's new password from Team access also ends sessions.
    const latest = await signIn({ ...person, password: next })
    await member(a, 'maple', 'secchange', 'Viewer')
    await fails(403, call('workspace', latest))
  })

  await t.test('Two-step sign-in asks for a code that works once', async () => {
    const person = await member(a, 'maple', 'secadmin', 'Admin')
    let token = await signIn(person)
    await fails(400, call('auth/two-step/setup', token, { current: 'wrong' }))
    const { secret, uri } = await ok(
      call('auth/two-step/setup', token, { current: person.password }),
    )
    assert.match(uri, /^otpauth:\/\/totp\/CampusWeave%3Asecadmin%40maple\?secret=/)
    assert.equal(new URL(uri).searchParams.get('issuer'), 'CampusWeave')
    assert.equal((await ok(call('auth/security', token))).pendingTwoStep, true)
    await fails(
      400,
      call('auth/two-step/enable', token, {
        code: '000000' === totp(secret, step()) ? '111111' : '000000',
      }),
    )
    const first = await freshCode(secret)
    const { recoveryCodes } = await ok(call('auth/two-step/enable', token, { code: first.code }))
    assert.equal(recoveryCodes.length, 8)
    assert.equal((await ok(call('auth/security', token))).twoStep, true)

    const { challenge } = await ok(call('login', null, person))
    assert.ok(challenge && !(await ok(call('login', null, person))).token)
    await fails(401, call('login/code', null, { challenge: challenge + 'x', code: '123456' }))
    const second = await freshCode(secret, first.step)
    token = (await ok(call('login/code', null, { challenge, code: second.code }))).token
    await ok(call('workspace', token))
    await fails(401, call('login/code', null, { challenge, code: second.code }), /not correct/)
    const recovery = (
      await ok(call('login/code', null, { challenge, code: recoveryCodes[0].toUpperCase() }))
    ).token
    await ok(call('workspace', recovery))
    await fails(401, call('login/code', null, { challenge, code: recoveryCodes[0] }))
    assert.equal((await ok(call('auth/security', token))).recoveryCodesLeft, 7)
    const methods = (await ok(call('auth/security', token))).sessions.map((s) => s.method)
    assert.ok(methods.includes('Password and code'))
    // The secret is stored sealed, never as the base32 text.
    const sealed = await scoped(db, { school: 'maple', user: 'secadmin' }, (tx) =>
      tx.execute(sql`SELECT totp_secret FROM campus.memberships`),
    )
    assert.ok(!String(sealed.rows[0].totp_secret).includes(secret))
    // An administrator can reset it for someone else, but not for themselves.
    await fails(400, call('auth/accounts/secadmin', token, { change: 'resetTwoStep' }))
    await ok(call('auth/accounts/secadmin', a, { change: 'resetTwoStep' }))
    assert.ok((await ok(call('login', null, person))).token)
    const audited = (await audit(a, '?person=secadmin')).map((e) => e.action)
    for (const action of ['Two-step sign-in turned on', 'Recovery code used'])
      assert.ok(audited.includes(action), action)
  })

  await t.test('A parent signs in with a code sent to their verified mobile', async () => {
    // A guardian record with a mobile number, verified and linked to a parent sign-in.
    const student = (await read(a)).students.find((s) => s.studentId)
    const parent = await member(a, 'maple', 'secparent', 'Parent')
    const change = (body) =>
      ok(call('erp/students/' + student.studentId, a, { requestId: randomUUID(), ...body }))
    const created = await change({
      action: 'create',
      name: 'Mobile Guardian',
      phone: '+91 98765 43011',
      email: '',
      relationship: 'Father',
    })
    assert.ok(created.guardians.some((g) => g.name === 'Mobile Guardian'))
    const record = await ok(call('erp/students/' + student.studentId, a))
    const guardian = record.guardians.find((g) => g.name === 'Mobile Guardian')
    const phone = '9876543011'
    await fails(400, call('login/mobile', null, { school: 'maple', who: '+' }))
    // Not verified yet: the reply looks the same and nothing is sent.
    const quiet = await ok(call('login/mobile', null, { school: 'maple', who: phone }))
    assert.equal(quiet.preview, undefined)
    await change({
      action: 'relationship',
      guardianId: guardian.id,
      relationship: 'Father',
      linkVersion: guardian.linkVersion,
      status: 'Verified',
    })
    await change({ action: 'portal', guardianId: guardian.id, login: 'secparent', current: null })
    // The same number means nothing at the other school.
    assert.equal(
      await ok(call('login/mobile', null, { school: 'cedar', who: phone })).preview,
      undefined,
    )
    const sent = await ok(call('login/mobile', null, { school: 'maple', who: '+91 98765-43011' }))
    const code = sent.preview.match(/^\d{6}/)[0]
    const wrong = code === '000000' ? '000001' : '000000'
    await fails(401, call('login/mobile/verify', null, { school: 'cedar', who: phone, code }))
    await fails(
      401,
      call('login/mobile/verify', null, { school: 'maple', who: phone, code: wrong }),
    )
    const { token } = await ok(
      call('login/mobile/verify', null, { school: 'maple', who: phone, code }),
    )
    assert.deepEqual((await read(token)).permissions.apps, ['LMS', 'Portal'])
    await fails(401, call('login/mobile/verify', null, { school: 'maple', who: phone, code }))
    // Family sign-ins cannot turn on two-step sign-in or read the audit log.
    await fails(403, call('auth/audit', token))
    await fails(403, call('auth/two-step/setup', token, { current: parent.password }))
    // Codes are limited to three in 15 minutes, and the reply does not say so.
    for (let i = 0; i < 2; i++)
      assert.ok((await ok(call('login/mobile', null, { school: 'maple', who: phone }))).preview)
    assert.equal(
      (await ok(call('login/mobile', null, { school: 'maple', who: phone }))).preview,
      undefined,
    )
    await fails(429, call('login/mobile', null, { school: 'maple', who: phone }))
    const stored = await scoped(db, { school: 'maple', user: 'secparent' }, (tx) =>
      tx.execute(sql`SELECT code_hash FROM campus.sign_in_codes`),
    )
    assert.ok(stored.rows.every((r) => r.code_hash !== code && /^[0-9a-f]{64}$/.test(r.code_hash)))
  })

  await t.test('A reset code sent to the recovery mobile sets a new password', async () => {
    const person = await member(a, 'maple', 'secreset', 'Viewer')
    const token = await signIn(person)
    const none = await ok(call('password/reset', null, { school: 'maple', login: 'secreset' }))
    assert.equal(none.preview, undefined)
    await ok(call('auth/recovery-phone', token, { current: person.password, phone: '9123400022' }))
    assert.equal((await ok(call('auth/security', token))).recoveryPhone, '••••••0022')
    const sent = await ok(call('password/reset', null, { school: 'maple', login: 'secreset' }))
    const code = sent.preview.match(/^\d{6}/)[0]
    const password = randomUUID()
    await fails(
      401,
      call('password/reset/finish', null, { school: 'cedar', login: 'secreset', code, password }),
    )
    await ok(
      call('password/reset/finish', null, { school: 'maple', login: 'secreset', code, password }),
    )
    await fails(403, call('workspace', token))
    await fails(401, call('login', null, person))
    await signIn({ ...person, password })
    await fails(
      401,
      call('password/reset/finish', null, { school: 'maple', login: 'secreset', code, password }),
    )
    // The same username at the other school is a different account.
    assert.equal(
      (await ok(call('password/reset', null, { school: 'cedar', login: 'secreset' }))).preview,
      undefined,
    )
  })

  await t.test('Record changes are logged without secrets', async () => {
    const entries = await audit(a, '?category=Record&person=staff-maple')
    const created = entries.find((e) => e.entity === 'memberships' && e.record === 'secreset')
    assert.ok(created)
    assert.equal(created.action, 'Created')
    assert.equal(created.detail.display_name, 'secreset name')
    for (const e of entries)
      assert.ok(!JSON.stringify(e.detail).match(/password_hash|totp_secret|recovery_codes/))
    const guardian = entries.find(
      (e) => e.entity === 'guardians' && e.detail.name === 'Mobile Guardian',
    )
    assert.ok(guardian)
    // Paging returns older entries only.
    const all = await ok(call('auth/audit', a))
    assert.equal(all.entries.length, 50)
    assert.ok(all.more)
    const older = await ok(call('auth/audit?before=' + all.entries.at(-1).id, a))
    const newestFirst = [...all.entries, ...older.entries]
    assert.equal(new Set(newestFirst.map((e) => e.id)).size, newestFirst.length)
    assert.ok(newestFirst.every((e, i) => !i || e.at <= newestFirst[i - 1].at))
    // An event copied in late, as Keycloak's are, takes its place by time on whichever page that is.
    const seventh = older.entries[6]
    await scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) =>
      tx.execute(
        sql`SELECT campus.audit_keycloak('late-event',${seventh.at}::timestamptz-interval '1 microsecond','Late event','{}'::jsonb)`,
      ),
    )
    assert.ok((await audit(a)).every((e) => e.action !== 'Late event'))
    const again = await audit(a, '?before=' + all.entries.at(-1).id)
    assert.ok(again.findIndex((e) => e.action === 'Late event') >= 6)
    assert.ok(again.every((e, i) => !i || e.at <= again[i - 1].at))
    // Cedar sees none of Maple's entries, and the API role cannot change or remove any.
    assert.ok((await audit(b)).every((e) => !['secreset', 'secparent'].includes(e.record)))
    for (const statement of [
      sql`UPDATE campus.audit_log SET action='x'`,
      sql`DELETE FROM campus.audit_log`,
      sql`INSERT INTO campus.audit_log(school_id,category,action) VALUES ('maple','Record','x')`,
      sql`SELECT campus.audit_event('Record','x',NULL,'{}'::jsonb)`,
    ])
      await assert.rejects(
        scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) => tx.execute(statement)),
      )
  })

  await t.test('Only a school admin downloads the audit log, and each time is logged', async () => {
    const from = (token, address, body = {}) =>
      call('auth/audit/download', token, body, 'POST', { 'x-forwarded-for': address })
    const crmAdmin = await signIn(await member(a, 'maple', 'seccrmadmin', 'CRM Admin'))
    await fails(403, from(crmAdmin, '203.0.113.9'))
    await fails(400, from(a, '203.0.113.9', { category: 'Nothing' }))
    const all = await ok(from(a, '203.0.113.9'))
    // Everything that matches, not only the 50 on screen.
    assert.ok(all.entries.length > 50)
    await ok(from(a, '2001:db8::7', { category: 'Account', person: 'staff-maple' }))
    const [second, first] = await audit(a, '?category=Download')
    assert.deepEqual(
      [first.entity, first.actor, first.ip, first.detail.rows],
      ['Audit log', 'staff-maple', '203.0.113.9', all.entries.length],
    )
    assert.deepEqual(
      [second.ip, second.detail.filters],
      ['2001:db8::7', 'Account, username staff-maple'],
    )
    // The database refuses the wrong role and an unknown kind by itself.
    for (const [user, kind] of [
      ['seccrmadmin', 'Audit log'],
      ['staff-maple', 'Anything'],
    ])
      await assert.rejects(
        scoped(db, { school: 'maple', user }, (tx) =>
          tx.execute(sql`SELECT campus.log_download(${kind},1,'',NULL)`),
        ),
      )
  })

  await t.test('Turning the demo selector off requires a real sign-in', async () => {
    const health = await ok(call('health'))
    assert.equal(health.demo, true)
    process.env.TC_DEMO_SELECTOR = '0'
    try {
      assert.equal((await ok(call('health'))).demo, false)
      await fails(403, call('demo', null, { school: 'maple' }))
    } finally {
      delete process.env.TC_DEMO_SELECTOR
    }
    assert.ok((await ok(call('demo', null, { school: 'maple' }))).token)
  })
}
