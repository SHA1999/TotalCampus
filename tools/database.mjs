import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomBytes, createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import pg from 'pg'
const home = resolve(process.env.TC_HOME || '.local/demo')
const cluster = join(home, 'postgres')
const cmd = process.argv[2]
if (!['start', 'stop', 'seed'].includes(cmd)) throw new Error('Expected start, stop or seed')
const platform = process.platform === 'win32' ? 'windows' : process.platform
const tools = await import('@embedded-postgres/' + platform + '-' + process.arch)
const secret = () => randomBytes(32).toString('hex')
mkdirSync(home, { recursive: true, mode: 0o700 })
const put = (name, contents) => writeFileSync(join(home, name), contents, { mode: 0o600 })
const read = (name) => readFileSync(join(home, name), 'utf8').trim()
const ctl = (...args) => execFileSync(tools.pg_ctl, ['-D', cluster, ...args], { stdio: 'inherit' })
const running = () => spawnSync(tools.pg_ctl, ['-D', cluster, 'status']).status === 0
if (cmd === 'stop') {
  if (running()) ctl('stop', '-m', 'fast', '-w')
  process.exit(0)
}
if (!existsSync(join(cluster, 'PG_VERSION'))) {
  if (cmd !== 'start') throw new Error('Run pnpm db:start first.')
  put('owner.key', secret())
  put('app.key', secret())
  put('worker.key', secret())
  put('session.key', secret())
  put('port', String(Number(process.env.TC_DB_PORT || 55432)))
  execFileSync(
    tools.initdb,
    [
      '-D',
      cluster,
      '--locale=C',
      '--encoding=UTF8',
      '-U',
      'tc_owner',
      '--auth=scram-sha-256',
      '--pwfile=' + join(home, 'owner.key'),
    ],
    { stdio: 'inherit' },
  )
  put(
    'postgres/postgresql.auto.conf',
    "listen_addresses = '127.0.0.1'\nunix_socket_directories = ''\nport = " +
      read('port') +
      "\ntimezone = 'Asia/Kolkata'\n",
  )
}
if (!running()) ctl('start', '-l', join(home, 'database.log'), '-w')
const config = { host: '127.0.0.1', port: Number(read('port')), database: 'postgres' }
const client = new pg.Client({ ...config, user: 'tc_owner', password: read('owner.key') })
await client.connect()
try {
  await client.query('BEGIN')
  for (const [user, file] of [
    ['campus_api', 'app.key'],
    ['campus_worker', 'worker.key'],
  ]) {
    if (!(await client.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [user])).rowCount) {
      const key = read(file)
      if (!/^[0-9a-f]{64}$/.test(key)) throw Error('Invalid local key')
      await client.query(
        'CREATE ROLE ' + user + " LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '" + key + "'",
      )
    }
  }
  await client.query(
    'CREATE TABLE IF NOT EXISTS public.migrations (name text PRIMARY KEY, digest text NOT NULL)',
  )
  const { readdirSync } = await import('node:fs')
  for (const file of readdirSync('packages/database/migrations')
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const source = readFileSync('packages/database/migrations/' + file, 'utf8')
    const digest = createHash('sha256').update(source).digest('hex')
    const [old] = (await client.query('SELECT digest FROM public.migrations WHERE name=$1', [file]))
      .rows
    if (old && old.digest !== digest) throw Error('Applied migration changed: ' + file)
    if (!old) {
      await client.query(source)
      await client.query('INSERT INTO public.migrations VALUES ($1,$2)', [file, digest])
    }
  }
  if (cmd === 'seed' && !(await client.query('SELECT 1 FROM campus.schools LIMIT 1')).rowCount) {
    await client.query(readFileSync('packages/database/seed.sql', 'utf8'))
    console.log('Seeded two fictional schools.')
  }
  await client.query('COMMIT')
  put('api.json', JSON.stringify({ ...config, user: 'campus_api', password: read('app.key') }))
  put(
    'worker.json',
    JSON.stringify({ ...config, user: 'campus_worker', password: read('worker.key') }),
  )
  console.log('Local demo database ready on loopback port ' + config.port)
} finally {
  await client.end()
}
