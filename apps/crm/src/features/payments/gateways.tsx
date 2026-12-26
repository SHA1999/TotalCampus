import type { GatewayName } from '@campus/contracts'

export const gateways: {
  name: GatewayName
  about: string
  // Where the school finds its keys, and where it enters the webhook address.
  keys: string
  webhooks: string
  events: string[]
}[] = [
  {
    name: 'Razorpay',
    about: 'UPI, cards, net banking and wallets.',
    keys: 'https://dashboard.razorpay.com/app/keys',
    webhooks: 'https://dashboard.razorpay.com/app/webhooks',
    events: [
      'payment.captured',
      'order.paid',
      'payment.failed',
      'refund.processed',
      'refund.failed',
    ],
  },
  {
    name: 'Cashfree',
    about: 'UPI, cards, net banking, wallets and pay later.',
    keys: 'https://merchant.cashfree.com/merchants/pg/developers/api-keys',
    webhooks: 'https://merchant.cashfree.com/merchants/pg/developers/webhooks',
    events: ['success payment', 'failed payment', 'refund'],
  },
]

// Decorative, because the name is always beside it. Razorpay's mark is from Simple Icons (CC0).
export function GatewayIcon({ name }: { name: GatewayName }) {
  return (
    <span className="pay-mark" aria-hidden>
      {name === 'Razorpay' ? (
        <svg viewBox="0 0 24 24" width={20} height={20}>
          <path
            fill="#0C2451"
            className="pay-razorpay"
            d="M22.436 0l-11.91 7.773-1.174 4.276 6.625-4.297L11.65 24h4.391l6.395-24zM14.26 10.098L3.389 17.166 1.564 24h9.008l3.688-13.902Z"
          />
        </svg>
      ) : (
        <b>Cf</b>
      )}
    </span>
  )
}
