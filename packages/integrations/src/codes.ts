import { type Account, fetchFixed, basic } from './http'
import { sendMsg91 } from './msg91'

// A one-time sign-in or reset code for an Indian mobile number.
export type CodeMessage = { to: string; text: string; code: string }
export type CodeDelivery = { channel: 'Sandbox' | 'Twilio SMS' | 'MSG91 SMS'; preview?: string }

// The SMS service the school chose, when it is live.
export type CodeRoute =
  | { provider: 'Twilio'; account: Account }
  | { provider: 'MSG91'; account: Account; template: string }

// The sandbox keeps the last few messages in memory and delivers nothing.
const outbox: (CodeMessage & { at: number })[] = []
export const sandboxOutbox = () => outbox.slice()

export async function sendCode(message: CodeMessage, route?: CodeRoute): Promise<CodeDelivery> {
  if (!/^[6-9]\d{9}$/.test(message.to)) throw Error('Invalid mobile number')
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
