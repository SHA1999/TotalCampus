import { randomBytes, randomUUID } from 'node:crypto'
import {
  backupChange,
  backupSettings,
  placeName,
  placeOf,
  type AgentReport,
  type AgentWork,
  type BackupCommand,
  type BackupSettings,
  type FleetServer,
  type ServerBackup,
  type StoreCommand,
} from '@campus/contracts'
import { sql, type Tx } from '@campus/database'
import { openStorage, readAll } from '@campus/storage'
import { log } from '@campus/monitoring'
import { invalid, Problem } from './base'
import { seal, unseal } from './cipher'
import { conflict } from './conflict'
import { lockFleet, serverOf } from './fleet'
import { logTeam, team } from './platform'

// The stores that owners choose for a school's server, and the copies of its database there. The agent makes the
// copies, see infra/fleet/agent/copies.mjs and docs/backups.md.
const label = 'fleet:backup'
const close = (s: BackupSettings) => seal(label, Buffer.from(JSON.stringify(s))).toString('base64')
const open = (sealed: string) =>
  backupSettings.parse(JSON.parse(unseal(label, Buffer.from(sealed, 'base64')).toString()))

// Writes, reads and deletes one small object, so that a wrong key shows up on the form and not at night.
export async function tryStore(
  s: Pick<BackupSettings, 'endpoint' | 'region' | 'bucket' | 'accessKey' | 'secretKey'>,
  what: string,
) {
  const key = 'campusweave-trial/' + randomUUID()
  const said = randomBytes(16)
  try {
    const store = await openStorage({ provider: 's3', forcePathStyle: true, ...s })
    await store.upload(key, said)
    const back = await readAll(await store.download(key))
    await store.delete(key)
    if (!back.equals(said)) throw Error('Another object came back')
  } catch (err) {
    log.error('A store did not pass the trial', { err })
    throw invalid(
      `The store for the ${what} did not accept a trial file. Check the region, the bucket and both keys. The key must be allowed to read, write and delete.`,
    )
  }
}
export const storeOf = (s: StoreCommand) => ({
  ...placeOf(s),
  bucket: s.bucket,
  accessKey: s.accessKey,
  secretKey: s.secretKey,
})

// Each server writes to a folder of its own and encrypts with a key of its own, which stays the same for good.
export async function startBackups(
  tx: Tx,
  server: Pick<FleetServer, 'id' | 'name'>,
  c: BackupCommand,
) {
  const word = server.name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const settings: BackupSettings = {
    ...storeOf(c),
    prefix: `campusweave/${word.slice(0, 40)}-${server.id.slice(0, 8)}`,
    encryptionKey: randomBytes(32).toString('hex'),
    keepDays: c.keepDays,
  }
  await tryStore(settings, 'backups')
  await tx.execute(sql`INSERT INTO campus.fleet_backups(server_id,revision,kind,region,account,endpoint,bucket,
      keep_days,sealed)
    VALUES(${server.id},${randomUUID()},${c.kind},${c.region},${c.account},${settings.endpoint},${c.bucket},
      ${c.keepDays},${close(settings)})`)
  await logTeam(tx, `Chose ${placeName(c)} for the backups of ${server.name}`)
}
const keysOf = async (tx: Tx, id: string) => {
  const [row] = (await tx.execute(sql`SELECT campus.fleet_backup_keys(${id}) AS sealed`)).rows
  return row.sealed ? open(String(row.sealed)) : null
}
export async function changeBackups(tx: Tx, id: unknown, input: unknown) {
  await team(tx, 'Owner')
  const { expected, store: c } = backupChange.parse(input)
  await lockFleet(tx)
  const server = await serverOf(tx, id)
  if ((server.backup?.revision ?? null) !== expected) throw conflict()
  const old = await keysOf(tx, server.id)
  if (!c) {
    if (!old) return { id: server.id }
    // The keys stay, because the copies in the store are still there.
    await tx.execute(sql`UPDATE campus.fleet_backups SET active=false,revision=${randomUUID()},changed=now()
      WHERE server_id=${server.id}`)
    await logTeam(tx, `Stopped the backups of ${server.name}`)
    return { id: server.id }
  }
  const { endpoint, region } = placeOf(c)
  if (server.bucket === c.bucket && server.bucketPlace === placeName(c))
    throw invalid('Use another bucket for the backups than for the files.')
  const same = old?.endpoint === endpoint && old.bucket === c.bucket
  // The old keys open only what they were made for. They never go to another address.
  if ((!c.accessKey || !c.secretKey) && !(same && !c.accessKey && !c.secretKey))
    throw invalid('Enter the access key and the secret key.')
  if (!old) {
    await startBackups(tx, server, c)
    return { id: server.id }
  }
  const next: BackupSettings = {
    ...old,
    ...{ endpoint, region, bucket: c.bucket, keepDays: c.keepDays },
    ...(c.accessKey ? { accessKey: c.accessKey, secretKey: c.secretKey } : {}),
  }
  await tryStore(next, 'backups')
  await tx.execute(sql`UPDATE campus.fleet_backups SET active=true,revision=${randomUUID()},kind=${c.kind},
      region=${c.region},account=${c.account},endpoint=${endpoint},bucket=${c.bucket},keep_days=${c.keepDays},
      sealed=${close(next)},changed=now()
    WHERE server_id=${server.id}`)
  await logTeam(tx, `Changed the backups of ${server.name} to ${placeName(c)}`)
  return { id: server.id }
}
// Everything that opens the copies without this portal, for a safe place outside it.
export async function recoveryFile(tx: Tx, id: unknown): Promise<BackupSettings> {
  await team(tx, 'Owner')
  const server = await serverOf(tx, id)
  const found = await keysOf(tx, server.id)
  if (!found) throw new Problem(404, 'This server has no backups.')
  await logTeam(tx, `Took the recovery file of ${server.name}`)
  return found
}

export type BackupRow = Omit<
  ServerBackup,
  'place' | 'state' | 'last' | 'until' | 'tested' | 'problem'
> & {
  active: boolean
}
// What the page shows, from what an owner chose and what the agent said last.
export function backupState(
  row: BackupRow | null,
  said: AgentReport['copies'],
): ServerBackup | null {
  if (!row) return null
  const { active, ...chosen } = row
  const known = said?.revision === row.revision ? said : null
  const late = known?.last && Date.now() - Date.parse(known.last) > 36 * 3600000
  const problem =
    said?.problem || (late ? 'There was no full copy in the last day and a half.' : '')
  return {
    ...chosen,
    place: placeName(row),
    state: !active ? 'Off' : problem ? 'Failing' : known?.last ? 'Working' : 'Starting',
    last: active ? (known?.last ?? null) : null,
    until: active ? (known?.until ?? null) : null,
    tested: active ? (known?.tested ?? null) : null,
    problem: active ? problem : '',
  }
}
// For the agent that is asking, when it has other settings than it should.
export async function backupFor(tx: Tx, report: AgentReport): Promise<AgentWork['backup']> {
  const [row] = (await tx.execute(sql`SELECT * FROM campus.fleet_backup()`)).rows
  if (!row || !report.release || row.revision === report.copies?.revision) return null
  return {
    revision: String(row.revision),
    settings: row.active ? open(String(row.sealed)) : null,
  }
}
