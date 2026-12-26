import { createHash, createHmac, randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { home } from '@campus/database'
import { equal } from '@campus/integrations'

// Links and family sessions are signed with a key kept beside the database, never stored in it.
function key() {
  const path = join(home, 'onboarding.key')
  if (!existsSync(path)) {
    try {
      writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
    } catch (err) {
      if ((err as { code?: string }).code !== 'EEXIST') throw err
    }
  }
  return readFileSync(path, 'utf8').trim()
}
const sign = (kind: string, parts: (string | number)[]) =>
  createHmac('sha256', key())
    .update([kind, ...parts].join('|'))
    .digest('base64url')
const compact = (id: string) => Buffer.from(id.replaceAll('-', ''), 'hex').toString('base64url')
const expand = (value: string) => {
  const hex = Buffer.from(value, 'base64url').toString('hex')
  return hex.length === 32
    ? [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join(
        '-',
      )
    : ''
}

// A link names the case, its link version and expiry. Bumping the version revokes earlier links.
export function linkToken(school: string, id: string, version: number, expires: Date) {
  const until = Math.floor(expires.getTime() / 1000)
  return [compact(id), version, until, sign('link', [school, id, version, until])].join('.')
}
export function readLink(school: string, token: string) {
  const [c, v, until, sig, ...extra] = token.split('.')
  const id = expand(c ?? '')
  const version = Number(v),
    expires = Number(until)
  if (
    extra.length ||
    !id ||
    !Number.isInteger(version) ||
    !Number.isInteger(expires) ||
    !sig ||
    !equal(sig, sign('link', [school, id, version, expires]))
  )
    return undefined
  return { id, version, expired: expires * 1000 <= Date.now() }
}
// The button in the reply to an enquiry. It names the reply, so it always belongs to the lead that got it.
export function replyToken(school: string, id: string, expires: Date) {
  const until = Math.floor(expires.getTime() / 1000)
  return [compact(id), until, sign('reply', [school, id, until])].join('.')
}
export function readReplyToken(school: string, token: string) {
  const [c, until, sig, ...extra] = token.split('.')
  const id = expand(c ?? '')
  const expires = Number(until)
  if (
    extra.length ||
    !id ||
    !sig ||
    !Number.isInteger(expires) ||
    !equal(sig, sign('reply', [school, id, expires]))
  )
    return undefined
  return { id, expired: expires * 1000 <= Date.now() }
}
// A family session lasts two hours and covers one case and one link version.
export function familySession(school: string, id: string, version: number) {
  const until = Math.floor(Date.now() / 1000) + 7200
  return [compact(id), version, until, sign('session', [school, id, version, until])].join('.')
}
export function readSession(school: string, token: string) {
  const [c, v, until, sig, ...extra] = (token ?? '').split('.')
  const id = expand(c ?? '')
  const version = Number(v),
    expires = Number(until)
  if (
    extra.length ||
    !id ||
    !sig ||
    !equal(sig, sign('session', [school, id, version, expires])) ||
    expires * 1000 <= Date.now()
  )
    return undefined
  return { id, version }
}
// How the family got a code. Only a code by SMS shows that the mobile number is theirs.
export const codeWays = ['SMS', 'Email', 'Staff'] as const
export type CodeWay = (typeof codeWays)[number]
export const codeHash = (school: string, id: string, version: number, way: CodeWay, code: string) =>
  createHmac('sha256', key())
    .update(['code', school, id, version, way, code].join('|'))
    .digest('hex')
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex')
export const newToken = () => randomBytes(24).toString('base64url')
// The link to a family's sign-in details. Derived from the login and when it was issued, so only its hash is stored.
export function activationToken(school: string, login: string, created: number) {
  const token = [login, created, sign('activate', [school, login, created])].join('.')
  return { token, hash: tokenHash(token) }
}
