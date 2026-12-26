import type { PaymentGateway } from '@campus/contracts'

type Order = {
  gateway: PaymentGateway
  keyId: string
  gatewayOrder: string
  session: string | null
  live: boolean
  amount: number
}
// What the provider hands the browser. The school's server still checks it, or asks the provider.
export type CheckoutProof = { payment?: string; signature?: string }

type Outside = Window & {
  Razorpay?: new (options: Record<string, unknown>) => { open: () => void }
  Cashfree?: (options: { mode: string }) => {
    checkout: (options: Record<string, unknown>) => Promise<{
      error?: { message?: string }
      paymentDetails?: unknown
    }>
  }
}

// A provider's own payment page, loaded only when somebody pays through it.
function load(name: 'Razorpay' | 'Cashfree', src: string) {
  return new Promise<void>((resolve, reject) => {
    if ((window as Outside)[name]) return resolve()
    const script = document.createElement('script')
    script.src = src
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      reject(new Error('Could not open the payment page. Try again.'))
    }
    document.body.appendChild(script)
  })
}

// Opens the provider's payment page over this one. `paid` runs when the provider says that a payment
// was made. Nothing runs when the family closes the page.
export async function openCheckout(
  order: Order,
  about: { school: string; description: string },
  paid: (proof: CheckoutProof) => void,
  problem: (message: string) => void,
) {
  if (order.gateway === 'Cashfree') {
    await load('Cashfree', 'https://sdk.cashfree.com/js/v3/cashfree.js')
    const cashfree = (window as Outside).Cashfree!({ mode: order.live ? 'production' : 'sandbox' })
    void cashfree
      .checkout({ paymentSessionId: order.session, redirectTarget: '_modal' })
      .then((result) => {
        if (result.error) problem('The payment was not completed. Nothing more is charged.')
        else if (result.paymentDetails) paid({})
      })
      .catch(() => problem('Could not open the payment page. Try again.'))
    return
  }
  await load('Razorpay', 'https://checkout.razorpay.com/v1/checkout.js')
  const Razorpay = (window as Outside).Razorpay!
  new Razorpay({
    key: order.keyId,
    order_id: order.gatewayOrder,
    amount: order.amount,
    currency: 'INR',
    name: about.school,
    description: about.description,
    handler: (r: { razorpay_payment_id: string; razorpay_signature: string }) =>
      paid({ payment: r.razorpay_payment_id, signature: r.razorpay_signature }),
  }).open()
}
