import { randomUUID } from 'node:crypto'
import { type Account, fetchFixed, basic } from './http'
import { sendMsg91 } from './msg91'
import { sendNotification } from './notify'
import { type MailPage } from './page'

// A one-time sign-in or reset code. `to` is an Indian mobile number, or empty when only `email` is known.
export type CodeMessage = {
  to: string
  email?: string
  subject: string
  text: string
  code: string
  // The designed version, for a code that goes by email.
  page?: MailPage
}
export type CodeDelivery = {
  channel: 'Sandbox' | 'Twilio SMS' | 'MSG91 SMS' | 'Gmail' | 'Outlook'
  preview?: string
}

// The service that carries the code, when it is live.
export type CodeRoute =
  | { provider: 'Twilio'; account: Account }
  | { provider: 'MSG91'; account: Account; template: string }
  | { provider: 'Gmail' | 'Outlook'; account: Account }

// The sandbox keeps the last few messages in memory and delivers nothing.
const outbox: (CodeMessage & { at: number })[] = []
export const sandboxOutbox = () => outbox.slice()

export async function sendCode(message: CodeMessage, route?: CodeRoute): Promise<CodeDelivery> {
  if (route?.provider === 'Gmail' || route?.provider === 'Outlook') {
    if (!message.email) throw Error('Missing email address')
    await sendNotification(
      {
        id: randomUUID(),
        channel: 'Email',
        destination: message.email,
        subject: message.subject,
        body: message.text,
        page: message.page,
      },
      route.provider,
      route.account,
    )
    return { channel: route.provider }
  }
  if (route && !/^[6-9]\d{9}$/.test(message.to)) throw Error('Invalid mobile number')
  if (route?.provider === 'MSG91') {
    await sendMsg91(message.to, route.template, { code: message.code }, route.account)
    return { channel: 'MSG91 SMS' }
  }
  const live = route?.account
  if (live?.sid && live.token && live.from) {
    await fetchFixed('https://api.twilio.com/2010-04-01/Accounts/' + live.sid + '/Messages.json', {
      method: 'POST',
      headers: { Authorization: basic(live.sid, live.token) },
      body: new URLSearchParams({ From: live.from, To: '+91' + message.to, Body: message.text }),
    })
    return { channel: 'Twilio SMS' }
  }
  outbox.push({ ...message, at: Date.now() })
  if (outbox.length > 20) outbox.shift()
  return { channel: 'Sandbox', preview: message.text }
}
