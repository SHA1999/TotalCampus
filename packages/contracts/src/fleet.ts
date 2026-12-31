import { z } from 'zod'
import { schoolId } from './schools'

// The servers that run CampusWeave, the releases they can run, and how a release reaches them.
// See docs/fleet.md.
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .regex(/^[^\r\n]*$/)
const version = z.number().int().positive()
const reason = line(200).min(3, 'Give a reason, so your team knows why.')

export const releaseVersion = z
  .string()
  .max(20)
  .regex(/^(0|[1-9]\d*)(\.(0|[1-9]\d*)){2}$/, 'Use a version such as 1.4.0.')
const migration = z.number().int().min(1).max(99999)
// What is signed when a release is built. The signature covers these exact bytes, so the text is kept as it was.
export const releaseManifest = z
  .strictObject({
    version: releaseVersion,
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    // Always by digest. A tag could point to something else tomorrow.
    image: z
      .string()
      .max(300)
      .regex(/^[a-z0-9][a-z0-9.:/_-]*@sha256:[0-9a-f]{64}$/),
    // The last database change it brings.
    migration,
    // The oldest release that can still work on the database afterwards, by its last database change.
    oldest: migration,
    built: z.iso.datetime(),
    notes: z.string().trim().max(1000),
  })
  .refine((m) => m.oldest <= m.migration, 'The release reaches back further than its own database.')
export type ReleaseManifest = z.infer<typeof releaseManifest>
export const releaseCommand = z.strictObject({
  manifest: z.string().min(1).max(4000),
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
})
export const withdrawCommand = z.strictObject({ reason })

export const environments = ['Test', 'Live'] as const
export type Environment = (typeof environments)[number]
export const serverCommand = z
  .strictObject({
    id: z.uuid(),
    // 0 for a new server.
    version: z.number().int().min(0),
    name: line(60).min(2),
    environment: z.enum(environments),
    address: z.union([
      z.literal(''),
      z
        .url({ protocol: /^https$/, error: 'Enter the full address, starting with https://.' })
        .max(200),
    ]),
    schools: z.array(schoolId).max(200),
    // The hours in India when an update may start. Nothing means any time.
    window: z
      .strictObject({
        from: z.number().int().min(0).max(23),
        hours: z.number().int().min(1).max(23),
      })
      .nullable(),
    // No update until after this day, such as during exams.
    holdUntil: z.iso.date().nullable(),
    holdReason: line(200),
  })
  .refine((s) => !s.holdUntil || s.holdReason.length >= 3, {
    message: 'Say why updates wait, such as board exams.',
    path: ['holdReason'],
  })
export const rolloutCommand = z.strictObject({
  id: z.uuid(),
  release: releaseVersion,
  servers: z.array(z.uuid()).min(1, 'Choose at least one server.').max(500),
  // How long each group runs the release before the next group starts.
  observe: z.number().int().min(0).max(1440),
})
export const rollbackCommand = z.strictObject({
  id: z.uuid(),
  server: z.uuid(),
  // What the screen showed, so nobody rolls back something newer than they saw.
  expected: releaseVersion,
  reason,
})
export const rolloutActions = ['approve', 'pause', 'resume', 'retry', 'skip', 'cancel'] as const
export type RolloutAction = (typeof rolloutActions)[number]
export const rolloutActionCommand = z.strictObject({
  version,
  action: z.enum(rolloutActions),
  reason: line(200),
})

// What the agent on a server says. It carries numbers and states, never a log line or a name.
const text = line(200)
export const agentReport = z.strictObject({
  agent: line(20),
  release: releaseVersion.nullable(),
  previous: releaseVersion.nullable(),
  slot: z.enum(['blue', 'green']).nullable(),
  // The database now, and how far back a release may reach to work on it.
  migration: migration.nullable(),
  oldest: migration.nullable(),
  healthy: z.boolean(),
  checks: z.array(z.strictObject({ name: line(60), ok: z.boolean() })).max(12),
  diskFree: z.number().int().min(0).max(100).nullable(),
  memoryFree: z.number().int().min(0).max(10_000_000).nullable(),
  backupAt: z.iso.datetime().nullable(),
})
export type AgentReport = z.infer<typeof agentReport>
export const agentEnrolment = z.strictObject({
  code: z.string().regex(/^[A-Z2-9]{20}$/),
  // An Ed25519 public key in SPKI form.
  key: z.string().regex(/^[A-Za-z0-9_-]{59}$/),
})
export const agentPoll = z.strictObject({ report: agentReport })
export const agentProgress = z.strictObject({
  status: z.enum(['Running', 'Done', 'Failed']),
  steps: z.array(z.strictObject({ at: z.iso.datetime(), text })).max(40),
  error: text,
  report: agentReport,
})
export type AgentJob = {
  id: string
  kind: RolloutKind
  release: string
  manifest: string
  signature: string
}

export type RolloutKind = 'Update' | 'Rollback'
export type RolloutStatus = 'Waiting' | 'Running' | 'Paused' | 'Done' | 'Cancelled'
export type JobStatus = 'Queued' | 'Running' | 'Done' | 'Failed' | 'Skipped'
export type FleetServer = {
  id: string
  name: string
  environment: Environment
  address: string
  schools: { school: string; name: string }[]
  window: { from: number; hours: number } | null
  holdUntil: string | null
  holdReason: string
  version: number
  // Waiting has never reported. Silent has not for five minutes.
  state: 'Waiting' | 'Online' | 'Unwell' | 'Silent'
  seen: string | null
  release: string | null
  previous: string | null
  slot: 'blue' | 'green' | null
  migration: number | null
  oldest: number | null
  checks: { name: string; ok: boolean }[]
  diskFree: number | null
  memoryFree: number | null
  backupAt: string | null
}
export type FleetRelease = {
  version: string
  commit: string
  migration: number
  oldest: number
  built: string
  notes: string
  withdrawn: string | null
}
export type FleetJob = {
  id: string
  server: string
  serverName: string
  wave: number
  status: JobStatus
  from: string | null
  started: string | null
  finished: string | null
  steps: { at: string; text: string }[]
  error: string
}
export type FleetRollout = {
  id: string
  kind: RolloutKind
  release: string
  status: RolloutStatus
  // Why it is paused or cancelled, or why someone rolled back.
  reason: string
  observe: number
  askedBy: string
  askedAt: string
  approvedBy: string | null
  // Whether whoever is looking may approve it.
  mayApprove: boolean
  version: number
  jobs: FleetJob[]
}
export type Fleet = {
  // False until the public half of the signing key is on this server.
  signing: boolean
  servers: FleetServer[]
  releases: FleetRelease[]
  // Open ones first, then the latest that ended.
  rollouts: FleetRollout[]
}
// The code is shown once and works for an hour.
export type ServerCode = { id: string; code: string }

export const newerThan = (a: string, b: string) => {
  const [x, y] = [a, b].map((v) => v.split('.').map(Number))
  const at = x.findIndex((n, i) => n !== y[i])
  return at >= 0 && x[at] > y[at]
}
// Groups for an update: every test server first, then 2 live ones, 8, 20 and the rest.
export function wavesOf<T extends { environment: Environment }>(servers: T[]): T[][] {
  const live = servers.filter((s) => s.environment === 'Live')
  const waves = [servers.filter((s) => s.environment === 'Test')]
  for (const size of [2, 8, 20]) waves.push(live.splice(0, size))
  return [...waves, live].filter((wave) => wave.length)
}
