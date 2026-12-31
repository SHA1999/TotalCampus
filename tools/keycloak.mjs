// Runs Keycloak for development, applies the realm in infra/keycloak, and links school members.
//   start   build and start the containers, then apply and sync (development)
//   stop    stop the containers and keep their data
//   reset   delete the development containers and their data
//   apply   bring the realm in line and write oidc.json to TC_HOME
//   sync    create or update a Keycloak account for every school member
import { execFileSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseEnv } from 'node:util'
import pg from 'pg'
import { zones, webPort } from '../packages/workspace/zones.mjs'
import { databaseHost } from './schools.mjs'

const commands = ['start', 'stop', 'reset', 'apply', 'sync']
const cmd = process.argv[2]
if (!commands.includes(cmd)) throw Error('Expected ' + commands.join(', '))
if (process.env.TC_AUTH === 'local') {
  console.log('TC_AUTH=local uses the built-in demo sign-in. Keycloak is not needed.')
  process.exit(0)
}
const production = process.env.TC_ENV === 'production'
if (production && ['start', 'stop', 'reset'].includes(cmd))
  throw Error('Run the production containers with Docker Compose. See docs/keycloak.md.')
const home = resolve(process.env.TC_HOME || '.local/demo')
const keycloakHome = resolve(process.env.TC_KEYCLOAK_HOME || '.local/keycloak')
const port = Number(process.env.TC_KEYCLOAK_PORT || 8180)
const need = (name) => {
  if (!process.env[name]) throw Error('Set ' + name + '. See docs/keycloak.md.')
  return process.env[name]
}

function developmentEnv() {
  mkdirSync(keycloakHome, { recursive: true, mode: 0o700 })
  const path = join(keycloakHome, 'keycloak.env')
  if (!existsSync(path)) {
    const secret = () => randomBytes(24).toString('hex')
    writeFileSync(
      path,
      [
        'KC_HOSTNAME=http://127.0.0.1:' + port,
        'KC_DB_PASSWORD=' + secret(),
        'KC_BOOTSTRAP_ADMIN_USERNAME=campus-admin',
        'KC_BOOTSTRAP_ADMIN_PASSWORD=' + secret(),
        'TC_KEYCLOAK_PORT=' + port,
        'TC_KEYCLOAK_PROJECT=' + (process.env.TC_KEYCLOAK_PROJECT || 'totalcampus-keycloak'),
        '',
      ].join('\n'),
      { mode: 0o600 },
    )
  }
  return { path, values: parseEnv(readFileSync(path, 'utf8')) }
}
function compose(...args) {
  const { path } = developmentEnv()
  const files = ['compose.yml', 'compose.development.yml'].flatMap((f) => [
    '-f',
    resolve('infra/keycloak', f),
  ])
  try {
    execFileSync('docker', ['compose', '--env-file', path, ...files, ...args], {
      stdio: ['ignore', 'inherit', 'inherit'],
    })
  } catch (err) {
    throw Error(
      err.code === 'ENOENT' || !dockerRunning()
        ? 'Docker is not running. Start Docker Desktop, or use pnpm dev:local for the offline demo.'
        : 'Docker Compose failed. See the output above.',
    )
  }
}
function dockerRunning() {
  try {
    execFileSync('docker', ['info'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

// "web=https://school.example,erp=https://erp.school.example". Only "web" is required.
function origins() {
  const named = {
    web: webPort,
    ...Object.fromEntries(Object.entries(zones).map(([k, z]) => [k, z.port])),
  }
  const text = process.env.TC_ORIGINS
  if (!text && production) need('TC_ORIGINS')
  if (!text)
    return Object.fromEntries(Object.entries(named).map(([k, p]) => [k, 'http://127.0.0.1:' + p]))
  const found = Object.fromEntries(
    text.split(',').map((pair) => {
      const [app, ...rest] = pair.trim().split('=')
      const url = new URL(rest.join('='))
      if (!(app in named)) throw Error('Unknown app in TC_ORIGINS: ' + app)
      if (url.pathname !== '/' || url.search || url.username)
        throw Error('TC_ORIGINS needs plain origins, without a path.')
      if (production && url.protocol !== 'https:') throw Error('Production origins must use https.')
      return [app, url.origin]
    }),
  )
  if (!found.web) throw Error('TC_ORIGINS must include web.')
  return found
}

async function apply() {
  const { applyRealm, realm } = await import('../infra/keycloak/apply.mjs')
  const { roleDescriptions } = await import('../infra/keycloak/roles.mjs')
  const values = production ? process.env : developmentEnv().values
  const publicUrl = (production ? need('KC_HOSTNAME') : values.KC_HOSTNAME).replace(/\/$/, '')
  const idle = Number(process.env.TC_SESSION_IDLE_MINUTES)
  // Where Keycloak reaches the API to say that a session has ended.
  const backchannel =
    process.env.TC_BACKCHANNEL_URL ||
    (production
      ? origins().web + '/api/auth/oidc/backchannel'
      : `http://host.docker.internal:${Number(process.env.TC_API_PORT || 4010)}/auth/oidc/backchannel`)
  const file = join(home, 'oidc.json')
  const earlier = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  const settings = await applyRealm({
    url: (production ? need('TC_KEYCLOAK_ADMIN_URL') : publicUrl).replace(/\/$/, ''),
    username: production ? need('KC_BOOTSTRAP_ADMIN_USERNAME') : values.KC_BOOTSTRAP_ADMIN_USERNAME,
    password: production ? need('KC_BOOTSTRAP_ADMIN_PASSWORD') : values.KC_BOOTSTRAP_ADMIN_PASSWORD,
    issuer: publicUrl + '/realms/' + realm,
    // The phone app signs in at the shell's address, as a client of its own.
    origins: { ...origins(), mobile: origins().web },
    backchannel,
    // The same way in, for the family sign-in page.
    api: backchannel.replace(/\/auth\/oidc\/backchannel$/, ''),
    familySecret: earlier?.family?.secret,
    production,
    idleMinutes: Number.isInteger(idle) && idle >= 5 && idle <= 720 ? idle : 120,
    sessionHours: 12,
    accessSeconds: production ? 300 : Number(process.env.TC_ACCESS_TOKEN_SECONDS) || 300,
    roles: Object.entries(roleDescriptions).map(([name, description]) => ({ name, description })),
  })
  mkdirSync(home, { recursive: true, mode: 0o700 })
  writeFileSync(file, JSON.stringify(settings, null, 2), { mode: 0o600 })
  console.log('Keycloak realm is up to date: ' + settings.issuer)
}

async function sync() {
  const { keycloakAdmin } = await import('../packages/integrations/dist/index.js')
  const settings = JSON.parse(readFileSync(join(home, 'oidc.json'), 'utf8'))
  const admin = keycloakAdmin(settings)
  const read = (name) => readFileSync(join(home, name), 'utf8').trim()
  const client = new pg.Pool({
    host: databaseHost(read),
    port: Number(read('port')),
    database: 'postgres',
    user: 'tc_owner',
    password: read('owner.key'),
    max: 6,
  })
  const path = join(home, 'keycloak-accounts.json')
  const accounts = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
  let waiting = 0
  try {
    const { rows } = await client.query(
      `SELECT school_id,user_id,display_name,active,coalesce(profiles,ARRAY[access_role]) AS profiles
       FROM campus.memberships WHERE user_id<>'automation' ORDER BY school_id,user_id`,
    )
    const work = async (m) => {
      const username = m.user_id + '@' + m.school_id
      const id = await admin.save({ username, name: m.display_name, active: m.active })
      await admin.setRoles(id, m.profiles)
      if (!(await admin.credentials(id)).some((c) => c.type === 'password')) {
        // In production only the first administrator gets a password here, to be changed at once.
        // Administrators give everyone else theirs in Team access.
        if (!production || m.user_id === 'staff-' + m.school_id) {
          const password = randomBytes(15).toString('base64url')
          await admin.setPassword(id, password, production)
          accounts[username] = password
        } else waiting++
      }
      await client.query(
        `INSERT INTO campus.identities AS i(school_id,login,issuer,subject) VALUES ($1,$2,$3,$4)
         ON CONFLICT (school_id,login) DO UPDATE SET issuer=excluded.issuer,subject=excluded.subject,linked=now()
         WHERE (i.issuer,i.subject) IS DISTINCT FROM (excluded.issuer,excluded.subject)`,
        [m.school_id, m.user_id, settings.issuer, id],
      )
    }
    const queue = [...rows]
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        for (let next = queue.shift(); next; next = queue.shift()) await work(next)
      }),
    )
    console.log(`Linked ${rows.length} school members to Keycloak.`)
  } finally {
    writeFileSync(path, JSON.stringify(accounts, null, 2), { mode: 0o600 })
    await client.end()
  }
  if (waiting) console.log(waiting + ' members need a password from Team access.')
  console.log('Generated passwords are in ' + path)
}

if (cmd === 'start') {
  compose('up', '--detach', '--build', '--wait', '--wait-timeout', '240')
  await apply()
  await sync()
} else if (cmd === 'stop') compose('stop')
else if (cmd === 'reset') compose('down', '--volumes')
else if (cmd === 'apply') await apply()
else await sync()
