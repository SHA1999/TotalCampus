import { type Interaction } from '@campus/contracts'
import { type Account, fetchFixed, basic } from './http'

export async function sendTwilio(item: Interaction, c: Account) {
  const to = '+91' + item.destination
  const callback = c.callback + '/' + item.id
  const record = item.subject === 'Record'
  const r = await fetchFixed(
    'https://api.twilio.com/2010-04-01/Accounts/' + c.sid + '/Calls.json',
    {
      method: 'POST',
      headers: { Authorization: basic(c.sid, c.token) },
      body: new URLSearchParams({
        From: c.from,
        To: c.agent,
        Twiml:
          '<Response><Dial callerId="' +
          c.from +
          '"' +
          (record
            ? ' record="record-from-answer-dual" recordingStatusCallback="' + callback + '"'
            : '') +
          '>' +
          to +
          '</Dial></Response>',
        StatusCallback: callback,
        StatusCallbackEvent: 'completed',
      }),
    },
  )
  return (await r.json()).sid
}
