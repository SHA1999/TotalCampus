import { createHash, createPublicKey, randomInt, randomUUID, verify } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  agentEnrolment,
  agentPoll,
  agentProgress,
  cloudflareFile,
  fileStore,
  id as validId,
  newerThan,
  releaseCommand,
  releaseManifest,
  registryFile,
  releaseVersion,
  rollbackCommand,
  rolloutActionCommand,
  rolloutCommand,
  serverCommand,
  wavesOf,
  withdrawCommand,
  type AgentJob,
  type AgentReport,
  type AgentWork,
  type Fleet,
  type FleetJob,
  type FleetRelease,
  type FleetRollout,
  type FleetServer,
  type RolloutAction,
  type ServerCode,
} from '@campus/contracts'
import { home, scoped, sql, type DB, type Tx } from '@campus/database'
import { dropBucket } from '@campus/integrations'
import { log as serverLog } from '@campus/monitoring'
import { invalid, Problem } from './base'
import { seal, unseal } from './cipher'
import { conflict } from './conflict'
import { backupFor, backupState, type BackupRow } from './fleetBackups'
import { logTeam, team } from './platform'

// Deployments in the owner portal: the servers, the signed releases and how a release reaches one group of
// servers after another. Migration 110 repeats the checks on roles, approval and what an agent may do.
const iso = (value: unknown) => (value ? new Date(String(value)).toISOString() : null)
export const noServer = () => new Problem(404, 'That record no longer exists.')
export const lockFleet = (tx: Tx) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('campus.fleet'))`)
const settle = (tx: Tx) => tx.execute(sql`SELECT campus.fleet_settle()`)

// The public half of the key that signs releases. The private half never comes near this server.
export function releaseKey() {
  const path = join(home, 'release.pub')
  return existsSync(path) ? createPublicKey(readFileSync(path, 'utf8')) : undefined
}

// The Cloudflare account that holds the buckets of the schools: cloudflare.json in TC_HOME.
export function cloudflare() {
  const path = join(home, 'cloudflare.json')
  return existsSync(path) ? cloudflareFile.parse(JSON.parse(readFileSync(path, 'utf8'))) : null
}

export async function servers(tx: Tx): Promise<FleetServer[]> {
  const { rows } =
    await tx.execute(sql`SELECT s.id,s.name,s.environment,s.address,s.window_from,s.window_hours,
      s.hold_until::text,s.hold_reason,s.version,s.seen,s.release,s.previous,s.kept,s.slot,s.migration,s.oldest,
      s.checks,s.disk_free,s.memory_free,s.backup_at,s.apps,s.running,s.files_bucket,s.files_place,s.copies,
      CASE WHEN b.server_id IS NOT NULL THEN jsonb_build_object('revision',b.revision,'active',b.active,
        'kind',b.kind,'region',b.region,'account',b.account,'endpoint',b.endpoint,'bucket',b.bucket,
        'keepDays',b.keep_days) END AS backup,
      CASE WHEN u.server_id IS NOT NULL AND (s.release IS NULL OR u.server_id IN (SELECT campus.fleet_accounts()))
        THEN jsonb_build_object('host',u.host,'steps',u.steps,'rollout',u.rollout_id,'school',u.school_id,
          'account',u.server_id IN (SELECT campus.fleet_accounts()),
          -- The portal says something every half minute while it is connected.
          'status',CASE WHEN u.status='Connecting' AND u.touched < now()-interval '2 minutes' THEN 'Failed' ELSE u.status END,
          'error',CASE WHEN u.status='Connecting' AND u.touched < now()-interval '2 minutes'
            THEN 'The portal was interrupted. Try again.' ELSE u.error END) END AS setup,
      CASE WHEN s.public_key IS NULL OR s.seen IS NULL THEN 'Waiting'
        WHEN s.seen < now()-interval '5 minutes' THEN 'Silent'
        WHEN s.healthy THEN 'Online' ELSE 'Unwell' END AS state,
      coalesce((SELECT jsonb_agg(jsonb_build_object('school',u.school,'name',u.name) ORDER BY u.name)
        FROM campus.fleet_schools f JOIN campus.platform_names() u ON u.school=f.school_id
        WHERE f.server_id=s.id),'[]') AS schools
    FROM campus.fleet_servers s LEFT JOIN campus.fleet_setups u ON u.server_id=s.id
      LEFT JOIN campus.fleet_backups b ON b.server_id=s.id
    WHERE NOT s.retired ORDER BY s.environment,s.name`)
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    environment: r.environment as FleetServer['environment'],
    address: String(r.address),
    schools: r.schools as FleetServer['schools'],
    window:
      r.window_from === null
        ? null
        : { from: Number(r.window_from), hours: Number(r.window_hours) },
    holdUntil: r.hold_until as string | null,
    holdReason: String(r.hold_reason),
    version: Number(r.version),
    apps: r.apps as FleetServer['apps'],
    bucket: r.files_bucket as string | null,
    bucketPlace: r.files_place as string | null,
    backup: backupState(r.backup as BackupRow | null, r.copies as AgentReport['copies']),
    running: r.running as FleetServer['running'],
    setup: r.setup as FleetServer['setup'],
    state: r.state as FleetServer['state'],
    seen: iso(r.seen),
    release: r.release as string | null,
    previous: r.previous as string | null,
    kept: (r.kept as string[]).length
      ? (r.kept as string[])
      : r.previous
        ? [String(r.previous)]
        : [],
    slot: r.slot as FleetServer['slot'],
    migration: r.migration as number | null,
    oldest: r.oldest as number | null,
    checks: r.checks as FleetServer['checks'],
    diskFree: r.disk_free as number | null,
    memoryFree: r.memory_free as number | null,
    backupAt: iso(r.backup_at),
  }))
}
export async function releases(tx: Tx) {
  const { rows } = await tx.execute(sql`SELECT version,commit,migration,oldest,built,notes,withdrawn
    FROM campus.fleet_releases`)
  return rows
    .map((r) => ({ ...r, built: iso(r.built)! }) as unknown as FleetRelease)
    .sort((a, b) => (newerThan(a.version, b.version) ? -1 : 1))
}
// An owner may approve what somebody else asked for. Their own only when there is no other owner.
async function mayApprove(tx: Tx, askedBy: string) {
  const { login, role } = await team(tx)
  if (role !== 'Owner') return false
  if (askedBy !== login) return true
  const [row] = (
    await tx.execute(sql`SELECT count(*)::int AS n FROM campus.platform_team()
      WHERE role='Owner' AND active AND login<>${login}`)
  ).rows
  return Number(row.n) === 0
}
async function rollouts(tx: Tx, only?: string): Promise<FleetRollout[]> {
  const { rows } =
    await tx.execute(sql`SELECT r.id,r.kind,r.release,r.status,r.reason,r.observe,r.asked_by,
      coalesce(a.name,r.asked_by) AS asked_name,r.asked_at,coalesce(b.name,r.approved_by) AS approved_name,r.version,
      (SELECT jsonb_agg(jsonb_build_object('id',j.id,'server',j.server_id,'serverName',s.name,'wave',j.wave,
          'status',j.status,'from',j.from_release,'started',j.started,'finished',j.finished,'steps',j.steps,
          'error',j.error) ORDER BY j.wave,s.name)
        FROM campus.fleet_jobs j JOIN campus.fleet_servers s ON s.id=j.server_id WHERE j.rollout_id=r.id) AS jobs
    FROM campus.fleet_rollouts r
    LEFT JOIN campus.platform_team() a ON a.login=r.asked_by
    LEFT JOIN campus.platform_team() b ON b.login=r.approved_by
    ${only ? sql`WHERE r.id=${only}` : sql``}
    ORDER BY r.status IN ('Done','Cancelled'),r.asked_at DESC LIMIT 40`)
  const found: FleetRollout[] = []
  for (const r of rows)
    found.push({
      id: String(r.id),
      kind: r.kind as FleetRollout['kind'],
      release: String(r.release),
      status: r.status as FleetRollout['status'],
      reason: String(r.reason),
      observe: Number(r.observe),
      askedBy: String(r.asked_name),
      askedAt: iso(r.asked_at)!,
      approvedBy: r.approved_name as string | null,
      mayApprove: r.status === 'Waiting' && (await mayApprove(tx, String(r.asked_by))),
      version: Number(r.version),
      jobs: (r.jobs as FleetJob[]).map((j) => ({
        ...j,
        started: iso(j.started),
        finished: iso(j.finished),
      })),
    })
  return found
}

export async function fleet(tx: Tx): Promise<Fleet> {
  await team(tx)
  await settle(tx)
  return {
    signing: !!releaseKey(),
    buckets: !!cloudflare(),
    servers: await servers(tx),
    releases: await releases(tx),
    rollouts: await rollouts(tx),
  }
}

// A code of 20 letters and digits without the ones that look alike. About 100 bits.
const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const newCode = () => Array.from({ length: 20 }, () => letters[randomInt(letters.length)]).join('')
const hash = (text: string) => createHash('sha256').update(text).digest('hex')
export async function codeFor(tx: Tx, server: string): Promise<ServerCode> {
  const code = newCode()
  await tx.execute(sql`UPDATE campus.fleet_servers SET code_hash=${hash(code)},public_key=NULL,
    code_until=now()+interval '1 hour' WHERE id=${server}`)
  return { id: server, code }
}
export async function serverOf(tx: Tx, input: unknown) {
  const id = validId.safeParse(input)
  const found = id.success && (await servers(tx)).find((s) => s.id === id.data)
  if (!found) throw noServer()
  return found
}
export async function saveServer(tx: Tx, input: unknown): Promise<ServerCode | { id: string }> {
  await team(tx, 'Owner')
  const c = serverCommand.parse(input)
  await lockFleet(tx)
  const all = await servers(tx)
  const old = all.find((s) => s.id === c.id)
  if (all.some((s) => s.id !== c.id && s.name.toLowerCase() === c.name.toLowerCase()))
    throw new Problem(409, 'Another server already has this name.')
  // Making a live server a test one for a moment would let an update pass without approval.
  if (old && old.environment !== c.environment && old.release)
    throw invalid('A server that runs a release stays a test or a live server.')
  if (c.version) {
    const saved = await tx.execute(sql`UPDATE campus.fleet_servers SET name=${c.name},
        environment=${c.environment},address=${c.address},window_from=${c.window?.from ?? null},
        window_hours=${c.window?.hours ?? null},hold_until=${c.holdUntil}::date,
        hold_reason=${c.holdUntil ? c.holdReason : ''},apps=${sql.param(c.apps)}::text[],version=version+1
      WHERE id=${c.id} AND version=${c.version} AND NOT retired`)
    if (!saved.rowCount) throw conflict()
  } else if (!old)
    await tx.execute(sql`INSERT INTO campus.fleet_servers(id,name,environment,address,window_from,window_hours,
        hold_until,hold_reason,apps)
      VALUES(${c.id},${c.name},${c.environment},${c.address},${c.window?.from ?? null},${c.window?.hours ?? null},
        ${c.holdUntil}::date,${c.holdUntil ? c.holdReason : ''},${sql.param(c.apps)}::text[])`)
  const known = (await tx.execute(sql`SELECT school FROM campus.platform_names()`)).rows
  if (c.schools.some((s) => !known.some((k) => k.school === s))) throw noServer()
  // A school is on one server, so choosing it here takes it from where it was.
  await tx.execute(sql`DELETE FROM campus.fleet_schools WHERE server_id=${c.id}`)
  for (const school of new Set(c.schools)) {
    await tx.execute(sql`DELETE FROM campus.fleet_schools WHERE school_id=${school}`)
    await tx.execute(
      sql`INSERT INTO campus.fleet_schools(school_id,server_id) VALUES(${school},${c.id})`,
    )
  }
  await logTeam(tx, `${old ? 'Changed' : 'Added'} the server ${c.name}`)
  if (old && [...old.apps].sort().join() !== [...c.apps].sort().join())
    await logTeam(tx, `Chose the apps of ${c.name}: ${c.apps.join(', ')}`)
  return old ? { id: c.id } : codeFor(tx, c.id)
}
// A new code also shuts out the agent that is there now, for a server that was rebuilt or lost.
export async function newServerCode(tx: Tx, id: unknown) {
  await team(tx, 'Owner')
  await lockFleet(tx)
  const server = await serverOf(tx, id)
  await busy(tx, server)
  await logTeam(tx, `Made a new code for the server ${server.name}`)
  return codeFor(tx, server.id)
}
export async function retireServer(tx: Tx, id: unknown) {
  await team(tx, 'Owner')
  await lockFleet(tx)
  const server = await serverOf(tx, id)
  await busy(tx, server)
  if (server.release && server.schools.length)
    throw invalid('Move its schools to another server first.')
  // One that never ran anything takes its first release and its school with it.
  if (!server.release) {
    await tx.execute(sql`UPDATE campus.fleet_jobs j SET status='Skipped' FROM campus.fleet_rollouts r
      WHERE r.id=j.rollout_id AND j.server_id=${server.id} AND j.status IN ('Queued','Failed')
        AND r.status IN ('Waiting','Running','Paused')`)
    await tx.execute(sql`UPDATE campus.fleet_rollouts SET status='Cancelled',version=version+1,
        reason='The server was removed.'
      WHERE status IN ('Waiting','Running','Paused')
        AND id IN (SELECT rollout_id FROM campus.fleet_setups WHERE server_id=${server.id})`)
    await tx.execute(sql`DELETE FROM campus.fleet_schools WHERE server_id=${server.id}`)
  }
  await tx.execute(sql`UPDATE campus.fleet_servers SET retired=true,public_key=NULL,code_hash=NULL,
    version=version+1 WHERE id=${server.id}`)
  await logTeam(tx, `Removed the server ${server.name}`)
  // Its bucket is still empty. One that a school used stays, and so does its key, because the machine goes on
  // working as it is.
  const settings = cloudflare()
  if (!server.release && server.bucket && settings) {
    const [row] = (
      await tx.execute(sql`SELECT files_key FROM campus.fleet_servers WHERE id=${server.id}`)
    ).rows
    // A bucket that an owner made is theirs. Only one that the portal made has a key here.
    if (!row.files_key) return { id: server.id }
    await dropBucket(settings, { bucket: server.bucket, key: String(row.files_key) }).catch((err) =>
      serverLog.error('The bucket of a removed server is still there', { err }),
    )
  }
  return { id: server.id }
}
// Refuses while an update on this server is under way or still to come.
async function busy(tx: Tx, server: FleetServer) {
  // Its first release waits for it to join, which is no reason to keep a new server from anything.
  if (server.state === 'Waiting' && !server.release) return
  const [row] = (
    await tx.execute(sql`SELECT r.release FROM campus.fleet_jobs j JOIN campus.fleet_rollouts r ON r.id=j.rollout_id
      WHERE j.server_id=${server.id} AND r.status IN ('Waiting','Running','Paused')
        AND j.status IN ('Queued','Running') LIMIT 1`)
  ).rows
  if (row)
    throw new Problem(409, `${server.name} is already part of the open update to ${row.release}.`)
}

export async function addRelease(tx: Tx, input: unknown) {
  await team(tx, 'Owner')
  const c = releaseCommand.parse(input)
  const key = releaseKey()
  if (!key) throw invalid('Put the public release key on this server first. See docs/fleet.md.')
  if (!verify(null, Buffer.from(c.manifest), key, Buffer.from(c.signature, 'base64url')))
    throw invalid('This release is not signed with your release key, or it was changed afterwards.')
  let said: unknown
  try {
    said = JSON.parse(c.manifest)
  } catch {
    throw invalid('This is not a release file.')
  }
  const m = releaseManifest.parse(said)
  const [same] = (
    await tx.execute(sql`SELECT manifest FROM campus.fleet_releases WHERE version=${m.version}`)
  ).rows
  if (same && same.manifest !== c.manifest)
    throw new Problem(
      409,
      `Another build is already called ${m.version}. Build it with a new number.`,
    )
  if (!same) {
    await tx.execute(sql`INSERT INTO campus.fleet_releases(version,manifest,signature,commit,migration,oldest,built,notes)
      VALUES(${m.version},${c.manifest},${c.signature},${m.commit},${m.migration},${m.oldest},${m.built},${m.notes})`)
    await logTeam(tx, `Added release ${m.version}`)
  }
  return releases(tx)
}
export async function withdrawRelease(tx: Tx, input: unknown, body: unknown) {
  await team(tx, 'Owner')
  const { reason } = withdrawCommand.parse(body)
  const version = releaseVersion.safeParse(input)
  if (!version.success) throw noServer()
  await lockFleet(tx)
  const done = await tx.execute(sql`UPDATE campus.fleet_releases SET withdrawn=${reason}
    WHERE version=${version.data} AND withdrawn IS NULL`)
  if (!done.rowCount) throw noServer()
  await tx.execute(sql`UPDATE campus.fleet_rollouts SET status='Paused',version=version+1,
    reason=${`Release ${version.data} was withdrawn.`} WHERE release=${version.data} AND kind='Update' AND status='Running'`)
  await logTeam(tx, `Withdrew release ${version.data}: ${reason}`)
  return releases(tx)
}

export async function startRollout(tx: Tx, input: unknown): Promise<FleetRollout> {
  const { login } = await team(tx, 'Owner', 'Manager')
  const c = rolloutCommand.parse(input)
  await lockFleet(tx)
  // A retry of a lost answer finds the update already there.
  const [again] = await rollouts(tx, c.id)
  if (again) return again
  const release = (await releases(tx)).find((r) => r.version === c.release)
  if (!release) throw noServer()
  if (release.withdrawn) throw invalid(`Release ${release.version} was withdrawn.`)
  const all = await servers(tx)
  const chosen = [...new Set(c.servers)].map((id) => {
    const server = all.find((s) => s.id === id)
    if (!server) throw noServer()
    return server
  })
  const today = String(
    (await tx.execute(sql`SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date::text AS today`)).rows[0]
      .today,
  )
  for (const s of chosen) {
    if (s.state === 'Waiting') throw invalid(`${s.name} has not joined yet.`)
    if (s.state === 'Silent') throw invalid(`${s.name} is not reporting. Check it first.`)
    if (s.release === release.version) throw invalid(`${s.name} already runs ${release.version}.`)
    if (s.holdUntil && s.holdUntil >= today)
      throw invalid(`${s.name} takes no updates for now: ${s.holdReason}`)
    if (s.release && !newerThan(release.version, s.release))
      throw invalid(`${s.name} runs a newer release. Roll it back instead.`)
    if (s.oldest !== null && release.migration < s.oldest)
      throw invalid(`${release.version} cannot work on the database of ${s.name}.`)
    await busy(tx, s)
  }
  const live = chosen.some((s) => s.environment === 'Live')
  await tx.execute(sql`INSERT INTO campus.fleet_rollouts(id,kind,release,status,observe,asked_by)
    VALUES(${c.id},'Update',${release.version},${live ? 'Waiting' : 'Running'},${c.observe},${login})`)
  for (const [at, wave] of wavesOf(chosen).entries())
    for (const s of wave) await addJob(tx, c.id, s, at + 1)
  await logTeam(
    tx,
    `${live ? 'Asked to update' : 'Started updating'} ${names(chosen)} to ${release.version}`,
  )
  return (await rollouts(tx, c.id))[0]
}
const names = (list: { name: string }[]) =>
  list.length <= 3 ? list.map((s) => s.name).join(', ') : `${list.length} servers`
export const addJob = (tx: Tx, rollout: string, server: FleetServer, wave: number) =>
  tx.execute(sql`INSERT INTO campus.fleet_jobs(id,rollout_id,server_id,wave,from_release)
    VALUES(${randomUUID()},${rollout},${server.id},${wave},${server.release})`)

// Back to a release that the server keeps, on one server, at once. It is the way out of trouble, so it needs no approval.
export async function rollBack(tx: Tx, input: unknown): Promise<FleetRollout> {
  const { login } = await team(tx, 'Owner', 'Manager')
  const c = rollbackCommand.parse(input)
  await lockFleet(tx)
  const [again] = await rollouts(tx, c.id)
  if (again) return again
  const server = await serverOf(tx, c.server)
  if (server.release !== c.expected)
    throw new Problem(
      409,
      `${server.name} now runs ${server.release ?? 'nothing'}. Look again first.`,
    )
  const wanted = c.release ?? server.kept[0]
  if (!wanted) throw invalid(`${server.name} has no earlier release to go back to.`)
  const back = (await releases(tx)).find((r) => r.version === wanted)
  if (!back || !server.kept.includes(wanted))
    throw invalid(`${server.name} does not keep ${wanted} any more.`)
  if (server.oldest !== null && back.migration < server.oldest)
    throw invalid(
      `${back.version} cannot work on the database as it is now. Fix this with a newer release.`,
    )
  await busy(tx, server)
  await tx.execute(sql`INSERT INTO campus.fleet_rollouts(id,kind,release,status,reason,observe,asked_by)
    VALUES(${c.id},'Rollback',${back.version},'Running',${c.reason},0,${login})`)
  await addJob(tx, c.id, server, 1)
  await logTeam(tx, `Rolled ${server.name} back to ${back.version}: ${c.reason}`)
  return (await rollouts(tx, c.id))[0]
}

const from: Record<RolloutAction, FleetRollout['status'][]> = {
  approve: ['Waiting'],
  pause: ['Running'],
  resume: ['Paused'],
  retry: ['Paused'],
  skip: ['Paused'],
  cancel: ['Waiting', 'Running', 'Paused'],
}
export async function changeRollout(tx: Tx, id: unknown, input: unknown): Promise<FleetRollout> {
  const { login } = await team(tx, 'Owner', 'Manager')
  const c = rolloutActionCommand.parse(input)
  const parsed = validId.safeParse(id)
  await lockFleet(tx)
  const [row] = parsed.success
    ? (await tx.execute(sql`SELECT asked_by FROM campus.fleet_rollouts WHERE id=${parsed.data}`))
        .rows
    : []
  if (!row) throw noServer()
  const [old] = await rollouts(tx, parsed.data)
  if (old.version !== c.version || !from[c.action].includes(old.status)) throw conflict()
  const failed = old.jobs.filter((j) => j.status === 'Failed')
  const release = (await releases(tx)).find((r) => r.version === old.release)!
  if (['approve', 'resume', 'retry', 'skip'].includes(c.action)) {
    if (old.kind === 'Update' && release.withdrawn)
      throw invalid(`Release ${release.version} was withdrawn. Cancel this update.`)
    if (c.action === 'resume' && failed.length)
      throw invalid('Try the servers that failed again, or leave them out.')
    // Otherwise it would only stop again at the next look.
    const now = await servers(tx)
    const sick = old.jobs
      .filter((j) => j.status === 'Done')
      .map((j) => now.find((s) => s.id === j.server))
      .find((s) => s && s.state !== 'Online')
    if (sick) throw invalid(`${sick.name} is still not well. Fix it or roll it back first.`)
  }
  if (c.action === 'approve' && !(await mayApprove(tx, String(row.asked_by))))
    throw new Problem(403, 'Another owner has to approve this update.')
  if (c.action === 'retry')
    await tx.execute(sql`UPDATE campus.fleet_jobs SET status='Queued',finished=NULL,error=''
      WHERE rollout_id=${old.id} AND status='Failed'`)
  if (c.action === 'skip')
    await tx.execute(
      sql`UPDATE campus.fleet_jobs SET status='Skipped' WHERE rollout_id=${old.id} AND status='Failed'`,
    )
  // A server that has begun always finishes, so it is never left between two releases.
  if (c.action === 'cancel')
    await tx.execute(
      sql`UPDATE campus.fleet_jobs SET status='Skipped' WHERE rollout_id=${old.id} AND status='Queued'`,
    )
  const status = { pause: 'Paused', cancel: 'Cancelled' }[c.action as string] ?? 'Running'
  await tx.execute(sql`UPDATE campus.fleet_rollouts SET status=${status},version=version+1,
      reason=${c.action === 'pause' || c.action === 'cancel' ? c.reason : old.kind === 'Rollback' ? old.reason : ''}
      ${c.action === 'approve' ? sql`,approved_by=${login}` : sql``}
    WHERE id=${old.id}`)
  const what =
    old.kind === 'Update' ? `the update to ${old.release}` : `the rollback to ${old.release}`
  const done: Record<RolloutAction, string> = {
    approve: `Approved ${what}`,
    pause: `Paused ${what}`,
    resume: `Continued ${what}`,
    retry: `Tried ${what} again on ${names(failed.map((j) => ({ name: j.serverName })))}`,
    skip: `Left ${names(failed.map((j) => ({ name: j.serverName })))} out of ${what}`,
    cancel: `Cancelled ${what}`,
  }
  await logTeam(tx, done[c.action] + (c.reason ? ': ' + c.reason : ''))
  await settle(tx)
  return (await rollouts(tx, old.id))[0]
}

// Where a school runs, for its own page.
export async function serverOfSchool(tx: Tx, school: string) {
  const [row] = (
    await tx.execute(sql`SELECT s.name,s.release FROM campus.fleet_schools f
      JOIN campus.fleet_servers s ON s.id=f.server_id WHERE f.school_id=${school}`)
  ).rows
  return row ? { name: String(row.name), release: row.release as string | null } : null
}

// The agents. They have no account. Each signs its requests with a key that only its server holds.
const refused = () => new Problem(401, 'This agent is not known here.')
export async function joinFleet(db: DB, input: unknown) {
  const c = agentEnrolment.parse(input)
  const key = Buffer.from(c.key, 'base64url')
  try {
    if (createPublicKey({ key, format: 'der', type: 'spki' }).asymmetricKeyType !== 'ed25519')
      throw refused()
  } catch {
    throw invalid('This is not a key for an agent.')
  }
  const [row] = (await db.execute(sql`SELECT * FROM campus.fleet_join(${hash(c.code)},${c.key})`))
    .rows
  if (!row) throw new Problem(403, 'This code is wrong, was used already or is older than an hour.')
  serverLog.info('A server joined')
  return { id: String(row.id), name: String(row.name) }
}
export type SignedRequest = { path: string; header: unknown; body?: Buffer }
// The header is the server, the time in milliseconds and the signature of both with the path and the body.
export async function asAgent<T>(db: DB, request: SignedRequest, work: (tx: Tx) => Promise<T>) {
  const [server, stamp, signature, ...extra] = String(request.header ?? '').split('.')
  if (extra.length || !validId.safeParse(server).success || !/^\d{13}$/.test(stamp ?? ''))
    throw refused()
  if (Math.abs(Date.now() - Number(stamp)) > 120000)
    throw new Problem(401, 'The clock of this server is wrong.')
  const [row] = (await db.execute(sql`SELECT campus.fleet_key(${server}) AS key`)).rows
  if (!row?.key) throw refused()
  const key = createPublicKey({
    key: Buffer.from(String(row.key), 'base64url'),
    format: 'der',
    type: 'spki',
  })
  const digest = createHash('sha256')
    .update(request.body ?? '')
    .digest('hex')
  const signed = Buffer.from([server, stamp, request.path, digest].join('\n'))
  if (!verify(null, signed, key, Buffer.from(signature ?? '', 'base64url'))) throw refused()
  return scoped(db, { school: 'platform', user: 'agent:' + server }, async (tx) => {
    const [fresh] = (await tx.execute(sql`SELECT campus.fleet_stamp(${stamp}::bigint) AS ok`)).rows
    if (!fresh.ok) throw refused()
    return work(tx)
  })
}
// Where the images are and a token that may only read them, if the registry is private: registry.json in
// TC_HOME with host, user and token. It goes to a server with its work, so no server has to keep it.
function registry() {
  const path = join(home, 'registry.json')
  return existsSync(path) ? registryFile.parse(JSON.parse(readFileSync(path, 'utf8'))) : null
}
export async function agentAsks(tx: Tx, input: unknown): Promise<AgentWork> {
  const { report } = agentPoll.parse(input)
  const [row] = (
    await tx.execute(sql`SELECT * FROM campus.fleet_poll(${JSON.stringify(report)}::jsonb)`)
  ).rows
  const [duty] = (
    await tx.execute(sql`SELECT * FROM campus.fleet_duty(${row ? String(row.id) : null}::uuid)`)
  ).rows
  const { apps, school, name, code, admin, files } = duty as Record<string, never>
  return {
    apps,
    backup: await backupFor(tx, report),
    job: row
      ? {
          ...(row as unknown as AgentJob),
          registry: registry(),
          files: files
            ? fileStore.parse(
                JSON.parse(unseal('fleet:files', Buffer.from(files, 'base64')).toString()),
              )
            : null,
          school: school ? { id: school, name, code, admin } : null,
        }
      : null,
  }
}
export async function agentTells(tx: Tx, id: unknown, input: unknown) {
  const c = agentProgress.parse(input)
  const parsed = validId.safeParse(id)
  if (!parsed.success) throw noServer()
  const [row] = (
    await tx.execute(sql`SELECT campus.fleet_progress(${parsed.data},${c.status},${JSON.stringify(c.steps)}::jsonb,
      ${c.error},${JSON.stringify(c.report)}::jsonb) AS status`)
  ).rows
  if (!row.status) throw noServer()
  if (row.status === 'Failed') serverLog.error('An update failed on a server')
  if (row.status === 'Done')
    await tx.execute(sql`SELECT campus.fleet_opened(${parsed.data},
      ${c.account && seal('fleet:first-account', Buffer.from(JSON.stringify(c.account))).toString('base64')})`)
  return { status: String(row.status) }
}
