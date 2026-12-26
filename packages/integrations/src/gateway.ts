import type { PaymentGateway } from '@campus/contracts'

// What a provider told us about one payment or refund, in the same words for every provider.
// Amounts are paise.
export type GatewayEvent = { kind: string } & (
  | { type: 'paid'; order: string; payment: string; amount: number; currency: string }
  | { type: 'failed'; order: string; reason: string }
  | { type: 'refund'; refund: string; done: boolean }
  | { type: 'other' }
)
export type SignedEvent = { id: string; event: GatewayEvent }
export type Headers = Record<string, string | string[] | undefined>
export type Payer = { id: string; phone: string }
export type Proof = { payment?: string; signature?: string }

// One interface for every provider and the sandbox, so all of them run the same order, settlement,
// webhook and refund checks.
export type Gateway = {
  name: PaymentGateway
  // The public key that the provider's checkout needs in the browser.
  keyId: string
  // False for a provider's own test keys, which move no money.
  live: boolean
  createOrder(
    amount: number,
    receipt: string,
    payer?: Payer,
  ): Promise<{ id: string; session?: string }>
  refund(r: {
    order: string
    payment: string
    amount: number
    receipt: string
  }): Promise<{ id: string; status: 'processed' | 'pending' }>
  // The payment behind an order, once it is certain that it was made. The browser's word is not enough.
  confirm(
    order: string,
    proof: Proof,
  ): Promise<{ payment: string; amount?: number; currency?: string } | undefined>
  // Nothing when the provider did not sign this request.
  readWebhook(raw: Buffer, headers: Headers): SignedEvent | undefined
}
export const header = (headers: Headers, name: string) => {
  const value = headers[name]
  return typeof value === 'string' ? value : ''
}
export const text = (v: unknown, most = 60) =>
  typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, most) : ''
