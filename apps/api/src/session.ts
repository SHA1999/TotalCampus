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
function translate(err: unknown): never {
  if (err instanceof HttpException) throw err
  if (err instanceof Problem) throw new HttpException(err.message, err.status)
  if (err instanceof Error && err.name === 'ZodError') {
    // Show the first field message written for people, such as a mobile number hint.
    const issue = (err as unknown as { issues?: { message?: string }[] }).issues?.find((i) =>
      /^[A-Z].*\.$/.test(i.message ?? ''),
    )
    throw new HttpException(issue?.message ?? 'Check the submitted fields.', 400)
  }
  if ((err as { cause?: { code?: string } }).cause?.code === '23505')
    throw new HttpException('That entry already exists.', 409)
  console.error('Database operation failed', err instanceof Error ? err.name : 'Unknown error')
  throw new HttpException('Could not save or load records. Try again.', 500)
}
export async function run<T>(header: string, fn: (tx: Tx) => Promise<T>) {
  try {
    return await asStaff(db, actor(header), fn)
  } catch (err) {
    translate(err)
  }
}
// Steps a family takes without signing in. The school comes from the URL and no user is set.
export async function runPublic<T>(school: string, fn: (tx: Tx, school: string) => Promise<T>) {
  if (!sessionChoice.safeParse({ school }).success)
    throw new HttpException('Record not found for this school.', 404)
  try {
    return await db.transaction((tx) => fn(tx, school))
  } catch (err) {
    translate(err)
  }
}
