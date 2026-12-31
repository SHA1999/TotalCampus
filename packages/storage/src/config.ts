import { accessSync, constants } from 'node:fs'
import { isAbsolute } from 'node:path'

// Cloudflare R2, or another store that speaks the S3 protocol.
export type S3Config = {
  provider: 'r2' | 's3'
  endpoint: string
  bucket: string
  region: string
  accessKey: string
  secretKey: string
  forcePathStyle: boolean
}
export const ociAuthModes = [
  'api_key',
  'instance_principal',
  'resource_principal',
  'workload_identity',
] as const
export type OciConfig = {
  provider: 'oci'
  namespace: string
  region: string
  bucket: string
  // Replaces the public regional address, for example with a private endpoint.
  endpoint?: string
} & (
  | {
      auth: 'api_key'
      tenancy: string
      user: string
      fingerprint: string
      privateKeyPath: string
      passphrase: string | null
    }
  | { auth: Exclude<(typeof ociAuthModes)[number], 'api_key'> }
)
export type FilesystemConfig = { provider: 'filesystem'; directory: string }
export type StorageConfig = S3Config | OciConfig | FilesystemConfig

// Reads and checks the settings. Every problem is reported at once, and never a secret value.
export function storageConfig(env: Record<string, string | undefined>): StorageConfig {
  const problems: string[] = []
  const production = env.TC_ENV === 'production'
  const need = (name: string) => {
    const value = env[name]?.trim()
    if (!value) problems.push(name + ' is not set')
    return value ?? ''
  }
  const finish = <T extends StorageConfig>(config: T) => {
    if (problems.length)
      throw Error('Object storage is not configured: ' + problems.join('; ') + '.')
    return config
  }
  const bucket = (name: string) => {
    const value = need(name)
    if (value && !/^[a-zA-Z0-9][\w.-]{1,254}$/.test(value)) problems.push(name + ' is not valid')
    return value
  }
  const address = (name: string, value: string) => {
    const url = URL.canParse(value) ? new URL(value) : null
    if (!url || !/^https?:$/.test(url.protocol) || url.username || url.search)
      problems.push(name + ' must be an http or https address')
    else if (production && url.protocol !== 'https:')
      problems.push(name + ' must use https in production')
  }
  const said = need('STORAGE_PROVIDER')
  // The first servers call it minio. They open as before, until their files have moved.
  const provider = said === 'minio' ? 's3' : said
  if (provider === 'r2' || provider === 's3') {
    const endpoint = need('STORAGE_ENDPOINT')
    if (endpoint) address('STORAGE_ENDPOINT', endpoint)
    const style = env.STORAGE_FORCE_PATH_STYLE?.trim() || 'true'
    if (!['true', 'false'].includes(style))
      problems.push('STORAGE_FORCE_PATH_STYLE must be true or false')
    return finish({
      provider,
      endpoint,
      bucket: bucket('STORAGE_BUCKET'),
      region: env.STORAGE_REGION?.trim() || (provider === 'r2' ? 'auto' : 'us-east-1'),
      accessKey: need('STORAGE_ACCESS_KEY'),
      secretKey: need('STORAGE_SECRET_KEY'),
      forcePathStyle: style === 'true',
    })
  }
  if (provider === 'oci') {
    const base = {
      provider,
      namespace: need('OCI_NAMESPACE'),
      region: need('OCI_REGION'),
      bucket: bucket('OCI_BUCKET'),
    } as const
    const mode = env.OCI_AUTH?.trim() || 'api_key'
    const auth = ociAuthModes.find((x) => x === mode)
    if (!auth) problems.push('OCI_AUTH must be one of ' + ociAuthModes.join(', '))
    if (auth && auth !== 'api_key') return finish({ ...base, auth })
    const privateKeyPath = need('OCI_PRIVATE_KEY_PATH')
    if (privateKeyPath)
      try {
        accessSync(privateKeyPath, constants.R_OK)
      } catch {
        problems.push('OCI_PRIVATE_KEY_PATH cannot be read')
      }
    return finish({
      ...base,
      auth: 'api_key',
      tenancy: need('OCI_TENANCY_OCID'),
      user: need('OCI_USER_OCID'),
      fingerprint: need('OCI_FINGERPRINT'),
      privateKeyPath,
      passphrase: env.OCI_PRIVATE_KEY_PASSPHRASE || null,
    })
  }
  if (provider === 'filesystem') {
    const directory = need('STORAGE_DIRECTORY')
    if (directory && !isAbsolute(directory))
      problems.push('STORAGE_DIRECTORY must be an absolute path')
    // Fine when the whole app runs on one machine, which the setting confirms. A second machine would not
    // see these files. They are only as safe as the copies of that machine, see docs/fleet.md.
    if (production && env.STORAGE_SINGLE_SERVER !== '1')
      problems.push('the filesystem provider needs STORAGE_SINGLE_SERVER=1 in production')
    return finish({ provider, directory })
  }
  if (provider) problems.push('STORAGE_PROVIDER must be r2, s3, oci or filesystem')
  return finish({ provider: 'filesystem', directory: '' })
}
