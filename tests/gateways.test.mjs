import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import test from 'node:test'
import { gatewayConnect } from '../packages/contracts/dist/index.js'
import { cashfree, checkGateway, razorpay, Refused } from '../packages/integrations/dist/index.js'

const keys = { mode: 'Test', appId: 'TEST430329ae80e0f32e', secret: 'sample-cashfree-secret' }
async function answering(reply, step) {
  const native = globalThis.fetch
  const sent = []
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), headers: init.headers, body: init.body && JSON.parse(init.body) })
    return reply instanceof Response ? reply.clone() : Response.json(reply)
  }
  try {
    return { result: await step(), sent }
  } finally {
    globalThis.fetch = native
  }
}

test('Cashfree orders are in rupees and carry the payer without spelling them out', async () => {
  const { result, sent } = await answering(
    { order_id: 'order-1', payment_session_id: 'session_abc' },
    () =>
      cashfree(keys).createOrder(1234567, 'order-1', { id: 'maple:priya', phone: '9000000001' }),
  )
  assert.deepEqual(result, { id: 'order-1', session: 'session_abc' })
  const [{ url, headers, body }] = sent
  assert.equal(url, 'https://sandbox.cashfree.com/pg/orders')
  assert.equal(headers['x-client-id'], keys.appId)
  assert.equal(headers['x-api-version'], '2025-01-01')
  assert.equal(body.order_amount, 12345.67)
  assert.equal(body.customer_details.customer_phone, '9000000001')
  assert.match(body.customer_details.customer_id, /^[a-f0-9]{32}$/)
  const real = await answering({ order_id: 'o', payment_session_id: 's' }, () =>
    cashfree({ ...keys, mode: 'Live' }).createOrder(100, 'o', { id: 'x', phone: '9000000001' }),
  )
  assert.equal(real.sent[0].url, 'https://api.cashfree.com/pg/orders')
})

test('Cashfree confirms a payment only when Cashfree itself says it was made', async () => {
  const payment = { cf_payment_id: 1453002795, payment_amount: 500.1, payment_currency: 'INR' }
  const paid = await answering(
    [{ payment_status: 'FAILED' }, { ...payment, payment_status: 'SUCCESS' }],
    () => cashfree(keys).confirm('order-1', { payment: 'made-up', signature: 'made-up' }),
  )
  assert.deepEqual(paid.result, { payment: '1453002795', amount: 50010, currency: 'INR' })
  const waiting = await answering([{ ...payment, payment_status: 'PENDING' }], () =>
    cashfree(keys).confirm('order-1', {}),
  )
  assert.equal(waiting.result, undefined)
})

test('Cashfree webhooks need the signature of the time and the exact body', () => {
  const at = '1746427759733'
  const read = (event, change = {}) => {
    const raw = Buffer.from(JSON.stringify(event))
    const signature = createHmac('sha256', keys.secret)
      .update(at + raw)
      .digest('base64')
    return cashfree(keys).readWebhook(raw, {
      'x-webhook-timestamp': at,
      'x-webhook-signature': signature,
      ...change,
    })
  }
  const paid = {
    type: 'PAYMENT_SUCCESS_WEBHOOK',
    data: {
      order: { order_id: 'order-1' },
      payment: {
        cf_payment_id: 77,
        payment_status: 'SUCCESS',
        payment_amount: 1,
        payment_currency: 'INR',
      },
    },
  }
  const heard = read(paid)
  assert.deepEqual(heard.event, {
    kind: 'PAYMENT_SUCCESS_WEBHOOK',
    type: 'paid',
    order: 'order-1',
    payment: '77',
    amount: 100,
    currency: 'INR',
  })
  // Sent again at another time, it is still the same event.
  assert.equal(read({ ...paid, event_time: 'later' }).id, heard.id)
  assert.equal(read(paid, { 'x-webhook-timestamp': '1746427759734' }), undefined)
  assert.equal(read(paid, { 'x-webhook-signature': 'AAAA' }), undefined)
  assert.equal(read(paid, { 'x-webhook-signature': undefined }), undefined)
  const refund = (refund_status) =>
    read({ type: 'REFUND_STATUS_WEBHOOK', data: { refund: { refund_id: 'r1', refund_status } } })
  assert.deepEqual(refund('SUCCESS').event, {
    kind: 'REFUND_STATUS_WEBHOOK',
    type: 'refund',
    refund: 'r1',
    done: true,
  })
  assert.equal(refund('CANCELLED').event.done, false)
  assert.equal(refund('PENDING').event.type, 'other')
})

test('Razorpay knows its live keys from its test keys', () => {
  const key = (keyId) =>
    razorpay({ keyId, keySecret: 'secretsecret', webhookSecret: 'secretsecret' })
  assert.equal(key('rzp_live_abc123DEF').live, true)
  assert.equal(key('rzp_test_abc123DEF').live, false)
  assert.equal(key('rzp_live_abc123DEF').keyId, 'rzp_live_abc123DEF')
})

test('Keys are tried before they are kept', async () => {
  const check = (status, provider, c) => () =>
    answering(Response.json({}, { status }), () => checkGateway(provider, c))
  const own = { keyId: 'rzp_live_abc123DEF', keySecret: 'secretsecret', webhookSecret: 'x' }
  await check(200, 'Razorpay', own)()
  await assert.rejects(check(401, 'Razorpay', own), Refused)
  // Cashfree has no such order, so the keys themselves were accepted.
  await check(404, 'Cashfree', keys)()
  await assert.rejects(check(401, 'Cashfree', keys), Refused)
  await assert.rejects(check(500, 'Cashfree', keys), (err) => !(err instanceof Refused))
  const typed = (x) => gatewayConnect.safeParse(x).success
  assert.ok(typed({ provider: 'Cashfree', ...keys }))
  assert.ok(!typed({ provider: 'Cashfree', ...keys, mode: 'Real' }))
  assert.ok(!typed({ provider: 'Razorpay', ...own, webhookSecret: 'secretsecret', keyId: 'abc' }))
  assert.ok(!typed({ provider: 'Paytm', ...keys }))
})
