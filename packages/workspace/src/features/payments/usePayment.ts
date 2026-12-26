import { useState } from 'react'
import type { CheckoutOrder, FamilyBill, FamilyPayments } from '@campus/contracts'
import { openOutside, request } from '@campus/api-client'
import { useWorkspace } from '../../layouts/workspace'
import { useQuery } from '../../lib/useQuery'
import { openCheckout, type CheckoutProof } from './checkout'

type Checkout = { order: CheckoutOrder; error: string; busy: boolean }
// Choosing bills and paying them, through the school's payment provider. Used by the family portal and the phone app.
// The bills can belong to several children. They are still paid at once.
export function usePayment(
  bills: FamilyBill[],
  // Only a guardian pays. A student sign-in sees the same bills without the button.
  canPay: (bill: FamilyBill) => boolean,
  reload: () => Promise<void>,
) {
  const { token } = useWorkspace()
  const payments = useQuery<FamilyPayments>('portal/payments')
  const open = bills.filter((bill) => bill.outstanding > 0)
  const [skipped, setSkipped] = useState<string[]>([])
  const chosen = open.filter((bill) => canPay(bill) && !skipped.includes(bill.id))
  const total = chosen.reduce((sum, bill) => sum + bill.outstanding, 0)
  const due = open.reduce((sum, bill) => sum + bill.outstanding, 0)
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const [checkout, setCheckout] = useState<Checkout>()
  // The amount of the last payment, in paise.
  const [paid, setPaid] = useState<number>()
  const [error, setError] = useState('')
  const [starting, setStarting] = useState(false)
  // The provider took the money and the school's server is checking it.
  const [confirming, setConfirming] = useState(false)

  async function finish(order: CheckoutOrder, result: CheckoutProof) {
    await request(`portal/payments/${order.id}/confirm`, token, result)
    setCheckout(undefined)
    setRequestId(crypto.randomUUID())
    setPaid(order.amount)
    await Promise.all([reload(), payments.reload()])
  }

  async function start() {
    if (starting || confirming) return
    setStarting(true)
    setError('')
    setPaid(undefined)
    try {
      const order = await request<CheckoutOrder>('portal/payments', token, {
        requestId,
        bills: chosen.map((bill) => bill.id),
      })
      if (order.gateway === 'Sandbox') setCheckout({ order, error: '', busy: false })
      else if (openOutside())
        // The provider's page needs a browser. The website shows the same bills.
        throw Error('Pay this on the website for now. Open it from your profile.')
      else
        await openCheckout(
          order,
          { school: order.school, description: chosen.map((bill) => bill.label).join(', ') },
          // The money is on its way, so the bills cannot be paid again while the school's server checks it.
          (proof) => {
            setConfirming(true)
            void finish(order, proof)
              .catch((err) => setError((err as Error).message))
              .finally(() => setConfirming(false))
          },
          setError,
        )
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setStarting(false)
    }
  }

  async function simulate(outcome: 'success' | 'failure') {
    if (!checkout || checkout.busy) return
    const { order } = checkout
    setCheckout({ ...checkout, busy: true, error: '' })
    try {
      const result = await request<{ failed?: true; payment: string; signature: string }>(
        `portal/payments/${order.id}/sandbox`,
        token,
        { outcome },
      )
      if (result.failed) {
        setCheckout({ order, busy: false, error: 'The test payment failed. Nothing was charged.' })
        return
      }
      await finish(order, result)
    } catch (err) {
      setCheckout({ order, busy: false, error: (err as Error).message })
    }
  }

  // A new set of bills is a new payment, so it needs a new request ID.
  function choose(id: string, pay: boolean) {
    setSkipped(pay ? skipped.filter((x) => x !== id) : [...skipped, id])
    setRequestId(crypto.randomUUID())
  }
  return {
    payments,
    // Until the answer arrives the page says nothing about paying online.
    online: !!payments.data?.gateway,
    open,
    chosen,
    total,
    due,
    choose,
    start,
    starting: starting || confirming,
    confirming,
    checkout,
    setCheckout,
    simulate,
    paid,
    setPaid,
    error,
  }
}
