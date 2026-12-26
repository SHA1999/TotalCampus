import { HttpException } from '@nestjs/common'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHmac } from 'node:crypto'
import { sessionChoice, login } from '@campus/contracts'
import { home, connection, undoable, type Tx } from '@campus/database'
import {
  Problem,
  staffOnly,
  equal,
  asStaff,
  identityMode,
  paused,
  schoolExists,
  schoolPaused,
} from '@campus/domain'

const key = readFileSync(join(home, 'session.key'))
export const db = connection('api')
const sign = (body: string) => createHmac('sha256', key).update(body).digest('hex')
// A ticket from one way of signing in never works with another.
const mode = () => (identityMode() === 'keycloak' ? 'keycloak' : staffOnly() ? 'staff' : 'demo')
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// The token names a server-side session, which can be ended before the signed expiry.
export function ticket(
  school: string,
  user: string,
  opened: { id: string; expires: number; revision: number },
  app = false,
) {
  const kind = mode() + (app ? '-app' : '')
  const data = [school, user, opened.revision, opened.expires, kind, opened.id].join('.')
  return { token: data + '.' + sign(data) }
}
export function actor(header?: string) {
  const [school, user, revision, expiry, kind, session, sig, ...extra] = (
    header?.startsWith('Bearer ') ? header.slice(7) : ''
  ).split('.')
  if (
    extra.length ||
    !sig ||
    !sessionChoice.safeParse({ school }).success ||
    !login.safeParse(user).success ||
    (kind !== mode() && kind !== mode() + '-app') ||
    !uuid.test(session) ||
    !equal(sig, sign([school, user, revision, expiry, kind, session].join('.'))) ||
    Number(expiry) <= Date.now()
  )
    throw new HttpException('Sign in again to renew your session.', 401)
  return { school, user, revision: Number(revision), session, app: kind.endsWith('-app') }
}

// A short-lived proof that the password was right, exchanged for a session with a two-step code.
export function challenge(school: string, user: string, revision: number) {
  const data = ['two-step', school, user, revision, Date.now() + 300000].join('.')
  return data + '.' + sign(data)
}
export function readChallenge(value: string) {
  const [kind, school, user, revision, expiry, sig, ...extra] = value.split('.')
  if (
    kind !== 'two-step' ||
    extra.length ||
    !sig ||
    !sessionChoice.safeParse({ school }).success ||
    !login.safeParse(user).success ||
    !equal(sig, sign([kind, school, user, revision, expiry].join('.'))) ||
    Number(expiry) <= Date.now()
  )
    throw new HttpException('Sign in again. The code request has expired.', 401)
  return { school, user, revision: Number(revision) }
}

// Names the fields a person can fix, such as "guardian phone". Record IDs and versions mean nothing to them.
function fieldsToCheck(issues: { path?: PropertyKey[] }[] = []) {
  const names = issues
    .map((issue) => issue.path?.filter((part) => typeof part === 'string').at(-1) ?? '')
    .filter((name) => /^[a-z]+([A-Z][a-z]+)*$/.test(name) && !/^(id|version)$|Ids?$/.test(name))
    .map((name) => name.replace(/[A-Z]/g, (letter) => ' ' + letter.toLowerCase()))
  const unique = [...new Set(names)].slice(0, 3)
  return unique.length
    ? `Check these details and try again: ${unique.join(', ')}.`
    : 'Some details are missing or not valid. Check the form and try again.'
}

export function failure(err: unknown): never {
  if (err instanceof HttpException) throw err
  if (err instanceof Problem) throw new HttpException(err.message, err.status)
  if (err instanceof Error && err.name === 'ZodError') {
    // Show the first field message written for people, such as a mobile number hint.
    const { issues } = err as unknown as { issues?: { message?: string; path?: PropertyKey[] }[] }
    const issue = issues?.find((i) => /^[A-Z].*\.$/.test(i.message ?? ''))
    throw new HttpException(issue?.message ?? fieldsToCheck(issues), 400)
  }
  if ((err as { cause?: { code?: string } }).cause?.code === '23505')
    throw new HttpException('That entry already exists.', 409)
  const cause = (err as { cause?: { code?: string; message?: string } }).cause
  // The code names the kind of failure. The message can hold a family's details, so it is not logged.
  console.error(
    'Database operation failed',
    err instanceof Error ? err.name : 'Unknown error',
    cause?.code ?? '',
  )
  // Stopped by the time limit, or no database connection became free.
  if (
    cause?.code === '57014' ||
    /timeout exceeded when trying to connect/.test(cause?.message ?? '')
  )
    throw new HttpException('The server is busy. Try again in a moment.', 503)
  throw new HttpException('Could not save or load records. Try again.', 500)
}
// A video player cannot send the session header, so it gets an address that opens one file for a few hours.
// Access and the session are checked again on every request, so signing out closes the file too.
type Session = Omit<ReturnType<typeof actor>, 'app'>
export function fileTicket({ school, user, revision, session }: Session, file: string) {
  const data = [school, user, revision, session, Date.now() + 14400000, file].join('.')
  return data + '.' + sign('file.' + data)
}
export function openTicket(ticket: string) {
  const [school, user, revision, session, expiry, file, sig, ...extra] = ticket.split('.')
  const data = [school, user, revision, session, expiry, file].join('.')
  if (extra.length || !sig || !equal(sig, sign('file.' + data)) || Number(expiry) <= Date.now())
    throw new HttpException('This link has expired. Open the file again.', 401)
  return { session: { school, user, revision: Number(revision), session }, file }
}
export const run = <T>(header: string, fn: (tx: Tx) => Promise<T>) =>
  attempt(() => actor(header), fn)
// Runs as a given member. Webhooks and verified payments use the school's owner account.
export const runAs = <T>(
  who: () => { school: string; user: string; revision?: number },
  fn: (tx: Tx) => Promise<T>,
) => attempt(who, fn)
export async function attempt<T>(
  session: () => { school: string; user: string; revision?: number; session?: string },
  fn: (tx: Tx) => Promise<T>,
) {
  try {
    return await asStaff(db, session(), fn)
  } catch (err) {
    failure(err)
  }
}
// Steps a family takes without signing in. The school comes from the URL and no user is set.
// A paused school shows no forms, but still takes the leads that its advertisements send.
export async function runPublic<T>(
  school: string,
  fn: (tx: Tx, school: string) => Promise<T>,
  webhook = false,
) {
  if (!sessionChoice.safeParse({ school }).success)
    throw new HttpException('Record not found for this school.', 404)
  try {
    return await undoable(db, async (tx) => {
      if (!(await schoolExists(tx, school)))
        throw new Problem(404, 'Record not found for this school.')
      if (!webhook && (await schoolPaused(tx, school))) throw paused()
      return fn(tx, school)
    })
  } catch (err) {
    failure(err)
  }
}
