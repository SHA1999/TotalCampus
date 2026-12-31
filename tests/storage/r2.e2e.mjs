// Runs Cloudflare's own local R2 (Wrangler) and sends it what the app sends. No account and no Docker needed.
// To try a real bucket instead, name a file with its settings, which pnpm storage:bucket writes:
//   TC_TEST_STORAGE_ENV=.local/r2-test.env pnpm test:storage
// Use an empty bucket for that. The test leaves a few small files in it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { parseEnv } from 'node:util'
import pg from 'pg'
import { providerContract } from './contract.mjs'

const wrangler = 'wrangler@4.177.0'
const real = process.env.TC_TEST_STORAGE_ENV

test('Cloudflare R2 holds the files of a school', async (t) => {
  mkdirSync('.local', { recursive: true })
  const home = mkdtempSync(resolve('.local/storage-test-'))
  for (const name of Object.keys(process.env))
    if (name.startsWith('STORAGE_')) delete process.env[name]
  Object.assign(process.env, {
    TC_HOME: home,
    TC_AUTH: 'keycloak',
    TC_DB_PORT: process.env.TC_TEST_DB_PORT || '55438',
  })
  const tool = (file, ...args) =>
    execFileSync(process.execPath, ['tools/' + file, ...args], { encoding: 'utf8' })
  let api, server
  const stop = async () => {
    if (!server) return
    const ended = new Promise((done) => server.once('exit', done))
    process.kill(-server.pid, 'SIGTERM')
    server = undefined
    await ended
  }
  t.after(async () => {
    await api?.$client.end()
    await stop()
    tool('database.mjs', 'stop')
    rmSync(home, { recursive: true, force: true })
  })

  const port = process.env.TC_TEST_STORAGE_PORT || '19100'
  const site = 'http://127.0.0.1:' + port
  const settings = real
    ? parseEnv(readFileSync(real, 'utf8'))
    : {
        STORAGE_PROVIDER: 'r2',
        STORAGE_ENDPOINT: site + '/cdn-cgi/local/r2/s3',
        STORAGE_BUCKET: 'campusweave-test',
        STORAGE_ACCESS_KEY: 'campus-app',
        STORAGE_SECRET_KEY: randomBytes(24).toString('hex'),
      }
  const place = join(home, 'r2')
  const start = async () => {
    server = spawn(
      'pnpm',
      ['dlx', wrangler, 'dev', '--local', '--ip', '127.0.0.1', '--port', port],
      {
        cwd: place,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' },
      },
    )
    let said = ''
    for (const out of [server.stdout, server.stderr]) out.on('data', (x) => (said += x))
    for (let i = 0; !(await fetch(site).catch(() => null))?.ok; i++) {
      assert.ok(i < 180 && server.exitCode === null, 'Wrangler does not start:\n' + said)
      await wait(1000)
    }
  }
  if (!real) {
    mkdirSync(place)
    writeFileSync(
      join(place, 'worker.js'),
      'export default { fetch: () => new Response("ready") }\n',
    )
    writeFileSync(
      join(place, 'wrangler.json'),
      JSON.stringify({
        name: 'campus-r2-test',
        main: 'worker.js',
        compatibility_date: '2026-12-01',
        r2_buckets: [
          {
            binding: 'FILES',
            bucket_name: settings.STORAGE_BUCKET,
            local_dev: {
              experimental_s3_credentials: {
                accessKeyId: settings.STORAGE_ACCESS_KEY,
                secretAccessKey: settings.STORAGE_SECRET_KEY,
              },
            },
          },
        ],
      }),
    )
    await start()
  }
  tool('database.mjs', 'start')
  tool('database.mjs', 'seed')
  const { openStorage, readAll, storageConfig } =
    await import('../../packages/storage/dist/index.js')
  const { connection, scoped } = await import('../../packages/database/dist/index.js')
  const { connectStorage, saveObject } = await import('../../packages/domain/dist/index.js')
  const env = (values) =>
    Object.entries(values)
      .map(([k, v]) => `${k}=${v}\n`)
      .join('')
  writeFileSync(join(home, 'storage.env'), env(settings))
  const config = storageConfig(settings)
  const store = await connectStorage()
  assert.equal(store.provider, 'r2')

  await providerContract(t, store)
  await t.test('nobody reads the bucket without its key', async () => {
    await store.upload('maple/crm/private', Buffer.from('x'))
    const open = await fetch(`${config.endpoint}/${config.bucket}/maple/crm/private`)
    assert.ok([400, 401, 403].includes(open.status), String(open.status))
    const other = await openStorage({ ...config, bucket: 'another-bucket' })
    await assert.rejects(other.check(), /Cannot open the bucket another-bucket/)
    const wrong = await openStorage({ ...config, secretKey: 'wrong-secret' })
    await assert.rejects(wrong.check(), (err) => !err.message.includes('wrong-secret'))
  })
  await t.test('files move here from another store and stay there too', async () => {
    const directory = join(home, 'older')
    const older = await openStorage({ provider: 'filesystem', directory })
    const large = randomBytes(3_000_000)
    await older.upload('maple/learning/film', large)
    for (let i = 0; i < 20; i++) await older.upload('cedar/crm/' + i, Buffer.from('file ' + i))
    const from = join(home, 'older.env')
    writeFileSync(from, env({ STORAGE_PROVIDER: 'filesystem', STORAGE_DIRECTORY: directory }))
    assert.match(tool('storage.mjs', 'copy', '--from', from), /^21 files copied and compared, 0 /)
    await older.upload('cedar/crm/late', Buffer.from('added during the move'))
    assert.match(tool('storage.mjs', 'copy', '--from', from), /^1 files copied.* 21 were there/)
    assert.ok((await readAll(await store.download('maple/learning/film'))).equals(large))
    assert.equal(await older.exists('maple/learning/film'), true)
  })
  await t.test('the check knows every table that names a file', async () => {
    const report = () =>
      spawnSync(process.execPath, ['tools/storage.mjs', 'check'], { encoding: 'utf8' })
    const before = report()
    assert.match(before.stdout, /files on record, 0 missing/, before.stderr)
    // A document of a person at work. The list of tables was once written by hand and left these out, so
    // cleaning would have deleted them.
    const read = (name) => readFileSync(join(home, name), 'utf8').trim()
    const owner = new pg.Client({
      ...{ host: '127.0.0.1', port: Number(read('port')), database: 'postgres' },
      ...{ user: 'tc_owner', password: read('owner.key') },
    })
    await owner.connect()
    try {
      const person = randomUUID()
      await owner.query(
        `INSERT INTO campus.employees(school_id,id,code,name,designation,department,joined)
         VALUES('maple',$1,'E-901','Ravi Menon','Teacher','Science','2026-06-01')`,
        [person],
      )
      await owner.query(
        `INSERT INTO campus.employee_documents(school_id,id,employee_id,kind,title,file_name,file_kind,bytes,
           sha256,object_key)
         VALUES('maple',gen_random_uuid(),$1,'Other','Letter','letter.pdf','application/pdf',1,repeat('a',64),
           'maple/staff/one/two')`,
        [person],
      )
    } finally {
      await owner.end()
    }
    const after = report()
    assert.equal(after.status, 1)
    assert.match(after.stdout, /, 1 missing from storage/)
  })
  if (!real)
    await t.test('an outage gives a clear error, and files survive a restart', async () => {
      await store.upload('maple/crm/kept', Buffer.from('still here'))
      api = connection('api')
      const save = () =>
        scoped(api, { school: 'maple', user: 'staff-maple' }, (tx) =>
          saveObject(
            tx,
            { school: 'maple', area: 'crm', record: 'outage', label: 'x' },
            Buffer.from('x'),
          ),
        )
      await stop()
      await assert.rejects(save(), (err) => err.status === 503 && /not available/.test(err.message))
      // The worker and the API refuse to start without their files.
      const started = spawnSync(process.execPath, ['apps/worker/dist/index.js'], {
        encoding: 'utf8',
      })
      assert.equal(started.status, 1)
      assert.match(started.stderr, /Cannot open the bucket campusweave-test/)
      await start()
      assert.equal((await readAll(await store.download('maple/crm/kept'))).toString(), 'still here')
      await save()
    })
})
