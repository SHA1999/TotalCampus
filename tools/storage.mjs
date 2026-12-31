// Looks after stored files. Where they are is in the settings, see docs/object-storage.md.
//   bucket  make a private Cloudflare R2 bucket with a key of its own, and write the settings for it
//   copy    copy every file from one store to another and compare it. Deletes nothing. Safe to repeat
//   move    copy file contents still in PostgreSQL to the store, then clear them there
//   check   compare the file records with the stored objects and change nothing
//   clean   delete objects that no record uses and that are more than a day old
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { parseArgs, parseEnv } from 'node:util'
import pg from 'pg'
import { databaseHost } from './schools.mjs'

const text = { type: 'string' }
const { positionals, values: v } = parseArgs({
  allowPositionals: true,
  options: { from: text, to: text, name: text, out: text },
})
const commands = ['bucket', 'copy', 'move', 'check', 'clean', 'prepare']
const cmd = positionals[0]
if (!commands.includes(cmd)) throw Error('Expected ' + commands.join(', '))
const home = resolve(process.env.TC_HOME || '.local/demo')
const own = join(home, 'storage.env')
const envFile = (path) => parseEnv(readFileSync(path, 'utf8'))

// The tables that held files before object storage. "record" is the part of the object key that names the row.
const tables = [
  { name: 'media', area: 'crm', record: 'id', keys: ['id'] },
  { name: 'learning_file_parts', area: 'learning', record: 'file_id', keys: ['file_id', 'part'] },
  { name: 'onboarding_documents', area: 'onboarding', record: 'id', keys: ['id'] },
]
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

// Copies one store to another. Files never change once they are stored, so a file that is there with the same
// size was copied before. Every new copy is read back and compared.
async function copy(from, to) {
  const { openStorage, readAll } = await import('../packages/storage/dist/index.js')
  const [source, target] = [await openStorage(from), await openStorage(to)]
  await source.check()
  await target.check()
  const there = new Map()
  for await (const { key, bytes } of target.list('')) there.set(key, bytes)
  const waiting = []
  let had = 0
  for await (const { key, bytes } of source.list(''))
    if (there.get(key) === bytes) had++
    else waiting.push(key)
  let copied = 0
  let gone = 0
  const one = async (key) => {
    let body
    try {
      body = await readAll(await source.download(key))
    } catch (err) {
      // Somebody deleted it in the app since the list was made.
      if (err.reason !== 'missing') throw err
      gone++
      return
    }
    await target.upload(key, body, { contentType: 'application/octet-stream' })
    if (!(await readAll(await target.download(key))).equals(body))
      throw Error('The copy of ' + key + ' differs. The first store is unchanged. Run this again.')
    copied++
    if (copied % 500 === 0) console.log(`${copied} of ${waiting.length} copied`)
  }
  const next = async () => {
    for (let key; (key = waiting.pop());) await one(key)
  }
  const total = waiting.length
  await Promise.all(Array.from({ length: 8 }, next))
  console.log(
    `${copied} files copied and compared, ${had} were there already${gone ? `, ${gone} deleted meanwhile` : ''}. ${had + total - gone} in all. Nothing was deleted from the first store.`,
  )
}
async function copyFiles() {
  const { storageConfig } = await import('../packages/storage/dist/index.js')
  const { storageSettings } = await import('../packages/domain/dist/index.js')
  if (!v.from) throw Error('--from: name the file with the settings of the store to copy from.')
  await copy(
    storageConfig(envFile(v.from)),
    v.to ? storageConfig(envFile(v.to)) : storageSettings(),
  )
}

async function bucket() {
  const { makeBucket } = await import('../packages/integrations/dist/index.js')
  const { bucketPlaces, cloudflareFile } = await import('../packages/contracts/dist/index.js')
  const { openStorage, storageConfig } = await import('../packages/storage/dist/index.js')
  if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(v.name ?? ''))
    throw Error('--name: say what it is for in small letters, such as campusweave-test.')
  const out = resolve(v.out ?? own)
  if (existsSync(out)) throw Error(out + ' is there already. Name another file with --out.')
  // The token is never an argument, because arguments show up in the list of processes.
  const notes = ['.local/integrations.env'].filter(existsSync).map(envFile)
  const env = Object.assign({}, ...notes, process.env)
  const token = env.CLOUDFLARE_API_TOKEN
  if (!token) throw Error('Put CLOUDFLARE_API_TOKEN in .local/integrations.env first.')
  const settings = cloudflareFile.parse({
    account: env.CLOUDFLARE_ACCOUNT_ID || (await onlyAccount(token)),
    token,
    location: env.CLOUDFLARE_R2_LOCATION || bucketPlaces[0],
  })
  const made = await makeBucket(settings, `${v.name}-${randomBytes(4).toString('hex')}`)
  const values = {
    STORAGE_PROVIDER: 'r2',
    STORAGE_ENDPOINT: made.endpoint,
    STORAGE_BUCKET: made.bucket,
    STORAGE_ACCESS_KEY: made.accessKey,
    STORAGE_SECRET_KEY: made.secretKey,
  }
  mkdirSync(dirname(out), { recursive: true, mode: 0o700 })
  const lines = Object.entries(values).map(([name, value]) => `${name}=${value}\n`)
  writeFileSync(out, lines.join(''), { mode: 0o600 })
  console.log(`Made the bucket ${made.bucket}. Its settings are in ${out}.`)
  // A new key takes a few seconds to work everywhere.
  const store = await openStorage(storageConfig(values))
  for (let i = 0; ; i++)
    try {
      await store.check()
      return console.log('The key opens it.')
    } catch (err) {
      if (i === 15) throw err
      await wait(2000)
    }
}
async function onlyAccount(token) {
  const answer = await fetch('https://api.cloudflare.com/client/v4/accounts', {
    headers: { Authorization: 'Bearer ' + token },
    signal: AbortSignal.timeout(12000),
  })
  const { result } = await answer.json().catch(() => ({}))
  if (result?.length === 1) return result[0].id
  throw Error('Put CLOUDFLARE_ACCOUNT_ID in .local/integrations.env as well.')
}

// Earlier versions ran MinIO on a developer's computer. Its files move to the folder that is used now.
async function leaveMinio() {
  if (process.env.STORAGE_PROVIDER || process.env.TC_AUTH === 'local' || !existsSync(own)) return
  const old = envFile(own)
  if (old.STORAGE_PROVIDER !== 'minio') return
  const { storageConfig } = await import('../packages/storage/dist/index.js')
  await copy(storageConfig(old), { provider: 'filesystem', directory: join(home, 'files') }).catch(
    (err) => {
      if (err.reason !== 'unavailable') throw err
      throw Error(
        'Your files are still in MinIO, which is not running. Start it once with "docker start totalcampus-storage-minio-1" and repeat this. ' +
          `To go on without those files, delete ${own}.`,
      )
    },
  )
  renameSync(own, own + '.minio')
  console.log(
    'CampusWeave no longer needs MinIO. When you have seen your files in the app, remove it with ' +
      '"docker rm -f totalcampus-storage-minio-1" and "docker volume rm totalcampus-storage_objects".',
  )
}

async function check(store, client, remove) {
  // Objects first: one uploaded later cannot then be mistaken for one that no record uses.
  const objects = new Map()
  const { rows: schools } = await client.query('SELECT id FROM campus.schools')
  for (const { id } of schools)
    for await (const item of store.list(id + '/')) objects.set(item.key, item)
  // Every table that names a stored file, also one added later. A forgotten one would lose its files here.
  const { rows: holders } = await client.query(
    `SELECT table_name FROM information_schema.columns WHERE table_schema='campus'
     AND column_name='object_key' AND table_name<>'object_deletions'`,
  )
  const { rows } = await client.query(
    holders
      .map((h) => `SELECT object_key FROM campus.${h.table_name} WHERE object_key IS NOT NULL`)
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

if (cmd === 'bucket') await bucket()
else if (cmd === 'copy') await copyFiles()
else if (cmd === 'prepare') await leaveMinio()
if (cmd === 'move' || cmd === 'prepare') await withStores(move)
else if (cmd === 'check' || cmd === 'clean')
  await withStores((store, client) => check(store, client, cmd === 'clean'))
