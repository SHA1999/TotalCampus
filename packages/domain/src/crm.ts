import { sql, type Tx } from '@campus/database'
import { crmCommand } from '@campus/contracts'
import { event, missing, writable, invalid } from './base'
import { saveFile } from './media'
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { manageContacts } from './manageContacts'
import { managePipeline } from './managePipeline'
import { manageSettings } from './manageSettings'
import { communicate } from './communicate'

const hash = promisify(scrypt)
export async function loginCheck(tx: Tx, password: string) {
  const [row] = (await tx.execute(sql`SELECT password_hash,revision FROM campus.memberships`)).rows
  const [salt, stored] = String(row?.password_hash || 'missing:').split(':')
  const actual = (await hash(password, salt, 64)) as Buffer
  return stored.length === 128 && timingSafeEqual(actual, Buffer.from(stored, 'hex'))
    ? Number(row.revision)
    : 0
}
async function checkAgent(tx: Tx, owner: string) {
  if (
    !(
      await tx.execute(
        sql`SELECT FROM campus.directory() WHERE login=${owner} AND active AND role<>'Viewer'`,
      )
    ).rowCount
  )
    throw invalid('Choose an active staff member.')
}
export async function command(tx: Tx, input: unknown) {
  const c = crmCommand.parse(input)
  const admin = [
    'staff',
    'rule',
    'field',
    'template',
    'preference',
    'removeRule',
    'removeTemplate',
    'deleteFile',
  ]
  const me = await writable(tx, admin.includes(c.action))
  const [scope] = (await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows
  const school = String(scope.school)
  if ('owner' in c) await checkAgent(tx, c.owner)
  if (
    'lead' in c &&
    !(await tx.execute(sql`SELECT 1 FROM campus.enquiries WHERE id=${c.lead}`)).rowCount
  )
    throw missing()
  switch (c.action) {
    case 'staff': {
      if (c.login === me.login || c.login === 'staff-' + school)
        throw invalid('The current account and bootstrap account are protected.')
      const salt = randomBytes(24).toString('hex')
      const digest = c.password
        ? salt + ':' + ((await hash(c.password, salt, 64)) as Buffer).toString('hex')
        : null
      if (
        !digest &&
        !(await tx.execute(sql`SELECT FROM campus.directory() WHERE login=${c.login}`)).rowCount
      )
        throw invalid('Enter a password of at least 12 characters.')
      await tx.execute(
        sql`SELECT campus.save_staff(${c.login},${c.name},${c.role},${c.active},${digest})`,
      )
      break
    }
    case 'org':
    case 'field':
    case 'contact':
      return manageContacts(tx, c)
    case 'deal':
    case 'task':
    case 'toggle':
      return managePipeline(tx, c)
    case 'rule':
    case 'removeRule':
    case 'template':
    case 'removeTemplate':
    case 'preference':
      return manageSettings(tx, c)
    case 'interact':
    case 'call':
      return communicate(tx, c, school)
    case 'upload':
      return saveFile(tx, c.lead, c.call_id, c.filename, c.kind, Buffer.from(c.base64, 'base64'))
    case 'deleteFile': {
      const [row] = (
        await tx.execute(sql`DELETE FROM campus.media WHERE id=${c.id} RETURNING lead`)
      ).rows
      if (!row) throw missing()
      await event(tx, String(row.lead), 'File deleted')
      break
    }
  }
  return { ok: true }
}
export { dashboard } from './dashboard'
export { markResponse } from './communicate'
