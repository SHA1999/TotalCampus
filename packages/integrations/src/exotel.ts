import { type Interaction } from '@campus/contracts'
import { createHmac } from 'node:crypto'
import { type Account, fetchFixed, basic } from './http'

export async function sendExotel(item: Interaction, c: Account) {
  const to = '+91' + item.destination
  const host = c.region === 'in' ? 'api.in.exotel.com' : 'api.exotel.com'
  const r = await fetchFixed('https://' + host + '/v1/Accounts/' + c.sid + '/Calls/connect.json', {
    method: 'POST',
    headers: { Authorization: basic(c.key, c.token) },
    body: new URLSearchParams({
      From: c.agent,
      To: to,
      CallerId: c.from,
      Record: item.subject === 'Record' ? 'true' : 'false',
      StatusCallback:
        c.callback +
        '/' +
        item.id +
        '?proof=' +
        createHmac('sha256', c.secret).update(item.id).digest('hex'),
    }),
  })
  return (await r.json()).Call.Sid
}
