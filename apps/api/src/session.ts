import { HttpException } from '@nestjs/common'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHmac } from 'node:crypto'
import { sessionChoice, login } from '@campus/contracts'
import { home, connection, type Tx } from '@campus/database'
import { Problem, staffOnly, equal, asStaff } from '@campus/domain'

const key = readFileSync(join(home, 'session.key'))
export const db = connection('api')
const sign = (body: string) => createHmac('sha256', key).update(body).digest('hex')
export function ticket(school: string, user: string, revision: number) {
  const data = [school, user, revision, Date.now() + 43200000, staffOnly() ? 'staff' : 'demo'].join(
    '.',
  )
  return { token: data + '.' + sign(data) }
}
export function actor(header?: string) {
  const [school, user, revision, expiry, mode, sig, ...extra] = (
    header?.startsWith('Bearer ') ? header.slice(7) : ''
  ).split('.')
  if (
    extra.length ||
    !sig ||
    !sessionChoice.safeParse({ school }).success ||
    !login.safeParse(user).success ||
    mode !== (staffOnly() ? 'staff' : 'demo') ||
    !equal(sig, sign([school, user, revision, expiry, mode].join('.'))) ||
    Number(expiry) <= Date.now()
  )
    throw new HttpException('Sign in again to renew your session.', 401)
  return { school, user, revision: Number(revision) }
}
// A video player cannot send the session header, so it gets an address that opens one file for a few hours.
// Access is checked again on every request.
type Session = ReturnType<typeof actor>
export function fileTicket({ school, user, revision }: Session, file: string) {
  const data = [school, user, revision, Date.now() + 14400000, file].join('.')
  return data + '.' + sign('file.' + data)
}
export function openTicket(ticket: string) {
  const [school, user, revision, expiry, file, sig, ...extra] = ticket.split('.')
  const data = [school, user, revision, expiry, file].join('.')
  if (extra.length || !sig || !equal(sig, sign('file.' + data)) || Number(expiry) <= Date.now())
    throw new HttpException('This link has expired. Open the file again.', 401)
  return { session: { school, user, revision: Number(revision) }, file }
}
export const run = <T>(header: string, fn: (tx: Tx) => Promise<T>) =>
  attempt(() => actor(header), fn)
export async function attempt<T>(session: () => Session, fn: (tx: Tx) => Promise<T>) {
  try {
    return await asStaff(db, session(), fn)
  } catch (err) {
    if (err instanceof HttpException) throw err
    if (err instanceof Problem) throw new HttpException(err.message, err.status)
    if (err instanceof Error && err.name === 'ZodError')
      throw new HttpException('Check the submitted fields.', 400)
    if ((err as { cause?: { code?: string } }).cause?.code === '23505')
      throw new HttpException('That entry already exists.', 409)
    console.error('Database operation failed', err instanceof Error ? err.name : 'Unknown error')
    throw new HttpException('Could not save or load records. Try again.', 500)
  }
}
