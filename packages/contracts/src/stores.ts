import { z } from 'zod'

// Where a school's server keeps its files and the copies of its database. Any provider that speaks the S3
// protocol will do. The list is only there to save typing and to say which places are in India. See docs/backups.md.
type Kind = {
  name: string
  // What the provider wants to know besides the region, if anything.
  account?: { label: string; pattern: string; hint: string }
  // The first is the suggestion. Nothing means that the provider has no choice of place.
  regions: { value: string; label: string; india?: true }[]
  endpoint: (region: string, account: string) => string
}
export const storeKinds = {
  aws: {
    name: 'Amazon S3',
    regions: [
      { value: 'ap-south-1', label: 'Mumbai, India', india: true },
      { value: 'ap-south-2', label: 'Hyderabad, India', india: true },
      { value: 'ap-southeast-1', label: 'Singapore' },
      { value: 'me-central-1', label: 'United Arab Emirates' },
      { value: 'eu-central-1', label: 'Frankfurt, Germany' },
      { value: 'us-east-1', label: 'Virginia, USA' },
    ],
    endpoint: (region) => `https://s3.${region}.amazonaws.com`,
  },
  digitalocean: {
    name: 'DigitalOcean Spaces',
    regions: [
      { value: 'blr1', label: 'Bangalore, India', india: true },
      { value: 'sgp1', label: 'Singapore' },
      { value: 'fra1', label: 'Frankfurt, Germany' },
      { value: 'nyc3', label: 'New York, USA' },
    ],
    endpoint: (region) => `https://${region}.digitaloceanspaces.com`,
  },
  oracle: {
    name: 'Oracle Cloud',
    account: {
      label: 'Object storage namespace',
      pattern: '[a-z0-9]{4,40}',
      hint: 'In the Oracle console under Tenancy details.',
    },
    regions: [
      { value: 'ap-mumbai-1', label: 'Mumbai, India', india: true },
      { value: 'ap-hyderabad-1', label: 'Hyderabad, India', india: true },
      { value: 'ap-singapore-1', label: 'Singapore' },
      { value: 'eu-frankfurt-1', label: 'Frankfurt, Germany' },
      { value: 'us-ashburn-1', label: 'Ashburn, USA' },
    ],
    endpoint: (region, account) =>
      `https://${account}.compat.objectstorage.${region}.oraclecloud.com`,
  },
  cloudflare: {
    name: 'Cloudflare R2',
    account: {
      label: 'Cloudflare account ID',
      pattern: '[0-9a-f]{32}',
      hint: '32 letters and digits, on the R2 page.',
    },
    regions: [],
    endpoint: (_, account) => `https://${account}.r2.cloudflarestorage.com`,
  },
  // Its own address, such as a MinIO server of the school or a provider that is not in this list.
  other: { name: 'Another S3 store, such as MinIO', regions: [], endpoint: () => '' },
} satisfies Record<string, Kind>
export type StoreKind = keyof typeof storeKinds
export const storeNames = Object.keys(storeKinds) as [StoreKind, ...StoreKind[]]
export const storeKind = (kind: StoreKind): Kind => storeKinds[kind]

const short = (max: number) => z.string().trim().max(max)
const key = (what: string) =>
  z
    .string()
    .trim()
    .max(200)
    .regex(/^[\w.:/+=~@-]*$/, `Check the ${what}.`)
// The portal's own machine may be used for trying things out.
const address = z.string().refine((text) => {
  const url = URL.canParse(text) ? new URL(text) : null
  return (
    !!url &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === '127.0.0.1')) &&
    /^[\w.:/-]+$/.test(text) &&
    url.origin === text
  )
}, 'Enter the address of the store, such as https://s3.example.com.')
const bucketName = z
  .string()
  .trim()
  .regex(
    /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/,
    'A bucket name has 3 to 63 small letters, digits and dashes.',
  )
export const storePlace = {
  endpoint: address,
  bucket: bucketName,
  accessKey: key('access key').min(1),
  secretKey: key('secret key').min(1),
}
const storeFields = {
  kind: z.enum(storeNames),
  // Only what the provider needs: see storeKinds.
  region: short(40).regex(/^[a-z0-9-]*$/, 'Check the region.'),
  account: short(60).regex(/^[a-z0-9]*$/, 'Check the account.'),
  endpoint: short(200).transform((text) => text.replace(/\/+$/, '')),
  bucket: bucketName,
  accessKey: key('access key'),
  secretKey: key('secret key'),
}
type Place = { kind: StoreKind; region: string; account: string; endpoint: string }
// The address and the region that every program needs in the end.
export function placeOf(s: Place) {
  const known = storeKind(s.kind)
  return {
    endpoint: s.kind === 'other' ? s.endpoint : known.endpoint(s.region, s.account),
    region: s.region || (s.kind === 'cloudflare' ? 'auto' : 'us-east-1'),
  }
}
// In words, for people. India is said only when the provider promises it.
export function placeName(s: Place) {
  const known = storeKind(s.kind)
  const region = known.regions.find((r) => r.value === s.region)
  if (s.kind === 'other') return URL.canParse(s.endpoint) ? new URL(s.endpoint).host : s.endpoint
  return region
    ? `${known.name}, ${region.label}`
    : [known.name, s.region].filter(Boolean).join(', ')
}
export const inIndia = (s: Pick<Place, 'kind' | 'region'>) =>
  !!storeKind(s.kind).regions.find((r) => r.value === s.region)?.india
const complete = (s: Place, issue: (path: string, message: string) => void) => {
  const known = storeKind(s.kind)
  if (known.regions.length && !s.region) issue('region', 'Choose a region.')
  if (known.account && !new RegExp(`^${known.account.pattern}$`).test(s.account))
    issue('account', `Check the ${known.account.label}.`)
  const found = address.safeParse(placeOf(s).endpoint)
  if (!found.success) issue('endpoint', found.error.issues[0].message)
}
const needKeys = (
  s: { accessKey: string; secretKey: string },
  issue: (path: string, message: string) => void,
) => {
  if (!s.accessKey) issue('accessKey', 'Enter the access key.')
  if (!s.secretKey) issue('secretKey', 'Enter the secret key.')
}
export const storeCommand = z.strictObject(storeFields).superRefine((s, ctx) => {
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: 'custom', path: [path], message })
  complete(s, issue)
  needKeys(s, issue)
})
export type StoreCommand = z.infer<typeof storeCommand>

// How many days back a school can go. The full copy before the oldest day is kept as well.
export const keepChoices = [7, 14, 30, 90, 365] as const
const keepDays = z.number().int().min(7).max(365)
export const backupCommand = z.strictObject({ ...storeFields, keepDays }).superRefine((s, ctx) => {
  const issue = (path: string, message: string) =>
    ctx.addIssue({ code: 'custom', path: [path], message })
  complete(s, issue)
  needKeys(s, issue)
})
export type BackupCommand = z.infer<typeof backupCommand>
// For a server that is there. Empty keys leave the ones that it has. Nothing stops the copies.
export const backupChange = z.strictObject({
  // The revision that the screen showed, or nothing when there was none.
  expected: z.uuid().nullable(),
  store: z
    .strictObject({ ...storeFields, keepDays })
    .superRefine((s, ctx) =>
      complete(s, (path, message) => ctx.addIssue({ code: 'custom', path: [path], message })),
    )
    .nullable(),
})
// What a server needs to make copies and what somebody needs to read them again. This is also the recovery file.
export const backupSettings = z.strictObject({
  ...storePlace,
  region: z.string(),
  // The folder in the bucket that belongs to this server.
  prefix: z.string().regex(/^campusweave\/[a-z0-9-]+$/),
  encryptionKey: z.string().regex(/^[0-9a-f]{64}$/),
  keepDays,
})
export type BackupSettings = z.infer<typeof backupSettings>
export type ServerBackup = {
  revision: string
  kind: StoreKind
  region: string
  account: string
  endpoint: string
  bucket: string
  keepDays: number
  place: string
  // Starting until the first full copy with these settings is there.
  state: 'Off' | 'Starting' | 'Working' | 'Failing'
  last: string | null
  until: string | null
  tested: string | null
  problem: string
}
