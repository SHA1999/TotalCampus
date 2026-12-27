import { type Provider, providers, connectorFields, crmCommand } from '@campus/contracts'
import { home, sql, type Tx } from '@campus/database'
import { readFileSync, existsSync, writeFileSync, renameSync, linkSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { invalid, Problem, requireAccess } from './base'
import { createDecipheriv, createCipheriv, randomBytes } from 'node:crypto'
import { type Account, checkConnection, Refused } from '@campus/integrations'
import { log } from '@campus/monitoring'

export const staffOnly = () => process.env.TC_STAFF_ONLY === '1'
// A real school contacts outside services once its accounts are saved. TC_LIVE=0 stops the whole server.
export const mayGoLive = () => staffOnly() && ['', '1'].includes(process.env.TC_LIVE ?? '')
export function account(school: string, provider: Provider): Account | undefined {
  if (!mayGoLive() || !connectorReady() || !providers.includes(provider)) return
  return accounts(school)[provider]
}

// Accounts are sealed with TC_CONNECTOR_KEY, or else with a key the server makes when the first is saved.
const keyPath = join(home, 'connectors.key')
const validKey = (key: string) => /^[0-9a-f]{64}$/i.test(key)
export const connectorReady = () =>
  staffOnly() && (!process.env.TC_CONNECTOR_KEY || validKey(process.env.TC_CONNECTOR_KEY))
const savedKey = () => (existsSync(keyPath) ? readFileSync(keyPath, 'utf8').trim() : '')
function sealingKey() {
  if (process.env.TC_CONNECTOR_KEY) return process.env.TC_CONNECTOR_KEY
  if (!existsSync(keyPath)) {
    // Linked into place whole, so another process never reads half a key.
    const temp = keyPath + '.' + randomBytes(8).toString('hex')
    writeFileSync(temp, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' })
    try {
      linkSync(temp, keyPath)
    } catch (err) {
      if ((err as { code?: string }).code !== 'EEXIST') throw err
    } finally {
      unlinkSync(temp)
    }
  }
  const key = savedKey()
  if (!validKey(key)) throw Error('connectors.key is damaged')
  return key
}
function open(bytes: Buffer, owner: string, key: string) {
  const cipher = createDecipheriv('aes-256-gcm', Buffer.from(key, 'hex'), bytes.subarray(0, 12))
  cipher.setAAD(Buffer.from(owner))
  cipher.setAuthTag(bytes.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString())
}
// Keys for outside services stay in encrypted files, not in the database. `owner` ties a file to its school.
export function openSealed(file: string, owner: string) {
  const path = join(home, file)
  if (!existsSync(path)) return
  const bytes = readFileSync(path)
  // A server that was given a key later still opens what its own key sealed.
  for (const key of [process.env.TC_CONNECTOR_KEY ?? '', savedKey()].filter(validKey))
    try {
      return open(bytes, owner, key)
    } catch {
      /* Sealed with another key. */
    }
  // The school sees the accounts as not set up, and its pages keep working.
  log.error('No key on this server opens a saved account', { school: owner })
}
export function seal(file: string, owner: string, value: object) {
  const path = join(home, file)
  // Accounts under a lost key are set aside, in case the key turns up.
  if (existsSync(path) && !openSealed(file, owner)) renameSync(path, path + '.unread-' + Date.now())
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(sealingKey(), 'hex'), iv)
  cipher.setAAD(Buffer.from(owner))
  const body = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
  const temp = path + '.' + randomBytes(8).toString('hex')
  writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), body]), { mode: 0o600, flag: 'wx' })
  renameSync(temp, path)
}
export function accounts(school: string): Partial<Record<Provider, Account>> {
  return openSealed(school + '.providers', school) ?? {}
}

function checkFields(school: string, provider: Provider, c: Account) {
  if (!staffOnly())
    throw invalid('The demo contacts no outside service, so it cannot save accounts.')
  if (!connectorReady()) {
    // For the person who runs the server. An administrator cannot act on it.
    log.error('Accounts cannot be saved: TC_CONNECTOR_KEY is not valid')
    throw invalid(
      'Accounts cannot be saved right now. Contact the team that looks after your system.',
    )
  }
  const fields = connectorFields[provider]
  if (
    Object.keys(c).length !== Object.keys(fields).length ||
    Object.keys(fields).some((k) => !c[k])
  )
    throw invalid('Complete all provider fields.')
  if (
    provider === 'WhatsApp' &&
    (!/^\d+$/.test(c.phoneId) || !/^v\d+\.\d+$/.test(c.version) || !/^\w{2,10}$/.test(c.language))
  )
    throw invalid('Check the phone ID, Graph version and language.')
  if (provider === 'MSG91' && (!/^[\w.-]{8,200}$/.test(c.authKey) || c.reportSecret.length < 16))
    throw invalid(
      'Check the auth key, and use at least 16 characters for the delivery report secret.',
    )
  if (provider === 'Outlook' && !/^[\w.-]{1,100}$/.test(c.tenant))
    throw invalid('Check the directory (tenant) ID.')
  if (provider === 'Twilio' || provider === 'Exotel') {
    if (
      !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/api\/hooks\/[a-z][a-z0-9-]{1,29}\/(Twilio|Exotel)$/i.test(
        c.callback,
      ) ||
      !c.callback.endsWith('/' + school + '/' + provider)
    )
      throw invalid('Use your public HTTPS URL ending in /api/hooks/' + school + '/' + provider)
    if (
      !/^[-a-zA-Z0-9_]+$/.test(c.sid) ||
      ![c.agent, c.from].every((n) => /^\+?\d{7,15}$/.test(n)) ||
      (provider === 'Exotel' && !['in', 'sg'].includes(c.region))
    )
      throw invalid('Check account SID, phone numbers and region.')
  }
}
export function saveAccount(school: string, provider: Provider, c: Account) {
  checkFields(school, provider, c)
  const cfg = { ...accounts(school), [provider]: c }
  seal(school + '.providers', school, cfg)
}

// Email goes through Outlook only when it is configured for live use and Gmail is not.
export const mailProvider = (school: string): 'Gmail' | 'Outlook' =>
  account(school, 'Outlook') && !account(school, 'Gmail') ? 'Outlook' : 'Gmail'

// Puts a provider's trouble into words a school can act on.
export async function askProvider<T>(provider: Provider, ask: () => Promise<T>, refused: string) {
  try {
    return await ask()
  } catch (err) {
    if (err instanceof Refused)
      throw new Problem(400, provider + ' refused the account. ' + refused)
    throw new Problem(502, provider + ' did not answer. Try again in a few minutes.')
  }
}
// Tries a new account with its provider before it is saved. No transaction stays open meanwhile.
export async function tryAccount(
  run: <T>(step: (tx: Tx) => Promise<T>) => Promise<T>,
  input: unknown,
) {
  const { data: c } = crmCommand.safeParse(input)
  if (c?.action !== 'preference' || !c.account) return
  const { provider, account } = c
  const school = await run(async (tx) => {
    await requireAccess(tx, 'schoolAdmin')
    return String((await tx.execute(sql`SELECT campus.school_ctx() AS school`)).rows[0].school)
  })
  checkFields(school, provider, account)
  if (mayGoLive())
    await askProvider(
      provider,
      () => checkConnection(provider, account),
      'Nothing was saved. Check each detail and try again.',
    )
}
