import { z } from 'zod'
import { schoolApps, serverApps, type ServerApp } from './products'
import { schoolId } from './schools'
import {
  backupCommand,
  placeOf,
  storeCommand,
  storePlace,
  type BackupSettings,
  type ServerBackup,
} from './stores'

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
// Always by digest. A tag could point to something else tomorrow.
const image = z
  .string()
  .max(300)
  .regex(/^[a-z0-9][a-z0-9.:/_-]*@sha256:[0-9a-f]{64}$/)
// What is signed when a release is built. The signature covers these exact bytes, so the text is kept as it was.
export const releaseManifest = z
  .strictObject({
    version: releaseVersion,
    commit: z.string().regex(/^[0-9a-f]{40}$/),
    // For a school, without the owner portal.
    image,
    // The same with the owner portal, for the company's own server. Older releases have one image for both.
    company: image.optional(),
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
const appList = z
  .array(z.enum(serverApps))
  .max(serverApps.length)
  .refine((list) => list.includes('ERP'), 'Every school needs the ERP. The other apps build on it.')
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
    // What the server runs. A change starts the same release again with the new list.
    apps: appList.default([...schoolApps]),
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
// How the portal reaches a new server, once, to install the agent. It is used and forgotten: never stored,
// never logged. Every later contact comes from the server.
export const serverConnection = z
  .strictObject({
    host: z
      .string()
      .trim()
      .max(253)
      .regex(
        /^[A-Za-z0-9]([A-Za-z0-9.:-]*[A-Za-z0-9])?$/,
        'Enter the IP address or the name of the server.',
      ),
    port: z.number().int().min(1).max(65535),
    user: z
      .string()
      .trim()
      .regex(
        /^[a-z_][a-z0-9_-]{0,31}$/,
        'Enter the user name on the server, such as root or ubuntu.',
      ),
    // With a key, this is the password for sudo if that user needs one.
    password: line(200),
    privateKey: z.string().max(20000),
    passphrase: line(200),
  })
  .refine((c) => c.password || c.privateKey.trim(), {
    message: 'Enter the password or the private key.',
    path: ['password'],
  })
export type ServerConnection = z.infer<typeof serverConnection>
export const setupCommand = z
  .strictObject({
    id: z.uuid(),
    name: line(60).min(2),
    environment: z.enum(environments),
    address: z
      .string()
      .max(200)
      .regex(
        /^https:\/\/[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/,
        'Enter the address of the school, such as https://school.example.com.',
      ),
    // Added on the new server with its first administrator, unless this server is for something else.
    school: schoolId.nullable(),
    admin: line(120),
    apps: appList,
    release: releaseVersion,
    // The server makes its own certificate, for a school whose server the internet cannot reach.
    privateCertificate: z.boolean(),
    // Nothing means that somebody runs the command on the server.
    connection: serverConnection.nullable(),
    // Where people's uploads go: the disk of the server, a new bucket in the company's own Cloudflare account, or
    // a bucket at any provider.
    files: z.union([z.literal('disk'), z.literal('r2'), storeCommand]).default('disk'),
    // Where copies of the database go. Nothing means that there are none away from the server.
    backups: backupCommand.nullable().default(null),
  })
  .refine((s) => !s.school || s.admin.length >= 2, {
    message: 'Enter the name of the first administrator.',
    path: ['admin'],
  })
  // Cleaning up the files would take the copies for files that nobody uses.
  .refine(
    (s) =>
      typeof s.files === 'string' ||
      !s.backups ||
      placeOf(s.files).endpoint !== placeOf(s.backups).endpoint ||
      s.files.bucket !== s.backups.bucket,
    { message: 'Use another bucket for the backups than for the files.', path: ['backups'] },
  )
export type SetupCommand = z.infer<typeof setupCommand>
export const setupAgain = z.strictObject({ connection: serverConnection.nullable() })
export const registryFile = z.strictObject({
  host: z.string().regex(/^[a-z0-9.-]+(:\d+)?$/),
  user: line(100).min(1),
  token: line(500).min(1),
})
// cloudflare.json in TC_HOME of the portal: where the buckets of the schools are made. See docs/object-storage.md.
export const bucketPlaces = ['apac', 'weur', 'eeur', 'enam', 'wnam', 'oc'] as const
export const cloudflareFile = z.strictObject({
  account: z.string().regex(/^[0-9a-f]{32}$/),
  token: line(500).min(1),
  location: z.enum(bucketPlaces).default('apac'),
})
export type CloudflareFile = z.infer<typeof cloudflareFile>
// The bucket of one school and a key that opens it.
export const fileStore = z.strictObject({
  provider: z.enum(['r2', 's3']).default('r2'),
  region: z.string().default('auto'),
  ...storePlace,
})
export type FileStore = z.infer<typeof fileStore>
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
  // One of the releases that the server keeps. Nothing means the last one before this.
  release: releaseVersion.optional(),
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
  // The releases that it can go back to, newest first. An agent from before this choice says nothing.
  kept: z.array(releaseVersion).max(5).default([]),
  slot: z.enum(['blue', 'green']).nullable(),
  // The database now, and how far back a release may reach to work on it.
  migration: migration.nullable(),
  oldest: migration.nullable(),
  healthy: z.boolean(),
  checks: z.array(z.strictObject({ name: line(60), ok: z.boolean() })).max(12),
  diskFree: z.number().int().min(0).max(100).nullable(),
  memoryFree: z.number().int().min(0).max(10_000_000).nullable(),
  backupAt: z.iso.datetime().nullable(),
  // The apps that run now. Nothing means all of them, or an agent from before this choice.
  apps: z.array(z.enum(serverApps)).max(serverApps.length).nullable().default(null),
  // The copies away from the server. `until` is the moment up to which every change is there.
  copies: z
    .strictObject({
      revision: z.uuid().nullable(),
      last: z.iso.datetime().nullable(),
      until: z.iso.datetime().nullable(),
      tested: z.iso.datetime().nullable(),
      problem: line(200),
    })
    .nullable()
    .default(null),
})
export type AgentReport = z.infer<typeof agentReport>
export const agentEnrolment = z.strictObject({
  code: z.string().regex(/^[A-Z2-9]{20}$/),
  // An Ed25519 public key in SPKI form.
  key: z.string().regex(/^[A-Za-z0-9_-]{59}$/),
})
export const agentPoll = z.strictObject({ report: agentReport })
export const firstAccount = z.strictObject({ login: line(80), password: line(80) })
export const agentProgress = z.strictObject({
  status: z.enum(['Running', 'Done', 'Failed']),
  steps: z.array(z.strictObject({ at: z.iso.datetime(), text })).max(40),
  error: text,
  // The first administrator of a new school, said once.
  account: firstAccount.nullable().default(null),
  report: agentReport,
})
export type AgentJob = {
  id: string
  kind: RolloutKind
  release: string
  manifest: string
  signature: string
  // For a new server.
  school: { id: string; name: string; code: string; admin: string } | null
  // A name and a token that may only read the images.
  registry: { host: string; user: string; token: string } | null
  // Where a new server keeps its files. Nothing means on its own disk.
  files: FileStore | null
}
// `backup` is there when the server has other settings for its copies than the portal wants.
export type AgentWork = {
  job: AgentJob | null
  apps: ServerApp[]
  backup: { revision: string; settings: BackupSettings | null } | null
}

export type RolloutKind = 'Update' | 'Rollback'
export type RolloutStatus = 'Waiting' | 'Running' | 'Paused' | 'Done' | 'Cancelled'
export type JobStatus = 'Queued' | 'Running' | 'Done' | 'Failed' | 'Skipped'
// Manual waits for somebody to run the command. Connected waits for the server to join.
export type ServerSetup = {
  status: 'Manual' | 'Connecting' | 'Connected' | 'Failed'
  host: string
  steps: { at: string; text: string }[]
  error: string
  // Its first release.
  rollout: string
  school: string | null
  // Whether the password of the first administrator is here to be seen.
  account: boolean
}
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
  apps: ServerApp[]
  // The bucket for its files and where that is. Nothing means that they are on the server itself.
  bucket: string | null
  bucketPlace: string | null
  // Copies of the database away from the server. Nothing means that none were ever chosen.
  backup: ServerBackup | null
  // What it runs now, when that is known.
  running: ServerApp[] | null
  // Until the first release is there.
  setup: ServerSetup | null
  // Waiting has never reported. Silent has not for five minutes.
  state: 'Waiting' | 'Online' | 'Unwell' | 'Silent'
  seen: string | null
  release: string | null
  previous: string | null
  // The releases it can go back to without the registry, newest first.
  kept: string[]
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
  // Whether a new server gets a bucket for its files in Cloudflare R2.
  buckets: boolean
  servers: FleetServer[]
  releases: FleetRelease[]
  // Open ones first, then the latest that ended.
  rollouts: FleetRollout[]
}
// The code is shown once and works for an hour.
export type ServerCode = { id: string; code: string }
// What to run on the server, or nothing when the portal does it.
export type ServerSetupStarted = { id: string; command: string | null }
export type FirstAccount = { login: string; password: string }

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
