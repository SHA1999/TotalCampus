import assert from 'node:assert/strict'
import { createHmac, randomUUID } from 'node:crypto'
import { globSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import pg from 'pg'
import { readAll } from '../records.mjs'
import { accessSeconds, bearer, visitor } from './stack.mjs'

export const password = 'Sample-passphrase-123'
const temporary = 'Temporary-passphrase-1'
const uuid = '00000000-0000-4000-8000-000000000000'

// Routes that need no session on purpose: a signature, a one-time link or public admission forms.
const openRoutes = [
  /^GET \/health$/,
  /^(GET|POST) \/public\//,
  /^(GET|POST) \/hooks\//,
  /^GET \/auth\/oidc\/(login|callback)$/,
  /^POST \/auth\/oidc\/(logout|backchannel)$/,
  // Keycloak asks our page for families, with a secret of its own.
  /^GET \/auth\/family\/(authorize|staff|keys)$/,
  /^POST \/auth\/family\/token$/,
  /^GET \/learning\/media\//,
  // The phone app: a sealed cookie and a one-time code with its proof.
  /^GET \/auth\/app\/(login|callback)$/,
  /^POST \/auth\/app\/token$/,
  // A server joins the owner portal with a one-time code. After that it signs its requests.
  /^POST \/fleet\/join$/,
  /^GET \/fleet\/install.sh$/,
]
export function routes() {
  const found = []
  for (const file of globSync('apps/api/src/*.controller.ts')) {
    const source = readFileSync(file, 'utf8')
    let prefix = ''
    for (const [, controller, base, method, path] of source.matchAll(
      /@(Controller)\((?:'([^']*)')?\)|@(Get|Post|Put|Patch|Delete)\((?:'([^']*)')?\)/g,
    )) {
      if (controller) prefix = base ? '/' + base : ''
      else found.push(method.toUpperCase() + ' ' + prefix + (path ? '/' + path : ''))
    }
  }
  return found
}

const staff = (login, name, roles, extra = {}) => ({
  action: 'staff',
  login,
  name,
  role: roles[0],
  additional: roles.slice(1),
  active: true,
  password: '',
  ...extra,
})
// Creates a member in Team access and finishes their first sign-in.
export async function addMember(stack, admin, login, name, roles, school = 'maple') {
  // Families keep the password they are given. Everyone else chooses their own.
  const family = roles.every((r) => r === 'Parent' || r === 'Student')
  const given = family ? password : temporary
  const saved = await admin.call('crm', staff(login, name, roles, { password: given }))
  assert.equal(saved.status, 201, JSON.stringify(saved.data))
  const username = login + '@' + school
  if (family) {
    assert.match((await visitor(stack).signIn(username, password)).location ?? '', /\/$/)
    return username
  }
  assert.deepEqual(await visitor(stack).signIn(username, temporary), { mustChange: true })
  const opened = await visitor(stack).signIn(username, temporary, { next: password })
  assert.match(opened.location ?? '', /\/$/)
  return username
}

export async function signInAdmin(stack) {
  const admin = visitor(stack)
  await admin.signIn('staff-maple@maple', stack.accounts['staff-maple@maple'])
  return admin
}
export async function addMembers(stack, admin) {
  return {
    teacher: await addMember(stack, admin, 'asha', 'Asha Teacher', ['Education User']),
    accounts: await addMember(stack, admin, 'bala', 'Bala Accounts', ['Accounts User']),
    parent: await addMember(stack, admin, 'charu', 'Charu Parent', ['Parent']),
    hr: await addMember(stack, admin, 'dev', 'Dev People', ['HR Manager', 'Employee']),
  }
}

async function created(promise) {
  const { status, data } = await promise
  assert.ok([200, 201].includes(status), JSON.stringify(data))
  return data
}
// A student and a parent with new sign-ins. Returns the parent's, and the link to the details of both.
export async function addFamily(admin, { student, guardian, phone, email, login }) {
  const row = { student, birthDate: '2016-06-15', grade: 'Class 5', guardian, phone, email }
  const { data: branches } = await admin.call('school/branches')
  const [branch, second] = branches.filter((x) => x.active)
  const rows = [{ ...row, relationship: 'Mother', ...(second && { branch: branch.name }) }]
  const batch = { kind: 'students', rows, commit: true, requestId: randomUUID() }
  await created(admin.call('imports', batch))
  const found = await created(admin.call('students?q=' + encodeURIComponent(student)))
  const path = 'erp/students/' + found.rows[0].studentId
  const change = (body) => created(admin.call(path, { requestId: randomUUID(), ...body }))
  const [{ id: guardianId, linkVersion, status }] = (await created(admin.call(path))).guardians
  const link = { guardianId, relationship: 'Mother', linkVersion, status: 'Verified' }
  if (status !== 'Verified') await change({ action: 'relationship', ...link })
  await created(admin.call('crm', staff(login, student, ['Student'], { password })))
  await change({ action: 'portal', guardianId: null, login, current: null })
  await change({ action: 'invite', guardianId: null })
  const { guardians } = await change({ action: 'invite', guardianId })
  return { login: guardians[0].login, link: guardians[0].signIn.link }
}

export async function apiChecks(t, stack) {
  const admin = visitor(stack)
  const call = bearer(stack)
  const { accounts, settings } = stack
  const find = async (username) =>
    (await stack.admin('GET', '/users?exact=true&username=' + username))[0]
  const held = (id, rest = '') => `/users/${id}/role-mappings/clients/${settings.apiClient}${rest}`
  const signsIn = async (username, secret = password) =>
    assert.match((await visitor(stack).signIn(username, secret)).location ?? '', /:\d+\/$/)

  await t.test('Every route refuses a caller without a session', async () => {
    const all = routes()
    assert.ok(all.length > 200)
    for (const route of all) {
      if (openRoutes.some((r) => r.test(route))) continue
      const [method, path] = route.split(' ')
      const response = await fetch(stack.api + path.replaceAll(/:\w+/g, uuid), {
        method,
        headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : '{}',
      })
      assert.equal(response.status, 401, route)
    }
  })

  await t.test(
    'Sign-in sets an HttpOnly cookie and returns to a page on this address',
    async () => {
      const result = await admin.signIn('staff-maple@maple', accounts['staff-maple@maple'], {
        back: '/erp/students?class=5',
      })
      assert.equal(result.location, settings.apps.web.origin + '/erp/students?class=5')
      const cookie = result.setCookie.find((c) => c.startsWith('tc_session_web='))
      assert.match(cookie, /HttpOnly/)
      assert.match(cookie, /SameSite=Lax/)
      const { status, data } = await admin.call('auth/session')
      assert.equal(status, 200)
      assert.deepEqual([data.school, data.login], ['maple', 'staff-maple'])
      for (const back of ['//evil.example', 'https://evil.example', '/\\evil.example', '/api/x']) {
        const outcome = await visitor(stack).signIn(
          'staff-cedar@cedar',
          accounts['staff-cedar@cedar'],
          { back },
        )
        assert.equal(outcome.location, settings.apps.web.origin + '/', back)
      }
    },
  )

  await t.test('A cookie cannot be used from another site', async () => {
    const post = async (headers) =>
      (
        await admin.visit('/auth/sessions/end-others', {
          method: 'POST',
          body: '{}',
          headers: { 'Content-Type': 'application/json', ...headers },
        })
      ).status
    assert.equal(await post({}), 403)
    assert.equal(await post({ 'x-campus-request': '1', origin: 'https://evil.example' }), 403)
    assert.equal(await post({ 'x-campus-request': '1', origin: settings.apps.web.origin }), 201)
  })

  await t.test(
    'The built-in sign-in stays closed, even for a signed-in administrator',
    async () => {
      const closed = routes().filter((r) =>
        /^POST \/((demo|login)\b|password|auth\/(logout|password|recovery-phone|two-step))/.test(r),
      )
      assert.ok(closed.length >= 8, closed.join())
      for (const route of closed)
        assert.equal((await admin.call(route.slice(6), { school: 'cedar' })).status, 403, route)
    },
  )

  let users
  await t.test('Team access creates Keycloak accounts with the chosen roles', async () => {
    users = await addMembers(stack, admin)
    const roles = await stack.admin('GET', held((await find('dev@maple')).id))
    assert.deepEqual(roles.map((r) => r.name).sort(), ['Employee', 'HR Manager'])
  })

  await t.test('Each role opens only its own part of the API', async () => {
    const expected = {
      teacher: {
        apps: ['ERP', 'LMS'],
        ok: ['learning/teaching'],
        no: ['hrms/staff', 'auth/admin'],
      },
      accounts: { apps: ['ERP'], ok: ['erp/open-bills?q=aa'], no: ['hrms/staff', 'auth/audit'] },
      parent: { apps: ['LMS', 'Portal'], ok: ['portal'], no: ['hrms/staff', 'erp/certificates'] },
      hr: { apps: ['HRMS'], ok: ['hrms/staff'], no: ['erp/certificates', 'auth/admin'] },
    }
    for (const [who, { apps, ok, no }] of Object.entries(expected)) {
      const { access_token } = await visitor(stack).tokens(users[who], password)
      const session = await call('auth/session', access_token)
      assert.deepEqual(session.data.permissions?.apps, apps, who)
      for (const path of ok) assert.equal((await call(path, access_token)).status, 200, path)
      for (const path of no) assert.equal((await call(path, access_token)).status, 403, path)
      const promote = await call('crm', access_token, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(staff('mallory', 'Mallory', ['Admin'], { password })),
      })
      assert.equal(promote.status, 403, who + ' must not create an administrator')
    }
    assert.equal(await find('mallory@maple'), undefined)
  })

  await t.test('The API refuses forged, foreign and wrong kinds of token', async () => {
    const own = await visitor(stack).tokens(users.teacher, password)
    const [head, body, signature] = own.access_token.split('.')
    const claims = JSON.parse(Buffer.from(body, 'base64url'))
    assert.ok([claims.aud].flat().includes('campus-api'))
    assert.deepEqual(claims.campus_roles, ['Education User'])
    const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const raised = encode({ ...claims, campus_roles: ['Admin'] })
    const none = encode({ alg: 'none', typ: 'JWT' })
    const symmetric = encode({ alg: 'HS256', typ: 'JWT' }) + '.' + raised
    const { web } = settings.apps
    const shell = await visitor(stack).tokens(users.teacher, password, {
      clientId: web.clientId,
      secret: web.secret,
      redirect: web.origin + '/api/auth/oidc/callback',
    })
    const service = await fetch(settings.issuer + '/protocol/openid-connect/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: settings.service.clientId,
        client_secret: settings.service.secret,
      }),
    }).then((r) => r.json())
    const key = readFileSync(stack.home + '/session.key')
    const ticket = ['maple', 'staff-maple', 1, Date.now() + 3600000, 'demo', uuid].join('.')
    const cases = {
      'changed roles': [head, raised, signature].join('.'),
      'no signature': none + '.' + raised + '.',
      'algorithm none with a signature': [none, raised, signature].join('.'),
      'symmetric signature':
        symmetric + '.' + createHmac('sha256', 'key').update(symmetric).digest('base64url'),
      'ID token': own.id_token,
      'refresh token': own.refresh_token,
      'token of the shell client': shell.access_token,
      'service account': service.access_token,
      'internal ticket': ticket + '.' + createHmac('sha256', key).update(ticket).digest('hex'),
      'session cookie as a token': admin.jars.app.get('tc_session_web'),
    }
    for (const [name, token] of Object.entries(cases)) {
      assert.ok(token, name)
      assert.equal((await call('workspace', token)).status, 401, name)
    }
    assert.equal((await call('workspace', own.access_token)).status, 200)
  })

  await t.test('Schools stay apart, also when both use the same username', async () => {
    const read = async (school) => {
      const username = 'admissions@' + school
      const { access_token } = await visitor(stack).tokens(username, accounts[username])
      return readAll(call, access_token)
    }
    const [a, b] = [await read('maple'), await read('cedar')]
    assert.deepEqual([a.school, b.school], ['maple', 'cedar'])
    const ids = new Set(a.enquiries.map((e) => e.id))
    assert.ok(ids.size && b.enquiries.length)
    assert.ok(b.enquiries.every((e) => !ids.has(e.id)))
  })

  await t.test('Cookie sessions renew, and a bare access token expires', async () => {
    const person = visitor(stack)
    await person.signIn(users.teacher, password)
    const token = await visitor(stack).tokens(users.teacher, password)
    const reuse = async () =>
      (await stack.admin('GET', '/events?max=500&type=REFRESH_TOKEN_ERROR')).length
    const before = await reuse()
    // The API renews 30 seconds early. Twelve requests at once must share one renewal.
    await delay((accessSeconds - 25) * 1000)
    const answers = await Promise.all(Array.from({ length: 12 }, () => person.call('auth/session')))
    assert.deepEqual([...new Set(answers.map((r) => r.status))], [200])
    await delay(32000)
    assert.equal((await person.call('auth/session')).status, 200, 'renewed past the first token')
    assert.equal((await call('auth/session', token.access_token)).status, 401, 'expired token')
    assert.equal(await reuse(), before, 'no refresh token was used twice')
  })

  await t.test('Signing out ends every app that shares the sign-in', async () => {
    const shell = visitor(stack)
    await shell.signIn(users.accounts, password)
    // The ERP address has its own client. Keycloak signs the person in without a password.
    const erp = visitor(stack, 'erp')
    const start = await erp.visit('/auth/oidc/login?return=/erp')
    const silent = await fetch(start.headers.get('location'), {
      redirect: 'manual',
      headers: { cookie: [...shell.jars.keycloak].map(([k, v]) => k + '=' + v).join('; ') },
    })
    assert.equal(silent.status, 302, 'no sign-in form')
    await erp.visit('/auth/oidc/callback' + new URL(silent.headers.get('location')).search)
    assert.equal((await erp.call('auth/session')).status, 200)
    const old = shell.jars.app.get('tc_session_web')
    assert.deepEqual(await shell.call('auth/oidc/logout', {}), {
      status: 200,
      data: { ended: true, everywhere: true },
    })
    assert.equal((await erp.call('auth/session')).status, 401)
    shell.jars.app.set('tc_session_web', old)
    assert.equal((await shell.call('auth/session')).status, 401, 'a kept cookie is useless')
  })

  await t.test('Ending a session in Keycloak closes the app at once', async () => {
    const person = visitor(stack)
    await person.signIn(users.hr, password)
    assert.equal((await person.call('hrms/staff')).status, 200)
    await stack.admin('POST', `/users/${(await find(users.hr)).id}/logout`)
    // Well before the access token would need renewing.
    for (let i = 0; i < 16 && (await person.call('hrms/staff')).status === 200; i++)
      await delay(250)
    assert.equal((await person.call('hrms/staff')).status, 401, 'back-channel logout')
    const token = await visitor(stack).tokens(users.hr, password)
    const forged = await fetch(stack.api + '/auth/oidc/backchannel', {
      method: 'POST',
      body: new URLSearchParams({ logout_token: token.access_token }),
    })
    assert.equal(forged.status, 400, 'an access token is not a logout message')
    // An administrator can end a session that a presented token opened.
    const mine = (await call('auth/security', token.access_token)).data.sessions.find(
      (s) => s.current,
    )
    assert.equal(mine.method, 'Access token')
    assert.equal((await admin.call(`auth/sessions/${mine.id}/end`, {})).status, 201)
    assert.equal((await call('auth/session', token.access_token)).status, 401)
  })

  await t.test('Changes made in Keycloak itself can only take access away', async () => {
    const [teacher, hr] = [await find(users.teacher), await find(users.hr)]
    const [one, two] = [visitor(stack), visitor(stack)]
    await one.signIn(users.teacher, password)
    await two.signIn(users.hr, password)
    const roles = await stack.admin('GET', held(teacher.id))
    await stack.admin('DELETE', held(teacher.id), roles)
    await stack.admin('PUT', '/users/' + hr.id, { ...hr, enabled: false })
    await delay((accessSeconds - 28) * 1000)
    assert.equal((await one.call('auth/session')).status, 401, 'role removed')
    assert.equal((await two.call('auth/session')).status, 401, 'account disabled')
    const again = await visitor(stack).signIn(users.teacher, password)
    assert.match(again.location, /\/signed-out\?reason=roles$/)
    // Saving in Team access brings Keycloak back in line.
    const saved = await admin.call('crm', staff('asha', 'Asha Teacher', ['Education User']))
    assert.equal(saved.status, 201)
    await signsIn(users.teacher)
    const available = await stack.admin('GET', held(teacher.id, '/available'))
    const extra = available.filter((r) => r.name === 'Admin')
    await stack.admin('POST', held(teacher.id), extra)
    const raised = await visitor(stack).tokens(users.teacher, password)
    const session = await call('auth/session', raised.access_token)
    assert.deepEqual(session.data.permissions.profiles, ['Education User'], 'no extra rights')
    await stack.admin('DELETE', held(teacher.id), extra)
    await admin.call('crm', staff('dev', 'Dev People', ['HR Manager', 'Employee']))
    await signsIn(users.hr)
  })

  await t.test('Deactivating a member closes access in both places', async () => {
    const person = visitor(stack)
    await person.signIn(users.accounts, password)
    const change = async (active) =>
      (await admin.call('crm', staff('bala', 'Bala Accounts', ['Accounts User'], { active })))
        .status
    assert.equal(await change(false), 201)
    assert.notEqual((await person.call('workspace')).status, 200)
    assert.ok((await visitor(stack).signIn(users.accounts, password)).refused)
    assert.equal(await change(true), 201)
    await signsIn(users.accounts)
  })

  await t.test(
    'Five wrong passwords lock an account until an administrator unlocks it',
    async () => {
      for (let i = 0; i < 5; i++)
        assert.ok((await visitor(stack).signIn(users.parent, 'wrong-password-' + i)).refused)
      assert.ok((await visitor(stack).signIn(users.parent, password)).refused, 'locked')
      const list = await admin.call('auth/admin')
      assert.ok(list.data.accounts.find((a) => a.login === 'charu').lockedUntil)
      const read = () => admin.call('auth/audit?person=charu&category=Sign-in')
      const log = (await read()).data
      const actions = log.entries.map((e) => e.action)
      // Keycloak already holds further tries back after two failures in quick succession.
      const tries = actions.filter((a) => ['Sign-in failed', 'Sign-in blocked'].includes(a))
      assert.ok(tries.length >= 6, actions.join())
      assert.ok(actions.includes('Account locked'), actions.join())
      await delay(3100)
      const names = (entries) => entries.map((e) => e.id).join()
      assert.equal(names((await read()).data.entries), names(log.entries), 'copied once')
      assert.ok(!JSON.stringify(log).includes('wrong-password'))
      assert.equal((await admin.call('auth/accounts/charu', { change: 'unlock' })).status, 201)
      await signsIn(users.parent)
    },
  )

  await t.test('A Keycloak account without a school membership gets nowhere', async () => {
    await stack.admin('POST', '/users', {
      username: 'stranger@maple',
      enabled: true,
      credentials: [{ type: 'password', value: password, temporary: false }],
    })
    const result = await visitor(stack).signIn('stranger@maple', password)
    assert.match(result.location, /\/signed-out\?reason=no-access$/)
    const { access_token } = await visitor(stack).tokens('stranger@maple', password)
    assert.equal((await call('workspace', access_token)).status, 403)
  })

  const open = async (path, body) => {
    const response = await fetch(stack.api + path, {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    })
    return { status: response.status, data: await response.json().catch(() => null) }
  }
  const phone = '9744411101'
  const email = 'farah.example@example.test'
  let parent, pupil
  await t.test('A new parent and student get passwords that work at once', async () => {
    const family = { student: 'Anaya Example', guardian: 'Farah Example', phone, email }
    pupil = 'mgs-2027-000777'
    const made = await addFamily(admin, { ...family, login: pupil })
    parent = made.login
    assert.equal(await find(parent + '@maple'), undefined, 'no account before the link is opened')

    const token = new URL(made.link).searchParams.get('t')
    const see = (school, digits) => open(`/public/family/${school}/details`, { token, digits })
    assert.equal((await see('cedar', '1101')).status, 410)
    assert.equal((await see('maple', '0000')).status, 400)
    const { people } = await created(see('maple', '1101'))
    assert.equal((await see('maple', '1101')).status, 410)
    assert.deepEqual(
      people.map((p) => p.login),
      [parent + '@maple', pupil + '@maple'],
    )
    for (const p of people) {
      await signsIn(p.login, p.password)
      const { id } = await find(p.login)
      const roles = await stack.admin('GET', held(id))
      assert.deepEqual(
        roles.map((r) => r.name),
        [p.role],
      )
      const [identity] = await stack.admin('GET', `/users/${id}/federated-identity`)
      assert.equal(identity.identityProvider, 'family')
    }
    // The password staff typed for the student no longer works.
    assert.ok((await visitor(stack).signIn(pupil + '@maple', password)).refused)
    accounts[parent] = people[0].password
  })

  await t.test('A printed slip gives a student a new password in Keycloak', async () => {
    const { rows } = (await admin.call('students?q=Anaya%20Example')).data
    const students = [rows[0].studentId]
    const { slips } = await created(admin.call('erp/sign-in-slips', { students }))
    const [mine] = slips[0].people
    assert.deepEqual([slips[0].people.length, slips[0].keep], [1, ['Farah Example']])
    assert.equal(mine.login, pupil.toUpperCase() + '@maple')
    await signsIn(pupil + '@maple', mine.password)
    const page = (request) =>
      open('/public/family/maple/password', { request, who: mine.login, password: mine.password })
    const done = await visitor(stack).familySignIn('maple', page)
    assert.ok(done.location, JSON.stringify(done))
    await signsIn(parent + '@maple', accounts[parent])
  })

  await t.test('Families sign in on our page, with a password or a code', async () => {
    const page = (step, body) => (request) =>
      open('/public/family/maple' + step, { request, ...body })
    const secret = accounts[parent]
    for (const who of [phone, email, parent, parent + '@maple']) {
      const guest = visitor(stack)
      const back = '/portal'
      const done = await guest.familySignIn('maple', page('/password', { who, password: secret }), {
        back,
      })
      assert.equal(done.location, settings.apps.web.origin + back, JSON.stringify(done))
      const { data } = await guest.call('auth/session')
      assert.deepEqual([data.school, data.login], ['maple', parent])
      assert.deepEqual((await guest.call('workspace')).data.permissions.apps, ['LMS', 'Portal'])
    }
    const refused = await visitor(stack).familySignIn(
      'maple',
      page('/password', { who: phone, password: 'not-the-password' }),
    )
    assert.equal(refused.status, 401)
    const staffHere = page('/password', {
      who: 'staff-maple',
      password: accounts['staff-maple@maple'],
    })
    assert.equal((await visitor(stack).familySignIn('maple', staffHere)).status, 401)
    // The number means nothing at the other school.
    const elsewhere = (request) =>
      open('/public/family/cedar/password', { request, who: phone, password: secret })
    assert.equal((await visitor(stack).familySignIn('cedar', elsewhere)).status, 401)

    const sent = await open('/public/family/maple/code', { who: phone })
    const code = sent.data.preview.match(/^\d{6}/)[0]
    const coded = await visitor(stack).familySignIn('maple', page('/verify', { who: email, code }))
    assert.ok(coded.location, JSON.stringify(coded))
    const again = await visitor(stack).familySignIn('maple', page('/verify', { who: email, code }))
    assert.equal(again.status, 401)
    const request = 'x'.repeat(40)
    assert.equal((await page('/password', { who: phone, password: secret })(request)).status, 410)
  })

  await t.test('Our page answers only Keycloak, and staff go back to its form', async () => {
    const guest = visitor(stack)
    const start = await guest.visit('/auth/oidc/login?family=maple')
    const { url } = await guest.follow(start.headers.get('location'))
    const request = new URL(url).searchParams.get('request')
    const leave = await guest.visit('/auth/family/staff?' + new URLSearchParams({ request }))
    const { html } = await guest.follow(leave.headers.get('location'))
    assert.match(html, /name="password"/)
    const { family } = settings
    const query = {
      client_id: family.clientId,
      redirect_uri: 'https://evil.example/callback',
      response_type: 'code',
      state: 's',
      code_challenge: 'c',
      code_challenge_method: 'S256',
    }
    const forged = await guest.visit('/auth/family/authorize?' + new URLSearchParams(query))
    assert.equal(forged.status, 400)
    const redeem = (fields) =>
      fetch(stack.api + '/auth/family/token', { method: 'POST', body: new URLSearchParams(fields) })
    const client = { client_id: family.clientId, client_secret: family.secret }
    const grant = {
      grant_type: 'authorization_code',
      code: 'made-up',
      redirect_uri: family.redirect,
    }
    assert.equal((await redeem({ ...grant, ...client, client_secret: 'guess' })).status, 401)
    assert.equal((await redeem({ ...grant, ...client })).status, 400)
    const { keys } = (await open('/auth/family/keys')).data
    assert.ok(keys.length && keys.every((k) => !('d' in k)), 'only public keys')
  })

  await t.test('A parent recovers the password, which ends earlier sign-ins', async () => {
    const guest = visitor(stack)
    await guest.signIn(parent + '@maple', accounts[parent])
    assert.equal((await guest.call('auth/session')).status, 200)
    const { data: sent } = await open('/public/family/maple/recover', { who: email })
    const code = sent.preview.match(/^\d{6}/)[0]
    const { status, data } = await open('/public/family/maple/recover/finish', { who: phone, code })
    assert.equal(status, 200, JSON.stringify(data))
    assert.equal(data.login, parent + '@maple')
    assert.equal((await guest.call('auth/session')).status, 401)
    assert.ok((await visitor(stack).signIn(parent + '@maple', accounts[parent])).refused)
    await signsIn(parent + '@maple', data.password)
    accounts[parent] = data.password
  })

  await t.test('The phone app signs in with a school code and stays signed in', async () => {
    const exchange = async (body) => {
      const response = await fetch(stack.api + '/auth/app/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      return { status: response.status, token: (await response.json()).token }
    }
    const app = visitor(stack)
    assert.equal((await app.appSignIn('NOSUCH')).error, 'unknown-school')
    const wrong = await visitor(stack).appSignIn('CEDAR', users.parent, password)
    assert.deepEqual([wrong.error, wrong.code], ['other-school', undefined])
    const { code, verifier, ours, error } = await app.appSignIn('MAPLE', users.parent, password)
    assert.deepEqual([error, ours], [undefined, true])
    // Another app that caught the address cannot use it, and it works once.
    const other = 'x'.repeat(43)
    assert.equal((await exchange({ code, verifier: other })).status, 400)
    const { status, token } = await exchange({ code, verifier })
    assert.equal(status, 200)
    assert.equal((await exchange({ code, verifier })).status, 400)
    const open = (value) => call('workspace', value)
    assert.equal((await open(token)).status, 200)
    // The app's token is no cookie, and a changed one is worth nothing.
    const cookie = await fetch(stack.api + '/workspace', {
      headers: { cookie: 'tc_session_web=' + token },
    })
    assert.equal(cookie.status, 401)
    assert.equal((await open(token.replace('maple', 'cedar'))).status, 401)
    // Keycloak renews it without the person, also after its browser session has ended.
    await delay((accessSeconds + 2) * 1000)
    assert.equal((await open(token)).status, 200)
    const out = await call('auth/app/logout', token, { method: 'POST' })
    assert.equal(out.status, 200)
    assert.equal((await open(token)).status, 401)
  })

  await t.test('Nobody can sign in as the automation member', async () => {
    assert.equal(await find('automation@maple'), undefined)
    assert.equal(accounts['automation@maple'], undefined)
    const saved = await admin.call(
      'crm',
      staff('automation', 'Automation', ['Admin'], { password }),
    )
    assert.ok(saved.status >= 400, JSON.stringify(saved.data))
    assert.equal(await find('automation@maple'), undefined)
  })

  await t.test('The school database holds no readable token or password', async () => {
    const read = (name) => readFileSync(stack.home + '/' + name, 'utf8').trim()
    const client = new pg.Client({
      host: '127.0.0.1',
      port: Number(read('port')),
      database: 'postgres',
      user: 'tc_owner',
      password: read('owner.key'),
    })
    await client.connect()
    try {
      const open = await client.query(
        'SELECT refresh_token FROM campus.oidc_sessions WHERE refresh_token IS NOT NULL',
      )
      assert.ok(open.rowCount)
      // A readable token has dots between its parts. A sealed one never has, whatever its random text.
      assert.ok(open.rows.every((r) => /^[\w-]+$/.test(r.refresh_token)))
      const ended = await client.query(
        `SELECT FROM campus.oidc_sessions o JOIN campus.sessions s ON s.id=o.session_id
         WHERE s.ended IS NOT NULL AND o.refresh_token IS NOT NULL`,
      )
      assert.equal(ended.rowCount, 0)
      const hashes = await client.query(
        `SELECT FROM campus.memberships WHERE user_id IN ('asha','bala','charu','dev')
          AND password_hash IS NOT NULL`,
      )
      assert.equal(hashes.rowCount, 0)
    } finally {
      await client.end()
    }
  })

  return users
}

export async function outageChecks(t, stack, users) {
  await t.test(
    'A Keycloak outage opens nothing new, and a restart keeps every sign-in',
    async () => {
      const person = visitor(stack)
      await person.signIn(users.teacher, password)
      assert.equal((await person.call('auth/session')).status, 200)
      const container = stack.project + '-keycloak-1'
      await stack.docker('stop', container)
      try {
        assert.equal((await person.call('auth/session')).status, 200, 'the token is still good')
        await delay((accessSeconds + 2) * 1000)
        assert.equal((await person.call('auth/session')).status, 503, 'fails closed')
      } finally {
        await stack.docker('start', container)
      }
      for (let i = 0; i < 120; i++) {
        const up = await fetch(stack.settings.issuer).then(
          (r) => r.ok,
          () => false,
        )
        if (up) break
        await delay(500)
      }
      assert.equal((await person.call('auth/session')).status, 200, 'the sign-in survives')
      assert.match((await visitor(stack).signIn(users.teacher, password)).location, /\/$/)
    },
  )
  await t.test('Applying the realm and linking members again changes nothing', async () => {
    const person = visitor(stack)
    await person.signIn(users.teacher, password)
    stack.tool('tools/keycloak.mjs', 'apply')
    stack.tool('tools/keycloak.mjs', 'sync')
    assert.equal((await person.call('auth/session')).status, 200)
    const after = JSON.parse(readFileSync(stack.home + '/oidc.json', 'utf8'))
    assert.deepEqual(after, stack.settings)
  })
}
