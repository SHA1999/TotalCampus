// The API is a small OpenID provider for one client, Keycloak. It says which family came in through the
// family page, with a signed ID token. Its key lives beside the database, like the other keys.
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
} from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { home } from '@campus/database'

let cached: { pem: string; kid: string } | undefined
function key() {
  if (cached) return cached
  const path = join(home, 'family.key')
  if (!existsSync(path)) {
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    try {
      const pem = privateKey.export({ type: 'pkcs8', format: 'pem' })
      writeFileSync(path, pem, { mode: 0o600, flag: 'wx' })
    } catch (err) {
      if ((err as { code?: string }).code !== 'EEXIST') throw err
    }
  }
  const pem = readFileSync(path, 'utf8')
  const spki = createPublicKey(pem).export({ type: 'spki', format: 'der' })
  cached = { pem, kid: createHash('sha256').update(spki).digest('base64url').slice(0, 22) }
  return cached
}
export function familyKeys() {
  const { pem, kid } = key()
  return {
    keys: [{ ...createPublicKey(pem).export({ format: 'jwk' }), kid, use: 'sig', alg: 'RS256' }],
  }
}
const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
export function familyIdToken(claims: { iss: string; aud: string; sub: string; nonce?: string }) {
  const { pem, kid } = key()
  const now = Math.floor(Date.now() / 1000)
  const body =
    part({ alg: 'RS256', typ: 'JWT', kid }) +
    '.' +
    part({ ...claims, preferred_username: claims.sub, iat: now, auth_time: now, exp: now + 120 })
  return (
    body + '.' + sign('RSA-SHA256', Buffer.from(body), createPrivateKey(pem)).toString('base64url')
  )
}
