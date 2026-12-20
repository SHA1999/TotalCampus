// Starts its own MinIO in Docker with the same Compose file and tool as pnpm dev, on other ports.
// Nothing touches the containers or data of pnpm dev.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseEnv } from 'node:util'
import { providerContract } from './contract.mjs'

test('MinIO holds the files of both schools', async (t) => {
  mkdirSync('.local', { recursive: true })
  const home = mkdtempSync(resolve('.local/storage-test-'))
  const project = process.env.TC_TEST_STORAGE_PROJECT || 'totalcampus-storage-test'
  delete process.env.STORAGE_PROVIDER
  Object.assign(process.env, {
    TC_HOME: home,
    TC_AUTH: 'keycloak',
    TC_DB_PORT: process.env.TC_TEST_DB_PORT || '55438',
    TC_STORAGE_HOME: resolve(home, 'storage'),
    TC_STORAGE_PROJECT: project,
    TC_STORAGE_PORT: process.env.TC_TEST_STORAGE_PORT || '19100',
    TC_STORAGE_CONSOLE_PORT: process.env.TC_TEST_STORAGE_CONSOLE_PORT || '19101',
  })
  const tool = (file, cmd) =>
    execFileSync(process.execPath, ['tools/' + file, cmd], {
      stdio: ['ignore', 'inherit', 'inherit'],
    })
  let api
  t.after(async () => {
    await api?.$client.end()
    try {
      tool('storage.mjs', 'reset')
    } finally {
      tool('database.mjs', 'stop')
      rmSync(home, { recursive: true, force: true })
    }
  })
  tool('database.mjs', 'start')
  tool('database.mjs', 'seed')
  tool('storage.mjs', 'start')
  const settings = parseEnv(readFileSync(resolve(home, 'storage.env'), 'utf8'))
  const { openStorage, readAll, storageConfig } =
    await import('../../packages/storage/dist/index.js')
  const { connection, scoped } = await import('../../packages/database/dist/index.js')
  const { connectStorage, saveObject } = await import('../../packages/domain/dist/index.js')
  const config = storageConfig(settings)
  const store = await connectStorage()
  assert.equal(store.provider, 'minio')

  await providerContract(t, store)
  await t.test('the bucket is private and the app key is limited to it', async () => {
    const root = parseEnv(readFileSync(resolve(home, 'storage/storage.env'), 'utf8'))
    assert.notEqual(root.MINIO_ROOT_PASSWORD, settings.STORAGE_SECRET_KEY)
    assert.equal(settings.MINIO_ROOT_PASSWORD, undefined)
    await store.upload('maple/crm/private', Buffer.from('x'))
    const open = await fetch(`${config.endpoint}/${config.bucket}/maple/crm/private`)
    assert.equal(open.status, 403)
    const other = await openStorage({ ...config, bucket: 'another-bucket' })
    await assert.rejects(other.check(), /Cannot open the bucket another-bucket/)
    const wrong = await openStorage({ ...config, secretKey: 'wrong-secret' })
    await assert.rejects(wrong.check(), (err) => !err.message.includes('wrong-secret'))
  })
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
    tool('storage.mjs', 'stop')
    await assert.rejects(save(), (err) => err.status === 503 && /not available/.test(err.message))
    // The worker and the API refuse to start without their files.
    const started = spawnSync(process.execPath, ['apps/worker/dist/index.js'], { encoding: 'utf8' })
    assert.equal(started.status, 1)
    assert.match(started.stderr, /Cannot open the bucket school-platform/)
    tool('storage.mjs', 'start')
    assert.equal((await readAll(await store.download('maple/crm/kept'))).toString(), 'still here')
    await save()
  })
})
