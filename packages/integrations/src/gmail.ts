import { randomUUID } from 'node:crypto'
import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed } from './http'
import { automatic, returnedMail, wantsNoAnswer, type Fresh, type Mail } from './mail'
import { type MailFile, type MailPage } from './page'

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
const mailbox = 'https://gmail.googleapis.com/gmail/v1/users/me'
const gmail = mailbox + '/messages'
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
function content(body: string, page?: MailPage, files: MailFile[] = []) {
  const message = words(body, page)
  if (!files.length) return message
  return several('mixed', [
    message,
    ...files.map(({ name, kind, bytes }) => {
      const safe = name.replace(/[^\w. -]/g, '_')
      return part(
        [
          `Content-Type: ${kind}; name="${safe}"`,
          'Content-Transfer-Encoding: base64',
          `Content-Disposition: attachment; filename="${safe}"`,
        ],
        base64(bytes),
      )
    }),
  ])
}
function words(body: string, page?: MailPage) {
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
// Gmail shows its account name as the sender unless the email carries one with the mailbox's own address.
const owners = new Map<string, string>()
async function sender(name: string, c: Account, headers: Record<string, string>) {
  try {
    let address = owners.get(c.refreshToken)
    if (!address) {
      const r = await fetchFixed(mailbox + '/profile', { headers })
      address = String((await r.json()).emailAddress ?? '')
      if (!/^[^\s<>@",]+@[^\s<>@",]+$/.test(address)) return []
      owners.set(c.refreshToken, address)
    }
    // An encoded word holds at most 75 characters, so a long name takes several.
    const words =
      name
        .replace(/\s+/g, ' ')
        .trim()
        .match(/.{1,14}/gsu) ?? []
    const shown = words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ')
    return shown ? [`From: ${shown} <${address}>`] : []
  } catch {
    // The account's own name is better than no email.
    return []
  }
}
// `automatic` tells other mail systems that nobody wrote this, so that they do not answer it.
export async function sendGmail(
  item: Interaction,
  c: Account,
  page?: MailPage,
  files?: MailFile[],
  automatic = false,
) {
  const headers = await google(c)
  const raw = Buffer.from(
    [
      ...(page ? await sender(page.sender, c, headers) : []),
      'To: ' + item.destination,
      ...(automatic ? ['Auto-Submitted: auto-replied', 'X-Auto-Response-Suppress: All'] : []),
      'Subject: =?UTF-8?B?' + Buffer.from(item.subject).toString('base64') + '?=',
      'MIME-Version: 1.0',
      content(item.body, page, files),
    ].join('\r\n'),
  ).toString('base64url')
  const r = await fetchFixed(gmail + '/send', {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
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
// All text of a message, including the report inside a "not delivered" notice.
const allText = (p: Part): string =>
  [
    p.mimeType === 'text/plain' && p.body?.data
      ? Buffer.from(p.body.data, 'base64url').toString()
      : '',
    ...(p.parts ?? []).map(allText),
  ].join('\n')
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
    const returned = returnedMail(
      email,
      header('subject'),
      header('x-failed-recipients'),
      allText(p),
    )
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
      automatic: !!returned || automatic(email, header),
      thread: mail.threadId ? String(mail.threadId) : undefined,
      returned,
      ...(wantsNoAnswer(header) || mail.labelIds?.includes('SENT')
        ? { unanswerable: true as const }
        : {}),
    })
  }
  return result
}
