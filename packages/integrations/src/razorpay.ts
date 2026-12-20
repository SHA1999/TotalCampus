import { createHmac, randomBytes } from 'node:crypto'
import { basic, fetchFixed, type Account } from './http'
import { equal } from './verification'

// One interface for the live Razorpay API and the local sandbox, so both run the same
// order, signature, webhook and refund checks.
export type Gateway = {
  name: 'Razorpay' | 'Sandbox'
  keyId: string
  createOrder(amount: number, receipt: string): Promise<{ id: string }>
  refund(payment: string, amount: number, receipt: string): Promise<{ id: string; status: string }>
  // Razorpay Checkout returns this signature to the browser after a payment.
  verifyCheckout(order: string, payment: string, signature: string): boolean
  verifyWebhook(raw: Buffer, signature: string): boolean
}

const hmac = (secret: string, body: string | Buffer) =>
  createHmac('sha256', secret).update(body).digest('hex')
const api = 'https://api.razorpay.com/v1/'

// Test-mode keys only (rzp_test_…) until the school's finance owner approves live use.
export function razorpay(c: Account): Gateway {
  const auth = basic(c.keyId, c.keySecret)
  const send = async (path: string, body: unknown) =>
    (await (
      await fetchFixed(api + path, {
        method: 'POST',
        headers: { Authorization: auth, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
    ).json()) as { id: string; status: string }
  return {
    name: 'Razorpay',
    keyId: c.keyId,
    createOrder: (amount, receipt) => send('orders', { amount, currency: 'INR', receipt }),
    refund: (payment, amount, receipt) =>
      send('payments/' + encodeURIComponent(payment) + '/refund', { amount, receipt }),
    verifyCheckout: (order, payment, signature) =>
      equal(hmac(c.keySecret, order + '|' + payment), signature),
    verifyWebhook: (raw, signature) => equal(hmac(c.webhookSecret, raw), signature),
  }
}

// A local stand-in for Razorpay test mode. Nothing leaves the machine and no money moves.
// It signs with a key kept beside the demo database, so callbacks are verified the same way.
export function sandbox(secret: string): Gateway {
  const id = (prefix: string) => prefix + '_sbx' + randomBytes(9).toString('hex')
  return {
    name: 'Sandbox',
    keyId: 'rzp_test_sandbox',
    createOrder: async () => ({ id: id('order') }),
    refund: async () => ({ id: id('rfnd'), status: 'processed' }),
    verifyCheckout: (order, payment, signature) =>
      equal(hmac(secret, order + '|' + payment), signature),
    verifyWebhook: (raw, signature) => equal(hmac(secret, raw), signature),
  }
}

// What the sandbox checkout returns to the browser after a successful test payment.
export function sandboxCheckout(secret: string, order: string) {
  const payment = 'pay_sbx' + randomBytes(9).toString('hex')
  return { payment, signature: hmac(secret, order + '|' + payment) }
}
export const signSandbox = (secret: string, body: string) => hmac(secret, body)
