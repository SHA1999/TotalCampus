import type { GatewayName } from '@campus/contracts'
import { basic, Refused, type Account } from './http'
import { cashfreeAddress, cashfreeHeaders } from './cashfree'

// Signs in with the keys and changes nothing. Throws Refused when the provider does not accept them.
export async function checkGateway(provider: GatewayName, c: Account) {
  const [url, headers]: [string, Record<string, string>] =
    provider === 'Razorpay'
      ? [
          'https://api.razorpay.com/v1/payments?count=1',
          { Authorization: basic(c.keyId, c.keySecret) },
        ]
      : // An order that does not exist. Accepted keys get "not found", wrong ones are turned away first.
        [cashfreeAddress(c.mode) + 'orders/campusweave-key-check', cashfreeHeaders(c)]
  const answer = await fetch(url, {
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  })
  if (answer.ok || (provider === 'Cashfree' && answer.status === 404)) return
  if (answer.status === 400 || answer.status === 401 || answer.status === 403)
    throw new Refused('Keys not accepted')
  throw Error('Provider did not answer')
}
