// A real update on a real server: the agent moves the whole app from one release to the next in Docker while
// a visitor keeps asking for pages, then a broken release, a rollback and a lost agent.
//   TC_FLEET_IMAGE=campusweave:test pnpm test:fleet      (without it, the image is built first)
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { generateKeyPairSync } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import { createAgent, fileStore, memoryStore } from '../../infra/fleet/agent/agent.mjs'
import { docker } from '../../infra/fleet/agent/docker.mjs'
import { signRelease } from '../../infra/fleet/agent/release.mjs'

const sh = (...args) => execFileSync('docker', args, { encoding: 'utf8', maxBuffer: 20e6 }).trim()
const latest = parseInt(readdirSync('packages/database/migrations').sort().at(-1), 10)
const registry = '127.0.0.1:5055'
const project = 'campus-fleet-test'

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
  t.after(() => {
    if (existsSync(join(folder, 'compose.yml')))
      compose('--profile', 'tools', 'down', '--volumes', '--timeout', '5')
    sh('rm', '-f', 'campus-fleet-registry')
    rmSync(folder, { recursive: true, force: true })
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
  const before = `packages/database/migrations/${String(latest).padStart(3, '0')}_*.sql`
  const images = {
    '1.0.0': publish('1.0.0', `RUN rm ${before} && echo 1 > apps/web/.next/static/chunks/old.js`),
    '1.1.0': publish('1.1.0'),
    '1.2.0': publish('1.2.0', 'RUN rm -r apps/lms/.next/server'),
  }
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
  let apps = null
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
      endpoint: `https://${'c'.repeat(32)}.r2.cloudflarestorage.com`,
      ...{ bucket: 'campusweave-green-0a1b2c3d', accessKey: 'key', secretKey: 'secret' },
    }
    await assert.rejects(driver.files({ ...bucket, bucket: 'x\nTC_ENV=other' }), /no sense/)
    await driver.files(bucket)
    assert.equal(statSync(join(folder, 'files.env')).mode & 0o777, 0o600)
    const { provider, region, ...now } = seen()
    assert.deepEqual([provider, region], ['r2', 'auto'])
    assert.deepEqual(now, { ...bucket, forcePathStyle: true })
  })
})
