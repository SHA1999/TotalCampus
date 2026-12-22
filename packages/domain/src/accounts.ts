import { type Provider, providers, connectorFields } from '@campus/contracts'
import { home } from '@campus/database'
import { readFileSync, existsSync, writeFileSync, renameSync } from 'node:fs'
import { join } from 'node:path'
import { invalid } from './base'
import { createDecipheriv, createCipheriv, randomBytes } from 'node:crypto'
import { type Account } from '@campus/integrations'

export const staffOnly = () => process.env.TC_STAFF_ONLY === '1'
export function account(school: string, provider: Provider): Account | undefined {
  if (
    !staffOnly() ||
    process.env.TC_LIVE !== '1' ||
    !process.env.TC_CONNECTOR_KEY ||
    !providers.includes(provider)
  )
    return
  return accounts(school)[provider]
}
export const connectorReady = () =>
  staffOnly() && /^[0-9a-f]{64}$/i.test(process.env.TC_CONNECTOR_KEY ?? '')
export function accounts(school: string): Partial<Record<Provider, Account>> {
  const path = join(home, school + '.providers')
  if (!existsSync(path)) return {}
  const bytes = readFileSync(path)
  const cipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(process.env.TC_CONNECTOR_KEY!, 'hex'),
    bytes.subarray(0, 12),
  )
  cipher.setAAD(Buffer.from(school))
  cipher.setAuthTag(bytes.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString())
}

export function saveAccount(school: string, provider: Provider, c: Account) {
  if (!connectorReady())
    throw invalid('Enable staff mode and supply a 32-byte hex TC_CONNECTOR_KEY on the server.')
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
      !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/api\/hooks\/(maple|cedar)\/(Twilio|Exotel)$/i.test(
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
  const cfg = { ...accounts(school), [provider]: c }
  const iv = randomBytes(12)
  const cipher = createCipheriv(
    'aes-256-gcm',
    Buffer.from(process.env.TC_CONNECTOR_KEY!, 'hex'),
    iv,
  )
  cipher.setAAD(Buffer.from(school))
  const body = Buffer.concat([cipher.update(JSON.stringify(cfg)), cipher.final()])
  const path = join(home, school + '.providers')
  const temp = path + '.' + randomBytes(8).toString('hex')
  writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), body]), { mode: 0o600, flag: 'wx' })
  renameSync(temp, path)
}

// Email goes through Outlook only when it is configured for live use and Gmail is not.
export const mailProvider = (school: string): 'Gmail' | 'Outlook' =>
  account(school, 'Outlook') && !account(school, 'Gmail') ? 'Outlook' : 'Gmail'
