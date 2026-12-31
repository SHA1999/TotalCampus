import { createHash } from 'node:crypto'
import type { CloudflareFile, FileStore } from '@campus/contracts'
import { reason, Refused } from './http'

// Makes a private bucket in Cloudflare R2, and a key that opens this one bucket and nothing else. The token
// that may do this stays where it is and never goes to a school's server. See docs/object-storage.md.
const group = 'Workers R2 Storage Bucket Item Write'
type Answer = { success?: boolean; errors?: { code: number; message: string }[]; result?: unknown }

function cloudflare({ account, token }: CloudflareFile) {
  return async <T>(method: string, path: string, body?: unknown): Promise<T> => {
    const answer = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/${path}`, {
      method,
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    }).catch(() => {
      throw new Refused('Cloudflare does not answer. Try again in a few minutes.')
    })
    const said = (await answer.json().catch(() => ({}))) as Answer
    if (answer.ok && said.success !== false) return said.result as T
    const [problem] = said.errors ?? []
    if (problem?.code === 10042)
      throw new Refused('R2 is not turned on in this Cloudflare account. Turn it on there first.')
    if (answer.status === 401 || answer.status === 403)
      throw new Refused(
        'Cloudflare does not accept the token. It needs the permissions Workers R2 Storage: Edit and Account API Tokens: Edit.',
      )
    throw new Refused(`Cloudflare refused: ${reason(problem?.message) || answer.status}`)
  }
}

export async function makeBucket(settings: CloudflareFile, bucket: string): Promise<FileStore> {
  const ask = cloudflare(settings)
  // Before the bucket, so that a token without this right leaves nothing behind.
  const groups = await ask<{ id: string; name: string }[]>('GET', 'tokens/permission_groups')
  const found = groups.find((g) => g.name === group)
  if (!found) throw new Refused('Cloudflare no longer has the permission that a bucket key needs.')
  await ask('POST', 'r2/buckets', { name: bucket, locationHint: settings.location })
  try {
    const key = await ask<{ id: string; value: string }>('POST', 'tokens', {
      name: bucket,
      policies: [
        {
          effect: 'allow',
          resources: {
            [`com.cloudflare.edge.r2.bucket.${settings.account}_default_${bucket}`]: '*',
          },
          permission_groups: [{ id: found.id }],
        },
      ],
    })
    return {
      provider: 'r2',
      region: 'auto',
      endpoint: `https://${settings.account}.r2.cloudflarestorage.com`,
      bucket,
      accessKey: key.id,
      // This is how R2 derives the secret from a token.
      secretKey: createHash('sha256').update(key.value).digest('hex'),
    }
  } catch (err) {
    await ask('DELETE', 'r2/buckets/' + bucket).catch(() => {})
    throw err
  }
}
// For a server that was never used. Cloudflare refuses to delete a bucket that holds something.
export async function dropBucket(settings: CloudflareFile, store: { bucket: string; key: string }) {
  const ask = cloudflare(settings)
  await ask('DELETE', 'tokens/' + store.key)
  await ask('DELETE', 'r2/buckets/' + store.bucket)
}
