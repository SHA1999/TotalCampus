// Provide JSON on stdin. No connector credentials are passed as command arguments.
import { createCipheriv, randomBytes } from 'node:crypto'
import { existsSync, writeFileSync, readFileSync, renameSync } from 'node:fs'
import { join, resolve } from 'node:path'
const school = process.argv[2]
const home = resolve(process.env.TC_HOME || '.local/demo')
// The key the app made when the first account was saved, unless the server was given one.
const made = join(home, 'connectors.key')
const key =
  process.env.TC_CONNECTOR_KEY || (existsSync(made) ? readFileSync(made, 'utf8').trim() : '')
if (!/^[a-z][a-z0-9-]{1,29}$/.test(school) || !key || !/^[a-f0-9]{64}$/i.test(key))
  throw Error('Expected school, and a 32-byte hex TC_CONNECTOR_KEY or connectors.key in TC_HOME')
const cfg = JSON.parse(readFileSync(0, 'utf8'))
const keys = {
  Gmail: ['clientId', 'clientSecret', 'refreshToken'],
  WhatsApp: ['phoneId', 'token', 'appSecret', 'verifyToken', 'version'],
  Twilio: ['sid', 'token', 'agent', 'from', 'callback'],
  MSG91: ['authKey', 'reportSecret'],
  Exotel: ['sid', 'key', 'token', 'agent', 'from', 'callback', 'secret', 'region'],
}
for (const [provider, c] of Object.entries(cfg)) {
  if (
    !Object.hasOwn(keys, provider) ||
    keys[provider].some((k) => typeof c[k] !== 'string' || !c[k].trim())
  )
    throw Error('Invalid provider fields')
  if (provider === 'WhatsApp' && (!/^\d+$/.test(c.phoneId) || !/^v\d+\.\d+$/.test(c.version)))
    throw Error('Expected phone ID and graph version')
  if (
    ['Twilio', 'Exotel'].includes(provider) &&
    (!/^https:\/\/[a-z0-9.-]+(?::\d+)?\/api\/hooks\/[a-z][a-z0-9-]{1,29}\/(Twilio|Exotel)$/i.test(
      c.callback,
    ) ||
      !c.callback.endsWith('/' + school + '/' + provider) ||
      !/^[-a-zA-Z0-9_]+$/.test(c.sid) ||
      ![c.agent, c.from].every((n) => /^\+?\d{7,15}$/.test(n)))
  )
    throw Error('Invalid calling configuration')
}
const iv = randomBytes(12)
const cipher = createCipheriv('aes-256-gcm', Buffer.from(key, 'hex'), iv)
cipher.setAAD(Buffer.from(school))
const encrypted = Buffer.concat([cipher.update(JSON.stringify(cfg)), cipher.final()])
const path = join(home, school + '.providers')
const temp = path + '.' + randomBytes(8).toString('hex')
writeFileSync(temp, Buffer.concat([iv, cipher.getAuthTag(), encrypted]), {
  mode: 0o600,
  flag: 'wx',
})
renameSync(temp, path)
console.log('Saved encrypted school provider settings.')
