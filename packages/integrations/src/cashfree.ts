import { createHash, createHmac, randomUUID } from 'node:crypto'
import { fetchFixed, type Account } from './http'
import { equal } from './verification'
import { header, text, type Gateway, type GatewayEvent } from './gateway'

// Cashfree Payments, API version 2025-01-01. Amounts there are rupees.
const version = '2025-01-01'
export const cashfreeAddress = (mode: string) =>
  mode === 'Live' ? 'https://api.cashfree.com/pg/' : 'https://sandbox.cashfree.com/pg/'
export const cashfreeHeaders = (c: Account) => ({
  'x-api-version': version,
  'x-client-id': c.appId,
  'x-client-secret': c.secret,
  'Content-Type': 'application/json',
})
const paise = (rupees: unknown) => Math.round(Number(rupees) * 100)

type Part = Record<string, unknown>
export function cashfreeEvent(body: unknown): GatewayEvent {
  const { type, data } = (body ?? {}) as {
    type?: unknown
    data?: { order?: Part; payment?: Part; refund?: Part }
  }
  const kind = text(type) || 'unknown'
  const order = text(data?.order?.order_id)
  const payment = data?.payment ?? {}
  const refund = data?.refund ?? {}
  if (kind === 'PAYMENT_SUCCESS_WEBHOOK' && order && payment.payment_status === 'SUCCESS')
    return {
      kind,
      type: 'paid',
      order,
      payment: text(payment.cf_payment_id),
      amount: paise(payment.payment_amount),
      currency: text(payment.payment_currency),
    }
  if (kind === 'PAYMENT_FAILED_WEBHOOK' && order)
    return { kind, type: 'failed', order, reason: text(payment.payment_message) }
  const status = text(refund.refund_status)
  // A refund that is still on its way says so, and another event follows.
  if (
    kind === 'REFUND_STATUS_WEBHOOK' &&
    text(refund.refund_id) &&
    ['SUCCESS', 'CANCELLED', 'FAILED'].includes(status)
  )
    return { kind, type: 'refund', refund: text(refund.refund_id), done: status === 'SUCCESS' }
  return { kind, type: 'other' }
}

export function cashfree(c: Account): Gateway {
  const ask = async (path: string, body?: unknown, once?: string) =>
    (
      await fetchFixed(cashfreeAddress(c.mode) + path, {
        method: body ? 'POST' : 'GET',
        headers: { ...cashfreeHeaders(c), ...(once ? { 'x-idempotency-key': once } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
    ).json() as Promise<unknown>
  return {
    name: 'Cashfree',
    keyId: '',
    live: c.mode === 'Live',
    async createOrder(amount, receipt, payer) {
      const made = (await ask(
        'orders',
        {
          order_id: receipt,
          order_amount: amount / 100,
          order_currency: 'INR',
          customer_details: {
            // Cashfree takes letters and numbers only.
            customer_id: createHash('sha256')
              .update(payer?.id ?? receipt)
              .digest('hex')
              .slice(0, 32),
            customer_phone: payer?.phone,
          },
        },
        randomUUID(),
      )) as { order_id: string; payment_session_id: string }
      if (!made.payment_session_id) throw Error('Cashfree gave no payment session')
      return { id: made.order_id, session: made.payment_session_id }
    },
    async refund({ order, amount, receipt }) {
      const refundId = receipt.replace(/[^A-Za-z0-9_-]/g, '')
      const made = (await ask('orders/' + encodeURIComponent(order) + '/refunds', {
        refund_id: refundId,
        refund_amount: amount / 100,
      })) as { refund_status?: string }
      return { id: refundId, status: made.refund_status === 'SUCCESS' ? 'processed' : 'pending' }
    },
    // Cashfree gives the browser no signature, so the server asks Cashfree itself.
    async confirm(order) {
      const all = (await ask('orders/' + encodeURIComponent(order) + '/payments')) as Part[]
      const paid = Array.isArray(all) && all.find((p) => p.payment_status === 'SUCCESS')
      return paid
        ? {
            payment: text(paid.cf_payment_id),
            amount: paise(paid.payment_amount),
            currency: text(paid.payment_currency),
          }
        : undefined
    },
    // Signed over the time and the exact bytes of the body, with the secret key of the account.
    readWebhook(raw, headers) {
      const at = header(headers, 'x-webhook-timestamp')
      const signature = createHmac('sha256', c.secret).update(at).update(raw).digest('base64')
      if (!at || !equal(signature, header(headers, 'x-webhook-signature'))) return
      const event = cashfreeEvent(JSON.parse(raw.toString('utf8')))
      // Cashfree sends the same event again until it is accepted. Its content names it.
      const name =
        event.type === 'paid'
          ? [event.kind, event.order, event.payment]
          : event.type === 'refund'
            ? [event.kind, event.refund, event.done]
            : [raw.toString('base64')]
      return { id: createHash('sha256').update(name.join('|')).digest('hex'), event }
    },
  }
}
