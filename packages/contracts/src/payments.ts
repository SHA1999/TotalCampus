import { z } from 'zod'

// The providers a school can connect. Sandbox is a practice checkout, where no money moves.
export const gatewayNames = ['Razorpay', 'Cashfree'] as const
export type GatewayName = (typeof gatewayNames)[number]
export const paymentGateways = [...gatewayNames, 'Sandbox'] as const
export type PaymentGateway = (typeof paymentGateways)[number]

const secret = (label: string) =>
  z
    .string()
    .trim()
    .min(8, `Check the ${label}. It is too short.`)
    .max(300)
    .regex(/^\S+$/, `The ${label} has no spaces.`)
export const gatewayConnect = z.discriminatedUnion('provider', [
  z.strictObject({
    provider: z.literal('Razorpay'),
    keyId: z
      .string()
      .trim()
      .regex(
        /^rzp_(test|live)_[A-Za-z0-9]{6,40}$/,
        'A Razorpay key ID starts with rzp_live_ or rzp_test_.',
      ),
    keySecret: secret('key secret'),
    webhookSecret: secret('webhook secret'),
  }),
  z.strictObject({
    provider: z.literal('Cashfree'),
    mode: z.enum(['Test', 'Live']),
    appId: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{8,100}$/, 'Check the app ID.'),
    secret: secret('secret key'),
  }),
])
export const gatewayCommand = z.strictObject({ provider: z.enum(gatewayNames) })
export const paymentSettingsCommand = z.strictObject({
  // Null turns online payment off.
  provider: z.enum(paymentGateways).nullable(),
  version: z.number().int().nonnegative(),
})
export type GatewayConnect = z.input<typeof gatewayConnect>
export type PaymentSettingsCommand = z.input<typeof paymentSettingsCommand>
export type PaymentSettings = {
  provider: PaymentGateway | null
  version: number
  // The demo never contacts a provider.
  demo: boolean
  // Whether keys can be added and used on this server.
  ready: boolean
  accounts: { provider: GatewayName; hint: string; live: boolean }[]
  // The last 30 days, by provider.
  recent: { gateway: PaymentGateway; paid: number; amount: number }[]
  // When the provider last reached the school's webhook address.
  heard: { gateway: PaymentGateway; at: string }[]
}
