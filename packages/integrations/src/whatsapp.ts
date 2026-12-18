import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed } from './http'

export async function sendWhatsApp(item: Interaction, c: Account) {
  const to = '+91' + item.destination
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
