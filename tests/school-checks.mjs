import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'

// A third school, its code and the phone app's sign-in. Runs last, because it adds a school.
export async function schoolTests({ t, call, url, a, b }) {
  const read = (name) => readFileSync(join(process.env.TC_HOME, name), 'utf8').trim()
  const owner = async (text) => {
    const client = new pg.Client({
      host: '127.0.0.1',
      port: Number(read('port')),
      database: 'postgres',
      user: 'tc_owner',
      password: read('owner.key'),
    })
    await client.connect()
    return client.query(text).finally(() => client.end())
  }
  const tool = (...args) =>
    spawnSync(process.execPath, ['tools/school.mjs', ...args], { encoding: 'utf8' })
  const find = (code) => call('public/schools/' + code)

  await t.test('The sign-in page finds the logo of its school before anyone signs in', async () => {
    const shown = async (query = '') => {
      const response = await fetch(url + '/public/logo' + query)
      const body = Buffer.from(await response.arrayBuffer())
      assert.equal(response.headers.get('cross-origin-resource-policy'), 'cross-origin')
      return response.status === 200 ? body : response.status
    }
    const save = (token, bytes) =>
      fetch(url + '/school/logo', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/octet-stream' },
        body: bytes,
      }).then(async (r) => assert.ok(r.ok, await r.text()))
    const png = (end) =>
      Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from('sample ' + end)])
    assert.equal(await shown('?school=maple'), 204)
    await save(a, png('maple'))
    await save(b, png('cedar'))
    assert.deepEqual(await shown('?school=maple'), png('maple'))
    assert.deepEqual(await shown('?school=cedar'), png('cedar'))
    await save(a, png('maple again'))
    assert.deepEqual(await shown('?school=maple'), png('maple again'), 'a new logo shows at once')
    // With several schools the page cannot know which one, so it keeps the CampusWeave logo.
    for (const query of ['', '?school=oaks', '?school=platform', "?school='--"])
      assert.equal(await shown(query), 204, query)
    // The only open school does not have to be named, and a mistyped name changes nothing.
    await owner("UPDATE campus.school_accounts SET status='Paused' WHERE school_id<>'maple'")
    try {
      for (const query of ['', '?school=mapel'])
        assert.deepEqual(await shown(query), png('maple again'), query)
      assert.equal(await shown('?school=platform'), 204)
    } finally {
      await owner("UPDATE campus.school_accounts SET status='Active' WHERE school_id<>'maple'")
    }
    for (const token of [a, b])
      assert.equal((await call('school/logo/remove', token, {})).status, 201)
    assert.equal(await shown('?school=maple'), 204)
  })

  await t.test('A code finds one school and nothing lists them', async () => {
    assert.deepEqual((await find('MAPLE')).data, {
      code: 'MAPLE',
      name: 'Maple Grove School',
      server: null,
    })
    assert.equal((await find('cedar')).data.name, 'Cedar Heights School')
    for (const wrong of ['OAKS', 'MAP', 'MAPLE%25', "'OR1=1", 'MAPLEMAPLE1'])
      assert.equal((await find(wrong)).status, 404, wrong)
    assert.equal((await call('public/schools')).status, 404)
    assert.deepEqual((await call('public/app')).data, {
      signIn: 'local',
      minimumVersion: '0.0.0',
      // Without the keys of Google and Apple the app does not offer alerts.
      alerts: [],
    })
  })

  await t.test('A new school works like the first two and stays separate', async () => {
    assert.equal((await call('public/admissions/green')).status, 404)
    assert.notEqual(tool('add', '--id', 'Green!', '--name', 'Green', '--admin', 'Me').status, 0)
    // A code in use undoes the whole step.
    const clash = ['add', '--id', 'green', '--name', 'Green Valley School', '--admin', 'Meera Iyer']
    assert.match(tool(...clash, '--code', 'MAPLE').stderr, /already in use/)
    assert.equal((await call('public/admissions/green')).status, 404)
    const added = tool(...clash, '--code', 'gvs2027')
    assert.equal(added.status, 0, added.stderr)
    assert.equal((await find('GVS2027')).data.name, 'Green Valley School')
    assert.equal((await find('GREEN')).status, 404)

    const { green } = JSON.parse(read('accounts.json'))
    const signIn = (school) => call('login', null, { school, ...green })
    assert.equal((await signIn('maple')).status, 401)
    const g = (await signIn('green')).data.token
    const seen = (await call('workspace', g)).data
    assert.equal(seen.name, 'Green Valley School')
    assert.equal(seen.permissions.schoolAdmin, true)
    assert.equal((await call('leads', g)).data.total, 0)

    // The same defaults as the first schools, from the same triggers.
    const { rows } = await owner(`SELECT s.id,
      (SELECT count(*) FROM campus.accounts x WHERE x.school_id=s.id AND x.system) AS accounts,
      (SELECT count(*) FROM campus.periods x WHERE x.school_id=s.id) > 0 AS periods,
      (SELECT count(*) FROM campus.grade_bands x WHERE x.school_id=s.id) > 0 AS bands,
      (SELECT count(*) FROM campus.leave_types x WHERE x.school_id=s.id) > 0 AS leave,
      (SELECT count(*) FROM campus.courses x WHERE x.school_id=s.id) AS courses,
      (SELECT count(*) FROM campus.memberships x WHERE x.school_id=s.id AND x.user_id='automation') AS automation
      FROM campus.schools s WHERE s.id IN ('green','maple') ORDER BY s.id`)
    const [{ id: _g, ...fresh }, { id: _m, ...first }] = rows
    assert.deepEqual(fresh, first)

    // A lead at the new school stays there, and a ticket cannot move between schools.
    const lead = { student: 'Green Child', guardian: 'Green Parent', phone: '9000000777', grade: 3 }
    const made = await call('enquiries', g, {
      ...lead,
      id: crypto.randomUUID(),
      source: 'Referral',
      followUp: null,
      note: '',
    })
    assert.equal(made.status, 201, JSON.stringify(made.data))
    for (const [token, total] of [
      [g, 1],
      [a, 0],
      [b, 0],
    ])
      assert.equal((await call('leads?q=Green%20Child', token)).data.total, total)
    assert.equal((await call('workspace', g.replace('green', 'maple'))).status, 401)
    assert.equal((await call('demo', null, { school: 'nowhere' })).status, 400)
    assert.ok((await call('demo/schools')).data.some((x) => x.id === 'green'))
  })

  await t.test('Codes can change, and a code can name a school with its own server', async () => {
    assert.equal(tool('code', '--id', 'green', '--code', 'GREEN').status, 0)
    assert.equal((await find('GVS2027')).status, 200)
    assert.equal(tool('drop-code', '--code', 'GVS2027').status, 0)
    assert.equal((await find('GVS2027')).status, 404)
    assert.equal((await find('GREEN')).status, 200)
    const oaks = ['server', '--code', 'OAKS', '--name', 'Oaks School', '--server']
    assert.notEqual(tool(...oaks, 'http://oaks.example').status, 0)
    assert.equal(tool(...oaks, 'https://campus.oaks.example').status, 0)
    assert.deepEqual((await find('OAKS')).data, {
      code: 'OAKS',
      name: 'Oaks School',
      server: 'https://campus.oaks.example',
    })
  })

  await t.test('The phone app stays signed in, a browser does not', async () => {
    const accounts = JSON.parse(read('accounts.json'))
    const { login, password } = accounts.cedar
    const open = async (app) =>
      (await call('login', null, { school: 'cedar', login, password, ...(app && { app }) })).data
        .token
    const [phone, browser] = [await open(true), await open()]
    const id = (token) => token.split('.')[5]
    const age = (days) =>
      owner(
        `UPDATE campus.sessions SET seen=now()-interval '${days} days' WHERE id IN ('${id(phone)}','${id(browser)}')`,
      )
    assert.ok(Number(phone.split('.')[3]) > Date.now() + 170 * 86400000)
    await age(29)
    assert.equal((await call('workspace', phone)).status, 200)
    assert.equal((await call('workspace', browser)).status, 401)
    await age(31)
    assert.equal((await call('workspace', phone)).status, 401)
    const again = await open(true)
    assert.equal((await call('auth/app/logout', again, {})).status, 200)
    assert.equal((await call('workspace', again)).status, 401)
    // Only the app's own ticket may use the app's way out.
    assert.equal((await call('auth/app/logout', b, {})).status, 401)
    assert.equal((await call('auth/app/login?school=MAPLE')).status, 404)
  })

  await t.test('No web page of another address may read the API', async () => {
    // The phone app is no web page, so it needs no exception.
    for (const origin of ['https://evil.example', 'https://localhost', 'null']) {
      const answer = await fetch(url + '/public/schools/MAPLE', { headers: { origin } })
      assert.equal(answer.headers.get('access-control-allow-origin'), null)
    }
  })
}
