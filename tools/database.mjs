import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { randomBytes, createHash, scryptSync } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import pg from 'pg'
import { migrations, risky } from './migrations.mjs'
import { databaseHost, openPlatform, writeSchools } from './schools.mjs'
const home = resolve(process.env.TC_HOME || '.local/demo')
const cluster = join(home, 'postgres')
const cmd = process.argv[2]
if (!['start', 'stop', 'seed', 'migrate', 'status'].includes(cmd))
  throw new Error('Expected start, stop, seed, migrate or status')
// `migrate` is for a server whose PostgreSQL runs in a container of its own. It changes the database while
// the school works, so it waits only briefly for a lock and otherwise leaves everything as it was.
// `status` shows what `migrate` would do, and changes nothing.
const outside = cmd === 'migrate' || cmd === 'status'
const platform = process.platform === 'win32' ? 'windows' : process.platform
const tools = outside ? {} : await import('@embedded-postgres/' + platform + '-' + process.arch)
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
const mode = process.env.TC_STAFF_ONLY === '1' ? 'staff' : 'demo'
const storedMode = existsSync(join(home, 'mode'))
  ? read('mode')
  : existsSync(join(cluster, 'PG_VERSION'))
    ? 'demo'
    : mode
if (cmd === 'status') {
  await status()
  process.exit()
}
if (mode !== storedMode) throw Error('Use a separate, fresh TC_HOME for each access mode.')
if (!existsSync(join(home, 'mode'))) put('mode', mode)
if (outside) {
  if (!existsSync(join(home, 'owner.key'))) throw new Error('No owner.key in ' + home)
  for (const name of ['app.key', 'worker.key', 'session.key'])
    if (!existsSync(join(home, name))) put(name, secret())
  put('host', process.env.TC_DB_HOST || '127.0.0.1')
  put('port', String(Number(process.env.TC_DB_PORT || 5432)))
} else if (!existsSync(join(cluster, 'PG_VERSION'))) {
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
// On a server the messages of PostgreSQL go to the journal, which has a size limit and which the collector
// reads. They start with the error code and leave out the details, because those repeat what was saved.
const logging =
  process.env.TC_DB_SYSLOG === '1'
    ? [
        '-o',
        [
          'log_destination=syslog',
          'syslog_ident=campus-postgres',
          'log_error_verbosity=terse',
          'log_min_error_statement=panic',
          'log_line_prefix=%e\\ ',
        ]
          .map((option) => '-c ' + option)
          .join(' '),
      ]
    : []
if (!outside && !running()) ctl('start', '-l', join(home, 'database.log'), '-w', ...logging)
const config = { host: databaseHost(read), port: Number(read('port')), database: 'postgres' }
const client = new pg.Client({ ...config, user: 'tc_owner', password: read('owner.key') })
await client.connect()
try {
  await client.query('BEGIN')
  // Two at once would both try the same change.
  await client.query("SELECT pg_advisory_xact_lock(hashtext('campus.migrations'))")
  if (outside) await client.query("SET LOCAL lock_timeout='15s'")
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
  // When each change was made and by which release. An older release writes only the first two columns.
  await client.query(
    `ALTER TABLE public.migrations ADD COLUMN IF NOT EXISTS applied timestamptz,
      ADD COLUMN IF NOT EXISTS release text, ADD COLUMN IF NOT EXISTS milliseconds integer`,
  )
  for (const { name, source, digest } of migrations()) {
    const [old] = (await client.query('SELECT digest FROM public.migrations WHERE name=$1', [name]))
      .rows
    if (old && old.digest !== digest) throw Error('Applied migration changed: ' + name)
    if (!old) {
      const begun = Date.now()
      await client.query(source)
      const took = Date.now() - begun
      if (outside) console.log(`Applied ${name} in ${took} ms`)
      await client.query(
        `INSERT INTO public.migrations(name,digest,applied,release,milliseconds)
          VALUES ($1,$2,clock_timestamp(),$3,$4)`,
        [name, digest, process.env.TC_RELEASE || null, took],
      )
    }
  }
  if (cmd === 'seed' && !(await client.query('SELECT 1 FROM campus.schools LIMIT 1')).rowCount) {
    await client.query(readFileSync('packages/database/seed.sql', 'utf8'))
    console.log('Seeded two fictional schools.')
  }
  if (!existsSync(join(home, 'media.key'))) put('media.key', secret())
  if (!existsSync(join(home, 'mfa.key'))) put('mfa.key', secret())
  if (!existsSync(join(home, 'oidc.key'))) put('oidc.key', secret())
  if (!existsSync(join(home, 'payments.key'))) put('payments.key', secret())
  if (cmd === 'seed') {
    const accounts = existsSync(join(home, 'accounts.json'))
      ? JSON.parse(read('accounts.json'))
      : {}
    const opened = await openPlatform(client, 'CampusWeave', 'Neha Kapoor', true)
    if (opened) {
      await client.query(readFileSync('packages/database/platform-seed.sql', 'utf8'))
      accounts.platform = opened
      put('accounts.json', JSON.stringify(accounts, null, 2))
    }
    for (const school of ['maple', 'cedar']) {
      const login = 'staff-' + school
      const { rows } = await client.query(
        'SELECT user_id FROM campus.memberships WHERE user_id=$1 AND school_id=$2 AND password_hash IS NULL',
        [login, school],
      )
      if (!rows.length) continue
      const password = secret().slice(0, 24),
        salt = secret()
      accounts[school] = { login, password }
      put('accounts.json', JSON.stringify(accounts, null, 2))
      await client.query(
        'UPDATE campus.memberships SET password_hash=$1 WHERE user_id=$2 AND school_id=$3',
        [salt + ':' + scryptSync(password, salt, 64).toString('hex'), login, school],
      )
      await client.query(
        "INSERT INTO campus.memberships(school_id,user_id,display_name,access_role) VALUES ($1,'admissions','Maya Roy','Counsellor'),($1,'observer','Rishi Jain','Viewer') ON CONFLICT DO NOTHING",
        [school],
      )
      await client.query(
        "INSERT INTO campus.templates(school_id,name,channel,subject,body) VALUES ($1,'Visit invitation','Email','Plan a school visit','Hello {{guardian}}, when would you like to visit our campus with {{student}}?'),($1,'Admissions update','WhatsApp','','Hello {{guardian}}, we received the enquiry for {{student}}. How can we help?') ON CONFLICT DO NOTHING",
        [school],
      )
    }
  }
  await client.query('COMMIT')
  await writeSchools(client, put)
  put('api.json', JSON.stringify({ ...config, user: 'campus_api', password: read('app.key') }))
  put(
    'worker.json',
    JSON.stringify({ ...config, user: 'campus_worker', password: read('worker.key') }),
  )
  console.log(
    outside
      ? 'Database is up to date.'
      : 'Local demo database ready on loopback port ' + config.port,
  )
} finally {
  await client.end()
}

// What is in the database and what would be changed next, like `liquibase status`.
async function status() {
  const client = new pg.Client({
    host: process.env.TC_DB_HOST || databaseHost(read),
    port: Number(process.env.TC_DB_PORT || (existsSync(join(home, 'port')) ? read('port') : 5432)),
    database: 'postgres',
    user: 'tc_owner',
    password: read('owner.key'),
  })
  await client.connect()
  try {
    await client.query('SET default_transaction_read_only=on')
    const [{ there }] = (
      await client.query(`SELECT to_regclass('public.migrations') IS NOT NULL AS there`)
    ).rows
    const done = there
      ? (await client.query('SELECT to_jsonb(m) AS m FROM public.migrations m ORDER BY name')).rows
      : []
    const known = new Map(done.map(({ m }) => [m.name, m]))
    const last = done.at(-1)?.m
    console.log(`${done.length} database changes are in place.`)
    if (last)
      console.log(
        `The last is ${last.name}` +
          (last.applied ? `, ${last.applied}, by release ${last.release ?? 'none'}` : ''),
      )
    const all = migrations()
    const changed = all.filter((m) => known.has(m.name) && known.get(m.name).digest !== m.digest)
    for (const { name } of changed)
      console.log(`DIFFERENT ${name} was changed after it was applied`)
    const pending = all.filter((m) => !known.has(m.name))
    console.log(pending.length ? `${pending.length} would be made now:` : 'Nothing to change.')
    for (const { name, source } of pending)
      console.log(`  ${name}${risky.test(source) ? '  changes or removes something' : ''}`)
    if (changed.length) process.exitCode = 1
  } finally {
    await client.end()
  }
}
