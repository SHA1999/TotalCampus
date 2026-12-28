import type { PayDetails } from '@campus/contracts'
import { Facts } from './ProfileFacts'

export function PayFacts({ pay }: { pay: PayDetails | null }) {
  return (
    <Facts
      rows={[
        ['Account holder', pay?.holder],
        ['Bank account', pay?.account],
        ['IFSC', pay?.ifsc],
        ['PAN', pay?.pan],
        ['UAN (PF)', pay?.uan],
        ['ESI number', pay?.esi],
      ]}
    />
  )
}
