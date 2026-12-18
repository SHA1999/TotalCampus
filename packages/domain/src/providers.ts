import { type Provider, providers, type Interaction } from '@campus/contracts'
import { home } from '@campus/database'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createDecipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto'

export type Account = Record<string, string>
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
const fetchFixed = async (url: string, init: RequestInit = {}) => {
  const r = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (!r.ok) throw Error('Provider rejected the request')
  return r
}
const basic = (a: string, b: string) => 'Basic ' + Buffer.from(a + ':' + b).toString('base64')
async function google(c: Account) {
  const r = await fetchFixed('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: c.clientId,
      client_secret: c.clientSecret,
      refresh_token: c.refreshToken,
    }),
  })
  const { access_token } = await r.json()
  if (!access_token) throw Error('Missing token')
  return { Authorization: 'Bearer ' + access_token }
}
const gmail = 'https://gmail.googleapis.com/gmail/v1/users/me/messages'
export async function deliver(item: Interaction, c: Account) {
  const to = '+91' + item.destination
  switch (item.provider) {
    case 'Gmail': {
      const raw = Buffer.from(
        [
          'To: ' + item.destination,
          'Subject: =?UTF-8?B?' + Buffer.from(item.subject).toString('base64') + '?=',
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset=UTF-8',
          'Content-Transfer-Encoding: base64',
          '',
          Buffer.from(item.body)
            .toString('base64')
            .match(/.{1,76}/g)
            ?.join('\r\n'),
        ].join('\r\n'),
      ).toString('base64url')
      const r = await fetchFixed(gmail + '/send', {
        method: 'POST',
        headers: { ...(await google(c)), 'Content-Type': 'application/json' },
        body: JSON.stringify({ raw }),
      })
      return (await r.json()).id
    }
    case 'WhatsApp': {
      const r = await fetchFixed(
        'https://graph.facebook.com/' + c.version + '/' + c.phoneId + '/messages',
        {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + c.token, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: to.slice(1),
            ...(item.subject
              ? {
                  type: 'template',
                  template: { name: item.subject, language: { code: c.language || 'en' } },
                }
              : { type: 'text', text: { body: item.body } }),
          }),
        },
      )
      return (await r.json()).messages[0].id
    }
    case 'Twilio': {
      const callback = c.callback + '/' + item.id
      const record = item.subject === 'Record'
      const r = await fetchFixed(
        'https://api.twilio.com/2010-04-01/Accounts/' + c.sid + '/Calls.json',
        {
          method: 'POST',
          headers: { Authorization: basic(c.sid, c.token) },
          body: new URLSearchParams({
            From: c.from,
            To: c.agent,
            Twiml:
              '<Response><Dial callerId="' +
              c.from +
              '"' +
              (record
                ? ' record="record-from-answer-dual" recordingStatusCallback="' + callback + '"'
                : '') +
              '>' +
              to +
              '</Dial></Response>',
            StatusCallback: callback,
            StatusCallbackEvent: 'completed',
          }),
        },
      )
      return (await r.json()).sid
    }
    case 'Exotel': {
      const host = c.region === 'in' ? 'api.in.exotel.com' : 'api.exotel.com'
      const r = await fetchFixed(
        'https://' + host + '/v1/Accounts/' + c.sid + '/Calls/connect.json',
        {
          method: 'POST',
          headers: { Authorization: basic(c.key, c.token) },
          body: new URLSearchParams({
            From: c.agent,
            To: to,
            CallerId: c.from,
            Record: item.subject === 'Record' ? 'true' : 'false',
            StatusCallback:
              c.callback +
              '/' +
              item.id +
              '?proof=' +
              createHmac('sha256', c.secret).update(item.id).digest('hex'),
          }),
        },
      )
      return (await r.json()).Call.Sid
    }
    default:
      throw Error('Unknown provider')
  }
}

export const equal = (a: string, b: string) =>
  timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())
export function verifyMeta(c: Account, raw: Buffer, signature: string) {
  return equal('sha256=' + createHmac('sha256', c.appSecret).update(raw).digest('hex'), signature)
}
export function verifyCall(c: Account, provider: string, id: string, body: Account, proof: string) {
  if (provider === 'Exotel')
    return equal(createHmac('sha256', c.secret).update(id).digest('hex'), proof)
  const source =
    c.callback +
    '/' +
    id +
    Object.keys(body)
      .sort()
      .map((k) => k + body[k])
      .join('')
  return equal(createHmac('sha1', c.token).update(source).digest('base64'), proof)
}
export async function recording(c: Account, provider: string, url: string) {
  const u = new URL(url)
  const twilio = provider === 'Twilio'
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    (twilio
      ? u.hostname !== 'api.twilio.com' ||
        !u.pathname.startsWith('/2010-04-01/Accounts/' + c.sid + '/Recordings/')
      : !['recordings.exotel.com', 'recordings.in.exotel.com'].includes(u.hostname))
  )
    throw Error('Invalid recording source')
  const r = await fetchFixed(url, {
    headers: { Authorization: basic(twilio ? c.sid : c.key, c.token) },
  })
  const chunks: Uint8Array[] = []
  let length = 0
  if (!r.body) throw Error('Empty audio')
  const reader = r.body.getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.byteLength
    if (length > 25000000) {
      await reader.cancel()
      throw Error('Recording exceeds size limit')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks)
}
type Part = {
  mimeType: string
  body: { data?: string }
  parts?: Part[]
  headers: { name: string; value: string }[]
}
function plain(p: Part): string {
  if (p.mimeType === 'text/plain' && p.body.data)
    return Buffer.from(p.body.data, 'base64url').toString()
  return p.parts?.map(plain).find(Boolean) || ''
}
export async function pullGmail(c: Account) {
  const headers = await google(c)
  const r = await fetchFixed(gmail + '?maxResults=20&q=in%3Ainbox%20newer_than%3A7d', { headers })
  const list = (await r.json()).messages || []
  const result = []
  for (const { id } of list) {
    const mail = await (
      await fetchFixed(gmail + '/' + encodeURIComponent(id) + '?format=full', { headers })
    ).json()
    const p: Part = mail.payload
    const header = (name: string) =>
      p.headers.find((h) => h.name.toLowerCase() === name)?.value || ''
    const email = header('from').match(/<([^>]+)>/)?.[1] || header('from')
    result.push({
      id: String(id),
      from: email.toLowerCase(),
      subject: header('subject').slice(0, 200),
      body: (plain(p) || mail.snippet || '').slice(0, 4000),
    })
  }
  return result
}
