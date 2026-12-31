// Runs MinIO for development and looks after stored files.
//   start   start MinIO, create the private bucket, write storage.env to TC_HOME, then move
//   stop    stop the container and keep its files
//   reset   delete the development container and every file in it
//   move    copy file contents still in PostgreSQL to object storage, then clear them there
//   check   compare the file records with the stored objects and change nothing
//   clean   delete objects that no record uses and that are more than a day old
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import pg from 'pg'
import { databaseHost } from './schools.mjs'

const commands = ['start', 'stop', 'reset', 'move', 'check', 'clean']
const cmd = process.argv[2]
if (!commands.includes(cmd)) throw Error('Expected ' + commands.join(', '))
const home = resolve(process.env.TC_HOME || '.local/demo')
const storageHome = resolve(process.env.TC_STORAGE_HOME || '.local/storage')
const containers = ['start', 'stop', 'reset'].includes(cmd)
if (containers && process.env.TC_ENV === 'production')
  throw Error('Production uses OCI Object Storage. See docs/object-storage.md.')
// The offline demo and an external store need no container.
const external = process.env.TC_AUTH === 'local' || !!process.env.STORAGE_PROVIDER

function developmentEnv() {
  mkdirSync(storageHome, { recursive: true, mode: 0o700 })
  const path = join(storageHome, 'storage.env')
  if (!existsSync(path)) {
    const secret = () => randomBytes(24).toString('hex')
    const port = Number(process.env.TC_STORAGE_PORT || 9000)
    writeFileSync(
      path,
      [
        'MINIO_ROOT_USER=campus-root',
        'MINIO_ROOT_PASSWORD=' + secret(),
        'TC_STORAGE_PROJECT=' + (process.env.TC_STORAGE_PROJECT || 'totalcampus-storage'),
        'TC_STORAGE_PORT=' + port,
        'TC_STORAGE_CONSOLE_PORT=' + Number(process.env.TC_STORAGE_CONSOLE_PORT || 9001),
        'STORAGE_PROVIDER=minio',
        'STORAGE_ENDPOINT=http://127.0.0.1:' + port,
        'STORAGE_BUCKET=school-platform',
        'STORAGE_REGION=us-east-1',
        'STORAGE_ACCESS_KEY=campus-app',
        'STORAGE_SECRET_KEY=' + secret(),
        'STORAGE_FORCE_PATH_STYLE=true',
        '',
      ].join('\n'),
      { mode: 0o600 },
    )
  }
  return { path, values: parseEnv(readFileSync(path, 'utf8')) }
}
function compose(...args) {
  const { path } = developmentEnv()
  try {
    execFileSync(
      'docker',
      ['compose', '--env-file', path, '-f', resolve('infra/storage/compose.yml'), ...args],
      { stdio: ['ignore', 'inherit', 'inherit'] },
    )
  } catch {
    throw Error(
      'MinIO did not start. Check that Docker Desktop is running and see the output above, or use pnpm dev:local for the offline demo.',
    )
  }
}

// Every table that holds files. "record" is the part of the object key that names the row.
const tables = [
  { name: 'media', area: 'crm', record: 'id', keys: ['id'] },
  { name: 'learning_file_parts', area: 'learning', record: 'file_id', keys: ['file_id', 'part'] },
  { name: 'onboarding_documents', area: 'onboarding', record: 'id', keys: ['id'] },
]
// Tables added after the move to object storage, so there is nothing to move.
const neverInDatabase = ['photos', 'school_logos']
async function withStores(work) {
  const { connectStorage } = await import('../packages/domain/dist/index.js')
  const store = await connectStorage()
  const read = (name) => readFileSync(join(home, name), 'utf8').trim()
  const client = new pg.Client({
    host: databaseHost(read),
    port: Number(read('port')),
    database: 'postgres',
    user: 'tc_owner',
    password: read('owner.key'),
  })
  await client.connect()
  try {
    return await work(store, client)
  } finally {
    await client.end()
  }
}

// The bytes are already encrypted with a label for their school and record, so they move unchanged.
// Each one is read back and compared before the database copy is cleared. Safe to stop and run again.
async function move(store, client) {
  const { randomUUID } = await import('node:crypto')
  const { readAll } = await import('../packages/storage/dist/index.js')
  let moved = 0
  for (const { name, area, record, keys } of tables)
    for (;;) {
      const { rows } = await client.query(
        `SELECT school_id,${keys.join()},payload FROM campus.${name} WHERE payload IS NOT NULL LIMIT 8`,
      )
      if (!rows.length) break
      for (const row of rows) {
        const key = [row.school_id, area, row[record], randomUUID()].join('/')
        await store.upload(key, row.payload, { contentType: 'application/octet-stream' })
        if (!(await readAll(await store.download(key))).equals(row.payload))
          throw Error('The stored copy differs from the database. Nothing was cleared for ' + key)
        const where = keys.map((k, i) => `${k}=$${i + 3}`).join(' AND ')
        const done = await client.query(
          `UPDATE campus.${name} SET object_key=$2,payload=NULL
           WHERE school_id=$1 AND ${where} AND payload IS NOT NULL`,
          [row.school_id, key, ...keys.map((k) => row[k])],
        )
        // The record was deleted or expired in the meantime.
        if (!done.rowCount) await store.delete(key)
        else moved++
      }
    }
  console.log(
    moved
      ? `Moved ${moved} stored files to ${store.provider}.`
      : 'All files are in ' + store.provider + '.',
  )
}

// Files added in the offline demo follow it into MinIO, so both ways of running show the same files.
async function adoptOffline(store) {
  const directory = join(home, 'files')
  if (store.provider === 'filesystem' || !existsSync(directory)) return
  const { openStorage, readAll } = await import('../packages/storage/dist/index.js')
  const offline = await openStorage({ provider: 'filesystem', directory })
  for await (const { key } of offline.list(''))
    if (!(await store.exists(key)))
      await store.upload(key, await readAll(await offline.download(key)), {
        contentType: 'application/octet-stream',
      })
}

async function check(store, client, remove) {
  // Objects first: one uploaded later cannot then be mistaken for one that no record uses.
  const objects = new Map()
  const { rows: schools } = await client.query('SELECT id FROM campus.schools')
  for (const { id } of schools)
    for await (const item of store.list(id + '/')) objects.set(item.key, item)
  const { rows } = await client.query(
    [...tables.map((t) => t.name), ...neverInDatabase]
      .map((name) => `SELECT object_key FROM campus.${name} WHERE object_key IS NOT NULL`)
      .join(' UNION ALL '),
  )
  const used = new Set(rows.map((r) => r.object_key))
  let missing = 0
  for (const key of used) if (!objects.has(key) && !(await store.exists(key))) missing++
  const unused = [...objects.values()].filter(
    (x) => !used.has(x.key) && x.modified < Date.now() - 86400000,
  )
  if (remove) for (const { key } of unused) await store.delete(key)
  console.log(
    `${used.size} files on record, ${missing} missing from storage, ${unused.length} unused objects over a day old${remove ? ' deleted' : ''}.`,
  )
  if (missing) process.exitCode = 1
}

if (containers && external)
  console.log(
    'This run uses ' + (process.env.STORAGE_PROVIDER || 'local files') + '. MinIO is not needed.',
  )
else if (cmd === 'start') {
  compose('up', '--detach', '--wait', '--wait-timeout', '120', 'minio')
  compose('run', '--rm', '--no-deps', 'setup')
  const { values } = developmentEnv()
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const settings = Object.entries(values).filter(([name]) => name.startsWith('STORAGE_'))
  writeFileSync(
    join(home, 'storage.env'),
    settings.map(([name, value]) => `${name}=${value}\n`).join(''),
    { mode: 0o600 },
  )
} else if (cmd === 'stop') compose('stop')
else if (cmd === 'reset') compose('down', '--volumes')

if (cmd === 'start' || cmd === 'move')
  await withStores(async (store, client) => {
    await adoptOffline(store)
    await move(store, client)
  })
else if (cmd === 'check' || cmd === 'clean')
  await withStores((store, client) => check(store, client, cmd === 'clean'))
