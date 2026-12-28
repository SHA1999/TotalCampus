import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { home } from '@campus/database'

const secret = () => Buffer.from(readFileSync(join(home, 'media.key'), 'utf8'), 'hex')

// Encrypts stored bytes. The label ties them to one school and record, so they cannot be moved to another.
export function seal(label: string, bytes: Buffer) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secret(), iv)
  cipher.setAAD(Buffer.from(label))
  const encrypted = Buffer.concat([cipher.update(bytes), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), encrypted])
}
export function unseal(label: string, payload: Buffer) {
  const cipher = createDecipheriv('aes-256-gcm', secret(), payload.subarray(0, 12))
  cipher.setAAD(Buffer.from(label))
  cipher.setAuthTag(payload.subarray(12, 28))
  return Buffer.concat([cipher.update(payload.subarray(28)), cipher.final()])
}
// Tells whether two secrets are equal without opening them. The key keeps short numbers from being guessed.
export const fingerprint = (label: string, text: string) =>
  createHmac('sha256', secret()).update(`${label}\n${text}`).digest('hex')
