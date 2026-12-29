'use client'
import { useState } from 'react'
import {
  paymentMethods,
  type SupplierBillDetail,
  type SupplierPaymentCommand,
} from '@campus/contracts'
import { Button, DatePicker, Dialog, Select } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import {
  ActionDialog,
  ReasonDialog,
  rupeeInput,
  toPaise,
  toRupees,
  useReport,
} from '@campus/workspace/features/forms/shared'
import { StatusBadge } from '../billing/StatusBadge'

type Payment = SupplierBillDetail['payments'][number]

export function SupplierBillDialog({
  id,
  close,
  changed,
}: {
  id: string
  close: () => void
  changed: (message: string) => void
}) {
  const { data: bill, error, reload } = useReport<SupplierBillDetail>('erp/supplier-bills/' + id)
  const { several, costName } = useBranches()
  const canPost = useWorkspace().data.permissions.payment
  const [view, setView] = useState<'pay' | 'cancel' | Payment>()
  const back = () => setView(undefined)
  const done = (message: string) => {
    back()
    void reload()
    changed(message)
  }
  if (bill && view === 'pay') return <PayDialog bill={bill} close={back} done={done} />
  if (bill && view === 'cancel')
    return (
      <ReasonDialog
        title="Cancel supplier bill"
        action="Cancel this bill"
        copy={`This reverses ${bill.voucher} for ${exactMoney(bill.amount)} on today's date, and takes its stock and assets back out.`}
        path={`erp/supplier-bills/${id}/cancel`}
        close={back}
        done={() => done('Supplier bill cancelled')}
      />
    )
  if (bill && typeof view === 'object')
    return (
      <ReasonDialog
        title="Reverse payment"
        action="Reverse payment"
        copy={`${exactMoney(view.amount)} from ${view.voucher} is owed to the supplier again. The original stays in the journal.`}
        path={`erp/supplier-payments/${view.id}/reverse`}
        close={back}
        done={() => done('Payment reversed')}
      />
    )
  const live = bill && bill.status !== 'Cancelled'
  return (
    <Dialog title={bill ? 'Bill ' + bill.billNo : 'Supplier bill'} close={close}>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!bill ? (
        !error && <LoadingPanel label="bill" />
      ) : (
        <>
          <div className="finance-bill">
            <div className="finance-bill-title">
              <div>
                <strong>{bill.supplier}</strong>
                <p className="finance-copy">
                  {bill.voucher}
                  {bill.order && ` · Order ${bill.order}`}
                  {several && ' · ' + costName(bill.branch)}
                </p>
                <p className="finance-copy">
                  {bill.previous
                    ? `Owed on ${pretty(bill.posted, true)}, was due ${pretty(bill.due, true)}`
                    : `Billed ${pretty(bill.posted, true)}, pay by ${pretty(bill.due, true)}`}
                </p>
              </div>
              <StatusBadge status={bill.status} />
            </div>
            <section aria-label="Items">
              <h3>Items</h3>
              <div className="finance-rows">
                {bill.lines.map((line, i) => (
                  <div key={i}>
                    <span>
                      {line.name}
                      <small>
                        {line.kind === 'Previous'
                          ? 'From before the school started here'
                          : `${line.quantity} ${line.unit ?? ''} × ${exactMoney(line.rate)} · ${line.kind}`}
                      </small>
                    </span>
                    <span>{exactMoney(line.quantity * line.rate)}</span>
                  </div>
                ))}
                <div>
                  <strong>To pay</strong>
                  <strong>{exactMoney(bill.outstanding)}</strong>
                </div>
              </div>
            </section>
            <section aria-label="Payments">
              <h3>Payments</h3>
              {bill.payments.length ? (
                <div className="finance-rows">
                  {bill.payments.map((payment) => (
                    <div key={payment.id}>
                      <span className={payment.reversed ? 'finance-reversed' : undefined}>
                        {payment.method} · {exactMoney(payment.amount)}
                        <small>
                          {payment.voucher} · {pretty(payment.posted, true)}
                          {payment.reference && ' · ' + payment.reference}
                        </small>
                      </span>
                      {payment.reversed ? (
                        <span>Reversed</span>
                      ) : (
                        canPost && (
                          <button
                            className="text-action"
                            aria-label={'Reverse ' + payment.voucher}
                            onClick={() => setView(payment)}
                          >
                            Reverse
                          </button>
                        )
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="finance-copy">Nothing paid yet.</p>
              )}
            </section>
          </div>
          <footer className="finance-actions">
            {canPost && live && !bill.paid && (
              <Button variant="secondary" onClick={() => setView('cancel')}>
                Cancel bill
              </Button>
            )}
            {canPost && bill.outstanding > 0 ? (
              <Button onClick={() => setView('pay')}>Record payment</Button>
            ) : (
              <Button variant="secondary" onClick={close}>
                Done
              </Button>
            )}
          </footer>
        </>
      )}
    </Dialog>
  )
}

function PayDialog({
  bill,
  close,
  done,
}: {
  bill: SupplierBillDetail
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  return (
    <ActionDialog
      title="Record payment"
      action="Save payment"
      close={close}
      submit={async (form, id) => {
        const body = {
          id,
          posted: String(form.get('posted')),
          amount: toPaise(form.get('amount')),
          method: paymentMethods.find((m) => m === form.get('method')) ?? 'Bank transfer',
          reference: String(form.get('reference')),
        } satisfies SupplierPaymentCommand
        await request(`erp/supplier-bills/${bill.id}/pay`, token, body)
        done('Payment recorded')
      }}
    >
      <p className="full finance-copy">
        The school owes {bill.supplier} {exactMoney(bill.outstanding)} on this bill. This records a
        payment you have already made. It does not send any money.
      </p>
      <label>
        Amount (₹)
        <input {...rupeeInput} name="amount" required defaultValue={toRupees(bill.outstanding)} />
      </label>
      <DatePicker
        label="Date"
        name="posted"
        required
        today={bill.today}
        defaultValue={bill.today}
      />
      <label>
        Method
        <Select
          name="method"
          label="Method"
          options={paymentMethods}
          defaultValue="Bank transfer"
        />
      </label>
      <label>
        Reference
        <input name="reference" maxLength={80} placeholder="UPI or cheque number" />
      </label>
    </ActionDialog>
  )
}
