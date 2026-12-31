import { randomBytes } from 'node:crypto'
import { globSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import {
  firstAccount,
  id as validId,
  placeName,
  setupAgain,
  setupCommand,
  wavesOf,
  type FileStore,
  type FirstAccount,
  type ServerConnection,
  type ServerSetupStarted,
  type SetupCommand,
} from '@campus/contracts'
import { onRollback, scoped, sql, type DB, type Tx } from '@campus/database'
import { dropBucket, makeBucket, Refused, runScript, SshProblem } from '@campus/integrations'
import { log as serverLog } from '@campus/monitoring'
import { invalid, Problem } from './base'
import { seal, unseal } from './cipher'
import { conflict } from './conflict'
import {
  addJob,
  cloudflare,
  codeFor,
  lockFleet,
  noServer,
  releaseKey,
  releases,
  serverOf,
  servers,
} from './fleet'
import { startBackups, storeOf, tryStore } from './fleetBackups'
import { logTeam, schoolAccount, team } from './platform'

// Setting up a new server from the owner portal, at any provider. The portal runs one script on it over SSH,
// or somebody runs it there, and from then on the agent on the server asks for its work. See docs/fleet.md.

// One start of the work, and what the page gets to see of it.
export type SetupWork = {
  started: ServerSetupStarted
  // Runs after the answer was sent, with the person's password or key for the server only in memory.
  install?: (db: DB, portal: string) => Promise<void>
}
type Known = { login: string; site: string; code: string; privateCertificate: boolean }

export async function setUpServer(tx: Tx, input: unknown, portal: string): Promise<SetupWork> {
  const { login } = await team(tx, 'Owner')
  const c = setupCommand.parse(input)
  checkPortal(portal)
  if (!releaseKey())
    throw invalid('Put the public release key on this server first. See docs/fleet.md.')
  await lockFleet(tx)
  const all = await servers(tx)
  if (all.some((s) => s.id === c.id)) throw conflict()
  if (all.some((s) => s.name.toLowerCase() === c.name.toLowerCase()))
    throw new Problem(409, 'Another server already has this name.')
  if (all.some((s) => s.address === c.address))
    throw new Problem(409, 'Another server already has this address.')
  const release = (await releases(tx)).find((r) => r.version === c.release)
  if (!release) throw noServer()
  if (release.withdrawn) throw invalid(`Release ${release.version} was withdrawn.`)
  const place = c.school && all.find((s) => s.schools.some((x) => x.school === c.school))
  if (place) throw invalid(`This school is already on ${place.name}.`)
  const school = c.school ? await schoolAccount(tx, c.school) : null
  if (school && !school.codes.length) throw invalid('Give this school a code first.')
  const files = await filesFor(tx, c)
  await tx.execute(sql`INSERT INTO campus.fleet_servers(id,name,environment,address,apps,files_bucket,files_place,
      files_key)
    VALUES(${c.id},${c.name},${c.environment},${c.address},${sql.param(c.apps)}::text[],
      ${files?.bucket ?? null},${typeof c.files === 'string' ? files && 'Cloudflare R2' : placeName(c.files)},
      ${c.files === 'r2' ? files!.accessKey : null})`)
  if (c.school)
    await tx.execute(
      sql`INSERT INTO campus.fleet_schools(school_id,server_id) VALUES(${c.school},${c.id})`,
    )
  // The first release of an empty server. Nobody works there yet, so the owner's own yes is enough.
  const rollout = crypto.randomUUID()
  await tx.execute(sql`INSERT INTO campus.fleet_rollouts(id,kind,release,status,observe,asked_by)
    VALUES(${rollout},'Update',${release.version},'Waiting',0,${login})`)
  const server = await serverOf(tx, c.id)
  await addJob(tx, rollout, wavesOf([server])[0][0], 1)
  await tx.execute(sql`UPDATE campus.fleet_rollouts SET status='Running',approved_by=${login},version=version+1
    WHERE id=${rollout}`)
  await tx.execute(sql`INSERT INTO campus.fleet_setups(server_id,school_id,admin,code,rollout_id,
      private_certificate,status,host,files)
    VALUES(${c.id},${c.school},${c.admin},${school?.codes[0] ?? null},${rollout},${c.privateCertificate},
      ${c.connection ? 'Connecting' : 'Manual'},${c.connection?.host ?? ''},
      ${files && seal('fleet:files', Buffer.from(JSON.stringify(files))).toString('base64')})`)
  await logTeam(tx, `Started setting up the server ${c.name}`, c.school)
  if (c.backups) await startBackups(tx, server, c.backups)
  const { code } = await codeFor(tx, c.id)
  const known = { login, site: c.address, code, privateCertificate: c.privateCertificate }
  return begin(c.id, known, c.connection, portal)
}

// Where the server keeps its files. Nothing means on its own disk.
async function filesFor(tx: Tx, c: SetupCommand): Promise<FileStore | null> {
  if (c.files === 'disk') return null
  if (c.files === 'r2') return bucketFor(tx, c.school ?? 'test')
  const store = storeOf(c.files)
  await tryStore(store, 'files')
  return { provider: c.files.kind === 'cloudflare' ? 'r2' : 's3', ...store }
}
// A private bucket in the company's own Cloudflare account, for this server alone, with a key that opens no other.
async function bucketFor(tx: Tx, school: string) {
  const settings = cloudflare()
  if (!settings) throw invalid('This portal has no Cloudflare account. See docs/object-storage.md.')
  // The end keeps it apart from the bucket of an earlier server of the same school.
  const name = `campusweave-${school.replace(/[^a-z0-9]+/g, '-').slice(0, 40)}-${randomBytes(4).toString('hex')}`
  const made = await makeBucket(settings, name).catch((err) => {
    throw err instanceof Refused ? invalid(err.message) : err
  })
  onRollback(tx, () =>
    dropBucket(settings, { bucket: made.bucket, key: made.accessKey }).catch((err) =>
      serverLog.error('A new bucket was left over', { err }),
    ),
  )
  return made
}

// Another try, with the same or other details, for a server that has not joined yet.
export async function continueSetup(
  tx: Tx,
  id: unknown,
  input: unknown,
  portal: string,
): Promise<SetupWork> {
  const { login } = await team(tx, 'Owner')
  const { connection } = setupAgain.parse(input)
  checkPortal(portal)
  await lockFleet(tx)
  const server = await serverOf(tx, id)
  const [row] = (
    await tx.execute(
      sql`SELECT private_certificate FROM campus.fleet_setups WHERE server_id=${server.id}`,
    )
  ).rows
  if (!row || server.release || server.state !== 'Waiting') throw conflict()
  if (server.setup?.status === 'Connecting')
    throw new Problem(409, 'The portal is still working on this server.')
  await tx.execute(sql`UPDATE campus.fleet_setups SET status=${connection ? 'Connecting' : 'Manual'},
      host=${connection?.host ?? ''},steps='[]',error='',touched=now()
      ${connection && connection.host !== server.setup?.host ? sql`,fingerprint=''` : sql``}
    WHERE server_id=${server.id}`)
  const { code } = await codeFor(tx, server.id)
  const known = {
    login,
    site: server.address,
    code,
    privateCertificate: !!row.private_certificate,
  }
  return begin(server.id, known, connection, portal)
}
function begin(
  id: string,
  known: Known,
  connection: ServerConnection | null,
  portal: string,
): SetupWork {
  if (connection)
    return {
      started: { id, command: null },
      install: (db) => installOver(db, id, known, connection, portal),
    }
  const flags = known.privateCertificate ? ' --private-certificate' : ''
  const command = `curl -fsSL ${portal}/api/fleet/install.sh | sudo sh -s -- --site ${known.site} --code ${known.code}${flags}`
  return { started: { id, command } }
}
function checkPortal(portal: string) {
  const { protocol, hostname } = new URL(portal)
  if (protocol !== 'https:' && hostname !== '127.0.0.1')
    throw invalid('Servers can join only when this portal itself uses https.')
}

async function installOver(
  db: DB,
  id: string,
  known: Known,
  connection: ServerConnection,
  portal: string,
) {
  const steps: { at: string; text: string }[] = []
  const say = (text: string) =>
    steps.push({ at: new Date().toISOString(), text: text.slice(0, 200) })
  let problem = ''
  // One change after another, so an older one never lands on a newer one.
  let queue = Promise.resolve()
  const save = (status = 'Connecting', error = '', fingerprint?: string) => {
    const now = JSON.stringify(steps.slice(-40))
    queue = queue
      .then(() =>
        scoped(db, { school: 'platform', user: known.login }, async (tx) => {
          await tx.execute(sql`UPDATE campus.fleet_setups SET status=${status},error=${error.slice(0, 300)},
              steps=${now}::jsonb,touched=now()
              ${fingerprint === undefined ? sql`` : sql`,fingerprint=${fingerprint}`}
            WHERE server_id=${id}`)
        }),
      )
      .catch((err) => serverLog.error('The progress of a server setup was not saved', { err }))
    return queue
  }
  const pulse = setInterval(() => void save(), 30000)
  try {
    const fingerprint = await scoped(db, { school: 'platform', user: known.login }, async (tx) =>
      String(
        (await tx.execute(sql`SELECT fingerprint FROM campus.fleet_setups WHERE server_id=${id}`))
          .rows[0].fingerprint,
      ),
    )
    say('Connecting to ' + connection.host)
    void save()
    await runScript({ ...connection, fingerprint }, installer(portal, known), {
      connected: (seen) => void save('Connecting', '', seen),
      line: (text) => {
        if (text.startsWith('== ')) {
          say(text.slice(3))
          void save()
        } else if (text.startsWith('!! ')) problem = text.slice(3)
      },
    })
    clearInterval(pulse)
    await save('Connected')
    serverLog.info('A server was set up over SSH')
  } catch (err) {
    clearInterval(pulse)
    if (!(err instanceof SshProblem)) serverLog.error('A server setup failed', { err })
    await save(
      'Failed',
      problem || (err instanceof SshProblem ? err.message : 'The setup stopped. Try again.'),
    )
  }
}

// The installer with everything a server needs from us inside, so that it fetches nothing else from here.
const infra = resolve(__dirname, '../../../infra')
export function installer(portal: string, known?: Known) {
  const key = releaseKey()
  if (!key) throw new Problem(404, 'This portal has no release key yet.')
  const files: [string, Buffer][] = [
    ...globSync('agent/*.mjs', { cwd: join(infra, 'fleet') }).map(
      (name) => [name, 'fleet'] as const,
    ),
    ...globSync('stack/*', { cwd: join(infra, 'fleet') }).map((name) => [name, 'fleet'] as const),
    ...globSync('themes/**/*.*', { cwd: join(infra, 'keycloak') }).map(
      (n) => [n, 'keycloak'] as const,
    ),
  ]
    .sort()
    .map(([name, from]) => {
      const path = name.replaceAll('\\', '/')
      return [path.replace(/^themes/, 'stack/themes'), readFileSync(join(infra, from, name))]
    })
  files.push(['release.pub', Buffer.from(key.export({ format: 'pem', type: 'spki' }))])
  const packed = files.map(([name, bytes]) => {
    const text = bytes.toString('base64').replace(/(.{100})/g, '$1\n')
    return `  mkdir -p "$(dirname "$AGENT/${name}")"\n  base64 -d > "$AGENT/${name}" <<'CAMPUS_FILE'\n${text}\nCAMPUS_FILE`
  })
  const values: Record<string, string> = {
    PORTAL: portal,
    SITE: known?.site ?? '',
    CODE: known?.code ?? '',
    FLAGS: known?.privateCertificate ? '--private-certificate' : '',
    FILES: packed.join('\n'),
  }
  return readFileSync(join(infra, 'fleet/install.sh'), 'utf8').replace(
    /@(PORTAL|SITE|CODE|FLAGS|FILES)@/g,
    (_, name: string) => values[name],
  )
}

// How the first administrator of a new school signs in. It can be seen for ten minutes after the first look,
// and has to be changed at the first sign-in.
export async function firstAccountOf(tx: Tx, input: unknown): Promise<FirstAccount> {
  await team(tx, 'Owner')
  const id = validId.safeParse(input)
  if (!id.success) throw noServer()
  const [row] = (await tx.execute(sql`SELECT campus.fleet_account(${id.data}) AS sealed`)).rows
  if (!row.sealed) throw new Problem(404, 'This password was seen already and is gone.')
  const server = await serverOf(tx, id.data)
  await logTeam(tx, `Looked at the first password of ${server.name}`)
  const text = unseal('fleet:first-account', Buffer.from(String(row.sealed), 'base64')).toString()
  return firstAccount.parse(JSON.parse(text))
}
