'use client'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, Search } from 'lucide-react'
import {
  classTitle,
  supportTabs,
  toQuery,
  type SupportPage as Requests,
  type SupportTab,
  type WorkScope,
} from '@campus/contracts'
import { Pagination, Tabs } from '@campus/ui'
import { DueBadge } from '@campus/workspace/features/messages/DueBadge'
import { RequestView } from '@campus/workspace/features/messages/RequestView'
import { useNotice } from '@campus/workspace/features/forms/shared'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { pretty } from '@campus/workspace/lib/format'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { useQuery, useSettled } from '@campus/workspace/lib/useQuery'
import { ScopeTabs, seesEveryone } from '../home/ScopeTabs'
import './support.css'

const nothing: Record<SupportTab, string> = {
  Open: 'No request is open. New messages from parents to the school office show here.',
  Overdue: 'Nothing is overdue.',
  'Waiting for family': 'No request is waiting for a family.',
  Resolved: 'No request has been resolved yet.',
}

export function SupportPage() {
  const { data: workspace, refresh } = useWorkspace()
  const asked = useSearchParams()
  const [tab, setTab] = useState<SupportTab>('Open')
  const [scope, setScope] = useState<WorkScope>('mine')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(0)
  const [chosen, setChosen] = useState<string>()
  // A number on the home page or an alert opens its own list or request.
  useEffect(() => {
    const wanted = supportTabs.find((x) => x === asked.get('tab'))
    if (wanted) setTab(wanted)
    if (asked.get('scope') === 'all') setScope('all')
    if (asked.get('request')) setChosen(asked.get('request')!)
  }, [asked])
  const q = useSettled(query)
  useEffect(() => setPage(0), [tab, scope, q])
  const { data, error, reload, loading } = useQuery<Requests>(
    'crm/support' + toQuery({ tab, scope, q, page }),
  )
  useFollow(false, reload, 30_000)
  const { setNotice, toast } = useNotice()
  const changed = () => {
    void reload()
    // The number in the menu.
    void refresh()
  }
  const last = data ? Math.max(0, Math.ceil(data.total / data.size) - 1) : 0
  useEffect(() => {
    if (data && page > last) setPage(last)
  }, [data, page, last])
  return (
    <section className="crm support" aria-busy={loading}>
      <header className="heading">
        <div>
          <h1>Support</h1>
          <p>
            Requests from parents to the school office. Resolve each one within{' '}
            {workspace.crm.support.days === 1
              ? 'a school day'
              : workspace.crm.support.days + ' school days'}
            .
          </p>
        </div>
        {seesEveryone(workspace.permissions) && <ScopeTabs scope={scope} choose={setScope} />}
      </header>
      <div className="flex crm-bar">
        <Tabs
          values={supportTabs}
          value={tab}
          select={(x) => setTab(x as SupportTab)}
          counts={
            data && {
              Open: data.counts.open,
              Overdue: data.counts.overdue,
              'Waiting for family': data.counts.waiting,
            }
          }
        />
        <label className="search">
          <Search size={16} />
          <input
            type="search"
            aria-label="Search requests"
            placeholder="Search requests…"
            maxLength={80}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data && !error && <LoadingPanel label="requests" />}
      {data && (
        <div className={'panel support-layout' + (chosen ? ' reading' : '')}>
          <div className="support-list">
            {!data.items.length && (
              <p className="support-empty">
                {q ? 'No request matches your search.' : nothing[tab]}
              </p>
            )}
            <ul aria-label="Requests">
              {data.items.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    aria-current={r.id === chosen ? 'true' : undefined}
                    onClick={() => setChosen(r.id)}
                  >
                    <span className="support-top">
                      <strong>
                        {r.unread && <i className="support-new" role="img" aria-label="New" />}
                        {r.subject}
                      </strong>
                      {r.due ? (
                        <DueBadge at={r.due} />
                      ) : (
                        <small>{pretty(r.resolved ?? r.updated)}</small>
                      )}
                    </span>
                    <span>
                      {r.guardian} · {r.student}
                      {r.grade !== null && ', ' + classTitle(r.grade)}
                    </span>
                    <span>{r.ownerName ? 'With ' + r.ownerName : 'With any manager'}</span>
                  </button>
                </li>
              ))}
            </ul>
            {data.total > data.size && (
              <Pagination
                total={data.total}
                last={last}
                count={data.size}
                start={Math.min(page, last) * data.size}
                page={page}
                setPage={setPage}
              />
            )}
          </div>
          {chosen ? (
            <div className="support-open">
              <button className="text-action support-back" onClick={() => setChosen(undefined)}>
                <ArrowLeft size={15} /> Back to requests
              </button>
              <RequestView
                key={chosen}
                id={chosen}
                changed={changed}
                handedOver={(name) => {
                  setChosen(undefined)
                  setNotice('Handed over to ' + name)
                }}
              />
            </div>
          ) : (
            <p className="support-empty">Choose a request to read it.</p>
          )}
        </div>
      )}
      {toast}
    </section>
  )
}
