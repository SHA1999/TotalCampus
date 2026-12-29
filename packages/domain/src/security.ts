import { sql, home, type Tx } from '@campus/database'
import {
  auditDownload,
  auditDownloadLimit,
  auditQuery,
  type AuditEntry,
  type AuditPage,
  type SecurityAdmin,
  type SecurityOverview,
  type SessionMethod,
  type SignInSession,
  type TwoStepSetup,
} from '@campus/contracts'
import { sendCode } from '@campus/integrations'
import { log } from '@campus/monitoring'
import {
  scrypt,
  randomBytes,
  randomInt,
  timingSafeEqual,
  createHash,
  createHmac,
  createCipheriv,
  createDecipheriv,
} from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { logDownload } from './downloads'
import { Problem, denied, invalid } from './base'
import { byEmail, codeRoute, type CodeReach } from './messaging'
import { designCode } from './emails'
import { staffOnly } from './accounts'

const derive = (password: string, salt: string) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, (err, key) => (err ? reject(err) : resolve(key))),
  )
export async function hashPassword(password: string) {
  const salt = randomBytes(32).toString('hex')
  return salt + ':' + (await derive(password, salt)).toString('hex')
}
// Always derives a key, so a missing login takes as long as a wrong password.
export async function passwordMatches(stored: unknown, password: string) {
  const [salt, digest = ''] = String(stored || 'missing:').split(':')
  const actual = await derive(password, salt)
  return digest.length === 128 && timingSafeEqual(actual, Buffer.from(digest, 'hex'))
}

// Session lifetime. Every request inside the idle window keeps a session open, up to the absolute limit.
export const sessionHours = 12
// A phone belongs to one person, so the app stays signed in while it is used at least monthly.
export const appSession = { idleDays: 30, longestDays: 180 }
export const idleMinutes = () => {
  const value = Number(process.env.TC_SESSION_IDLE_MINUTES)
  return Number.isInteger(value) && value >= 5 && value <= 720 ? value : 120
}
// The demo selector exists only with the built-in sign-in, unless staff mode is on or TC_DEMO_SELECTOR=0.
export const demoSelector = () =>
  process.env.TC_AUTH === 'local' && !staffOnly() && process.env.TC_DEMO_SELECTOR !== '0'
export const tooMany = 'Too many attempts. Wait 15 minutes before trying again.'

let mfaKey: Buffer | undefined
function secretKey() {
  if (mfaKey) return mfaKey
  const path = join(home, 'mfa.key')
  if (!existsSync(path))
    writeFileSync(path, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
  mfaKey = Buffer.from(readFileSync(path, 'utf8').trim(), 'hex')
  if (mfaKey.length !== 32) throw Error('Invalid two-step key')
  return mfaKey
}
const seal = (plain: string) => {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', secretKey(), iv)
  const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')
}
const unseal = (sealed: string) => {
  const bytes = Buffer.from(sealed, 'base64')
  const decipher = createDecipheriv('aes-256-gcm', secretKey(), bytes.subarray(0, 12))
  decipher.setAuthTag(bytes.subarray(12, 28))
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
}

// RFC 4648 base32 and RFC 6238 time-based codes with 30 second steps and six digits.
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
export function base32(bytes: Buffer) {
  let bits = '',
    out = ''
  for (const b of bytes) bits += b.toString(2).padStart(8, '0')
  for (let i = 0; i < bits.length; i += 5)
    out += alphabet[parseInt(bits.slice(i, i + 5).padEnd(5, '0'), 2)]
  return out
}
function unbase32(text: string) {
  let bits = ''
  for (const c of text) bits += alphabet.indexOf(c).toString(2).padStart(5, '0')
  const bytes = []
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2))
  return Buffer.from(bytes)
}
export function totp(secret: string, step: number) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const mac = createHmac('sha1', unbase32(secret)).update(counter).digest()
  const offset = mac[mac.length - 1] & 15
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0')
}
const currentStep = () => Math.floor(Date.now() / 30000)
const codeHash = (value: string) => createHash('sha256').update(value).digest('hex')

export async function audit(
  tx: Tx,
  category: 'Sign-in' | 'Account',
  action: string,
  detail: Record<string, string | number | boolean> = {},
  subject: string | null = null,
) {
  const { rows } = await tx.execute(
    sql`SELECT campus.audit_event(${category},${action},${subject},${JSON.stringify(detail)}::jsonb),campus.school_ctx() AS school`,
  )
  // Keycloak writes its own lines about the sign-ins that it refuses.
  if (action === 'Sign-in failed' || action === 'Account locked')
    log.warn(action, { school: String(rows[0].school), reason: String(detail.reason ?? '') })
}

type Me = {
  password_hash: string | null
  revision: number
  locked: boolean
  two_step: boolean
  totp_secret: string | null
}
async function me(tx: Tx) {
  const [row] = (
    await tx.execute(
      sql`SELECT password_hash,revision,coalesce(locked_until>now(),false) AS locked,
       totp_enabled IS NOT NULL AS two_step,totp_secret FROM campus.memberships`,
    )
  ).rows as Me[]
  return row
}

// Checks a password for the login in context. Failures are counted and logged, never thrown,
// so the caller's transaction keeps them.
export async function passwordSignIn(tx: Tx, password: string) {
  const row = await me(tx)
  if (row?.locked) {
    await audit(tx, 'Sign-in', 'Sign-in blocked', { reason: 'Locked' })
    return { ok: false as const, locked: true }
  }
  if (!(await passwordMatches(row?.password_hash, password))) {
    let locked = false
    if (row) {
      const [r] = (await tx.execute(sql`SELECT campus.record_login(false) AS until`)).rows
      locked = !!r?.until
    }
    await audit(tx, 'Sign-in', 'Sign-in failed', { reason: 'Password' })
    if (locked) await audit(tx, 'Sign-in', 'Account locked', { minutes: 15 })
    return { ok: false as const, locked }
  }
  return { ok: true as const, revision: Number(row!.revision), twoStep: row!.two_step }
}

// Accepts an authenticator code once, or uses up a recovery code.
export async function twoStepMatches(tx: Tx, code: string) {
  const row = await me(tx)
  if (!row?.two_step || !row.totp_secret || row.locked) return false
  if (/^\d{6}$/.test(code)) {
    const secret = unseal(row.totp_secret)
    const now = currentStep()
    for (const step of [now - 1, now, now + 1]) {
      const expected = totp(secret, step)
      if (timingSafeEqual(Buffer.from(expected), Buffer.from(code))) {
        const [r] = (await tx.execute(sql`SELECT campus.use_two_step(${step}) AS ok`)).rows
        return !!r?.ok
      }
    }
    return false
  }
  const [r] = (await tx.execute(sql`SELECT campus.use_recovery_code(${codeHash(code)}) AS ok`)).rows
  if (r?.ok) await audit(tx, 'Account', 'Recovery code used')
  return !!r?.ok
}
export async function twoStepSignIn(tx: Tx, code: string) {
  if (await twoStepMatches(tx, code)) return true
  const [r] = (await tx.execute(sql`SELECT campus.record_login(false) AS until`)).rows
  await audit(tx, 'Sign-in', 'Sign-in failed', { reason: 'Two-step code' })
  if (r?.until) await audit(tx, 'Sign-in', 'Account locked', { minutes: 15 })
  return false
}

// Opens a session row for the login in context. Its id goes into the signed token.
export async function openSession(
  tx: Tx,
  method: SessionMethod,
  client: string,
  detail: Record<string, string> = {},
) {
  const label = client.replace(/[^\x20-\x7e]/g, '').slice(0, 160)
  // The demo selector reuses an open demo session from the same browser, so reloads add no rows.
  if (method === 'Demo') {
    const [open] = (
      await tx.execute(
        sql`SELECT s.id,(extract(epoch FROM s.expires)*1000)::bigint AS expires,m.revision FROM campus.sessions s
         JOIN campus.memberships m ON m.user_id=s.login
         WHERE s.login=campus.user_ctx() AND s.method='Demo' AND s.client=${label} AND s.ended IS NULL
          AND s.expires>now()+interval '1 hour' AND s.seen>now()-make_interval(mins=>${idleMinutes()})
         ORDER BY s.created DESC LIMIT 1`,
      )
    ).rows
    if (open)
      return { id: String(open.id), expires: Number(open.expires), revision: Number(open.revision) }
  }
  await tx.execute(sql`SELECT campus.record_login(true)`)
  const [row] = (
    await tx.execute(
      sql`INSERT INTO campus.sessions(school_id,login,method,client,expires)
       VALUES (campus.school_ctx(),campus.user_ctx(),${method},${label},
        now()+${method === 'Phone app' ? sql`make_interval(days=>${appSession.longestDays})` : sql`make_interval(hours=>${sessionHours})`})
       RETURNING id,(extract(epoch FROM expires)*1000)::bigint AS expires`,
    )
  ).rows
  const [m] = (await tx.execute(sql`SELECT revision FROM campus.memberships`)).rows
  if (method !== 'Demo') await audit(tx, 'Sign-in', 'Signed in', { method, ...detail })
  return { id: String(row.id), expires: Number(row.expires), revision: Number(m.revision) }
}

const openSessions = sql`s.ended IS NULL AND s.expires>now() AND s.seen>now()-CASE s.method
 WHEN 'Phone app' THEN make_interval(days=>${appSession.idleDays}) ELSE make_interval(mins=>${idleMinutes()}) END`

// Called on every authenticated request. Refreshes the idle timer at most once a minute.
export async function touchSession(tx: Tx, id: string) {
  const [row] = (
    await tx.execute(
      sql`SELECT s.seen < now()-interval '1 minute' AS stale FROM campus.sessions s
       WHERE s.school_id=campus.school_ctx() AND s.id=${id} AND s.login=campus.user_ctx() AND ${openSessions}`,
    )
  ).rows
  if (!row) throw new Problem(401, 'Sign in again to renew your session.')
  if (row.stale)
    await tx.execute(
      // A screen sends several requests at once. One of them renews the session. The others do not wait for it.
      sql`UPDATE campus.sessions SET seen=now() WHERE (school_id,id) IN (
       SELECT s.school_id,s.id FROM campus.sessions s WHERE s.school_id=campus.school_ctx() AND s.id=${id}
        AND s.seen<now()-interval '1 minute' FOR UPDATE SKIP LOCKED)`,
    )
}

const sessionColumns = sql`s.id,s.login,coalesce(d.name,s.login) AS name,s.method,s.client,s.created,s.seen,s.expires`
const asSession = (row: Record<string, unknown>, current: string): SignInSession => ({
  id: String(row.id),
  login: String(row.login),
  name: String(row.name),
  method: row.method as SessionMethod,
  client: String(row.client),
  created: new Date(String(row.created)).toISOString(),
  seen: new Date(String(row.seen)).toISOString(),
  expires: new Date(String(row.expires)).toISOString(),
  current: row.id === current,
})

export async function endSession(tx: Tx, id: string, current: string) {
  const [row] = (
    await tx.execute(
      sql`UPDATE campus.sessions SET ended=now(),
        ended_by=CASE WHEN login<>campus.user_ctx() THEN campus.user_ctx() END,
        end_reason=CASE WHEN id=${current} THEN 'Signed out' WHEN login=campus.user_ctx() THEN 'Ended by user'
         ELSE 'Ended by administrator' END
       WHERE school_id=campus.school_ctx() AND id=${id} AND ended IS NULL RETURNING login`,
    )
  ).rows
  if (!row) throw new Problem(404, 'That session has already ended.')
  await audit(tx, 'Account', id === current ? 'Signed out' : 'Session ended', {}, String(row.login))
  return { ended: true }
}
export async function endOtherSessions(tx: Tx, current: string) {
  const result = await tx.execute(
    sql`UPDATE campus.sessions SET ended=now(),end_reason='Ended by user'
     WHERE school_id=campus.school_ctx() AND login=campus.user_ctx() AND ended IS NULL AND id<>${current}`,
  )
  await audit(tx, 'Account', 'Other sessions ended', { count: result.rowCount ?? 0 })
  return { ended: result.rowCount ?? 0 }
}

export async function securityOverview(tx: Tx, current: string): Promise<SecurityOverview> {
  const [row] = (
    await tx.execute(
      sql`SELECT user_id,display_name,coalesce(profiles,ARRAY[access_role]) AS profiles,
       totp_enabled IS NOT NULL AS two_step,totp_secret IS NOT NULL AS has_secret,recovery_phone,password_changed,
       coalesce(cardinality(recovery_codes),0) AS codes FROM campus.memberships`,
    )
  ).rows
  if (!row) throw denied()
  const profiles = row.profiles as string[]
  const sessions = (
    await tx.execute(
      sql`SELECT ${sessionColumns} FROM campus.sessions s
       LEFT JOIN (SELECT user_id,display_name AS name FROM campus.memberships) d ON d.user_id=s.login
       WHERE s.login=campus.user_ctx() AND ${openSessions} ORDER BY s.created DESC LIMIT 20`,
    )
  ).rows.map((r) => asSession(r, current))
  const phone = String(row.recovery_phone ?? '')
  return {
    provider: 'local',
    login: String(row.user_id),
    name: String(row.display_name),
    family: profiles.every((p) => p === 'Parent' || p === 'Student'),
    admin: profiles.includes('Admin'),
    twoStep: !!row.two_step,
    pendingTwoStep: !row.two_step && !!row.has_secret,
    recoveryPhone: phone ? '••••••' + phone.slice(-4) : '',
    passwordChanged: row.password_changed
      ? new Date(String(row.password_changed)).toISOString()
      : null,
    recoveryCodesLeft: Number(row.codes),
    sessions,
  }
}

export async function confirmPassword(tx: Tx, password: string) {
  const row = await me(tx)
  if (!(await passwordMatches(row?.password_hash, password)))
    throw invalid('Your current password is not correct.')
}
export async function changePassword(tx: Tx, current: string, next: string) {
  await confirmPassword(tx, current)
  if (current === next) throw invalid('Choose a password you have not used here.')
  await tx.execute(sql`SELECT campus.set_own_password(${await hashPassword(next)})`)
  await audit(tx, 'Account', 'Password changed')
}
export async function changeRecoveryPhone(tx: Tx, current: string, phone: string) {
  await confirmPassword(tx, current)
  await tx.execute(sql`SELECT campus.set_recovery_phone(${phone})`)
  await audit(tx, 'Account', phone ? 'Recovery mobile set' : 'Recovery mobile removed')
}

export async function startTwoStep(tx: Tx, current: string, label: string): Promise<TwoStepSetup> {
  const [who] = (
    await tx.execute(
      sql`SELECT coalesce(profiles,ARRAY[access_role]) <@ ARRAY['Parent','Student'] AS family FROM campus.memberships`,
    )
  ).rows
  if (who?.family) throw denied()
  await confirmPassword(tx, current)
  const row = await me(tx)
  if (row.two_step) throw invalid('Two-step sign-in is already on.')
  const secret = base32(randomBytes(20))
  await tx.execute(sql`SELECT campus.set_two_step(${seal(secret)},false,NULL)`)
  const name = encodeURIComponent('CampusWeave:' + label)
  return { secret, uri: 'otpauth://totp/' + name + '?secret=' + secret + '&issuer=CampusWeave' }
}
export async function enableTwoStep(tx: Tx, code: string) {
  const row = await me(tx)
  if (row.two_step || !row.totp_secret) throw invalid('Start two-step setup again.')
  const secret = unseal(row.totp_secret)
  const now = currentStep()
  if (![now - 1, now, now + 1].some((s) => totp(secret, s) === code))
    throw invalid('That code does not match. Check the time on your phone and try again.')
  const codes = Array.from({ length: 8 }, () => {
    const raw = randomBytes(10)
      .toString('base64url')
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .padEnd(10, '0')
      .slice(0, 10)
    return raw.slice(0, 4) + '-' + raw.slice(4, 8) + '-' + raw.slice(8)
  })
  await tx.execute(
    sql`SELECT campus.set_two_step(NULL,true,ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(codes.map(codeHash))}::jsonb)))`,
  )
  await tx.execute(sql`SELECT campus.use_two_step(${now})`)
  await audit(tx, 'Account', 'Two-step sign-in turned on')
  return { recoveryCodes: codes }
}
export async function disableTwoStep(tx: Tx, current: string) {
  await confirmPassword(tx, current)
  await tx.execute(sql`SELECT campus.set_two_step(NULL,false,NULL)`)
  await audit(tx, 'Account', 'Two-step sign-in turned off')
  return { twoStep: false }
}

// Where codes for the sign-in in context go: its recovery mobile, else the guardian on file.
export async function codeTarget(tx: Tx): Promise<CodeReach | undefined> {
  const [row] = (await tx.execute(sql`SELECT phone,email FROM campus.code_target()`)).rows
  return row && (row.phone || row.email)
    ? { phone: String(row.phone), email: String(row.email) }
    : undefined
}
const place = (to: CodeReach) => to.phone || to.email
type Purpose = 'Sign in' | 'Password reset'
const codeDigest = (school: string, login: string, purpose: Purpose, code: string) =>
  createHmac('sha256', secretKey()).update([school, login, purpose, code].join('|')).digest('hex')

// Issues a code for the login in context, at most three per 15 minutes, and sends it by SMS or email.
export async function issueCode(
  tx: Tx,
  school: string,
  login: string,
  purpose: Purpose,
  reach: CodeReach,
) {
  const [recent] = (
    await tx.execute(
      sql`SELECT count(*)::int AS n FROM campus.sign_in_codes
       WHERE purpose=${purpose} AND created>now()-interval '15 minutes'`,
    )
  ).rows
  if (Number(recent.n) >= 3) {
    await audit(tx, 'Sign-in', 'Code limit reached', { purpose })
    return undefined
  }
  const { phone: to, email } = reach
  const route = await codeRoute(tx, school, reach)
  if (staffOnly() && !route) {
    await audit(tx, 'Sign-in', 'Code not sent', {
      purpose,
      reason: 'No SMS service or email account reaches this person',
    })
    return undefined
  }
  const code = String(randomInt(0, 1000000)).padStart(6, '0')
  await tx.execute(
    sql`INSERT INTO campus.sign_in_codes(school_id,login,purpose,destination,code_hash,expires)
     VALUES (campus.school_ctx(),campus.user_ctx(),${purpose},${place(reach)},${codeDigest(school, login, purpose, code)},
      now()+interval '10 minutes')`,
  )
  const text =
    code +
    (purpose === 'Sign in'
      ? ' is your CampusWeave sign-in code. It expires in 10 minutes.'
      : ' is your CampusWeave password reset code. It expires in 10 minutes. Ignore this if you did not ask.')
  const subject =
    purpose === 'Sign in' ? 'Your CampusWeave sign-in code' : 'Your CampusWeave password reset code'
  const page = byEmail(route)
    ? await designCode(
        tx,
        subject,
        purpose === 'Sign in'
          ? 'Enter this code to sign in. It works for 10 minutes.'
          : 'Enter this code to choose a new password. It works for 10 minutes. Ignore this email if you did not ask for it.',
        code,
      )
    : undefined
  const sent = await sendCode({ to, email, subject, text, code, page }, route)
  await audit(tx, 'Sign-in', 'Code sent', {
    purpose,
    channel: sent.channel,
    to:
      !to || sent.channel === 'Gmail' || sent.channel === 'Outlook'
        ? 'Email on file'
        : '••••' + to.slice(-4),
  })
  return staffOnly() ? undefined : sent.preview
}

// Checks the newest open code. A wrong guess counts against it, and five wrong guesses close it.
export async function consumeCode(
  tx: Tx,
  school: string,
  login: string,
  purpose: Purpose,
  reach: CodeReach,
  code: string,
) {
  const [row] = (
    await tx.execute(
      sql`SELECT id,code_hash FROM campus.sign_in_codes WHERE purpose=${purpose} AND destination=${place(reach)}
       AND used IS NULL AND expires>now() AND attempts<5 ORDER BY created DESC LIMIT 1 FOR UPDATE`,
    )
  ).rows
  const expected = Buffer.from(String(row?.code_hash ?? '0'.repeat(64)), 'hex')
  const actual = Buffer.from(codeDigest(school, login, purpose, code), 'hex')
  if (row && timingSafeEqual(expected, actual)) {
    await tx.execute(sql`UPDATE campus.sign_in_codes SET used=now() WHERE id=${row.id}`)
    return true
  }
  if (row)
    await tx.execute(sql`UPDATE campus.sign_in_codes SET attempts=attempts+1 WHERE id=${row.id}`)
  await audit(tx, 'Sign-in', 'Sign-in failed', {
    reason: purpose === 'Sign in' ? 'One-time code' : 'Reset code',
  })
  return false
}
// Takes the password already hashed. Ready-made ones are not a reset, so they are not logged as one.
export async function resetPassword(tx: Tx, hashed: string, reset = true) {
  await tx.execute(sql`SELECT campus.set_own_password(${hashed})`)
  if (reset) await audit(tx, 'Account', 'Password reset with a code')
}

// Administrators.
async function requireAdmin(tx: Tx) {
  const [row] = (await tx.execute(sql`SELECT campus.school_admin() AS ok`)).rows
  if (!row?.ok) throw denied()
}
export async function securityAdmin(tx: Tx, current: string): Promise<SecurityAdmin> {
  await requireAdmin(tx)
  const accounts = (await tx.execute(sql`SELECT * FROM campus.account_security()`)).rows.map(
    (r) => ({
      login: String(r.login),
      name: String(r.name),
      profiles: r.profiles as string[],
      active: !!r.active,
      twoStep: !!r.two_step,
      lockedUntil: r.locked_until ? new Date(String(r.locked_until)).toISOString() : null,
      passwordChanged: r.password_changed
        ? new Date(String(r.password_changed)).toISOString()
        : null,
      lastSignIn: r.last_sign_in ? new Date(String(r.last_sign_in)).toISOString() : null,
      openSessions: Number(r.open_sessions),
    }),
  )
  const sessions = (
    await tx.execute(
      sql`SELECT ${sessionColumns} FROM campus.sessions s
       LEFT JOIN (SELECT login,name FROM campus.directory()) d ON d.login=s.login
       WHERE ${openSessions} ORDER BY s.seen DESC LIMIT 200`,
    )
  ).rows.map((r) => asSession(r, current))
  return { accounts, sessions }
}
export async function secureAccount(tx: Tx, login: string, change: string) {
  await requireAdmin(tx)
  const [ctx] = (await tx.execute(sql`SELECT campus.user_ctx() AS me`)).rows
  if (change === 'resetTwoStep' && ctx.me === login)
    throw invalid('Turn off your own two-step sign-in from Security.')
  const [row] = (await tx.execute(sql`SELECT campus.secure_account(${login},${change}) AS done`))
    .rows
  // Keycloak keeps its own lock and two-step state, so there may be nothing to change here.
  if (!row?.done && change !== 'endSessions')
    throw new Problem(404, 'Record not found for this school.')
  const action = {
    unlock: 'Sign-in unlocked',
    resetTwoStep: 'Two-step sign-in reset',
    endSessions: 'All sessions ended',
  }[change]!
  await audit(tx, 'Account', action, {}, login)
  return { done: true }
}
// A change saves only what changed, so the name comes from the record itself. The checks come before the
// casts, because other records have a name where these have a number.
const about = sql`CASE
  WHEN category<>'Record' THEN NULL
  WHEN entity='students' THEN (SELECT x.name FROM campus.students x WHERE x.school_id=audit_log.school_id AND x.id=record::uuid)
  WHEN entity='guardians' THEN (SELECT x.name FROM campus.guardians x WHERE x.school_id=audit_log.school_id AND x.id=record::uuid)
  WHEN entity='employees' THEN (SELECT x.name FROM campus.employees x WHERE x.school_id=audit_log.school_id AND x.id=record::uuid)
  WHEN entity='enquiries' THEN (SELECT x.student FROM campus.enquiries x WHERE x.school_id=audit_log.school_id AND x.id=record::uuid)
  WHEN jsonb_typeof(detail->'student_id')='string'
    THEN (SELECT x.name FROM campus.students x WHERE x.school_id=audit_log.school_id AND x.id=(detail->>'student_id')::uuid)
  WHEN jsonb_typeof(detail->'employee_id')='string'
    THEN (SELECT x.name FROM campus.employees x WHERE x.school_id=audit_log.school_id AND x.id=(detail->>'employee_id')::uuid)
  END`
// The newest entries that match, and whether there are older ones.
async function auditEntries(
  tx: Tx,
  q: { category?: string; person?: string; before?: number },
  limit: number,
): Promise<AuditPage> {
  await requireAdmin(tx)
  // By time, not by id: sign-in events copied from Keycloak arrive after newer entries.
  const rows = (
    await tx.execute(
      sql`SELECT id,at,actor,category,action,subject,entity,record,detail,host(ip) AS ip,${about} AS about FROM campus.audit_log
       WHERE true ${q.category ? sql`AND category=${q.category}` : sql``}
        ${q.person ? sql`AND coalesce(actor,subject)=${q.person}` : sql``}
        ${q.before ? sql`AND (at,id)<(SELECT at,id FROM campus.audit_log WHERE id=${q.before})` : sql``}
       ORDER BY at DESC,id DESC LIMIT ${limit + 1}`,
    )
  ).rows
  const entries = rows.slice(0, limit).map((r): AuditEntry => ({
    id: Number(r.id),
    at: new Date(String(r.at)).toISOString(),
    actor: r.actor ? String(r.actor) : null,
    category: r.category as AuditEntry['category'],
    action: String(r.action),
    subject: r.subject ? String(r.subject) : null,
    entity: r.entity ? String(r.entity) : null,
    record: r.record ? String(r.record) : null,
    about: r.about ? String(r.about) : null,
    detail: r.detail as Record<string, unknown>,
    ip: r.ip ? String(r.ip) : null,
  }))
  return { entries, more: rows.length > limit }
}
export async function auditTrail(tx: Tx, input: unknown): Promise<AuditPage> {
  return auditEntries(tx, auditQuery.parse(input), 50)
}
// The rows behind Download CSV. The download is itself an entry in the log.
export async function downloadAudit(tx: Tx, input: unknown, address: string): Promise<AuditPage> {
  const q = auditDownload.parse(input)
  const page = await auditEntries(tx, q, auditDownloadLimit)
  const filters = [q.category, q.person && 'username ' + q.person].filter(Boolean).join(', ')
  await logDownload(tx, 'Audit log', page.entries.length, filters || 'All entries', address)
  return page
}
