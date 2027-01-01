// A real update on a real server: the agent moves the whole app from one release to the next in Docker while
// a visitor keeps asking for pages, then a broken release, a rollback and a lost agent.
//   TC_FLEET_IMAGE=campusweave:test pnpm test:fleet      (without it, the image is built first)
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createAgent, fileStore, memoryStore, restore } from '../../infra/fleet/agent/agent.mjs'
import { docker } from '../../infra/fleet/agent/docker.mjs'
import { signRelease } from '../../infra/fleet/agent/release.mjs'

const sh = (...args) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 20e6 }).trim()
const latest = parseInt(readdirSync('packages/database/migrations').sort().at(-1), 10)
const registry = '127.0.0.1:5055'
const project = 'campus-fleet-test'
// Stands for the store of any provider.
const storeImage = 'chrislusf/seaweedfs:4.60'
const second = 'campus-fleet-second'
const shop = 'campus-fleet-store'

test('A server takes a release, refuses a broken one and goes back', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'campus-fleet-'))
  const compose = (...args) =>
    sh(
      ...[
        'compose',
        '-p',
        project,
        '--project-directory',
        folder,
        '-f',
        join(folder, 'compose.yml'),
      ],
      ...[
        '--env-file',
        join(folder, 'site.env'),
        '--env-file',
        join(folder, 'images.env'),
        ...args,
      ],
    )
  const other = mkdtempSync(join(tmpdir(), 'campus-fleet-'))
  t.after(() => {
    spawnSync('docker', ['rm', '-f', '-v', 'campus-fleet-registry', shop])
    for (const [name, at] of [
      [second, other],
      [project, folder],
    ]) {
      if (existsSync(join(at, 'compose.yml')))
        sh(
          ...['compose', '-p', name, '--project-directory', at, '-f', join(at, 'compose.yml')],
          ...['--env-file', join(at, 'site.env'), '--env-file', join(at, 'images.env')],
          ...['--profile', 'tools', 'down', '--volumes', '--timeout', '5'],
        )
      spawnSync('docker', ['volume', 'rm', '-f', name + '_before_restore'])
      rmSync(at, { recursive: true, force: true })
    }
  })
  let base = process.env.TC_FLEET_IMAGE
  if (!base) {
    base = 'campusweave:test'
    sh('build', '-q', '-f', 'infra/fleet/image/Dockerfile', '-t', base, '.')
  }
  sh('run', '-d', '--name', 'campus-fleet-registry', '-p', registry + ':5000', 'registry:2')
  // Three small variations of the same build, so that only the release changes.
  const publish = (version, extra = '') => {
    const tag = `${registry}/campus:${version}`
    execFileSync('docker', ['build', '-q', '-t', tag, '-'], {
      input: `FROM ${base}\nENV TC_RELEASE=${version}\n${extra}`,
    })
    sh('push', '-q', tag)
    return JSON.parse(sh('inspect', '-f', '{{json .RepoDigests}}', tag)).find((d) =>
      d.startsWith(registry),
    )
  }
  // As in a real release, a school's image does not have the owner portal.
  const school = 'RUN rm -r apps/platform'
  const before = `packages/database/migrations/${String(latest).padStart(3, '0')}_*.sql`
  const images = {
    '1.0.0': publish(
      '1.0.0',
      `${school} && rm ${before} && echo 1 > apps/web/.next/static/chunks/old.js`,
    ),
    '1.1.0': publish('1.1.0', school),
    '1.2.0': publish('1.2.0', school + ' apps/lms/.next/server'),
  }
  const company = publish('1.1.0-company', 'ENV TC_RELEASE=1.1.0')
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  const secret = privateKey.export({ format: 'pem', type: 'pkcs8' })
  const job = (version, kind = 'Update') => ({
    id: version + kind,
    kind,
    release: version,
    ...signRelease(
      {
        version,
        commit: 'a'.repeat(40),
        image: images[version],
        ...(version === '1.1.0' ? { company } : {}),
        migration: version === '1.0.0' ? latest - 1 : latest,
        oldest: latest - 1,
        built: new Date().toISOString(),
        notes: '',
      },
      secret,
    ),
  })

  const driver = docker({ folder, project, status: 8097, patience: 90 })
  await driver.setup({ site: 'http://127.0.0.1', http: 8098, https: 8099, practice: true })
  const store = fileStore(join(folder, 'state.json'))
  const told = []
  let next = null
  let apps = ['ERP', 'CRM', 'HRMS', 'LMS', 'Portal']
  const agentOf = (linger) =>
    createAgent({
      driver,
      store,
      linger,
      outcome: memoryStore(null),
      owner: {
        ask: async () => ({ job: next, apps }),
        tell: async (id, progress) => told.push(progress),
      },
      releaseKey: publicKey.export({ format: 'pem', type: 'spki' }),
    })
  const agent = agentOf()
  const take = async (work) => {
    next = work
    await agent.turn()
    next = null
    const end = told.at(-1)
    const said = join(folder, 'last-failure.log')
    if (end.status === 'Failed' && existsSync(said)) console.error(readFileSync(said, 'utf8'))
    return end
  }
  // Each part needs the one before it, so the first that fails ends the test.
  const step = async (name, work) => {
    let failed
    await t.test(name, () => work().catch((err) => ((failed = err), Promise.reject(err))))
    if (failed) throw Error('Stopped at: ' + name)
  }
  const site = 'http://127.0.0.1:8098'
  // A visitor who asks for a page and the API all the time and notes what went wrong.
  const visitor = () => {
    const seen = { asked: 0, wrong: [] }
    let going = true
    const loop = async (path) => {
      while (going) {
        const status = await fetch(site + path, { signal: AbortSignal.timeout(15000) })
          .then(async (r) => (await r.arrayBuffer(), r.status))
          .catch((err) => err.cause?.code ?? err.name)
        seen.asked++
        if (status !== 200) seen.wrong.push([path, status])
        await wait(40)
      }
    }
    const loops = ['/signed-out', '/api/health', '/m'].map(loop)
    return async () => {
      going = false
      await Promise.all(loops)
      return seen
    }
  }

  await step('The first release opens an empty server', async () => {
    assert.equal((await fetch(site)).status, 503)
    const end = await take(job('1.0.0'))
    assert.equal(end.status, 'Done', end.error)
    assert.deepEqual([end.report.slot, end.report.migration], ['blue', latest - 1])
    assert.equal(end.report.healthy, true, JSON.stringify(end.report.checks))
    compose(
      ...['run', '--rm', '-T', 'tools', 'node', 'tools/school.mjs', 'add', '--local'],
      ...['--id', 'green', '--name', 'Green Valley School', '--admin', 'Meera Iyer'],
    )
    const answer = await fetch(site + '/api/public/schools/GREEN')
    assert.equal(answer.status, 200)
  })

  await step('An update changes the database and the app while people use it', async () => {
    const stop = visitor()
    const end = await take(job('1.1.0'))
    const seen = await stop()
    assert.equal(end.status, 'Done', end.error)
    assert.deepEqual([end.report.release, end.report.slot], ['1.1.0', 'green'])
    assert.deepEqual([end.report.migration, end.report.previous], [latest, '1.0.0'])
    assert.deepEqual(seen.wrong, [], `of ${seen.asked} requests`)
    t.diagnostic(`update: ${seen.asked} requests, none failed`)
    // The school is still there, and the copy from before the change can be read.
    assert.equal((await fetch(site + '/api/public/schools/GREEN')).status, 200)
    const [copy] = readdirSync(join(folder, 'backups'))
    cpSync(join(folder, 'backups', copy), join(folder, 'home', 'copy.dump'))
    const list = execFileSync(
      'docker',
      ['run', '--rm', '-i', 'postgres:17-bookworm', 'pg_restore', '--list'],
      { input: readFileSync(join(folder, 'backups', copy)), encoding: 'utf8' },
    )
    assert.match(list, /TABLE DATA campus schools/)
  })

  await step('A copy that fails leaves nothing behind on the disk', async () => {
    const names = () => readdirSync(join(folder, 'backups'))
    const before = names()
    // From an agent that was stopped in the middle.
    writeFileSync(join(folder, 'backups', 'old.dump.new'), 'half')
    writeFileSync(join(folder, 'backups', 'old.identity.dump'), 'no school beside it')
    const database = project + '-database-1'
    execFileSync('docker', ['exec', database, 'chmod', '-x', '/usr/lib/postgresql/17/bin/pg_dump'])
    try {
      await assert.rejects(driver.backup(), /could not be copied/)
    } finally {
      execFileSync('docker', [
        'exec',
        database,
        'chmod',
        '+x',
        '/usr/lib/postgresql/17/bin/pg_dump',
      ])
    }
    assert.deepEqual(names(), before)
  })

  await step('A page that was open before finds its scripts in the old slot', async () => {
    // Only the first release has this script.
    const old = await fetch(site + '/_next/static/chunks/old.js')
    assert.deepEqual([old.status, (await old.text()).trim()], [200, '1'])
  })

  await step('A broken release never opens', async () => {
    const stop = visitor()
    const quick = createAgent({
      driver: docker({ folder, project, status: 8097, patience: 25 }),
      store,
      outcome: memoryStore(null),
      owner: {
        ask: async () => ({ job: job('1.2.0'), apps }),
        tell: async (id, progress) => told.push(progress),
      },
      releaseKey: publicKey.export({ format: 'pem', type: 'spki' }),
    })
    await quick.turn()
    const seen = await stop()
    const end = told.at(-1)
    assert.equal(end.status, 'Failed')
    assert.match(end.error, /did not pass its checks/)
    assert.deepEqual([end.report.release, end.report.healthy], ['1.1.0', true])
    assert.deepEqual(seen.wrong, [], `of ${seen.asked} requests`)
  })

  await step('A rollback brings the old app back on the newer database', async () => {
    const stop = visitor()
    const end = await take(job('1.0.0', 'Rollback'))
    const seen = await stop()
    assert.equal(end.status, 'Done', end.error)
    assert.deepEqual([end.report.release, end.report.migration], ['1.0.0', latest])
    assert.deepEqual(seen.wrong, [], `of ${seen.asked} requests`)
    t.diagnostic(`rollback: ${seen.asked} requests, none failed`)
    assert.equal((await fetch(site + '/api/public/schools/GREEN')).status, 200)
  })

  await step('The old slot closes later, and the school does not need the agent', async () => {
    const state = store.read()
    store.write({ ...state, retire: { ...state.retire, at: 0 } })
    await agent.turn()
    assert.equal(store.read().retire, null)
    assert.equal(compose('ps', '-q', state.retire.slot), '')
    assert.equal((await fetch(site + '/signed-out')).status, 200)
    assert.equal((await fetch(site + '/_next/static/chunks/nothing.js')).status, 404)
    // The image that failed is gone. The one to go back to is still here, without the registry.
    const here = sh('image', 'ls', '--digests', '--format', '{{.Repository}}@{{.Digest}}')
    assert.deepEqual(
      ['1.0.0', '1.1.0', '1.2.0'].map((v) => here.includes(images[v])),
      [true, true, false],
    )
  })

  await step('The server of the company gets the image with the owner portal', async () => {
    const portal = () =>
      spawnSync('docker', ['exec', compose('ps', '-q', store.read().slot), 'ls', 'apps/platform'])
        .status === 0
    assert.equal((await take(job('1.1.0'))).status, 'Done')
    assert.equal(portal(), false)
    const schools = apps
    apps = [...schools, 'Platform']
    await agent.turn()
    assert.deepEqual(store.read().apps, apps)
    assert.equal(portal(), true)
    // And a school again, with the image that is still here.
    apps = schools
    await agent.turn()
    assert.equal(portal(), false)
    assert.equal((await take(job('1.0.0', 'Rollback'))).status, 'Done')
  })

  await step('The app takes the bucket that the portal sent, and nothing before it', async () => {
    const seen = () =>
      JSON.parse(
        compose(
          ...['run', '--rm', '-T', 'tools', 'node', '-e'],
          `console.log(JSON.stringify(require('./packages/domain/dist/index.js').storageSettings()))`,
        ),
      )
    assert.deepEqual(seen(), { provider: 'filesystem', directory: '/home/campus/files' })
    const bucket = {
      ...{ provider: 's3', region: 'ap-south-1', endpoint: 'https://s3.ap-south-1.amazonaws.com' },
      ...{ bucket: 'campusweave-green-0a1b2c3d', accessKey: 'key', secretKey: 'sec/ret+key=' },
    }
    await assert.rejects(driver.files({ ...bucket, bucket: 'x\nTC_ENV=other' }), /no sense/)
    const disk = readFileSync(join(folder, 'files.env'), 'utf8')
    await driver.files(bucket)
    assert.equal(statSync(join(folder, 'files.env')).mode & 0o777, 0o600)
    assert.deepEqual(seen(), { ...bucket, forcePathStyle: true })
    // Nobody has that bucket.
    writeFileSync(join(folder, 'files.env'), disk)
  })

  // SeaweedFS stands for any store that speaks the S3 protocol. The keys look like those of Amazon.
  const keys = { accessKey: 'AKIAEXAMPLE', secretKey: 'wJalr/XUtnFEMI+K7MDENG=' }
  const settings = {
    ...{ endpoint: `http://${shop}:8333`, region: 'ap-south-1', bucket: 'school-backups', ...keys },
    ...{ prefix: 'campusweave/green-0a1b2c3d', encryptionKey: randomBytes(32).toString('hex') },
    keepDays: 7,
  }
  const sql = (query) =>
    compose('exec', '-T', 'database', 'psql', '-U', 'tc_owner', '-d', 'postgres', '-Atqc', query)
  const schools = () => sql(`SELECT string_agg(id,',' ORDER BY id) FROM campus.schools`)
  const until = async (test, message) => {
    for (let i = 0; !(await test()); i++) {
      assert.ok(i < 60, message)
      await wait(1000)
    }
  }
  // A finished piece of the journal, as it comes by itself every five minutes.
  const shipped = async () => {
    const file = sql('SELECT pg_walfile_name(pg_switch_wal())')
    await until(
      () => sql('SELECT last_archived_wal FROM pg_stat_archiver') >= file,
      'The change did not reach the store',
    )
  }
  const say = async (text) => t.diagnostic(text)

  await step('Copies go to a store, and a wrong key is noticed', async () => {
    writeFileSync(
      join(other, 'store.json'),
      JSON.stringify({
        identities: [
          {
            ...{ name: 'school', actions: ['Admin', 'Read', 'Write', 'List'] },
            credentials: [keys],
          },
        ],
      }),
    )
    sh(
      ...['run', '-d', '--name', shop, '--network', project + '_campus'],
      ...['-v', join(other, 'store.json') + ':/store.json:ro', storeImage],
      ...[
        'server',
        '-s3',
        '-s3.config=/store.json',
        '-dir=/data',
        '-ip.bind=0.0.0.0',
        '-volume.max=20',
      ],
      '-master.volumeSizeLimitMB=256',
    )
    const make = () =>
      spawnSync('docker', ['exec', '-i', shop, 'weed', 'shell'], {
        input: 's3.bucket.create -name school-backups\ns3.bucket.list\n',
        encoding: 'utf8',
      }).stdout
    await until(() => /school-backups/.test(make()), 'The store does not start')
    await driver.tend()
    assert.deepEqual((await driver.health()).copies.last, null)
    const wrong = { revision: randomUUID(), settings: { ...settings, secretKey: 'wrong' } }
    await assert.rejects(driver.keep(wrong), /did not accept a trial file/)
    assert.match((await driver.health()).copies.problem, /did not accept a trial file/)
    const revision = randomUUID()
    await driver.keep({ revision, settings })
    assert.equal(statSync(join(folder, 'backup/backup.env')).mode & 0o777, 0o400)
    // First the full copy, then the test of it. The agent starts both by itself.
    await driver.tend()
    const { last, ...first } = (await driver.health()).copies
    assert.ok(last, first.problem)
    await driver.tend()
    const { copies } = await driver.health()
    assert.deepEqual([copies.revision, copies.problem, !!copies.tested], [revision, '', true])
  })

  await step('Nothing in the store can be read without the key', async () => {
    const found = spawnSync(
      'docker',
      ['exec', shop, 'grep', '-rlE', 'Green Valley|PGDMP', '/data'],
      {
        encoding: 'utf8',
      },
    )
    assert.equal(found.stdout, '')
  })

  await step('A mistake is undone by going back to the moment before it', async () => {
    const before = schools()
    sql(`CREATE TABLE campus.kept(n int); INSERT INTO campus.kept VALUES(1)`)
    await wait(1500)
    const time = new Date().toISOString()
    await wait(1500)
    sql(`UPDATE campus.schools SET name='Wrong name' WHERE id='green'; DROP TABLE campus.kept`)
    await shipped()
    // Without --replace it only looks.
    const seen = await restore({ driver, store, step: say, time })
    assert.equal(seen.schools, before.split(',').length)
    assert.equal(sql(`SELECT name FROM campus.schools WHERE id='green'`), 'Wrong name')
    const begun = Date.now()
    await restore({ driver, store, step: say, time, replace: true })
    t.diagnostic(`restored in ${Math.round((Date.now() - begun) / 1000)} seconds`)
    assert.equal(sql(`SELECT name FROM campus.schools WHERE id='green'`), 'Green Valley School')
    assert.equal(sql('SELECT n FROM campus.kept'), '1')
    assert.equal((await fetch(site + '/api/public/schools/GREEN')).status, 200)
    // The copies go on in the same place, on the new line of history.
    sql(`INSERT INTO campus.kept VALUES(2)`)
    await driver.tend()
    assert.equal((await driver.health()).copies.problem, '')
    sql(`INSERT INTO campus.kept VALUES(3)`)
    await shipped()
  })

  await step('A lost server comes back on another machine from the recovery file', async () => {
    compose('stop')
    const next = docker({ folder: other, project: second, status: 8094, patience: 90 })
    await next.setup({ site: 'http://127.0.0.1', http: 8095, https: 8096, practice: true })
    const state = fileStore(join(other, 'state.json'))
    const end = []
    await createAgent({
      driver: next,
      store: state,
      outcome: memoryStore(null),
      owner: {
        ask: async () => ({ job: job('1.1.0'), apps }),
        tell: async (id, progress) => end.push(progress),
      },
      releaseKey: publicKey.export({ format: 'pem', type: 'spki' }),
    }).turn()
    assert.equal(end.at(-1).status, 'Done', end.at(-1).error)
    sh('network', 'connect', second + '_campus', shop)
    await restore({ driver: next, store: state, step: say, recovery: settings, replace: true })
    const found = await fetch('http://127.0.0.1:8095/api/public/schools/GREEN')
    assert.equal(found.status, 200)
    const rows = sh(
      ...['exec', second + '-database-1', 'psql', '-U', 'tc_owner', '-d', 'postgres', '-Atqc'],
      'SELECT string_agg(n::text,$$,$$ ORDER BY n) FROM campus.kept',
    )
    assert.equal(rows, '1,2,3')
    for (const name of ['owner.key', 'accounts.json'])
      assert.equal(
        readFileSync(join(other, 'home', name), 'utf8'),
        readFileSync(join(folder, 'home', name), 'utf8'),
      )
  })
})
