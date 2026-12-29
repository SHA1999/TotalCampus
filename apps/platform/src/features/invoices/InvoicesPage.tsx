'use client'
import { useState } from 'react'
import { Plus } from 'lucide-react'
import type { PlatformInvoice, PlatformOverview } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useNotice } from '@campus/workspace/features/forms/shared'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { day, exactMoney, pretty, yearStart } from '@campus/workspace/lib/format'
import { Loading, plural } from '../shared/Shared'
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
  // What needs chasing comes first, the longest overdue at the top. The rest stay newest first.
  const unpaid = data.filter(states.Unpaid).sort((a, b) => a.due.localeCompare(b.due))
  const sorted = [...unpaid, ...data.filter((x) => !states.Unpaid(x))]
  const names = Object.keys(states) as (keyof typeof states)[]
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Invoices</h1>
          <p>Bill each school for its plan and record what it pays.</p>
        </div>
        {manages && (
          <Button disabled={!overview.data} onClick={() => setIssuing(true)}>
            <Plus size={16} />
            Issue invoice
          </Button>
        )}
      </header>
      {(error || overview.error) && <div role="alert">{error || overview.error}</div>}
      {data.length > 0 && <Money invoices={data} />}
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
          invoices={sorted.filter(states[state])}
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

const sum = (list: PlatformInvoice[]) => exactMoney(list.reduce((n, x) => n + x.total, 0))

// What is late, what comes next and what came in, with GST.
function Money({ invoices }: { invoices: PlatformInvoice[] }) {
  const late = invoices.filter(states.Overdue)
  const next = invoices.filter((x) => states.Unpaid(x) && !x.overdue)
  const from = yearStart(day())
  const paid = invoices.filter((x) => x.paid && x.paid >= from)
  const soonest = next.map((x) => x.due).sort()[0]
  return (
    <dl className="owner-money">
      <div data-late={late.length > 0 || undefined}>
        <dt>Overdue</dt>
        <dd>{sum(late)}</dd>
        <dd>
          {late.length
            ? `${plural(late.length, 'invoice')}, ${plural(new Set(late.map((x) => x.school)).size, 'school')}`
            : 'Nobody is late'}
        </dd>
      </div>
      <div>
        <dt>Still to come</dt>
        <dd>{sum(next)}</dd>
        <dd>
          {soonest
            ? `${plural(next.length, 'invoice')}, first due ${pretty(soonest)}`
            : 'Nothing else is unpaid'}
        </dd>
      </div>
      <div>
        <dt>Received since {pretty(from, true)}</dt>
        <dd>{sum(paid)}</dd>
        <dd>{paid.length ? plural(paid.length, 'invoice') : 'No payment yet'}</dd>
      </div>
    </dl>
  )
}
