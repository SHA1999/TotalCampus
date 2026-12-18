import { sql, type Tx } from '@campus/database'
import { crmCommand } from '@campus/contracts'
import { event, missing, denied, writable, invalid } from './base'
import { saveFile } from './media'
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { manageContacts } from './manageContacts'
import { managePipeline } from './managePipeline'
import { saveAccount } from './accounts'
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
async function checkAgent(tx: Tx, owner: string, task: boolean) {
  if (
    !(
      await tx.execute(
        sql`SELECT FROM campus.directory() JOIN campus.app_directory() USING(login) WHERE login=${owner} AND active AND (role<>'Viewer' OR (${task} AND contractor))`,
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
  if (
    'owner' in c &&
    c.owner !== me.login &&
    (await tx.execute(sql`SELECT WHERE campus.own_contacts_only()`)).rowCount
  )
    throw denied()
  if ('owner' in c) await checkAgent(tx, c.owner, c.action === 'task')
  if (
    'lead' in c &&
    !(await tx.execute(sql`SELECT 1 FROM campus.contacts WHERE lead=${c.lead}`)).rowCount
  )
    throw missing()
  switch (c.action) {
    case 'staff': {
      if (!me.permissions.schoolAdmin) throw denied()
      const profiles = [...new Set([c.role, ...(c.additional ?? [])])]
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
        sql`SELECT campus.save_staff(${c.login},${c.name},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(profiles)}::jsonb)),${c.active},${digest})`,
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
    case 'preference': {
      const result = await manageSettings(tx, c)
      if (c.action === 'preference' && c.account) {
        if (!me.permissions.schoolAdmin) throw denied()
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(campus.school_ctx()))`)
        saveAccount(school, c.provider, c.account)
      }
      return result
    }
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
