import { s3Store } from './s3-store.mjs'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto'
import { rmSync, writeFileSync } from 'node:fs'
import { join as path } from 'node:path'
import { createAgent, memoryStore } from '../infra/fleet/agent/agent.mjs'
import { join, portal, signed } from '../infra/fleet/agent/portal.mjs'
import { practice } from '../infra/fleet/agent/practice.mjs'
import { signRelease } from '../infra/fleet/agent/release.mjs'

// Deployments in the owner portal, with real agents that pretend to install.
export async function fleetTests({ t, call, a, url, temp, db, scoped, sql }) {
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
  const password = 'platformpassphrase1'
  const owner = (await ok(call('demo', null, { school: 'platform' }))).token
  const signIn = async (login) =>
    (await ok(call('login', null, { school: 'platform', login, password }))).token
  const person = (login, role, active = true) =>
    call('platform/team', owner, { login, name: login + ' name', role, active, password })
  await ok(person('fleetmanager', 'Manager'))
  await ok(person('fleetviewer', 'Viewer'))
  const manager = await signIn('fleetmanager')
  const viewer = await signIn('fleetviewer')

  const pair = () => {
    const { publicKey, privateKey } = generateKeyPairSync('ed25519')
    return {
      open: publicKey.export({ format: 'pem', type: 'spki' }),
      secret: privateKey.export({ format: 'pem', type: 'pkcs8' }),
    }
  }
  const { open, secret } = pair()
  const manifest = (version, migration, more = {}) => ({
    version,
    commit: 'a'.repeat(40),
    image: 'registry.example/campus@sha256:' + 'b'.repeat(64),
    migration,
    oldest: 100,
    built: new Date().toISOString(),
    notes: '',
    ...more,
  })
  const server = (name, environment, more = {}) => ({
    id: randomUUID(),
    version: 0,
    name,
    environment,
    address: '',
    schools: [],
    window: null,
    holdUntil: null,
    holdReason: '',
    ...more,
  })
  const see = () => ok(call('platform/fleet', viewer))
  const rollout = async (id) => (await see()).rollouts.find((r) => r.id === id)
  const act = async (token, id, action, reason = '') =>
    call('platform/fleet/updates/' + id, token, {
      version: (await rollout(id)).version,
      action,
      reason,
    })
  const start = (token, release, list, observe = 0) =>
    call('platform/fleet/updates', token, {
      id: randomUUID(),
      release,
      servers: list.map((x) => x.id),
      observe,
    })
  const asTeam = (user, query) =>
    scoped(db, { school: 'platform', user }, (tx) => tx.execute(query))
  const add = async (entry) => {
    const { code } = await ok(call('platform/fleet/servers', owner, entry))
    const identity = await join(url, code)
    const driver = practice()
    const store = memoryStore()
    const agent = createAgent({
      driver,
      store,
      outcome: memoryStore(null),
      owner: portal(identity),
      releaseKey: open,
    })
    return { ...entry, code, identity, driver, store, ...agent }
  }
  let test, one, two, three

  await t.test('Only owners add releases, and only signed ones', async () => {
    const release = (m, key = secret) => signRelease(m, key)
    await fails(400, call('platform/fleet/releases', owner, release(manifest('1.0.0', 108))), /key/)
    writeFileSync(path(temp, 'release.pub'), open)
    await fails(403, call('platform/fleet/releases', manager, release(manifest('1.0.0', 108))))
    const strange = release(manifest('1.0.0', 108), pair().secret)
    await fails(400, call('platform/fleet/releases', owner, strange), /not signed/)
    const changed = release(manifest('1.0.0', 108))
    changed.manifest = changed.manifest.replace('1.0.0', '9.0.0')
    await fails(400, call('platform/fleet/releases', owner, changed), /not signed/)
    // A tag is not enough, even when it is signed.
    const loose = release(manifest('1.0.0', 108, { image: 'registry.example/campus:latest' }))
    await fails(400, call('platform/fleet/releases', owner, loose))
    const first = release(manifest('1.0.0', 108))
    await ok(call('platform/fleet/releases', owner, first))
    await ok(call('platform/fleet/releases', owner, first))
    const twin = release(manifest('1.0.0', 109))
    await fails(409, call('platform/fleet/releases', owner, twin), /already called/)
    for (const m of [
      manifest('1.1.0', 109),
      manifest('1.2.0', 110, { notes: 'unwell later' }),
      manifest('1.3.0', 110, { notes: 'fails its checks' }),
      manifest('1.10.0', 111, {
        oldest: 111,
        company: 'registry.example/campus@sha256:' + 'c'.repeat(64),
      }),
    ])
      await ok(call('platform/fleet/releases', owner, release(m)))
    assert.deepEqual(
      (await see()).releases.map((r) => r.version),
      ['1.10.0', '1.3.0', '1.2.0', '1.1.0', '1.0.0'],
    )
  })

  await t.test('A code joins one server once, and schools see nothing', async () => {
    await fails(403, call('platform/fleet/servers', manager, server('Sneaky', 'Test')))
    for (const p of ['platform/fleet', 'platform/fleet/servers'])
      await fails(403, call(p, a, p.endsWith('s') ? server('Sneaky', 'Test') : undefined))
    test = await add(server('Trial machine', 'Test'))
    one = await add(server('Maple machine', 'Live', { schools: ['maple'] }))
    two = await add(server('Shared one', 'Live', { schools: ['cedar', 'lakeview'] }))
    three = await add(server('Shared two', 'Live'))
    await assert.rejects(join(url, test.code), /used already/)
    await fails(409, call('platform/fleet/servers', owner, server('trial MACHINE', 'Test')))
    const text = JSON.stringify(await see())
    assert.ok(!text.includes(test.code))
    assert.equal((await see()).servers.find((s) => s.id === one.id).state, 'Waiting')
    for (const x of [test, one, two, three]) await x.turn()
    const now = await see()
    assert.ok(now.servers.every((s) => s.state === 'Online' && s.release === null))
    assert.equal((await ok(call('platform/schools/maple', viewer))).server.name, 'Maple machine')
    // A school reads none of the tables, and nobody reads the hash of a code.
    const asSchool = (query) =>
      scoped(db, { school: 'maple', user: 'staff-maple' }, (tx) => tx.execute(query))
    assert.equal((await asSchool(sql`SELECT id FROM campus.fleet_servers`)).rows.length, 0)
    await assert.rejects(
      asSchool(sql`SELECT * FROM campus.fleet_poll('{}')`),
      (err) => err.cause?.code === '42501',
    )
    await assert.rejects(
      asTeam('staff-platform', sql`SELECT code_hash FROM campus.fleet_servers`),
      (err) => err.cause?.code === '42501',
    )
    // Not even an owner writes what an agent reports.
    await assert.rejects(
      asTeam('staff-platform', sql`UPDATE campus.fleet_servers SET release='1.1.0'`),
      (err) => err.cause?.code === '42501',
    )
  })

  await t.test('A copied, changed or old request of an agent is refused', async () => {
    const body = JSON.stringify({ report: await one.report() })
    const send = (header, text = body, to = '/fleet/poll') =>
      fetch(url + to, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-campus-agent': header },
        body: text,
      }).then((r) => r.status)
    const good = signed(one.identity, '/fleet/poll', body)
    assert.equal(await send(good), 201)
    assert.equal(await send(good), 401)
    assert.equal(await send(signed(one.identity, '/fleet/poll', body), body + ' '), 401)
    assert.equal(await send(signed(one.identity, '/fleet/jobs/' + randomUUID(), body)), 401)
    assert.equal(await send(signed({ ...two.identity, id: one.id }, '/fleet/poll', body)), 401)
    assert.equal(await send(''), 401)
    const [id, stamp, signature] = signed(one.identity, '/fleet/poll', body).split('.')
    assert.equal(await send([id, stamp - 200000, signature].join('.')), 401)
  })

  const everyone = () => [test, one, two, three]
  await t.test('An update waits for approval and then goes group by group', async () => {
    await fails(403, start(viewer, '1.0.0', [test]))
    const asked = await ok(start(manager, '1.0.0', everyone()))
    assert.equal(asked.status, 'Waiting')
    assert.deepEqual(
      asked.jobs.map((j) => [j.wave, j.serverName]),
      [
        [1, 'Trial machine'],
        [2, 'Maple machine'],
        [2, 'Shared one'],
        [3, 'Shared two'],
      ].sort((x, y) => x[0] - y[0]),
    )
    await fails(409, start(manager, '1.0.0', [one]), /already part/)
    for (const x of everyone()) await x.turn()
    assert.ok((await rollout(asked.id)).jobs.every((j) => j.status === 'Queued'))
    await fails(403, act(manager, asked.id, 'approve'), /Another owner/)
    // The database refuses as well, whoever asks.
    for (const change of [
      sql`UPDATE campus.fleet_rollouts SET status='Running' WHERE id=${asked.id}`,
      sql`UPDATE campus.fleet_rollouts SET approved_by='staff-platform' WHERE id=${asked.id}`,
    ])
      await assert.rejects(asTeam('fleetmanager', change), (err) => err.cause?.code === '42501')
    await ok(act(owner, asked.id, 'approve'))
    // Later groups get nothing until the ones before them are through.
    for (const x of [three, two, one]) await x.turn()
    assert.ok(everyone().every((x) => x.store.read().current === null))
    await test.turn()
    await three.turn()
    assert.equal(three.store.read().current, null)
    await one.turn()
    await two.turn()
    await three.turn()
    const done = await rollout(asked.id)
    assert.deepEqual([done.status, done.approvedBy], ['Done', 'Neha Kapoor'])
    assert.ok((await see()).servers.every((s) => s.release === '1.0.0' && s.slot === 'blue'))
    assert.ok(done.jobs.every((j) => j.steps.length > 3 && j.finished))
  })

  await t.test('An owner approves their own update only when there is no other owner', async () => {
    await ok(person('secondowner', 'Owner'))
    const asked = await ok(start(owner, '1.1.0', [one]))
    await fails(403, act(owner, asked.id, 'approve'), /Another owner/)
    await ok(act(await signIn('secondowner'), asked.id, 'approve'))
    await one.turn()
    assert.equal((await rollout(asked.id)).status, 'Done')
    await ok(person('secondowner', 'Owner', false))
    // The database is copied and changed before the new release starts, and the old one stops last.
    const steps = one.driver.log.map(([name]) => name)
    const last = steps.slice(steps.lastIndexOf('fetch'))
    assert.deepEqual(last, [
      'fetch',
      'backup',
      'migrate',
      'signIn',
      'start',
      'check',
      'route',
      'verify',
      'work',
    ])
  })

  await t.test('A group has to run well before the next one starts', async () => {
    const asked = await ok(start(manager, '1.1.0', [test, two], 60))
    await ok(act(owner, asked.id, 'approve'))
    await test.turn()
    await two.turn()
    assert.equal(two.store.read().current.version, '1.0.0')
    assert.equal((await rollout(asked.id)).status, 'Running')
    await fails(
      409,
      call('platform/fleet/updates/' + asked.id, manager, {
        version: 1,
        action: 'pause',
        reason: '',
      }),
    )
    await ok(act(manager, asked.id, 'cancel', 'Fees are due this week'))
    await two.turn()
    assert.equal(two.store.read().current.version, '1.0.0')
    const ended = await rollout(asked.id)
    assert.deepEqual(
      [ended.status, ...ended.jobs.map((j) => j.status)],
      ['Cancelled', 'Done', 'Skipped'],
    )
  })

  await t.test('A release that fails stops the update and changes nothing', async () => {
    const asked = await ok(start(manager, '1.3.0', [test, two]))
    await ok(act(owner, asked.id, 'approve'))
    await test.turn()
    await two.turn()
    const stopped = await rollout(asked.id)
    assert.equal(stopped.status, 'Paused')
    assert.match(stopped.reason, /Trial machine did not finish/)
    assert.match(stopped.jobs[0].error, /old one stayed open/)
    assert.equal(test.store.read().current.version, '1.1.0')
    assert.equal(two.store.read().current.version, '1.0.0')
    await fails(400, act(manager, asked.id, 'resume'), /failed/)
    await ok(act(manager, asked.id, 'retry'))
    await test.turn()
    assert.equal((await rollout(asked.id)).status, 'Paused')
    await ok(call('platform/fleet/releases/1.3.0/withdraw', owner, { reason: 'Does not start' }))
    await fails(400, act(manager, asked.id, 'retry'), /withdrawn/)
    await ok(act(manager, asked.id, 'cancel'))
    await fails(400, start(manager, '1.3.0', [test]), /withdrawn/)
  })

  await t.test('A server that turns unwell stops the rest, and goes back at once', async () => {
    const asked = await ok(start(manager, '1.2.0', [test, two]))
    await ok(act(owner, asked.id, 'approve'))
    await test.turn()
    await two.turn()
    const stopped = await rollout(asked.id)
    assert.equal(stopped.status, 'Paused')
    assert.match(stopped.reason, /Trial machine is not well/)
    assert.equal(two.store.read().current.version, '1.0.0')
    await fails(400, act(manager, asked.id, 'resume'), /still not well/)
    const back = { id: randomUUID(), server: test.id, expected: '1.2.0', reason: 'Pages fail' }
    await fails(403, call('platform/fleet/rollbacks', viewer, back))
    await fails(409, call('platform/fleet/rollbacks', manager, { ...back, expected: '1.1.0' }))
    await fails(
      400,
      call('platform/fleet/rollbacks', manager, { ...back, release: '1.3.0' }),
      /does not keep 1.3.0/,
    )
    await ok(call('platform/fleet/rollbacks', manager, back))
    await ok(call('platform/fleet/rollbacks', manager, back))
    await test.turn()
    assert.equal((await rollout(back.id)).status, 'Done')
    const now = (await see()).servers.find((s) => s.id === test.id)
    // The database keeps its newer shape, which the older release can work on.
    assert.deepEqual([now.release, now.migration, now.state], ['1.1.0', 110, 'Online'])
    await ok(act(manager, asked.id, 'cancel'))
  })

  await t.test('A server goes back further than one release when asked to', async () => {
    const kept = async () => (await see()).servers.find((s) => s.id === test.id).kept
    assert.deepEqual(await kept(), ['1.2.0', '1.0.0'])
    const to = async (expected, release) => {
      const id = randomUUID()
      const body = { id, server: test.id, expected, release, reason: 'Compare the two' }
      await ok(call('platform/fleet/rollbacks', manager, body))
      await test.turn()
      assert.equal((await rollout(id)).status, 'Done')
    }
    await to('1.1.0', '1.0.0')
    assert.equal(test.store.read().current.version, '1.0.0')
    assert.deepEqual(await kept(), ['1.1.0', '1.2.0'])
    await to('1.0.0', '1.1.0')
    assert.deepEqual(await kept(), ['1.0.0', '1.2.0'])
  })

  await t.test(
    'There is no way back over a database change that breaks older releases',
    async () => {
      await ok(start(manager, '1.10.0', [test]))
      await test.turn()
      assert.equal(test.store.read().current.version, '1.10.0')
      const back = { id: randomUUID(), server: test.id, expected: '1.10.0', reason: 'Try it' }
      await fails(400, call('platform/fleet/rollbacks', manager, back), /newer release/)
      await fails(400, start(manager, '1.1.0', [test]), /Roll it back/)
    },
  )

  await t.test('Updates wait for the agreed hours and for the end of a hold', async () => {
    const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format()
    const hour = Number(
      new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit' }).format(),
    )
    const entry = (await see()).servers.find((s) => s.id === two.id)
    const change = async (more) => {
      const { version } = (await see()).servers.find((s) => s.id === two.id)
      return call('platform/fleet/servers', owner, {
        ...server(entry.name, 'Live', { schools: ['cedar'] }),
        id: two.id,
        version,
        ...more,
      })
    }
    await fails(400, change({ holdUntil: today }), /Say why/)
    await fails(400, change({ environment: 'Test' }), /stays/)
    await ok(change({ holdUntil: today, holdReason: 'Board exams' }))
    await fails(400, start(manager, '1.1.0', [two]), /Board exams/)
    await ok(change({ window: { from: (hour + 3) % 24, hours: 2 } }))
    const asked = await ok(start(manager, '1.1.0', [two]))
    await ok(act(owner, asked.id, 'approve'))
    await two.turn()
    assert.equal(two.store.read().current.version, '1.0.0')
    await ok(change({ window: { from: (hour + 23) % 24, hours: 4 } }))
    await two.turn()
    assert.equal(two.store.read().current.version, '1.1.0')
    // The school that was left out has no server now.
    assert.equal((await ok(call('platform/schools/lakeview', viewer))).server, null)
  })

  await t.test(
    'An agent that loses its answer or restarts does not do the work twice',
    async () => {
      const asked = await ok(start(manager, '1.1.0', [three]))
      await ok(act(owner, asked.id, 'approve'))
      // The agent stops after traffic moved. The new one gets the same job and only finishes it.
      const verify = three.driver.verify
      await new Promise((moved) => {
        three.driver.verify = () => {
          moved()
          return new Promise(() => {})
        }
        void three.turn()
      })
      three.driver.verify = verify
      const again = createAgent({
        driver: three.driver,
        store: three.store,
        outcome: memoryStore(null),
        owner: portal(three.identity),
        releaseKey: open,
      })
      const starts = () => three.driver.log.filter(([name]) => name === 'start').length
      const before = starts()
      await again.turn()
      assert.equal(starts(), before)
      assert.equal((await rollout(asked.id)).status, 'Done')
    },
  )

  await t.test('A new code shuts the old agent out, and a removed server is gone', async () => {
    await fails(400, call(`platform/fleet/servers/${two.id}/remove`, owner, {}), /Move its schools/)
    await fails(403, call(`platform/fleet/servers/${three.id}/code`, manager, {}))
    await ok(call(`platform/fleet/servers/${three.id}/code`, owner, {}))
    await assert.rejects(three.turn(), /not known/)
    await ok(call(`platform/fleet/servers/${three.id}/remove`, owner, {}))
    assert.ok(!(await see()).servers.some((s) => s.id === three.id))
  })

  await t.test('A new school gets its own server from one form', async () => {
    const id = randomUUID()
    const form = {
      id,
      name: 'Lakeview machine',
      environment: 'Live',
      address: 'https://lakeview.example.com',
      school: 'lakeview',
      admin: 'Asha Nair',
      apps: ['ERP', 'Portal'],
      release: '1.1.0',
      privateCertificate: false,
      connection: null,
    }
    const setUp = (token, more = {}) =>
      call('platform/fleet/setups', token, { ...form, ...more, id: more.id ?? id })
    await fails(403, setUp(manager))
    await fails(403, setUp(a))
    await fails(400, setUp(owner, { apps: ['CRM'] }), /needs the ERP/)
    await fails(400, setUp(owner, { address: 'https://lakeview.example.com/x;reboot' }), /address/)
    await fails(400, setUp(owner, { school: 'maple' }), /already on Maple machine/)
    await fails(400, setUp(owner, { release: '1.3.0' }), /withdrawn/)
    const { command } = await ok(setUp(owner))
    assert.match(
      command,
      /install\.sh \| sudo sh -s -- --site https:\/\/lakeview\.example\.com --code /,
    )
    await fails(409, setUp(owner))
    const mine = async () =>
      (await ok(call('platform/fleet', owner))).servers.find((s) => s.id === id)
    assert.deepEqual([(await mine()).setup.status, (await mine()).apps], ['Manual', form.apps])

    // The script brings everything along but no code and no secret key.
    const script = await fetch(url + '/fleet/install.sh').then((r) => r.text())
    assert.match(script, /agent\/agent\.mjs/)
    assert.match(script, /stack\/compose\.yml/)
    assert.ok(!/@(PORTAL|SITE|CODE|FLAGS|FILES)@/.test(script))
    assert.ok(!script.includes(command.split('--code ')[1]) && !script.includes('PRIVATE KEY'))

    // A new command makes the one before it worthless.
    await fails(403, call('platform/fleet/setups/' + id, manager, { connection: null }))
    const next = await ok(call('platform/fleet/setups/' + id, owner, { connection: null }))
    const codeIn = (text) => text.split('--code ')[1].trim()
    await assert.rejects(join(url, codeIn(command)))
    const identity = await join(url, codeIn(next.command))
    const driver = practice()
    const agent = createAgent({
      driver,
      store: memoryStore(),
      outcome: memoryStore(null),
      owner: portal(identity),
      releaseKey: open,
    })
    await agent.turn()
    const now = await mine()
    assert.deepEqual([now.release, now.running, now.setup.account], ['1.1.0', form.apps, true])
    assert.deepEqual(
      driver.log.filter(([name]) => ['start', 'school'].includes(name)),
      [
        ['start', 'blue', '1.1.0', form.apps],
        ['school', 'lakeview'],
      ],
    )
    // Only an owner sees the password, and it is nowhere else.
    const account = { login: 'staff-lakeview', password: 'made-up-for-practice' }
    await fails(403, call(`platform/fleet/setups/${id}/account`, manager, {}))
    assert.ok(!JSON.stringify(await see()).includes(account.password))
    await assert.rejects(
      asTeam('staff-platform', sql`SELECT account FROM campus.fleet_setups`),
      (err) => err.cause?.code === '42501',
    )
    assert.deepEqual(await ok(call(`platform/fleet/setups/${id}/account`, owner, {})), account)
    // The code of the school now leads the phone app to the new server.
    const school = await ok(call('platform/schools/lakeview', viewer))
    assert.equal(school.server.name, 'Lakeview machine')
    assert.ok(school.account.codes.length)
    const found = await ok(call('public/schools/' + school.account.codes[0]))
    assert.equal(found.server, 'https://lakeview.example.com')

    // A school that had no trial goes the same way, and its code works from then on.
    const own = { ...form, id: randomUUID(), name: 'Hillside machine', school: 'hillside' }
    const ownSetup = await ok(
      call('platform/fleet/setups', owner, { ...own, address: 'https://hillside.example.com' }),
    )
    assert.equal((await ok(call('platform/schools/hillside', viewer))).account.placed, true)
    await createAgent({
      driver: practice(),
      store: memoryStore(),
      outcome: memoryStore(null),
      owner: portal(await join(url, codeIn(ownSetup.command))),
      releaseKey: open,
    }).turn()
    const hillside = await ok(call(`platform/fleet/setups/${own.id}/account`, owner, {}))
    assert.equal(hillside.login, 'staff-hillside')
    const led = await ok(call('public/schools/HILL27'))
    assert.equal(led.server, 'https://hillside.example.com')

    // The school wants HR later. The same release starts again with it.
    await ok(
      call('platform/fleet/servers', owner, {
        ...server(now.name, 'Live', { address: now.address, schools: ['lakeview'] }),
        id,
        version: now.version,
        apps: ['ERP', 'HRMS', 'Portal'],
      }),
    )
    await agent.turn()
    assert.deepEqual([...(await mine()).running].sort(), ['ERP', 'HRMS', 'Portal'])
    assert.equal(driver.log.filter(([name]) => name === 'school').length, 1)
  })

  await t.test(
    'A new server gets a bucket of its own, and only that server gets the key',
    async () => {
      const account = 'c'.repeat(32)
      const form = (more) => ({
        ...{ id: randomUUID(), environment: 'Test', school: null, admin: '', apps: ['ERP'] },
        ...{ release: '1.1.0', privateCertificate: false, connection: null, files: 'r2', ...more },
      })
      const before = await see()
      assert.deepEqual([before.buckets, before.servers.filter((s) => s.bucket)], [false, []])
      writeFileSync(
        path(temp, 'cloudflare.json'),
        JSON.stringify({ account, token: 'may-make-keys' }),
      )
      // Cloudflare as its API reference describes it.
      const buckets = new Set()
      const keys = new Map()
      let off = true
      const native = globalThis.fetch
      globalThis.fetch = async (to, init) => {
        const base = `https://api.cloudflare.com/client/v4/accounts/${account}/`
        if (!String(to).startsWith(base)) return native(to, init)
        assert.equal(init.headers.Authorization, 'Bearer may-make-keys')
        const what = `${init.method} ${String(to).slice(base.length)}`
        const body = init.body && JSON.parse(init.body)
        const reply = (result) => Response.json({ success: true, errors: [], result })
        if (what === 'GET tokens/permission_groups')
          return reply([
            { id: 'group-all', name: 'Workers R2 Storage Write' },
            { id: 'group-one', name: 'Workers R2 Storage Bucket Item Write' },
          ])
        if (what === 'POST r2/buckets') {
          if (off)
            return Response.json(
              { success: false, errors: [{ code: 10042, message: 'Please enable R2' }] },
              { status: 403 },
            )
          buckets.add(body.name)
          return reply(body)
        }
        if (what === 'POST tokens') {
          const id = 'key' + keys.size
          keys.set(id, body.policies)
          return reply({ id, value: 'value-of-' + id })
        }
        const [, kind, name] = /^DELETE (tokens|r2\/buckets)\/(.+)$/.exec(what)
        assert.ok((kind === 'tokens' ? keys : buckets).delete(name))
        return reply(null)
      }
      try {
        const refused = form({ name: 'Bucket machine', address: 'https://bucket.example.com' })
        await fails(400, call('platform/fleet/setups', owner, refused), /R2 is not turned on/)
        off = false
        const { command } = await ok(call('platform/fleet/setups', owner, refused))
        assert.equal(buckets.size, 1)
        const [bucket] = buckets
        assert.match(bucket, /^campusweave-test-[0-9a-f]{8}$/)
        const [policies] = keys.values()
        assert.deepEqual(policies, [
          {
            effect: 'allow',
            resources: { [`com.cloudflare.edge.r2.bucket.${account}_default_${bucket}`]: '*' },
            permission_groups: [{ id: 'group-one' }],
          },
        ])
        const secret = createHash('sha256').update('value-of-key0').digest('hex')
        const seen = await see()
        assert.equal(seen.servers.find((s) => s.id === refused.id).bucket, bucket)
        assert.ok(!JSON.stringify(seen).includes(secret))
        await assert.rejects(
          asTeam('staff-platform', sql`SELECT files FROM campus.fleet_setups`),
          (err) => err.cause?.code === '42501',
        )
        const identity = await join(url, command.split('--code ')[1].trim())
        const driver = practice()
        const given = []
        driver.files = async (files) => void given.push(files)
        const agent = createAgent({
          driver,
          store: memoryStore(),
          outcome: memoryStore(null),
          owner: portal(identity),
          releaseKey: open,
        })
        await agent.turn()
        await agent.turn()
        assert.deepEqual(given, [
          {
            ...{ provider: 'r2', region: 'auto' },
            endpoint: `https://${account}.r2.cloudflarestorage.com`,
            ...{ bucket, accessKey: 'key0', secretKey: secret },
          },
        ])
        // One that ran keeps its bucket. One that never did takes it along.
        await ok(call(`platform/fleet/servers/${refused.id}/remove`, owner, {}))
        assert.equal(buckets.size, 1)
        const unused = form({ name: 'Unused machine', address: 'https://unused.example.com' })
        await ok(call('platform/fleet/setups', owner, unused))
        assert.equal(buckets.size, 2)
        await ok(call(`platform/fleet/servers/${unused.id}/remove`, owner, {}))
        assert.deepEqual([[...buckets], [...keys.keys()]], [[bucket], ['key0']])
      } finally {
        globalThis.fetch = native
        rmSync(path(temp, 'cloudflare.json'))
      }
    },
  )

  await t.test('An owner chooses the stores for files and backups at any provider', async () => {
    const shop = await s3Store()
    const { objects, endpoint } = shop
    const place = (bucket, more = {}) => ({
      ...{ kind: 'other', region: '', account: '', endpoint, bucket },
      ...{ accessKey: 'GOODKEY', secretKey: 'se/cret+key=', ...more },
    })
    const id = randomUUID()
    const form = {
      ...{ id, name: 'Store machine', environment: 'Test', address: 'https://store.example.com' },
      ...{ school: null, admin: '', apps: ['ERP'], release: '1.1.0' },
      ...{ privateCertificate: false, connection: null },
      files: place('school-files'),
      backups: { ...place('school-backups'), keepDays: 30 },
    }
    const setUp = (more) => call('platform/fleet/setups', owner, { ...form, ...more })
    const mine = async (token = viewer) =>
      (await ok(call('platform/fleet', token))).servers.find((s) => s.id === id)
    try {
      await fails(
        400,
        setUp({ backups: { ...place('school-files'), keepDays: 30 } }),
        /another bucket/i,
      )
      await fails(400, setUp({ files: place('school-files', { accessKey: 'BAD' }) }), /the files/)
      const bad = place('school-backups', { accessKey: 'BAD' })
      await fails(400, setUp({ backups: { ...bad, keepDays: 30 } }), /the backups/)
      await fails(400, setUp({ files: place('x', { endpoint: 'http://10.0.0.1' }) }))
      const aws = { kind: 'aws', endpoint: '', region: '' }
      await fails(400, setUp({ files: place('school-files', aws) }), /region/)
      const { command } = await ok(setUp({}))
      // The trial objects are gone again.
      assert.equal(objects.size, 0)
      const seen = await mine()
      assert.deepEqual([seen.bucket, seen.backup.state], ['school-files', 'Starting'])
      assert.equal(seen.backup.bucket, 'school-backups')
      assert.ok(!JSON.stringify(await see()).includes('se/cret'))
      await assert.rejects(
        asTeam('staff-platform', sql`SELECT sealed FROM campus.fleet_backups`),
        (err) => err.cause?.code === '42501',
      )
      await assert.rejects(
        asTeam('fleetmanager', sql`SELECT campus.fleet_backup_keys(${id})`),
        (err) => err.cause?.code === '42501',
      )

      const driver = practice()
      const given = { files: [], keep: [] }
      const { keep } = driver
      driver.files = async (files) => void given.files.push(files)
      driver.keep = async (wanted) => (given.keep.push(wanted.settings), keep(wanted))
      const agent = createAgent({
        driver,
        store: memoryStore(),
        outcome: memoryStore(null),
        owner: portal(await join(url, command.split('--code ')[1].trim())),
        releaseKey: open,
      })
      // First the release, then the settings for the backups, once.
      for (let i = 0; i < 4; i++) await agent.turn()
      const shared = {
        endpoint,
        region: 'us-east-1',
        accessKey: 'GOODKEY',
        secretKey: 'se/cret+key=',
      }
      assert.deepEqual(given.files, [{ provider: 's3', bucket: 'school-files', ...shared }])
      assert.equal(given.keep.length, 1)
      const [{ encryptionKey, ...rest }] = given.keep
      assert.match(encryptionKey, /^[0-9a-f]{64}$/)
      assert.deepEqual(rest, {
        ...{ ...shared, bucket: 'school-backups', keepDays: 30 },
        prefix: `campusweave/store-machine-${id.slice(0, 8)}`,
      })
      const working = (await mine()).backup
      assert.deepEqual([working.state, !!working.last, !!working.tested], ['Working', true, true])

      // Only an owner gets the recovery file, and it says what the server has.
      const recovery = 'platform/fleet/servers/' + id + '/recovery'
      await fails(403, call(recovery, manager, {}))
      assert.deepEqual(await ok(call(recovery, owner, {})), { ...rest, encryptionKey })

      const change = (store, expected, token = owner) =>
        call(`platform/fleet/servers/${id}/backups`, token, { expected, store })
      const kept = { ...form.backups, accessKey: '', secretKey: '', keepDays: 90 }
      await fails(403, change(kept, working.revision, manager))
      await fails(409, change(kept, randomUUID()))
      // The keys that are kept never go to another address.
      const away = { ...kept, endpoint: 'https://s3.example.org' }
      await fails(400, change(away, working.revision), /access key/)
      await fails(400, change({ ...kept, bucket: 'school-files' }, working.revision), /bucket/)
      await ok(change(kept, working.revision))
      assert.equal((await mine()).backup.state, 'Starting')
      await agent.turn()
      assert.deepEqual(given.keep.at(-1), { ...rest, encryptionKey, keepDays: 90 })
      const { revision } = (await mine()).backup
      await ok(change(null, revision))
      await agent.turn()
      await agent.turn()
      assert.deepEqual([given.keep.length, given.keep.at(-1)], [3, null])
      assert.equal((await mine()).backup.state, 'Off')
      // The copies that are in the store can still be opened.
      assert.equal((await ok(call(recovery, owner, {}))).encryptionKey, encryptionKey)
    } finally {
      shop.close()
    }
  })

  await t.test('The portal never connects to itself, and says why a setup stopped', async () => {
    const id = randomUUID()
    await ok(
      call('platform/fleet/setups', owner, {
        id,
        name: 'Wrong machine',
        environment: 'Test',
        address: 'https://wrong.example.com',
        school: null,
        admin: '',
        apps: ['ERP'],
        release: '1.1.0',
        privateCertificate: false,
        connection: {
          host: '127.0.0.1',
          port: 22,
          user: 'root',
          password: 'not-kept-anywhere',
          privateKey: '',
          passphrase: '',
        },
      }),
    )
    let setup
    for (let i = 0; i < 50 && setup?.status !== 'Failed'; i++) {
      await new Promise((done) => setTimeout(done, 100))
      setup = (await see()).servers.find((s) => s.id === id).setup
    }
    assert.match(setup.error, /belongs to the portal itself/)
    const kept = await asTeam(
      'staff-platform',
      sql`SELECT to_jsonb(steps)::text||error AS all
      FROM campus.fleet_setups WHERE server_id=${id}`,
    )
    assert.ok(!kept.rows[0].all.includes('not-kept-anywhere'))
    // Removing a server that never ran takes its waiting first release along.
    await ok(call(`platform/fleet/servers/${id}/remove`, owner, {}))
    assert.equal((await rollout(setup.rollout)).status, 'Cancelled')
  })
}
