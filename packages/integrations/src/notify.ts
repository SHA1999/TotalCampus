import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed, basic } from './http'
import { type MailPage } from './page'
import { sendGmail } from './gmail'
import { sendOutlook } from './outlook'
import { sendWhatsApp } from './whatsapp'
import { sendMsg91 } from './msg91'

export type Outgoing = {
  id: string
  channel: 'Email' | 'SMS' | 'WhatsApp'
  destination: string
  subject: string
  body: string
  // Approved wording kept by the provider, and the values it needs by name.
  template?: string
  values?: Record<string, string>
  // The designed version of an email.
  page?: MailPage
  // An answer that no person wrote.
  automatic?: true
}
export type MessageProvider = 'Gmail' | 'Outlook' | 'WhatsApp' | 'MSG91' | 'Twilio'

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

// Returns the provider's message ID. Throws Refused when the provider says no, Busy when it asks to
// wait, and any other error when the answer is unclear.
export async function sendNotification(item: Outgoing, provider: MessageProvider, c: Account) {
  const shaped = {
    ...item,
    lead: '',
    actor: 'worker',
    direction: 'Outbound',
  } as unknown as Interaction
  switch (provider) {
    case 'Gmail':
      return sendGmail(shaped, c, item.page, undefined, item.automatic)
    case 'Outlook':
      return sendOutlook(shaped, c, item.page, undefined, item.automatic)
    case 'MSG91':
      return sendMsg91(item.destination, item.template ?? '', item.values ?? {}, c)
    case 'Twilio':
      return sendTwilioSms(item, c)
    case 'WhatsApp':
      // Plain text reaches a family only within 24 hours of their last message. A template always can.
      return sendWhatsApp({ ...shaped, subject: item.template ?? '' }, c, item.values)
    default:
      throw Error('Unknown provider')
  }
}
