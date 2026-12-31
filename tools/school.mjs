// Adds and looks after schools. Run it on the server, with the same TC_HOME and TC_AUTH as the API.
//   pnpm school list
//   pnpm school add --id green --name "Green Valley School" --admin "Meera Iyer" [--code GREEN] [--local]
//                                                       with --once, finishes an add that was cut short
//   pnpm school code --id green --code GVS2027          gives a school another code
//   pnpm school drop-code --code GREEN                  stops one code
//   pnpm school server --code OAKS --name "Oaks School" --server https://campus.oaks.example
//                                                       points a code at a school with its own server
import { randomBytes, scryptSync } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import pg from 'pg'
import { databaseHost, writeSchools } from './schools.mjs'

const text = { type: 'string' }
const { positionals, values } = parseArgs({
  args: process.argv.slice(2).filter((x) => x !== '--'),
  allowPositionals: true,
  options: {
    id: text,
    name: text,
    admin: text,
    code: text,
    server: text,
    local: { type: 'boolean' },
    once: { type: 'boolean' },
  },
})
const cmd = positionals[0]
const home = resolve(process.env.TC_HOME || '.local/demo')
const read = (name) => readFileSync(join(home, name), 'utf8').trim()
const put = (name, contents) => writeFileSync(join(home, name), contents, { mode: 0o600 })
const stop = (message) => {
  console.error(message)
  process.exit(1)
}
const need = (name, pattern, hint) => {
  const value = (values[name] ?? '').trim()
  if (!pattern.test(value)) stop(`--${name}: ${hint}`)
  return value
}
const id = () =>
  need('id', /^[a-z][a-z0-9-]{1,29}$/, 'use 2 to 30 small letters, numbers or hyphens.')
const notOurs = (school) =>
  school === 'platform' ? stop('--id: platform is the ID of the owner portal.') : school
const name = () => need('name', /^[^\r\n]{2,120}$/, 'give the name of the school.')
const code = () => {
  values.code = (values.code ?? '').toUpperCase()
  return need('code', /^[A-Z0-9]{4,10}$/, 'use 4 to 10 letters or numbers.')
}
if (!['list', 'add', 'code', 'drop-code', 'server'].includes(cmd))
  stop('Expected list, add, code, drop-code or server. See docs/schools.md.')
if (!existsSync(join(home, 'owner.key'))) stop('No database in ' + home + '. Run pnpm db:start.')

const client = new pg.Client({
  host: databaseHost(read),
  port: Number(read('port')),
  database: 'postgres',
  user: 'tc_owner',
  password: read('owner.key'),
})
await client.connect()
const taken = (err) => {
  if (err.code === '23505') stop('That ID or code is already in use.')
  if (err.code === '23503') stop('No school has that ID.')
  throw err
}

async function add() {
  const school = notOurs(id())
  const title = name()
  const person = need('admin', /^[^\r\n]{2,120}$/, 'give the name of the first administrator.')
  const wanted = values.code === undefined ? undefined : code()
  const login = 'staff-' + school
  const local = values.local || process.env.TC_AUTH === 'local'
  let password
  if (values.once) {
    const { rows } = await client.query("SELECT id FROM campus.schools WHERE id<>'platform'")
    if (rows.some((r) => r.id === school)) return local ? undefined : account(login, school)
    if (rows.length) stop('This server already holds another school.')
  }
  await client.query('BEGIN')
  // Triggers add the accounts, week, periods, grades, leave types, automation member and a code.
  await client.query('INSERT INTO campus.schools(id,name) VALUES ($1,$2)', [school, title])
  if (wanted) {
    await client.query('DELETE FROM campus.school_directory WHERE school_id=$1', [school])
    await client.query('INSERT INTO campus.school_directory(code,school_id) VALUES ($1,$2)', [
      wanted,
      school,
    ])
  }
  await client.query(
    `INSERT INTO campus.courses SELECT $1,g,'Class '||g||' Foundations' FROM generate_series(1,12) g`,
    [school],
  )
  await client.query(
    `INSERT INTO campus.memberships(school_id,user_id,display_name) VALUES ($1,$2,$3)`,
    [school, login, person],
  )
  if (local) {
    password = randomBytes(12).toString('hex')
    const salt = randomBytes(32).toString('hex')
    await client.query(
      'UPDATE campus.memberships SET password_hash=$1 WHERE school_id=$2 AND user_id=$3',
      [salt + ':' + scryptSync(password, salt, 64).toString('hex'), school, login],
    )
  }
  const { rows } = await client.query(
    'SELECT code FROM campus.school_directory WHERE school_id=$1',
    [school],
  )
  if (!rows.length) {
    await client.query('ROLLBACK')
    stop('No code could be made from that ID. Choose one with --code.')
  }
  await client.query('COMMIT')
  await writeSchools(client, put)
  console.log(`Added ${title}. Its code is ${rows[0].code}.`)
  if (local) {
    const accounts = existsSync(join(home, 'accounts.json'))
      ? JSON.parse(read('accounts.json'))
      : {}
    accounts[school] = { login, password }
    put('accounts.json', JSON.stringify(accounts, null, 2))
    console.log(`First administrator: ${login}. The password is in ${join(home, 'accounts.json')}`)
  } else account(login, school)
}
// Gives the first administrator a Keycloak account and a password to change at once.
function account(login, school) {
  const linked = spawnSync(process.execPath, ['tools/keycloak.mjs', 'sync'], { stdio: 'inherit' })
  if (linked.status) stop('The school is saved. Run pnpm auth:sync to create its administrator.')
  console.log(`First administrator: ${login}@${school}.`)
}

try {
  if (cmd === 'list') {
    const { rows } = await client.query(
      `SELECT coalesce(d.school_id,s.id,'-') AS id,coalesce(s.name,d.name) AS name,
        coalesce(d.code,'-') AS code,coalesce(d.server,'shared') AS server
       FROM campus.schools s FULL JOIN campus.school_directory d ON d.school_id=s.id
       WHERE s.id IS DISTINCT FROM 'platform' ORDER BY 2,3`,
    )
    console.table(rows)
  } else if (cmd === 'add') await add()
  else if (cmd === 'code') {
    const row = [code(), notOurs(id())]
    await client.query('INSERT INTO campus.school_directory(code,school_id) VALUES ($1,$2)', row)
    console.log(`${row[0]} now opens ${row[1]}. Earlier codes still work until you drop them.`)
  } else if (cmd === 'drop-code') {
    const gone = await client.query('DELETE FROM campus.school_directory WHERE code=$1', [code()])
    if (!gone.rowCount) stop('No school uses that code.')
    console.log('That code no longer works. Phones that are signed in stay signed in.')
  } else {
    const pattern = /^https:\/\/[a-z0-9.-]+(:\d+)?$/
    const server = need('server', pattern, 'use an address such as https://campus.school.example')
    const row = [code(), name(), server]
    await client.query(
      'INSERT INTO campus.school_directory(code,name,server) VALUES ($1,$2,$3)',
      row,
    )
    console.log(`${row[0]} now opens ${row[2]}.`)
  }
} catch (err) {
  await client.query('ROLLBACK').catch(() => undefined)
  taken(err)
} finally {
  await client.end()
}
