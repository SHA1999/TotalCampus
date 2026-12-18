import { type Provider, providers } from '@campus/contracts'
import { home } from '@campus/database'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createDecipheriv } from 'node:crypto'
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
  const path = join(home, school + '.providers')
  if (!existsSync(path)) return
  const bytes = readFileSync(path)
  const cipher = createDecipheriv(
    'aes-256-gcm',
    Buffer.from(process.env.TC_CONNECTOR_KEY, 'hex'),
    bytes.subarray(0, 12),
  )
  cipher.setAAD(Buffer.from(school))
  cipher.setAuthTag(bytes.subarray(12, 28))
  return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString())[
    provider
  ]
}
