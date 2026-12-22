'use client'
import { useEffect, useState } from 'react'
import { paymentMethods, type OpenBill, type ReceiptCommand } from '@campus/contracts'
import { Checkbox, DatePicker, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import {
  ActionDialog,
  rupeeInput,
  toPaise,
  toRupees,
} from '@campus/workspace/features/forms/shared'

// One receipt for several open bills, such as two instalments or brothers and sisters.
export function CollectDialog({
  today,
  close,
  done,
}: {
  today: string
  close: () => void
  done: (bills: number) => void
}) {
  const { token } = useWorkspace()
  const [q, setQ] = useState('')
  const [found, setFound] = useState<OpenBill[]>([])
  const [searchError, setSearchError] = useState('')
  // The chosen bills keep their amounts when the search changes.
  const [chosen, setChosen] = useState<Record<string, { bill: OpenBill; amount: string }>>({})
  const [method, setMethod] = useState<string>(paymentMethods[0])

  useEffect(() => {
    const term = q.trim()
    if (term.length < 2) {
      setFound([])
      return
    }
    let live = true
    const timer = setTimeout(async () => {
      try {
        const bills = await request<OpenBill[]>(
          'erp/open-bills?q=' + encodeURIComponent(term),
          token,
        )
        if (live) {
          setFound(bills)
          setSearchError('')
        }
      } catch (err) {
        if (live) setSearchError((err as Error).message)
      }
    }, 250)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [q, token])

  const toggle = (bill: OpenBill) => {
    const next = { ...chosen }
    if (next[bill.id]) delete next[bill.id]
    else next[bill.id] = { bill, amount: toRupees(bill.outstanding) }
    setChosen(next)
  }
  const rows = Object.values(chosen)
  const total = rows.reduce((sum, row) => sum + (toPaise(row.amount) || 0), 0)
  const listed = [...rows.map((row) => row.bill), ...found.filter((bill) => !chosen[bill.id])]

  return (
    <ActionDialog
      title="Collect a payment"
      action={total ? `Record ${exactMoney(total)} received` : 'Record payment'}
      close={close}
      disabled={!rows.length}
      submit={async (form, requestId) => {
        const allocations = rows.map((row) => ({ bill: row.bill.id, amount: toPaise(row.amount) }))
        if (allocations.some((x) => x.amount < 1)) throw new Error('Enter an amount for each bill.')
        const body = {
          requestId,
          posted: String(form.get('posted')),
          method: method as ReceiptCommand['method'],
          reference: String(form.get('reference') ?? ''),
          amount: total,
          allocations,
        }
        await request('erp/receipts', token, body satisfies ReceiptCommand)
        done(allocations.length)
      }}
    >
      <label className="full">
        Find a student
        <input
          type="search"
          placeholder="Name or admission number"
          maxLength={80}
          value={q}
          onChange={(event) => setQ(event.target.value)}
        />
      </label>
      {searchError && (
        <div role="alert" className="full">
          {searchError}
        </div>
      )}
      <div className="full finance-pick" role="group" aria-label="Open bills">
        {listed.length ? (
          listed.map((bill) => {
            const row = chosen[bill.id]
            return (
              <div className="finance-pick-row" key={bill.id}>
                <label className="check">
                  <Checkbox checked={!!row} onCheckedChange={() => toggle(bill)} />
                  <span>
                    <strong>{bill.student}</strong> · {bill.label}
                    <small>
                      {bill.voucher} · due {pretty(bill.due, true)} · balance{' '}
                      {exactMoney(bill.outstanding)}
                    </small>
                  </span>
                </label>
                {row && (
                  <label>
                    <input
                      {...rupeeInput}
                      aria-label={`Amount for ${bill.voucher} (₹)`}
                      required
                      value={row.amount}
                      onChange={(event) =>
                        setChosen({ ...chosen, [bill.id]: { bill, amount: event.target.value } })
                      }
                    />
                  </label>
                )}
              </div>
            )
          })
        ) : (
          <p className="finance-empty">
            {q.trim().length < 2
              ? 'Search for a student to see their open bills.'
              : 'No open bills match.'}
          </p>
        )}
      </div>
      <label>
        Method
        <Select label="Method" options={[...paymentMethods]} value={method} onChange={setMethod} />
      </label>
      <label>
        Reference
        <input name="reference" maxLength={80} placeholder="UPI or cheque number" />
      </label>
      <DatePicker label="Date received" name="posted" required today={today} defaultValue={today} />
      <div className="full finance-total">
        <span>
          {rows.length} {rows.length === 1 ? 'bill' : 'bills'} on one receipt
        </span>
        <strong>{exactMoney(total)}</strong>
      </div>
    </ActionDialog>
  )
}
