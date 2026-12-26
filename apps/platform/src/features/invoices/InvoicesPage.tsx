'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { PlatformInvoice, PlatformOverview } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useNotice } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { exactMoney } from '@campus/workspace/lib/format'
import { Loading } from '../shared/Shared'
import { InvoiceTable } from './InvoiceTable'
import { IssueInvoice } from './IssueInvoice'
import '../shared/owner.css'

const states = {
  All: () => true,
  Unpaid: (x: PlatformInvoice) => x.status === 'Issued',
  Overdue: (x: PlatformInvoice) => x.overdue,
  Paid: (x: PlatformInvoice) => x.status === 'Paid',
}
export function InvoicesPage() {
  const { data: workspace, version } = useWorkspace()
  const { data, error, reload } = useQuery<PlatformInvoice[]>('platform/invoices', version)
  const overview = useQuery<PlatformOverview>('platform', version)
  const [state, setState] = useState<keyof typeof states>('All')
  const [issuing, setIssuing] = useState(false)
  const { setNotice, toast } = useNotice()
  if (!data) return <Loading {...{ error, reload }} label="Invoices" />
  const manages = workspace.permissions.platform !== 'Viewer'
  const unpaid = data.filter(states.Unpaid).reduce((sum, x) => sum + x.total, 0)
  const names = Object.keys(states) as (keyof typeof states)[]
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Invoices</h1>
          <p>
            {unpaid
              ? `Schools owe you ${exactMoney(unpaid)}, with GST.`
              : 'Bill each school for its plan and record what it pays.'}
          </p>
        </div>
        {manages && (
          <Button disabled={!overview.data} onClick={() => setIssuing(true)}>
            <Plus size={16} />
            Issue invoice
          </Button>
        )}
      </header>
      {(error || overview.error) && <div role="alert">{error || overview.error}</div>}
      <section className="panel" aria-label="Invoices">
        <div className="toolbar">
          <Tabs
            values={names}
            value={state}
            select={(v) => setState(v as keyof typeof states)}
            counts={Object.fromEntries(names.map((s) => [s, data.filter(states[s]).length]))}
          />
        </div>
        <InvoiceTable
          invoices={data.filter(states[state])}
          manages={manages}
          named
          changed={(message) => {
            setNotice(message)
            void reload()
          }}
          empty={
            data.length
              ? 'No invoices here.'
              : 'No invoices yet. Give a school a plan, then issue one.'
          }
        />
      </section>
      {issuing && overview.data && (
        <IssueInvoice
          schools={overview.data.schools.filter((x) => x.status !== 'Closed')}
          close={() => setIssuing(false)}
          done={(invoice) => {
            setIssuing(false)
            setNotice(`Invoice ${invoice.number} issued`)
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}
