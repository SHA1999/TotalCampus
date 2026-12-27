import { saveStaffBranches } from './branches'
import { sql, type Tx } from '@campus/database'
import { automationLogin, crmCommand } from '@campus/contracts'
import { event, missing, denied, writable, invalid } from './base'
import { saveFile } from './media'
import { decideMail, markSeen } from './mail'
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { manageContacts } from './manageContacts'
import { managePipeline } from './managePipeline'
import { saveAccount } from './accounts'
import { identityMode } from './identity'
import { manageSettings } from './manageSettings'
import { communicate, markReplied } from './communicate'
import { answerEnquiry, manageAnswers } from './enquiryReplies'
import { manageRules, setAway, reassign } from './assignment'
import { mergeLeads, readAlerts, saveHours, saveSupport } from './followUp'
import { saveCapture, newCaptureKey } from './capture'
import { bulkStage, broadcast } from './bulk'
import { saveMessaging, saveMessageRule, testMessage, markMessageSent } from './messaging'
import { manageCampaign, manageSequence, saveVisit, referralPaid, manageView } from './growth'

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
    owner === automationLogin ||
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
    'stageTask',
    'removeStageTask',
    'hours',
    'support',
    'capture',
    'captureKey',
    'removeTemplate',
    'deleteFile',
    'messaging',
    'messageRule',
    'testMessage',
    'enquiryAnswer',
    'removeEnquiryAnswer',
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
  if ('owner' in c && c.action !== 'support') await checkAgent(tx, c.owner, c.action === 'task')
  if (c.action === 'visit') await checkAgent(tx, c.host, false)
  if (
    'lead' in c &&
    !(await tx.execute(sql`SELECT 1 FROM campus.contacts WHERE lead=${c.lead}`)).rowCount
  )
    throw missing()
  const manager = me.permissions.crmAdmin || me.permissions.profiles.includes('CRM Manager')
  switch (c.action) {
    case 'staff': {
      if (!me.permissions.schoolAdmin) throw denied()
      const profiles = [...new Set([c.role, ...(c.additional ?? [])])]
      if (c.login === me.login || c.login === 'staff-' + school)
        throw invalid('The current account and bootstrap account are protected.')
      const salt = randomBytes(24).toString('hex')
      // Keycloak keeps the password. The database then holds none.
      const digest =
        c.password && identityMode() === 'local'
          ? salt + ':' + ((await hash(c.password, salt, 64)) as Buffer).toString('hex')
          : null
      if (
        !c.password &&
        !(await tx.execute(sql`SELECT FROM campus.directory() WHERE login=${c.login}`)).rowCount
      )
        throw invalid('Enter a password of at least 12 characters.')
      await tx.execute(
        sql`SELECT campus.save_staff(${c.login},${c.name},ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(profiles)}::jsonb)),${c.active},${digest})`,
      )
      if (c.branches) await saveStaffBranches(tx, c.login, c.branches)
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
    case 'stageTask':
    case 'removeStageTask':
      return manageRules(tx, c)
    case 'away':
      return setAway(tx, c, { login: me.login, manager })
    case 'reassign':
      return reassign(tx, c)
    case 'merge':
      return mergeLeads(tx, c)
    case 'readAlerts':
      return readAlerts(tx, c)
    case 'support':
      return saveSupport(tx, c)
    case 'hours':
      return saveHours(tx, c)
    case 'capture':
      return saveCapture(tx, c)
    case 'captureKey':
      return newCaptureKey(tx)
    case 'campaign':
    case 'removeCampaign':
    case 'sequence':
    case 'removeSequence':
      if (!manager) throw denied()
      return c.action === 'campaign' || c.action === 'removeCampaign'
        ? manageCampaign(tx, c)
        : manageSequence(tx, c)
    case 'stopSequence':
      return manageSequence(tx, c)
    case 'visit':
      return saveVisit(tx, c)
    case 'view':
    case 'removeView':
      return manageView(tx, c)
    case 'replied':
      return markReplied(tx, c.lead)
    case 'referralPaid':
      if (!manager) throw denied()
      return referralPaid(tx, c)
    case 'bulkStage':
      return bulkStage(tx, c)
    case 'messaging':
      return saveMessaging(tx, c)
    case 'messageRule':
      return saveMessageRule(tx, c)
    case 'testMessage':
      return testMessage(tx, school, c)
    case 'messageSent':
      return markMessageSent(tx, c)
    case 'seen':
      return markSeen(tx, c)
    case 'mailLead':
    case 'dismissMail':
      return decideMail(tx, c)
    case 'answerEnquiry':
      return answerEnquiry(tx, c, school)
    case 'enquiryAnswer':
    case 'removeEnquiryAnswer':
      return manageAnswers(tx, c)
    case 'broadcast':
      return broadcast(tx, c, school)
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
