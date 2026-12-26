import { createHmac, randomBytes } from 'node:crypto'
import { basic, fetchFixed, type Account } from './http'
import { equal } from './verification'
import { header, text, type Gateway, type GatewayEvent } from './gateway'

const hmac = (secret: string, body: string | Buffer) =>
  createHmac('sha256', secret).update(body).digest('hex')
const api = 'https://api.razorpay.com/v1/'

type Entity = Record<string, unknown>
export function razorpayEvent(body: unknown): GatewayEvent {
  const { event, payload } = (body ?? {}) as {
    event?: unknown
    payload?: { payment?: { entity?: Entity }; refund?: { entity?: Entity } }
  }
  const kind = text(event) || 'unknown'
  const payment = payload?.payment?.entity ?? {}
  const refund = payload?.refund?.entity ?? {}
  const order = text(payment.order_id)
  if ((kind === 'payment.captured' || kind === 'order.paid') && order)
    return {
      kind,
      type: 'paid',
      order,
      payment: text(payment.id),
      amount: Number(payment.amount),
      currency: text(payment.currency),
    }
  if (kind === 'payment.failed' && order)
    return { kind, type: 'failed', order, reason: text(payment.error_description) }
  if ((kind === 'refund.processed' || kind === 'refund.failed') && text(refund.id))
    return { kind, type: 'refund', refund: text(refund.id), done: kind === 'refund.processed' }
  return { kind, type: 'other' }
}
// Razorpay signs a webhook over its body alone, and numbers each event in a header.
const readWebhook =
  (secret: string): Gateway['readWebhook'] =>
  (raw, headers) =>
    equal(hmac(secret, raw), header(headers, 'x-razorpay-signature'))
      ? {
          id: header(headers, 'x-razorpay-event-id'),
          event: razorpayEvent(JSON.parse(raw.toString('utf8'))),
        }
      : undefined
// Razorpay Checkout returns a signature to the browser after a payment.
const confirm =
  (secret: string): Gateway['confirm'] =>
  async (order, { payment, signature }) =>
    payment &&
    /^pay_[A-Za-z0-9]{6,40}$/.test(payment) &&
    equal(hmac(secret, order + '|' + payment), signature ?? '')
      ? { payment }
      : undefined

export function razorpay(c: Account): Gateway {
  const send = async (path: string, body: unknown) =>
    (await (
      await fetchFixed(api + path, {
        method: 'POST',
        headers: {
          Authorization: basic(c.keyId, c.keySecret),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      })
    ).json()) as { id: string; status: string }
  return {
    name: 'Razorpay',
    keyId: c.keyId,
    live: c.keyId.startsWith('rzp_live_'),
    createOrder: async (amount, receipt) => ({
      id: (await send('orders', { amount, currency: 'INR', receipt })).id,
    }),
    refund: async ({ payment, amount, receipt }) => {
      const made = await send('payments/' + encodeURIComponent(payment) + '/refund', {
        amount,
        receipt,
      })
      return { id: made.id, status: made.status === 'processed' ? 'processed' : 'pending' }
    },
    confirm: confirm(c.keySecret),
    readWebhook: readWebhook(c.webhookSecret),
  }
}

// A practice checkout. Nothing leaves the server and no money moves.
// It signs with a key kept beside the database, so callbacks are verified the same way.
export function sandbox(secret: string): Gateway {
  const id = (prefix: string) => prefix + '_sbx' + randomBytes(9).toString('hex')
  return {
    name: 'Sandbox',
    keyId: 'rzp_test_sandbox',
    live: false,
    createOrder: async () => ({ id: id('order') }),
    refund: async () => ({ id: id('rfnd'), status: 'processed' }),
    confirm: confirm(secret),
    readWebhook: readWebhook(secret),
  }
}

// What the sandbox checkout returns to the browser after a successful test payment.
export function sandboxCheckout(secret: string, order: string) {
  const payment = 'pay_sbx' + randomBytes(9).toString('hex')
  return { payment, signature: hmac(secret, order + '|' + payment) }
}
