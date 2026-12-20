import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed, basic } from './http'
import { sendGmail } from './gmail'
import { sendWhatsApp } from './whatsapp'

export type Outgoing = {
  id: string
  channel: 'Email' | 'SMS' | 'WhatsApp'
  destination: string
  subject: string
  body: string
}
// The connector each outside channel uses. SMS goes through the Twilio account saved for calls.
export const notificationProviders = {
  Email: 'Gmail',
  SMS: 'Twilio',
  WhatsApp: 'WhatsApp',
} as const

// Indian mobile numbers are stored as ten digits.
const mobile = (n: string) => (/^\d{10}$/.test(n) ? '+91' + n : n)

export async function sendTwilioSms(item: Outgoing, c: Account) {
  const r = await fetchFixed(
    'https://api.twilio.com/2010-04-01/Accounts/' + c.sid + '/Messages.json',
    {
      method: 'POST',
      headers: { Authorization: basic(c.sid, c.token) },
      body: new URLSearchParams({ From: c.from, To: mobile(item.destination), Body: item.body }),
    },
  )
  return (await r.json()).sid as string
}

// Returns the provider's message ID. Throws when the provider refuses or the answer is unclear.
export async function sendNotification(item: Outgoing, c: Account) {
  const shaped = {
    ...item,
    lead: '',
    actor: 'worker',
    direction: 'Outbound',
  } as unknown as Interaction
  switch (item.channel) {
    case 'Email':
      return sendGmail(shaped, c)
    case 'SMS':
      return sendTwilioSms(item, c)
    case 'WhatsApp':
      // A plain text message. Outside the 24-hour window Meta requires an approved template instead.
      return sendWhatsApp({ ...shaped, subject: '' }, c)
    default:
      throw Error('Unknown channel')
  }
}
