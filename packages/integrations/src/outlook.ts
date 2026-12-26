import { randomUUID } from 'node:crypto'
import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed } from './http'
import { automatic, returnedMail, wantsNoAnswer, type Fresh, type Mail } from './mail'
import { type MailFile, type MailPage } from './page'

// Microsoft 365 mail through Microsoft Graph, with a delegated refresh token for the school mailbox.
export async function microsoft(c: Account) {
  if (!/^[\w.-]{1,100}$/.test(c.tenant)) throw Error('Invalid tenant')
  const r = await fetchFixed(
    'https://login.microsoftonline.com/' + c.tenant + '/oauth2/v2.0/token',
    {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: c.clientId,
        client_secret: c.clientSecret,
        refresh_token: c.refreshToken,
        scope: 'offline_access Mail.Send Mail.Read',
      }),
    },
  )
  const { access_token } = await r.json()
  if (!access_token) throw Error('Missing token')
  return { Authorization: 'Bearer ' + access_token }
}
const graph = 'https://graph.microsoft.com/v1.0/me'
export async function sendOutlook(
  item: Interaction,
  c: Account,
  page?: MailPage,
  files: MailFile[] = [],
  automatic = false,
) {
  const attachments = [
    ...(page?.images ?? []).map(({ name, png }) => ({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: name + '.png',
      contentType: 'image/png',
      contentId: name,
      isInline: true,
      contentBytes: png.toString('base64'),
    })),
    ...files.map(({ name, kind, bytes }) => ({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name,
      contentType: kind,
      isInline: false,
      contentBytes: bytes.toString('base64'),
    })),
  ]
  await fetchFixed(graph + '/sendMail', {
    method: 'POST',
    headers: { ...(await microsoft(c)), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        subject: item.subject,
        // Outlook makes its own plain text copy of a designed email.
        body: page
          ? { contentType: 'HTML', content: page.html }
          : { contentType: 'Text', content: item.body },
        // Graph lets a sender add only headers that start with x-.
        internetMessageHeaders: automatic
          ? [{ name: 'X-Auto-Response-Suppress', value: 'All' }]
          : undefined,
        toRecipients: [{ emailAddress: { address: item.destination } }],
        attachments: attachments.length ? attachments : undefined,
      },
      saveToSentItems: true,
    }),
  })
  // Graph accepts the mail without returning an id, so the receipt is our own.
  return 'outlook-' + randomUUID()
}
export async function pullOutlook(c: Account, fresh: Fresh): Promise<Mail[]> {
  const since = new Date(Date.now() - 7 * 86400000).toISOString()
  const r = await fetchFixed(
    graph +
      '/mailFolders/inbox/messages?$top=50&$select=id,from,subject,body,bodyPreview,receivedDateTime,internetMessageHeaders&$filter=' +
      encodeURIComponent('receivedDateTime ge ' + since),
    { headers: { ...(await microsoft(c)), Prefer: 'outlook.body-content-type="text"' } },
  )
  const list = ((await r.json()).value ?? []) as {
    id: string
    from?: { emailAddress?: { address?: string; name?: string } }
    subject?: string
    body?: { content?: string }
    bodyPreview?: string
    receivedDateTime?: string
    internetMessageHeaders?: { name: string; value: string }[]
  }[]
  const wanted = new Set(await fresh(list.map((m) => String(m.id))))
  return list
    .filter((m) => wanted.has(String(m.id)))
    .map((m) => {
      const from = String(m.from?.emailAddress?.address ?? '').toLowerCase()
      const header = (name: string) =>
        m.internetMessageHeaders?.find((h) => h.name.toLowerCase() === name)?.value ?? ''
      const text = String(m.body?.content || m.bodyPreview || '')
      const returned = returnedMail(from, String(m.subject ?? ''), '', text)
      return {
        id: String(m.id),
        from,
        name: String(m.from?.emailAddress?.name ?? '').trim(),
        subject: String(m.subject ?? '').slice(0, 200),
        body: text.slice(0, 4000),
        received: m.receivedDateTime ?? new Date().toISOString(),
        automatic: !!returned || automatic(from, header),
        ...(returned ? { returned } : {}),
        ...(wantsNoAnswer(header) ? { unanswerable: true as const } : {}),
      }
    })
}
