import type { CheckoutOrder } from '@campus/contracts'

export type CheckoutNews =
  { type: 'paid'; payment?: string; signature?: string } | { type: 'closed' } | { type: 'failed' }

// The provider's own payment window, on a page that the app shows. It does what `openCheckout` does on the
// website. The page only passes on what the provider said. The school's server checks every payment.
export function checkoutPage(
  order: Omit<CheckoutOrder, 'id' | 'school'>,
  about: { school: string; description: string },
) {
  const cashfree = order.gateway === 'Cashfree'
  const script = cashfree
    ? 'https://sdk.cashfree.com/js/v3/cashfree.js'
    : 'https://checkout.razorpay.com/v1/checkout.js'
  const options = {
    key: order.keyId,
    order_id: order.gatewayOrder,
    amount: order.amount,
    currency: 'INR',
    name: about.school,
    description: about.description,
    // Lets the page open the UPI apps on the phone.
    webview_intent: true,
  }
  const facts = cashfree
    ? { mode: order.live ? 'production' : 'sandbox', id: order.session }
    : options
  // A name with "</script>" in it must stay text.
  const json = JSON.stringify(facts).replaceAll('<', '\\u003c')
  const start = cashfree
    ? `Cashfree({ mode: facts.mode })
        .checkout({ paymentSessionId: facts.id, redirectTarget: '_modal' })
        .then((r) => tell(r.error ? { type: 'closed' } : r.paymentDetails ? { type: 'paid' } : { type: 'closed' }))
        .catch(() => tell({ type: 'failed' }))`
    : `new Razorpay({
        ...facts,
        handler: (r) => tell({ type: 'paid', payment: r.razorpay_payment_id, signature: r.razorpay_signature }),
        modal: { ondismiss: () => tell({ type: 'closed' }) },
      }).open()`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Payment</title>
</head>
<body>
<script>
  const facts = ${json}
  const tell = (news) => window.ReactNativeWebView.postMessage(JSON.stringify(news))
  function start() {
    try {
      ${start}
    } catch {
      tell({ type: 'failed' })
    }
  }
</script>
<script src="${script}" onload="start()" onerror="tell({ type: 'failed' })"></script>
</body>
</html>`
}

export function checkoutNews(text: string): CheckoutNews | undefined {
  try {
    const news = JSON.parse(text) as CheckoutNews
    if (news?.type === 'paid') {
      const { payment, signature } = news
      return { type: 'paid', payment, signature }
    }
    if (news?.type === 'closed' || news?.type === 'failed') return { type: news.type }
  } catch {
    // The provider's page can send messages of its own.
  }
}
