// Opens the owner portal of the company that runs CampusWeave. Run it once on the server, with the same
// TC_HOME and TC_AUTH as the API. Schools, plans and the rest of the team are added in the portal.
//   pnpm platform setup --name "CampusWeave" --owner "Meera Iyer" [--local]
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import pg from 'pg'
import { databaseHost, openPlatform, writeSchools } from './schools.mjs'

const text = { type: 'string' }
const { positionals, values } = parseArgs({
  args: process.argv.slice(2).filter((x) => x !== '--'),
  allowPositionals: true,
  options: { name: text, owner: text, local: { type: 'boolean' } },
})
const home = resolve(process.env.TC_HOME || '.local/demo')
const read = (name) => readFileSync(join(home, name), 'utf8').trim()
const put = (name, contents) => writeFileSync(join(home, name), contents, { mode: 0o600 })
const stop = (message) => {
  console.error(message)
  process.exit(1)
}
const need = (name, hint) => {
  const value = (values[name] ?? '').trim()
  if (!/^[^\r\n]{2,120}$/.test(value)) stop(`--${name}: ${hint}`)
  return value
}
if (positionals[0] !== 'setup') stop('Expected setup. See docs/platform.md.')
if (!existsSync(join(home, 'owner.key'))) stop('No database in ' + home + '. Run pnpm db:start.')
const name = need('name', 'give the name of your company.')
const owner = need('owner', 'give the name of the first owner.')
const local = values.local || process.env.TC_AUTH === 'local'

const client = new pg.Client({
  host: databaseHost(read),
  port: Number(read('port')),
  database: 'postgres',
  user: 'tc_owner',
  password: read('owner.key'),
})
await client.connect()
try {
  await client.query('BEGIN')
  const opened = await openPlatform(client, name, owner, local)
  await client.query('COMMIT')
  if (!opened) stop('The owner portal is already open. Add people under Team in the portal.')
  await writeSchools(client, put)
  if (local) {
    const accounts = existsSync(join(home, 'accounts.json'))
      ? JSON.parse(read('accounts.json'))
      : {}
    accounts.platform = opened
    put('accounts.json', JSON.stringify(accounts, null, 2))
    console.log(`First owner: ${opened.login}. The password is in ${join(home, 'accounts.json')}`)
  } else {
    // Gives the owner a Keycloak account and a password to change at once.
    const linked = spawnSync(process.execPath, ['tools/keycloak.mjs', 'sync'], { stdio: 'inherit' })
    if (linked.status) stop('The portal is saved. Run pnpm auth:sync to create its owner.')
    console.log(`First owner: ${opened.login}@platform. Open /platform and sign in.`)
  }
} finally {
  await client.end()
}
