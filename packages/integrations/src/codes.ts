import { type Account, fetchFixed, basic } from './http'

// A one-time sign-in or reset code for an Indian mobile number.
export type CodeMessage = { to: string; text: string }
export type CodeDelivery = { channel: 'Sandbox' | 'Twilio SMS'; preview?: string }

// The sandbox keeps the last few messages in memory and delivers nothing.
const outbox: (CodeMessage & { at: number })[] = []
export const sandboxOutbox = () => outbox.slice()

export async function sendCode(message: CodeMessage, live?: Account): Promise<CodeDelivery> {
  if (!/^[6-9]\d{9}$/.test(message.to)) throw Error('Invalid mobile number')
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
