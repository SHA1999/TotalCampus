import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed } from './http'

// A template with variables takes them by name, so its names must match the ones passed here.
export async function sendWhatsApp(
  item: Interaction,
  c: Account,
  values: Record<string, string> = {},
) {
  const parameters = Object.entries(values).map(([name, text]) => ({
    type: 'text',
    parameter_name: name,
    text,
  }))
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
              template: {
                name: item.subject,
                language: { code: c.language || 'en' },
                ...(parameters.length ? { components: [{ type: 'body', parameters }] } : {}),
              },
            }
          : { type: 'text', text: { body: item.body } }),
      }),
    },
  )
  return (await r.json()).messages[0].id
}
