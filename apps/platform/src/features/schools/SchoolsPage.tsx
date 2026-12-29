'use client'
import { Suspense, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ChevronRight, Plus, Search } from 'lucide-react'
import { accountStates, type PlatformOverview, type SchoolAccount } from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { exactMoney, pretty } from '@campus/workspace/lib/format'
import { attention } from '../overview/attention'
import { Loading, StateBadge } from '../shared/Shared'
import { AddSchool } from './AddSchool'
import { Limit, Use } from './Limit'
import { schoolPath } from './paths'
import { SchoolView } from './SchoolView'
import '../shared/owner.css'

export function SchoolsPage() {
  return (
    <Suspense fallback={<LoadingPanel label="Schools" />}>
      <Choice />
    </Suspense>
  )
}
function Choice() {
  const school = useSearchParams().get('school')
  return school ? <SchoolView key={school} school={school} /> : <SchoolList />
}

function SchoolList() {
  const { version } = useWorkspace()
  const router = useRouter()
  const { data, error, reload } = useQuery<PlatformOverview>('platform', version)
  const [search, setSearch] = useState('')
  const [state, setState] = useState('All')
  const [adding, setAdding] = useState(false)
  if (!data) return <Loading {...{ error, reload }} label="Schools" />
  const text = search.trim().toLowerCase()
  const matches = (x: SchoolAccount) =>
    [x.name, x.city, x.school, x.contact, ...x.codes].some((v) => v.toLowerCase().includes(text))
  const found = data.schools.filter(matches)
  const shown = found.filter((x) => state === 'All' || x.status === state)
  const todo = attention(shown, data.today)
  const used = accountStates.filter((s) => data.schools.some((x) => x.status === s))
  return (
    <div className="owner">
      <header className="heading">
        <div>
          <h1>Schools</h1>
          <p>Accounts, size and plan of every school. You see totals, never names of families.</p>
        </div>
        {data.role !== 'Viewer' && (
          <Button onClick={() => setAdding(true)}>
            <Plus size={16} />
            Add school
          </Button>
        )}
      </header>
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label="Schools">
        <div className="toolbar">
          <Tabs
            values={['All', ...used]}
            value={state}
            select={setState}
            counts={Object.fromEntries(
              ['All', ...used].map((s) => [
                s,
                s === 'All' ? found.length : found.filter((x) => x.status === s).length,
              ]),
            )}
          />
          <label className="search">
            <Search size={16} />
            <input
              aria-label="Search schools"
              placeholder="Name, city or code"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        </div>
        {shown.length ? (
          <div className="table-wrap finance-table owner-schools">
            <table>
              <thead>
                <tr>
                  <th>School</th>
                  <th>Account</th>
                  <th>Plan</th>
                  <th>Students</th>
                  <th>Used this week</th>
                  <th>To look at</th>
                  <th aria-label="Open" />
                </tr>
              </thead>
              <tbody>
                {shown.map((x) => (
                  <tr key={x.school} onClick={() => router.push(schoolPath(x.school))}>
                    <td>
                      <button className="owner-name">{x.name}</button>
                      <small>{[x.city, x.codes[0]].filter(Boolean).join(', ')}</small>
                    </td>
                    <td data-label="Account">
                      <div>
                        <StateBadge state={x.status} />
                        {x.status === 'Trial' && x.trialEnds && (
                          <small>until {pretty(x.trialEnds)}</small>
                        )}
                      </div>
                    </td>
                    <td data-label="Plan">
                      <div>
                        {x.plan?.name ?? 'None'}
                        {x.plan && <small>{exactMoney(x.monthly)} a month</small>}
                      </div>
                    </td>
                    <td data-label="Students">
                      <Limit account={x} />
                    </td>
                    <td data-label="Used this week">
                      <Use account={x} />
                    </td>
                    <td data-label="To look at" className="owner-look">
                      <div>
                        {todo
                          .filter((t) => t.school === x.school)
                          .map((t) => (
                            <span key={t.text}>{t.text[0].toUpperCase() + t.text.slice(1)}</span>
                          ))}
                      </div>
                    </td>
                    <td aria-hidden>
                      <ChevronRight size={16} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-empty">
            {data.schools.length
              ? 'No school matches. Try another word.'
              : 'Add your first school.'}
          </p>
        )}
      </section>
      {adding && (
        <AddSchool
          close={() => setAdding(false)}
          done={() => void reload()}
          show={(school) => router.push(schoolPath(school))}
        />
      )}
    </div>
  )
}
