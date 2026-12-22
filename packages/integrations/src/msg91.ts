import { Busy, Refused, reason, fetchFixed, type Account } from './http'

// MSG91 sends wording approved in advance. Its template names each variable, and the values are sent by name.
// Reference: https://control.msg91.com/apidoc/textsms/send-sms-flow.php
export async function sendMsg91(
  to: string,
  template: string,
  values: Record<string, string>,
  c: Account,
) {
  const r = await fetchFixed('https://control.msg91.com/api/v5/flow', {
    method: 'POST',
    headers: { authkey: c.authKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      template_id: template,
      short_url: '0',
      recipients: [{ ...values, mobiles: '91' + to }],
    }),
  })
  // MSG91 answers 200 even when it refuses, and puts the outcome in the body.
  const body = (await r.json()) as { type?: string; message?: string }
  if (body.type === 'success' && body.message) return body.message
  if (body.type === 'error') {
    const why = reason(body.message)
    if (/limit|too many/i.test(why)) throw new Busy(why)
    throw new Refused(why || 'MSG91 rejected the message')
  }
  throw Error('Unclear answer')
}

export type SmsReport = { id: string; status: 'Delivered' | 'Failed'; reason: string }
// Delivery reports arrive one per number, alone or in a list. Codes other than these are still on their way.
export function readMsg91(body: unknown): SmsReport[] {
  return (Array.isArray(body) ? body : [body]).slice(0, 100).flatMap((x) => {
    const row = (x ?? {}) as Record<string, unknown>
    const code = String(row.status ?? row.event ?? '').toLowerCase()
    const name = String(row.eventName ?? '').toLowerCase()
    const status =
      code === '1' || code === 'delivered' || name === 'delivered'
        ? ('Delivered' as const)
        : ['2', '9', '16', '17', '20', '25', 'failed', 'rejected'].includes(code) ||
            ['failed', 'rejected'].includes(name)
          ? ('Failed' as const)
          : undefined
    const id = String(row.requestId ?? '')
    return status && /^[\w-]{1,100}$/.test(id)
      ? [{ id, status, reason: reason(row.failureReason) }]
      : []
  })
}
