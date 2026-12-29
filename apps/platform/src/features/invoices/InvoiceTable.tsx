import { useState } from 'react'
import { Printer } from 'lucide-react'
import { invoiceMethods, type PlatformInvoice, type PlatformSettings } from '@campus/contracts'
import { DatePicker, Select, Tooltip, useConfirmation } from '@campus/ui'
import { request } from '@campus/api-client'
import { ActionDialog } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { day, exactMoney, pretty } from '@campus/workspace/lib/format'
import { daysBetween, InvoiceBadge, plural } from '../shared/Shared'
import { periodOf } from './period'
import { PrintInvoice } from './PrintInvoice'

const until = (days: number) =>
  days < 0 ? `${plural(-days, 'day')} late` : days ? `in ${plural(days, 'day')}` : 'today'

export function InvoiceTable({
  invoices,
  manages,
  named,
  changed,
  empty,
}: {
  invoices: PlatformInvoice[]
  manages: boolean
  // Shows the school on each line.
  named?: boolean
  changed: (message: string) => void
  empty: string
}) {
  const { token } = useWorkspace()
  const settings = useQuery<PlatformSettings>('platform/settings').data
  const [paying, setPaying] = useState<PlatformInvoice>()
  const [printing, setPrinting] = useState<PlatformInvoice>()
  const [problem, setProblem] = useState('')
  const { ask, confirmation } = useConfirmation()
  async function cancel(x: PlatformInvoice) {
    const sure = await ask({
      title: `Cancel invoice ${x.number}?`,
      description: `${x.schoolName} no longer owes ${exactMoney(x.total)}. The number is kept and not used again.`,
      action: 'Cancel invoice',
      destructive: true,
    })
    if (!sure) return
    setProblem('')
    try {
      await request(`platform/invoices/${x.id}/cancel`, token, {})
      changed(`Invoice ${x.number} cancelled`)
    } catch (err) {
      setProblem((err as Error).message)
    }
  }
  return (
    <>
      {problem && <div role="alert">{problem}</div>}
      {invoices.length ? (
        <div className="table-wrap finance-table">
          <table>
            <thead>
              <tr>
                <th>Invoice</th>
                {named && <th>School</th>}
                <th>For</th>
                <th>Due</th>
                <th>State</th>
                <th className="amount">Total with GST</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {invoices.map((x) => (
                <tr key={x.id}>
                  <td>
                    <strong>{x.number}</strong>
                    <small>{x.plan}</small>
                  </td>
                  {named && <td data-label="School">{x.schoolName}</td>}
                  <td data-label="For">{periodOf(x)}</td>
                  <td data-label="Due">
                    <div>
                      {pretty(x.due, true)}
                      {x.status === 'Issued' && <small>{until(daysBetween(day(), x.due))}</small>}
                    </div>
                  </td>
                  <td data-label="State">
                    <div>
                      <InvoiceBadge invoice={x} />
                      {x.paid && (
                        <small>
                          {pretty(x.paid)}, {x.method}
                          {x.reference && `, ${x.reference}`}
                        </small>
                      )}
                    </div>
                  </td>
                  <td data-label="Total with GST" className="amount">
                    {exactMoney(x.total)}
                  </td>
                  <td>
                    <div className="owner-row-actions">
                      {manages && x.status === 'Issued' && (
                        <>
                          <button className="text-action" onClick={() => setPaying(x)}>
                            Record payment
                          </button>
                          <button className="text-action" onClick={() => void cancel(x)}>
                            Cancel
                          </button>
                        </>
                      )}
                      <Tooltip label="Print">
                        <button
                          className="icon"
                          aria-label={'Print ' + x.number}
                          disabled={!settings}
                          onClick={() => setPrinting(x)}
                        >
                          <Printer size={16} />
                        </button>
                      </Tooltip>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="finance-empty">{empty}</p>
      )}
      {paying && (
        <ActionDialog
          title={'Record payment of ' + paying.number}
          action="Record payment"
          close={() => setPaying(undefined)}
          submit={async (form) => {
            await request(`platform/invoices/${paying.id}/paid`, token, {
              paid: form.get('paid'),
              method: form.get('method'),
              reference: String(form.get('reference')).trim(),
            })
            setPaying(undefined)
            changed(`Payment of ${paying.number} recorded`)
          }}
        >
          <p className="full finance-copy">
            {paying.schoolName} paid {exactMoney(paying.total)} in full.
          </p>
          <DatePicker
            label="Date received"
            name="paid"
            required
            today={day()}
            max={day()}
            defaultValue={day()}
          />
          <label>
            How they paid
            <Select label="How they paid" name="method" options={invoiceMethods} />
          </label>
          <label className="full">
            Reference
            <input
              name="reference"
              maxLength={80}
              placeholder="UTR or cheque number"
              autoComplete="off"
            />
          </label>
        </ActionDialog>
      )}
      {printing && settings && (
        <PrintInvoice invoice={printing} settings={settings} done={() => setPrinting(undefined)} />
      )}
      {confirmation}
    </>
  )
}
