import { randomUUID } from 'node:crypto'
import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed } from './http'
import { automatic, type Fresh, type Mail } from './mail'
import { type MailPage } from './page'

export async function google(c: Account) {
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
const base64 = (bytes: string | Buffer) =>
  Buffer.from(bytes)
    .toString('base64')
    .match(/.{1,76}/g)
    ?.join('\r\n') ?? ''
const part = (headers: string[], body: string) => [...headers, '', body].join('\r\n')
const text = (kind: 'plain' | 'html', body: string) =>
  part(
    [`Content-Type: text/${kind}; charset=UTF-8`, 'Content-Transfer-Encoding: base64'],
    base64(body),
  )
function several(kind: string, parts: string[]) {
  const edge = 'campus-' + randomUUID()
  const between = parts.map((p) => `--${edge}\r\n${p}\r\n`).join('')
  return part([`Content-Type: multipart/${kind}; boundary="${edge}"`], between + `--${edge}--`)
}
// Plain text alone, or plain text and the designed page, with its pictures inside the message.
function content(body: string, page?: MailPage) {
  if (!page) return text('plain', body)
  const html = text('html', page.html)
  const pictures = page.images.map(({ name, png }) =>
    part(
      [
        `Content-Type: image/png; name="${name}.png"`,
        'Content-Transfer-Encoding: base64',
        `Content-ID: <${name}>`,
        `Content-Disposition: inline; filename="${name}.png"`,
      ],
      base64(png),
    ),
  )
  return several('alternative', [
    text('plain', body),
    pictures.length ? several('related', [html, ...pictures]) : html,
  ])
}
export async function sendGmail(item: Interaction, c: Account, page?: MailPage) {
  const raw = Buffer.from(
    [
      'To: ' + item.destination,
      'Subject: =?UTF-8?B?' + Buffer.from(item.subject).toString('base64') + '?=',
      'MIME-Version: 1.0',
      content(item.body, page),
    ].join('\r\n'),
  ).toString('base64url')
  const r = await fetchFixed(gmail + '/send', {
    method: 'POST',
    headers: { ...(await google(c)), 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw }),
  })
  return (await r.json()).id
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
// Reads up to 20 inbox messages of the last week that `fresh` does not know, oldest first.
export async function pullGmail(c: Account, fresh: Fresh): Promise<Mail[]> {
  const headers = await google(c)
  const r = await fetchFixed(gmail + '?maxResults=200&q=in%3Ainbox%20newer_than%3A7d', { headers })
  const list = ((await r.json()).messages || []) as { id: string }[]
  const ids = await fresh(list.map((m) => String(m.id)))
  const result = []
  for (const id of ids.slice(-20).reverse()) {
    const mail = await (
      await fetchFixed(gmail + '/' + encodeURIComponent(id) + '?format=full', { headers })
    ).json()
    const p: Part = mail.payload
    const header = (name: string) =>
      p.headers.find((h) => h.name.toLowerCase() === name)?.value || ''
    const email = (header('from').match(/<([^>]+)>/)?.[1] || header('from')).trim().toLowerCase()
    result.push({
      id: String(id),
      from: email,
      name: header('from')
        .replace(/<[^>]*>/, '')
        .replace(/"/g, '')
        .trim(),
      subject: header('subject').slice(0, 200),
      body: (plain(p) || mail.snippet || '').slice(0, 4000),
      received: new Date(Number(mail.internalDate) || Date.now()).toISOString(),
      automatic: automatic(email, header),
    })
  }
  return result
}
