'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import {
  auditCategories,
  automationLogin,
  type AccountSecurity,
  type AuditEntry,
  type AuditPage as Page,
  type SecurityAdmin,
} from '@campus/contracts'
import { Button, Select, Tabs, useConfirmation, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import { saveCsv } from '@campus/workspace/lib/csv'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useWork } from '@campus/workspace/lib/useWork'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { SessionTable, when } from './SessionTable'
import { recordText } from './auditText'
import './security.css'

const views = ['Activity', 'Sessions', 'Accounts'] as const

export function AuditPage() {
  const [view, setView] = useState<string>('Activity')
  return (
    <div className="finance-page security-page">
      <header className="heading">
        <div>
          <h1>Audit log</h1>
          <p>
            Sign-ins, account changes, edits to school records and CSV downloads. Entries cannot be
            changed.
          </p>
        </div>
      </header>
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={views} value={view} select={setView} />
        </div>
        {view === 'Activity' ? <Activity /> : <People view={view} />}
      </section>
    </div>
  )
}

// Every value as it was saved, for the download. The database cuts record values to 200 characters.
function describe(entry: AuditEntry) {
  const parts = Object.entries(entry.detail).map(([key, value]) => {
    const label = key.replace(/_/g, ' ')
    if (Array.isArray(value)) return `${label}: ${value[0] ?? 'empty'} → ${value[1] ?? 'empty'}`
    return `${label}: ${value ?? 'empty'}`
  })
  return parts
}

function Activity() {
  const { token } = useWorkspace()
  const [category, setCategory] = useState('All')
  const [person, setPerson] = useState('')
  const [entries, setEntries] = useState<AuditEntry[]>()
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const { setNotice, toast } = useNotice()
  const step = useRef(0)
  const load = useCallback(
    async (before?: number) => {
      const current = ++step.current
      setBusy(true)
      setError('')
      const query = new URLSearchParams()
      if (category !== 'All') query.set('category', category)
      if (person) query.set('person', person)
      if (before) query.set('before', String(before))
      try {
        const page = await request<Page>('auth/audit?' + query, token)
        if (current !== step.current) return
        setEntries((old) => (before ? [...(old ?? []), ...page.entries] : page.entries))
        setMore(page.more)
      } catch (e) {
        if (current === step.current) setError((e as Error).message)
      } finally {
        if (current === step.current) setBusy(false)
      }
    },
    [category, person, token],
  )
  useEffect(() => {
    void load()
    return () => {
      step.current++
    }
  }, [load])
  // The server finds every entry that matches, so the download is not limited to the rows on screen.
  async function download() {
    setBusy(true)
    setError('')
    try {
      const page = await request<Page>('auth/audit/download', token, {
        ...(category === 'All' ? {} : { category }),
        ...(person ? { person } : {}),
      })
      saveCsv('audit-log.csv', [
        [
          'When',
          'Who',
          'Category',
          'Action',
          'About',
          'Record type',
          'Record',
          'IP address',
          'Details',
        ],
        ...page.entries.map((e) => [
          e.at,
          e.actor ?? '',
          e.category,
          e.action,
          e.subject ?? '',
          e.entity ?? '',
          e.record ?? '',
          e.ip ?? '',
          describe(e).join('; '),
        ]),
      ])
      const count = page.entries.length.toLocaleString('en-IN')
      setNotice(
        page.more
          ? `The newest ${count} entries were downloaded. Filter to get older ones.`
          : count + (page.entries.length === 1 ? ' entry' : ' entries') + ' downloaded',
      )
      await load()
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <form
        className="toolbar audit-filters"
        onSubmit={(ev) => {
          ev.preventDefault()
          const value = String(new FormData(ev.currentTarget).get('person') ?? '')
            .trim()
            .toLowerCase()
          setPerson(value)
        }}
      >
        <label>
          <span>Type</span>
          <Select
            label="Type"
            value={category}
            options={['All', ...auditCategories]}
            onChange={setCategory}
          />
        </label>
        <label className="search">
          <span className="sr-only">Username</span>
          <input
            name="person"
            placeholder="Filter by username"
            defaultValue={person}
            maxLength={40}
          />
        </label>
        <Button type="submit" variant="secondary">
          Filter
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy || !entries?.length}
          onClick={() => void download()}
          className="push"
        >
          <Download size={15} /> Download CSV
        </Button>
      </form>
      {error && <div role="alert">{error}</div>}
      {!entries ? (
        <LoadingPanel label="audit log" />
      ) : entries.length ? (
        <div className="table-wrap finance-table audit-table">
          <table>
            <thead>
              <tr>
                <th>When</th>
                <th>Who</th>
                <th>What</th>
                <th>Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => {
                const said = e.category === 'Record' && e.entity ? recordText(e) : undefined
                return (
                  <tr key={e.id}>
                    <td data-label="When">{when(e.at)}</td>
                    <td data-label="Who">
                      {e.actor ?? (e.category === 'Sign-in' ? e.subject : 'System')}
                    </td>
                    <td className="wrap">
                      <strong>
                        <span
                          className={
                            'badge ' + ['s0', 's2', 's1', 's3'][auditCategories.indexOf(e.category)]
                          }
                        >
                          {e.category}
                        </span>{' '}
                        {said?.what ?? e.action}
                      </strong>
                      <small>
                        {said
                          ? said.title
                          : e.entity
                            ? e.entity.replace(/_/g, ' ') + ' ' + (e.record ?? '')
                            : e.subject && e.subject !== e.actor && e.category !== 'Sign-in'
                              ? 'For ' + e.subject
                              : ''}
                      </small>
                    </td>
                    <td className="wrap audit-detail">
                      {e.ip && <small>IP address: {e.ip}</small>}
                      {(said?.lines ?? describe(e)).slice(0, 5).map((line) => (
                        <small key={line}>{line}</small>
                      ))}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="finance-empty">No entries match.</p>
      )}
      {more && (
        <footer>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => void load(entries?.at(-1)?.id)}
          >
            {busy ? 'Loading…' : 'Show older entries'}
          </Button>
        </footer>
      )}
      {toast}
    </>
  )
}

function People({ view }: { view: string }) {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<SecurityAdmin>('auth/admin')
  const { working, run } = useWork()
  const { ask, confirmation } = useConfirmation()
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="sessions" />
    )
  const me = data.sessions.find((s) => s.current)?.login
  async function secure(person: AccountSecurity, change: string, message: string) {
    await run(person.login, async () => {
      try {
        await request('auth/accounts/' + person.login, token, { change })
        setNotice(message)
      } catch (e) {
        setNotice((e as Error).message)
      }
      await reload()
    })
  }
  return (
    <>
      {view === 'Sessions' ? (
        <SessionTable
          people
          sessions={data.sessions}
          end={async (session) => {
            if (
              await ask({
                title: 'End this session?',
                description: `${session.name} will need to sign in again on ${session.client || 'that browser'}.`,
                action: 'End session',
                destructive: true,
              })
            ) {
              await request('auth/sessions/' + session.id + '/end', token, {})
              setNotice('Session ended')
              void reload()
            }
          }}
        />
      ) : (
        <div className="table-wrap finance-table account-table">
          <table>
            <thead>
              <tr>
                <th>Person</th>
                <th>Two-step</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Open sessions</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {data.accounts.map((a) => (
                <tr key={a.login}>
                  <td className="wrap">
                    <strong>{a.name}</strong>
                    <small>
                      {a.login === automationLogin
                        ? 'Runs school workflows. Nobody can sign in as it.'
                        : `${a.login} · ${a.profiles.join(', ')}`}
                    </small>
                  </td>
                  <td data-label="Two-step">
                    {a.login === automationLogin ? (
                      'Not needed'
                    ) : (
                      <span className={'badge ' + (a.twoStep ? 's4' : 's1')}>
                        {a.twoStep ? 'On' : 'Off'}
                      </span>
                    )}
                  </td>
                  <td data-label="Status">
                    {a.login === automationLogin ? (
                      <span className="badge s0">System</span>
                    ) : !a.active ? (
                      <span className="badge s1">Inactive</span>
                    ) : a.lockedUntil ? (
                      <span className="badge s3">Locked until {when(a.lockedUntil)}</span>
                    ) : (
                      <span className="badge s4">Active</span>
                    )}
                  </td>
                  <td data-label="Last sign-in">{a.lastSignIn ? when(a.lastSignIn) : 'Never'}</td>
                  <td data-label="Open sessions">{a.openSessions}</td>
                  <td className="account-actions">
                    {working === a.login && <Working>Saving…</Working>}
                    {a.lockedUntil && (
                      <button
                        className="text-action"
                        disabled={!!working}
                        aria-label={'Unlock ' + a.name}
                        onClick={() => secure(a, 'unlock', a.name + ' can sign in again')}
                      >
                        Unlock
                      </button>
                    )}
                    {a.twoStep && a.login !== me && (
                      <button
                        className="text-action"
                        disabled={!!working}
                        aria-label={'Reset two-step sign-in for ' + a.name}
                        onClick={async () => {
                          if (
                            await ask({
                              title: 'Reset two-step sign-in?',
                              description: `${a.name} will sign in with their password only until they turn it on again. Use this when they have lost their phone and recovery codes.`,
                              action: 'Reset two-step',
                              destructive: true,
                            })
                          )
                            await secure(a, 'resetTwoStep', 'Two-step sign-in reset for ' + a.name)
                        }}
                      >
                        Reset two-step
                      </button>
                    )}
                    {a.openSessions > 0 && a.login !== me && (
                      <button
                        className="text-action"
                        disabled={!!working}
                        aria-label={'Sign out ' + a.name + ' everywhere'}
                        onClick={async () => {
                          if (
                            await ask({
                              title: 'Sign out ' + a.name + ' everywhere?',
                              description: `All ${a.openSessions} open session${a.openSessions === 1 ? '' : 's'} end now.`,
                              action: 'Sign out everywhere',
                              destructive: true,
                            })
                          )
                            await secure(a, 'endSessions', a.name + ' was signed out everywhere')
                        }}
                      >
                        Sign out everywhere
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {confirmation}
      {toast}
    </>
  )
}
