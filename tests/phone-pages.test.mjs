import assert from 'node:assert/strict'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { checkoutNews, checkoutPage } from '../apps/mobile/src/web/checkout.ts'
import { outsideAddress } from '../apps/mobile/src/web/page.ts'

const order = {
  id: 'a',
  gateway: 'Razorpay',
  keyId: 'rzp_test_example',
  live: false,
  session: null,
  gatewayOrder: 'order_1',
  amount: 125000,
  school: 'Maple Grove School',
}
const about = { school: 'Maple </script><b> School', description: 'Term 1' }

// Runs the page's own script with a stand-in for the provider.
function open(page, provider) {
  const told = []
  const [, script] = page.match(/<script>([\s\S]*?)<\/script>/)
  const window = { ReactNativeWebView: { postMessage: (text) => told.push(checkoutNews(text)) } }
  runInNewContext(script + '\nstart()', { window, ...provider })
  return told
}

test('The phone app pays through Razorpay and passes on its proof', () => {
  let given
  class Razorpay {
    constructor(options) {
      given = options
    }
    open() {
      given.handler({ razorpay_payment_id: 'pay_1', razorpay_signature: 'signed' })
      given.modal.ondismiss()
    }
  }
  const page = checkoutPage(order, about)
  assert.ok(page.includes('src="https://checkout.razorpay.com/v1/checkout.js"'))
  const told = open(page, { Razorpay })
  assert.equal(given.name, about.school)
  assert.equal(given.order_id, 'order_1')
  assert.equal(given.amount, 125000)
  assert.equal(given.webview_intent, true)
  assert.deepEqual(told, [
    { type: 'paid', payment: 'pay_1', signature: 'signed' },
    { type: 'closed' },
  ])
  assert.deepEqual(open(page, {}), [{ type: 'failed' }])
})

test('The phone app pays through Cashfree', async () => {
  let result = { paymentDetails: {} }
  const Cashfree = ({ mode }) => ({
    checkout: async ({ paymentSessionId }) => {
      assert.deepEqual([mode, paymentSessionId], ['production', 'session_1'])
      return result
    },
  })
  const page = checkoutPage(
    { ...order, gateway: 'Cashfree', session: 'session_1', live: true },
    about,
  )
  for (const [answer, type] of [
    [{ paymentDetails: {} }, 'paid'],
    [{ error: { message: 'closed' } }, 'closed'],
  ]) {
    result = answer
    const told = open(page, { Cashfree })
    await new Promise((done) => setTimeout(done, 20))
    assert.equal(told[0].type, type)
  }
})

test('A payment page opens UPI apps, and no files or scripts', () => {
  const upi = 'upi://pay?pa=school@bank&am=1'
  assert.equal(outsideAddress(upi), upi)
  assert.equal(
    outsideAddress('intent://pay?pa=school@bank#Intent;scheme=phonepe;package=com.phonepe.app;end'),
    'phonepe://pay?pa=school@bank',
  )
  for (const url of [
    'file:///data/secret',
    'javascript:alert(1)',
    'intent://x#Intent;scheme=file;end',
    'intent://x#Intent;package=a.b;end',
  ])
    assert.equal(outsideAddress(url), undefined)
  assert.equal(checkoutNews('not json'), undefined)
  assert.equal(checkoutNews('{"type":"other"}'), undefined)
})
