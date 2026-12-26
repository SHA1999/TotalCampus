import assert from 'node:assert/strict'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

// Runs after the online fee checks, which leave a parent with open bills at Maple Grove.
export async function paymentTests({ t, call, a, b, parent, db, scoped, sql }) {
  // Loaded here, once TC_HOME names the test's own folder.
  const domain = await import('../packages/domain/dist/index.js')
  const ok = async (promise) => {
    const result = await promise
    assert.ok([200, 201].includes(result.status), JSON.stringify(result.data))
    return result.data
  }
  const fails = async (status, promise, message) => {
    const result = await promise
    assert.equal(result.status, status, JSON.stringify(result.data))
    if (message) assert.match(result.data.message, message)
  }
  const settings = (token) => ok(call('payments/settings', token))
  const choose = async (token, provider) =>
    call('payments/settings', token, { provider, version: (await settings(token)).version })
  await t.test('Each school turns online payment on or off for itself', async () => {
    assert.deepEqual(
      [(await settings(a)).provider, (await settings(b)).provider],
      ['Sandbox', 'Sandbox'],
    )
    const open = await ok(call('portal/payments', parent))
    assert.equal(open.gateway, 'Sandbox')
    for (const path of ['payments/settings']) await fails(403, call(path, parent))
    await fails(403, call('payments/settings', parent, { provider: null, version: 0 }))
    await ok(choose(a, null))
    assert.equal((await settings(a)).provider, null)
    assert.equal((await ok(call('portal/payments', parent))).gateway, null)
    const { rows } = await scoped(db, { school: 'maple', user: 'feeparent' }, (tx) =>
      tx.execute(sql`SELECT bill_id AS id FROM campus.family_open_bills() LIMIT 1`),
    )
    const pay = () =>
      call('portal/payments', parent, { requestId: randomUUID(), bills: [rows[0].id] })
    await fails(409, pay(), /Pay at the school office/)
    // Cedar did not turn anything off.
    assert.equal((await settings(b)).provider, 'Sandbox')
    // Two administrators at once: the second is told.
    await fails(409, call('payments/settings', a, { provider: 'Sandbox', version: 9 }))
    await fails(400, choose(a, 'Razorpay'), /Add the keys/)
    await ok(choose(a, 'Sandbox'))
    await ok(pay())
    // The demo never keeps a key.
    await fails(
      400,
      call('payments/connect', a, {
        provider: 'Cashfree',
        mode: 'Live',
        appId: 'APPID12345',
        secret: 'secretsecret',
      }),
      /demo/,
    )
  })

  await t.test(
    'A real school keeps its own keys, and they never reach another school',
    async () => {
      const native = globalThis.fetch
      const sent = []
      let answer = () => Response.json({}, { status: 500 })
      const as = (school, user) => (step) => scoped(db, { school, user }, step)
      const admin = as('maple', 'staff-maple')
      const other = as('cedar', 'staff-cedar')
      const secret = 'cashfree-' + randomBytes(12).toString('hex')
      const keys = { provider: 'Cashfree', mode: 'Live', appId: 'APPID12345', secret }
      const save = async (run, provider) => {
        const { version } = await run((tx) => domain.paymentSettings(tx))
        return run((tx) => domain.savePaymentSettings(tx, { provider, version }))
      }
      try {
        process.env.TC_STAFF_ONLY = '1'
        process.env.TC_CONNECTOR_KEY = randomBytes(32).toString('hex')
        globalThis.fetch = async (url, init) => {
          sent.push({ url: String(url), init })
          return answer(String(url))
        }
        // In a real school nothing is on until someone chooses. Cedar never did.
        assert.equal((await other((tx) => domain.paymentSettings(tx))).provider, null)
        answer = () => Response.json({}, { status: 401 })
        await assert.rejects(
          domain.connectGateway(admin, 'maple', keys),
          (err) => err.status === 400 && /did not accept/.test(err.message),
        )
        assert.equal(existsSync(join(process.env.TC_HOME, 'maple.payments')), false)
        answer = () => Response.json({}, { status: 404 })
        await domain.connectGateway(admin, 'maple', keys)
        assert.ok(!readFileSync(join(process.env.TC_HOME, 'maple.payments')).includes(secret))
        await save(admin, 'Cashfree')
        const now = await admin((tx) => domain.paymentSettings(tx))
        assert.deepEqual(now.accounts, [{ provider: 'Cashfree', hint: '•••• 2345', live: true }])
        assert.ok(!JSON.stringify(now).includes(secret))
        assert.deepEqual((await other((tx) => domain.paymentSettings(tx))).accounts, [])
        assert.equal(domain.gatewayNamed('cedar', 'Cashfree'), undefined)
        await assert.rejects(save(other, 'Cashfree'), /Add the keys/)

        // A family pays: the order goes to Cashfree, and only Cashfree's answer settles it.
        const family = as('maple', 'feeparent')
        const { rows } = await family((tx) =>
          tx.execute(sql`SELECT bill_id AS id FROM campus.family_open_bills() LIMIT 1`),
        )
        answer = (url) => {
          const { order_id } = JSON.parse(sent.at(-1).init.body)
          assert.equal(url, 'https://api.cashfree.com/pg/orders')
          return Response.json({ order_id, payment_session_id: 'session_x' })
        }
        const start = { requestId: randomUUID(), bills: [String(rows[0].id)] }
        const order = await family((tx) => domain.startFamilyPayment(tx, start))
        assert.deepEqual(
          [order.gateway, order.session, order.live],
          ['Cashfree', 'session_x', true],
        )
        const again = await family((tx) => domain.startFamilyPayment(tx, start))
        assert.deepEqual([again.id, again.session], [order.id, 'session_x'])
        const event = {
          type: 'PAYMENT_SUCCESS_WEBHOOK',
          data: {
            order: { order_id: order.gatewayOrder },
            payment: {
              cf_payment_id: 9001,
              payment_status: 'SUCCESS',
              payment_amount: order.amount / 100,
              payment_currency: 'INR',
            },
          },
        }
        const raw = Buffer.from(JSON.stringify(event))
        const at = String(Date.now())
        const headers = {
          'x-webhook-timestamp': at,
          'x-webhook-signature': createHmac('sha256', secret)
            .update(at + raw)
            .digest('base64'),
        }
        const signed = domain.gatewayNamed('maple', 'Cashfree').readWebhook(raw, headers)
        const settle = () =>
          admin((tx) => domain.handleGatewayEvent(tx, 'Cashfree', signed.id, signed.event))
        assert.match((await settle()).outcome, /Recorded/)
        await settle()
        const mine = (await family((tx) => domain.familyPayments(tx))).orders
        assert.equal(mine.filter((x) => x.id === order.id && x.status === 'Paid').length, 1)

        // Moving to another provider keeps the old payments refundable, until the keys go.
        await domain.connectGateway(admin, 'maple', { ...keys }).catch(() => undefined)
        await admin((tx) => domain.disconnectGateway(tx, 'maple', { provider: 'Cashfree' }))
        const gone = await admin((tx) => domain.paymentSettings(tx))
        assert.deepEqual([gone.provider, gone.accounts], [null, []])
      } finally {
        globalThis.fetch = native
        delete process.env.TC_STAFF_ONLY
        delete process.env.TC_CONNECTOR_KEY
        rmSync(join(process.env.TC_HOME, 'maple.payments'), { force: true })
      }
      await ok(choose(a, 'Sandbox'))
    },
  )
}
