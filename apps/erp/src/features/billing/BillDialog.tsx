'use client'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { Bell } from 'lucide-react'
import {
  className,
  classTitle,
  paymentMethods,
  type BillDetail,
  type FeePayment,
  type SettleBill,
} from '@campus/contracts'
import { Button, DatePicker, Dialog, Select } from '@campus/ui'
import { Letterhead } from '@campus/workspace/features/forms/Letterhead'
import { usePrint } from '@campus/workspace/features/forms/usePrint'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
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
import { PaperButton } from '@campus/workspace/features/fees/PaperButton'
import { ReminderDialog } from './ReminderDialog'
import { StatusBadge } from './StatusBadge'
import { BillSheet } from './BillSheet'
import { BillGoodsList, HandOverDialog, TakeBackDialog, type Returned } from './BillGoods'

type View = 'Payment' | 'Concession' | 'Cancel' | 'Hand over' | 'Remind' | FeePayment

export function BillDialog({
  id,
  close,
  changed,
}: {
  id: string
  close: () => void
  changed: (message: string) => void
}) {
  const { data: bill, error, reload } = useReport<BillDetail>('erp/bills/' + id)
  const canPost = useWorkspace().data.permissions.payment
  const [view, setView] = useState<View>()
  const [returning, setReturning] = useState<Returned>()
  const [printing, setPrinting] = useState<FeePayment | 'Bill'>()
  const back = () => {
    setView(undefined)
    setReturning(undefined)
  }
  const done = (message: string) => {
    back()
    void reload()
    changed(message)
  }

  if (bill && (view === 'Payment' || view === 'Concession'))
    return <SettleDialog bill={bill} kind={view} close={back} done={done} />
  if (bill && view === 'Cancel')
    return (
      <ReasonDialog
        title="Cancel bill"
        action="Cancel this bill"
        copy={`This reverses ${bill.voucher} for ${exactMoney(bill.amount)} on today's date. The original stays in the journal.`}
        path={`erp/bills/${id}/cancel`}
        close={back}
        done={() => done('Bill cancelled')}
      />
    )
  if (bill && view === 'Remind')
    return (
      <ReminderDialog
        bills={[bill.id]}
        amount={bill.outstanding}
        students={[bill.student]}
        close={back}
        done={done}
      />
    )
  if (bill && view === 'Hand over')
    return <HandOverDialog bill={bill} close={back} done={() => done('Handed over')} />
  if (bill && returning)
    return (
      <TakeBackDialog
        bill={bill}
        returned={returning}
        close={back}
        done={() => done('Taken back into stock')}
      />
    )
  if (bill && typeof view === 'object')
    return (
      <ReasonDialog
        title={'Reverse ' + view.kind.toLowerCase()}
        action={'Reverse ' + view.kind.toLowerCase()}
        copy={
          view.receipt
            ? `${view.receipt} settled several bills in one receipt. Reversing it puts every one of them back onto the balance. The original stays in the journal.`
            : `${exactMoney(view.amount)} from ${view.voucher} goes back onto the student's balance. The original stays in the journal.`
        }
        path={`erp/payments/${view.id}/reverse`}
        close={back}
        done={() => done(view.kind + ' reversed')}
      />
    )
  return (
    <Dialog title={bill ? 'Bill ' + bill.voucher : 'Fee bill'} close={close}>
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
                <strong>{bill.student}</strong>
                <p className="finance-copy">
                  {bill.admissionNo} · {classTitle(bill.grade)} · {bill.label}
                </p>
                <p className="finance-copy">
                  Billed {pretty(bill.issued, true)}, due {pretty(bill.due, true)}
                </p>
                {bill.status !== 'Cancelled' && (
                  <div className="finance-links">
                    <PaperButton kind="bill" id={bill.id} name={bill.voucher} />
                    {canPost && bill.outstanding > 0 && (
                      <button className="text-action" onClick={() => setView('Remind')}>
                        <Bell size={13} aria-hidden /> Send reminder
                      </button>
                    )}
                  </div>
                )}
              </div>
              <StatusBadge status={bill.status} />
            </div>
            <section aria-label="Charges">
              <h3>Charges</h3>
              <div className="finance-rows">
                {bill.items.map((item, i) => (
                  <div key={i}>
                    <span>
                      {item.name}
                      {item.tax > 0 && (
                        <small>
                          Includes {exactMoney(item.tax)} GST at {item.gst}%
                        </small>
                      )}
                    </span>
                    <span>{exactMoney(item.amount)}</span>
                  </div>
                ))}
                <div>
                  <strong>Balance due</strong>
                  <strong>{exactMoney(bill.outstanding)}</strong>
                </div>
              </div>
            </section>
            {bill.goods.length > 0 && (
              <BillGoodsList
                bill={bill}
                canPost={canPost}
                handOver={() => setView('Hand over')}
                takeBack={setReturning}
              />
            )}
            <section aria-label="Payments and concessions">
              <h3>Payments and concessions</h3>
              {bill.payments.length ? (
                <div className="finance-rows">
                  {bill.payments.map((payment) => (
                    <div key={payment.id}>
                      <span className={payment.reversed ? 'finance-reversed' : undefined}>
                        {payment.method ?? payment.kind} · {exactMoney(payment.amount)}
                        <small>
                          {payment.voucher} · {pretty(payment.posted, true)}
                          {payment.reference && ' · ' + payment.reference}
                        </small>
                      </span>
                      <span className="finance-actions">
                        {payment.reversed ? (
                          'Reversed'
                        ) : (
                          <>
                            {payment.kind === 'Payment' && (
                              <PaperButton kind="receipt" id={payment.id} name={payment.voucher} />
                            )}
                            {payment.kind === 'Payment' && (
                              <button
                                className="text-action"
                                aria-label={'Print receipt ' + payment.voucher}
                                onClick={() => setPrinting(payment)}
                              >
                                Print receipt
                              </button>
                            )}
                            {canPost && (
                              <button
                                className="text-action"
                                aria-label={'Reverse ' + payment.voucher}
                                onClick={() => setView(payment)}
                              >
                                Reverse
                              </button>
                            )}
                          </>
                        )}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="finance-copy">Nothing recorded yet.</p>
              )}
            </section>
          </div>
          <footer className="finance-actions">
            {bill.status !== 'Cancelled' && (
              <Button variant="secondary" onClick={() => setPrinting('Bill')}>
                Print bill
              </Button>
            )}
            {canPost && !bill.admission && bill.outstanding === bill.amount && (
              <Button variant="secondary" onClick={() => setView('Cancel')}>
                Cancel bill
              </Button>
            )}
            {canPost && bill.outstanding > 0 ? (
              <>
                <Button variant="secondary" onClick={() => setView('Concession')}>
                  Give concession
                </Button>
                <Button onClick={() => setView('Payment')}>Record payment</Button>
              </>
            ) : (
              <Button variant="secondary" onClick={close}>
                Done
              </Button>
            )}
          </footer>
          {printing === 'Bill' && <BillSheet bill={bill} done={() => setPrinting(undefined)} />}
          {printing && printing !== 'Bill' && (
            <Receipt bill={bill} payment={printing} done={() => setPrinting(undefined)} />
          )}
        </>
      )}
    </Dialog>
  )
}

function SettleDialog({
  bill,
  kind,
  close,
  done,
}: {
  bill: BillDetail
  kind: 'Payment' | 'Concession'
  close: () => void
  done: (message: string) => void
}) {
  const { token } = useWorkspace()
  const payment = kind === 'Payment'
  return (
    <ActionDialog
      title={payment ? 'Record payment' : 'Give concession'}
      action={payment ? 'Save payment' : 'Save concession'}
      close={close}
      submit={async (form, requestId) => {
        const text = (name: string) => String(form.get(name) ?? '')
        const common = { requestId, posted: text('posted'), amount: toPaise(form.get('amount')) }
        const body: SettleBill = payment
          ? {
              ...common,
              kind: 'Payment',
              method: paymentMethods.find((m) => m === text('method')) ?? 'Cash',
              reference: text('reference'),
            }
          : { ...common, kind: 'Concession', reason: text('reason') }
        await request(`erp/bills/${bill.id}/payments`, token, body)
        done(kind + ' recorded')
      }}
    >
      <p className="full finance-copy">
        {bill.student} owes {exactMoney(bill.outstanding)} on {bill.voucher}.{' '}
        {payment
          ? 'This records money you have already received.'
          : 'A concession reduces the balance and is recorded as a school expense.'}
      </p>
      <label>
        Amount (₹)
        <input
          {...rupeeInput}
          name="amount"
          required
          defaultValue={payment ? toRupees(bill.outstanding) : ''}
        />
      </label>
      <DatePicker
        label="Date"
        name="posted"
        required
        today={bill.today}
        defaultValue={bill.today}
      />
      {payment ? (
        <>
          <label>
            Method
            <Select name="method" label="Method" options={paymentMethods} />
          </label>
          <label>
            Reference
            <input name="reference" maxLength={80} placeholder="UPI or cheque number" />
          </label>
        </>
      ) : (
        <label className="full">
          Reason
          <input name="reason" required minLength={3} maxLength={200} />
        </label>
      )}
    </ActionDialog>
  )
}

function Receipt({
  bill,
  payment,
  done,
}: {
  bill: BillDetail
  payment: FeePayment
  done: () => void
}) {
  usePrint(done)
  const { gstin } = useWorkspace().data.letterhead
  const tax = bill.items.reduce((sum, item) => sum + item.tax, 0)
  const fields = [
    ['Receipt number', payment.voucher],
    ['Date', pretty(payment.posted, true)],
    ['Student', `${bill.student} (${bill.admissionNo})`],
    ['Class', className(bill.grade)],
    ['For', `${bill.label}, bill ${bill.voucher}`],
    ['Amount received', exactMoney(payment.amount)],
    ['Paid by', [payment.method, payment.reference].filter(Boolean).join(' · ')],
    ['Balance on this bill today', exactMoney(bill.outstanding)],
    ...(gstin ? [['GST number', gstin]] : []),
    ...(tax ? [['GST in this bill', exactMoney(tax)]] : []),
  ]
  return createPortal(
    <section className="receipt-sheet" aria-label="Printable receipt">
      <Letterhead />
      <h2>Fee receipt</h2>
      <dl>
        {fields.map(([label, value]) => (
          <div key={label} style={{ display: 'contents' }}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </section>,
    document.body,
  )
}
