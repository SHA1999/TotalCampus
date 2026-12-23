import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { home, scoped, sql, type DB, type Tx } from '@campus/database'
import { login as loginName, schoolId, type SessionMethod } from '@campus/contracts'
import type { Grant, KeycloakEvent, KeycloakSettings, Verified } from '@campus/integrations'
import { Problem } from './base'
import { openSession } from './security'

// Keycloak unless the offline demo asks for the built-in sign-in by name.
export function identityMode(): 'keycloak' | 'local' {
  const value = process.env.TC_AUTH || 'keycloak'
  if (value !== 'keycloak' && value !== 'local') throw Error('TC_AUTH must be keycloak or local.')
  return value
}
export function keycloakSettings(): KeycloakSettings {
  const path = join(home, 'oidc.json')
  if (!existsSync(path))
    throw Error('Keycloak is not set up. Run pnpm auth:start, or set TC_AUTH=local for the demo.')
  return JSON.parse(readFileSync(path, 'utf8'))
}
// Production refuses anything that only makes sense on a developer's computer.
export function checkProduction(settings?: KeycloakSettings) {
  if (process.env.TC_ENV !== 'production') return
  const problems = []
  if (identityMode() !== 'keycloak') problems.push('TC_AUTH must be keycloak')
  if (process.env.TC_STAFF_ONLY !== '1') problems.push('TC_STAFF_ONLY must be 1')
  if (!settings?.issuer.startsWith('https://')) problems.push('the Keycloak issuer must use https')
  if (Object.values(settings?.apps ?? {}).some((a) => !a.origin.startsWith('https://')))
    problems.push('every app address must use https')
  if (settings?.tokenClients.includes('campus-cli'))
    problems.push('developer tokens must not be accepted')
  if (problems.length) throw Error('Not safe for production: ' + problems.join('; ') + '.')
}

// One Keycloak realm serves every school, so a username carries its school.
export const keycloakUsername = (school: string, login: string) => login + '@' + school
export function parseUsername(username = '') {
  const [login, school, ...extra] = username.toLowerCase().split('@')
  if (extra.length || !loginName.safeParse(login).success) return
  return schoolId.safeParse(school).success ? { school, login } : undefined
}

let key: Buffer | undefined
function tokenKey() {
  key ??= Buffer.from(readFileSync(join(home, 'oidc.key'), 'utf8').trim(), 'hex')
  if (key.length !== 32) throw Error('Invalid token key')
  return key
}
// The label ties a sealed value to one purpose and one session.
export function sealText(label: string, text: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', tokenKey(), iv)
  cipher.setAAD(Buffer.from(label))
  const body = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url')
}
export function openText(label: string, sealed: string) {
  try {
    const bytes = Buffer.from(sealed, 'base64url')
    const cipher = createDecipheriv('aes-256-gcm', tokenKey(), bytes.subarray(0, 12))
    cipher.setAAD(Buffer.from(label))
    cipher.setAuthTag(bytes.subarray(12, 28))
    return Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8')
  } catch {
    return undefined
  }
}

export type Identity = {
  school: string
  login: string
  name: string
  active: boolean
  revision: number
  profiles: string[]
}
// Why a verified Keycloak account still may not come in.
export class NotAdmitted extends Problem {
  constructor(public reason: 'no-access' | 'roles') {
    super(
      403,
      reason === 'roles'
        ? 'Your roles are being updated. Ask a school administrator to save your access again.'
        : 'This sign-in is not linked to an active school account.',
    )
  }
}
export async function findIdentity(db: DB, issuer: string, subject: string) {
  const [row] = (await db.execute(sql`SELECT * FROM campus.identity_login(${issuer},${subject})`))
    .rows
  return row as Identity | undefined
}
// Both sides must allow access: an active membership, and every one of its roles in the token.
export function admit(identity: Identity | undefined, verified: Verified) {
  if (!identity?.active) throw new NotAdmitted('no-access')
  if (!identity.profiles.length || identity.profiles.some((p) => !verified.roles.includes(p)))
    throw new NotAdmitted('roles')
  return identity
}

const tokenLabel = (session: string) => 'refresh:' + session
const at = (ms: number) => sql`to_timestamp(${ms / 1000}::double precision)`
export async function openKeycloakSession(
  tx: Tx,
  grant: Verified & { refreshToken?: string },
  client: string,
  method: SessionMethod = 'Keycloak',
) {
  const opened = await openSession(tx, method, client, { app: grant.client })
  await tx.execute(
    sql`INSERT INTO campus.oidc_sessions(school_id,session_id,login,sid,client,refresh_token,fresh_until,presented)
     VALUES (campus.school_ctx(),${opened.id},campus.user_ctx(),${grant.sid},${grant.client},
      ${grant.refreshToken ? sealText(tokenLabel(opened.id), grant.refreshToken) : null},
      ${at(grant.expires)},${!grant.refreshToken})`,
  )
  return opened
}
// One row per single sign-on session and client, so an ended row keeps refusing its tokens.
export async function presentedSession(tx: Tx, token: Verified, client: string) {
  await tx.execute(
    sql`SELECT pg_advisory_xact_lock(hashtext(${'presented:' + token.subject + ':' + token.sid + ':' + token.client}))`,
  )
  const [row] = (
    await tx.execute(
      sql`SELECT s.id,s.ended IS NOT NULL AS ended,m.revision,(extract(epoch FROM s.expires)*1000)::bigint AS expires
       FROM campus.oidc_sessions o
       JOIN campus.sessions s ON (s.school_id,s.id)=(o.school_id,o.session_id)
       JOIN campus.memberships m ON m.user_id=s.login
       WHERE o.presented AND o.login=campus.user_ctx() AND o.sid=${token.sid} AND o.client=${token.client}`,
    )
  ).rows
  if (!row) return openKeycloakSession(tx, token, client, 'Access token')
  if (row.ended) throw new Problem(401, 'Sign in again to renew your session.')
  return { id: String(row.id), expires: Number(row.expires), revision: Number(row.revision) }
}

export async function tokenState(tx: Tx, session: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT o.client,o.sid,(extract(epoch FROM o.fresh_until)*1000)::bigint AS fresh
       FROM campus.oidc_sessions o JOIN campus.sessions s ON (s.school_id,s.id)=(o.school_id,o.session_id)
       WHERE o.session_id=${session} AND o.login=campus.user_ctx() AND s.ended IS NULL AND s.expires>now()`,
    )
  ).rows
  return row && { client: String(row.client), sid: String(row.sid), fresh: Number(row.fresh) }
}
export async function refreshTokenOf(tx: Tx, session: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT refresh_token FROM campus.oidc_sessions WHERE session_id=${session} AND login=campus.user_ctx()`,
    )
  ).rows
  return row?.refresh_token ? openText(tokenLabel(session), String(row.refresh_token)) : undefined
}
// Refresh tokens work once. Only the request that gets the claim may use this one, and no
// transaction stays open while Keycloak answers.
export async function claimRenewal(tx: Tx, session: string) {
  const claimed = await tx.execute(
    sql`UPDATE campus.oidc_sessions SET renewing_until=now()+interval '12 seconds'
     WHERE session_id=${session} AND login=campus.user_ctx() AND NOT presented
      AND (renewing_until IS NULL OR renewing_until<now())`,
  )
  return claimed.rowCount ? ((await refreshTokenOf(tx, session)) ?? '') : undefined
}
export async function saveRenewal(tx: Tx, session: string, grant?: Grant) {
  await tx.execute(
    grant
      ? sql`UPDATE campus.oidc_sessions SET renewing_until=NULL,fresh_until=${at(grant.expires)},
         refresh_token=${sealText(tokenLabel(session), grant.refreshToken)}
         WHERE session_id=${session} AND login=campus.user_ctx()
          AND EXISTS(SELECT FROM campus.sessions WHERE id=${session} AND ended IS NULL)`
      : sql`UPDATE campus.oidc_sessions SET renewing_until=NULL
         WHERE session_id=${session} AND login=campus.user_ctx()`,
  )
}
export async function stopSession(
  tx: Tx,
  session: string,
  reason: 'Ended by Keycloak' | 'Signed in again',
) {
  await tx.execute(
    sql`UPDATE campus.sessions SET ended=now(),end_reason=${reason}
     WHERE school_id=campus.school_ctx() AND id=${session} AND login=campus.user_ctx() AND ended IS NULL`,
  )
}
export async function endKeycloakSessions(db: DB, issuer: string, subject: string, sid?: string) {
  const [row] = (
    await db.execute(
      sql`SELECT campus.end_keycloak_sessions(${issuer},${subject},${sid ?? null}) AS n`,
    )
  ).rows
  return Number(row?.n ?? 0)
}

// For administrators.
export async function subjectOf(tx: Tx, issuer: string, login: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT subject FROM campus.identities WHERE login=${login} AND issuer=${issuer}`,
    )
  ).rows
  return row?.subject ? String(row.subject) : undefined
}
export async function linkIdentity(tx: Tx, login: string, issuer: string, subject: string) {
  await tx.execute(sql`SELECT campus.link_identity(${login},${issuer},${subject})`)
}
export async function memberAccess(tx: Tx, login: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT login,name,active,profiles FROM campus.account_security() WHERE login=${login}`,
    )
  ).rows
  return row as { login: string; name: string; active: boolean; profiles: string[] } | undefined
}
// The single sign-on sessions behind open sessions, before they are ended.
export async function ssoSessions(tx: Tx, which: { session?: string; not?: string }) {
  return (
    await tx.execute(
      sql`SELECT DISTINCT o.sid,o.login FROM campus.oidc_sessions o
       JOIN campus.sessions s ON (s.school_id,s.id)=(o.school_id,o.session_id)
       WHERE s.ended IS NULL ${
         which.session
           ? sql`AND s.id=${which.session}`
           : sql`AND s.login=campus.user_ctx() AND o.sid NOT IN
              (SELECT sid FROM campus.oidc_sessions WHERE session_id=${which.not!})`
       }`,
    )
  ).rows.map((r) => ({ sid: String(r.sid), login: String(r.login) }))
}

export const importedEvents = [
  'LOGIN_ERROR',
  'USER_DISABLED_BY_TEMPORARY_LOCKOUT',
  'UPDATE_CREDENTIAL',
  'REMOVE_CREDENTIAL',
]
const reasons: Record<string, string> = {
  invalid_user_credentials: 'Password or code',
  user_not_found: 'Unknown username',
  user_disabled: 'Inactive account',
  user_temporarily_disabled: 'Locked',
}
function describeEvent(event: KeycloakEvent) {
  const credential = event.details?.credential_type
  switch (event.type) {
    case 'LOGIN_ERROR':
      // A person who closes or reloads the sign-in page leaves errors that say nothing about access.
      if (!event.error || !reasons[event.error]) return
      return {
        action: event.error === 'user_temporarily_disabled' ? 'Sign-in blocked' : 'Sign-in failed',
        detail: { reason: reasons[event.error] },
      }
    case 'USER_DISABLED_BY_TEMPORARY_LOCKOUT':
      return { action: 'Account locked', detail: { minutes: 15 } }
    case 'UPDATE_CREDENTIAL':
      if (credential === 'password') return { action: 'Password changed', detail: {} }
      if (credential === 'otp') return { action: 'Two-step sign-in turned on', detail: {} }
      return
    case 'REMOVE_CREDENTIAL':
      return credential === 'otp'
        ? { action: 'Two-step sign-in turned off', detail: {} }
        : undefined
  }
}
export async function lastKeycloakEvent(tx: Tx) {
  const [row] = (
    await tx.execute(
      sql`SELECT (extract(epoch FROM max(at))*1000)::bigint AS at FROM campus.audit_log WHERE source_event IS NOT NULL`,
    )
  ).rows
  return Number(row?.at ?? 0)
}
// Copies Keycloak's events for this school into its audit log. Repeats are ignored by the database.
export async function importEvents(
  db: DB,
  school: string,
  events: KeycloakEvent[],
  usernames: Map<string, string>,
) {
  for (const event of [...events].reverse()) {
    const who = parseUsername(
      event.details?.username ?? (event.userId && usernames.get(event.userId)),
    )
    const told = describeEvent(event)
    if (who?.school !== school || !told) continue
    await scoped(db, { school, user: who.login }, (tx) =>
      tx.execute(
        sql`SELECT campus.audit_keycloak(${event.id},${at(event.time)},${told.action},
         ${JSON.stringify({ ...told.detail, source: 'Keycloak' })}::jsonb)`,
      ),
    )
  }
}
