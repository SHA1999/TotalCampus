'use client'
import dynamic from 'next/dynamic'
import { Person } from '@campus/workspace/features/photos/Photos'
import { useEffect, useState } from 'react'
import { Play, Search, Settings2, X } from 'lucide-react'
import {
  classTitle,
  classLabel,
  type OnboardingDashboard,
  type OnboardingRow,
  type OnboardingState,
} from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { request } from '@campus/api-client'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { money, pretty } from '@campus/workspace/lib/format'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { StateBadge } from './StateBadge'
import '../applications/applications.css'
import './onboarding.css'

const CaseDialog = dynamic(() => import('./CaseDialog').then((m) => m.CaseDialog), {
  loading: () => <LoadingOverlay />,
})
const OnboardingSettingsDialog = dynamic(
  () => import('./OnboardingSettingsDialog').then((m) => m.OnboardingSettingsDialog),
  { loading: () => <LoadingOverlay /> },
)

const views: Record<string, (r: OnboardingRow) => boolean> = {
  'Needs a person': (r) =>
    r.openTasks > 0 ||
    r.status === 'Failed' ||
    r.escalated ||
    r.state === 'Review' ||
    r.linkPending,
  'With family': (r) =>
    (['Invited', 'Collecting', 'Corrections'] as OnboardingState[]).includes(r.state),
  Payment: (r) => r.state === 'AwaitingPayment',
  Admitted: (r) => r.state === 'Completed',
  Closed: (r) => r.state === 'Cancelled' || r.state === 'Rejected',
  All: () => true,
}

export function OnboardingPage() {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<OnboardingDashboard>('onboarding')
  const [view, setView] = useState('Needs a person')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string>()
  const [settings, setSettings] = useState(false)
  const [starting, setStarting] = useState('')
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  // Opened from a lead with ?case=<id>.
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get('case')
    if (id) setOpen(id)
  }, [])
  // The automation moves cases in the background, so the desk refreshes while it is open.
  useEffect(() => {
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible' && !open && !settings) void reload()
    }, 10_000)
    return () => clearInterval(timer)
  }, [reload, open, settings])
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="onboarding" />
    )
  const m = data.metrics
  const term = q.trim().toLowerCase()
  const shown = data.rows.filter(
    (r) =>
      views[view](r) &&
      (!term ||
        [r.student, r.guardian, r.reference, r.studentNumber ?? ''].some((v) =>
          v.toLowerCase().includes(term),
        )),
  )
  const tiles: [string, number | string, string?][] = [
    ['Converted leads', m.converted, m.wonDeals ? `of ${m.wonDeals} won deals` : undefined],
    ['Pending documents', m.pendingDocuments],
    ['Pending checks', m.pendingVerification],
    ['Exceptions', m.exceptions],
    ['Pending payment', m.pendingPayment],
    [
      'Admitted',
      m.admitted,
      m.conversionRate === null ? undefined : `${m.conversionRate}% of won deals`,
    ],
    ['Students created', m.studentsCreated],
    ['Failed steps', m.failed],
    ['Needs a person', m.needsPerson],
    [
      'Average time',
      m.averageHours === null
        ? '–'
        : m.averageHours < 48
          ? `${m.averageHours} h`
          : `${Math.round(m.averageHours / 24)} d`,
      m.completionRate === null ? undefined : `${m.completionRate}% completed`,
    ],
  ]
  const start = async (lead: string) => {
    if (starting) return
    setStarting(lead)
    setProblem('')
    try {
      await request('onboarding/start', token, { lead })
      setNotice('Admission case opened.')
      await reload()
    } catch (err) {
      setProblem((err as Error).message)
    } finally {
      setStarting('')
    }
  }
  return (
    <div className="finance-page onboarding">
      <header className="heading">
        <div>
          <h1>Admissions</h1>
          <p>
            Every admission is one case: a won lead or an accepted online application opens it, the
            family fills in the form and uploads documents, staff check them, the fee is paid online
            or at the office, and the case creates the student.
          </p>
        </div>
        {data.canConfigure && (
          <div className="finance-actions">
            <Button onClick={() => setSettings(true)}>
              <Settings2 size={16} /> Onboarding settings
            </Button>
          </div>
        )}
      </header>
      <section className="onboarding-metrics" aria-label="Onboarding summary">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="metric">
            <small>{label}</small>
            <b>{value}</b>
            {note && <small>{note}</small>}
          </div>
        ))}
      </section>
      {data.channels.length === 0 && (
        <p role="status" className="onboarding-warning onboarding-banner">
          No email, SMS or WhatsApp connector is set up, so nothing reaches families automatically.
          Open a case and use Copy link to send the form yourself, and record fees paid at the
          office from the case.
        </p>
      )}
      {data.wonWithoutCase.length > 0 && (
        <section className="panel onboarding-waiting" aria-label="Won deals without onboarding">
          <strong>Won deals without onboarding</strong>
          {data.wonWithoutCase.map((w) => (
            <p key={w.lead}>
              <span>
                {w.student} · {classLabel(w.grade)}
                {w.error && <small className="error-text">{w.error}</small>}
              </span>
              {data.canWrite && (
                <Button
                  variant="secondary"
                  disabled={!!starting}
                  onClick={() => void start(w.lead)}
                >
                  <Play size={15} /> {w.error ? 'Retry onboarding' : 'Start onboarding'}
                </Button>
              )}
            </p>
          ))}
          {problem && <div role="alert">{problem}</div>}
        </section>
      )}
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={Object.keys(views)} value={view} select={setView} />
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Search onboarding"
              placeholder="Search child, guardian, reference or Student ID…"
              maxLength={80}
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
            {q && (
              <button type="button" aria-label="Clear search" onClick={() => setQ('')}>
                <X size={16} />
              </button>
            )}
          </label>
        </div>
        {shown.length ? (
          <div className="table-wrap finance-table">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Class</th>
                  <th>Guardian</th>
                  <th>Stage</th>
                  <th>Fee</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.id}>
                    <td className="wrap">
                      <Person name={r.student} who={'lead:' + r.id}>
                        <button
                          className="text-action"
                          aria-label={`Open onboarding of ${r.student}`}
                          onClick={() => setOpen(r.id)}
                        >
                          {r.student}
                        </button>
                        <small>{r.studentNumber ?? r.reference}</small>
                      </Person>
                    </td>
                    <td data-label="Class">
                      {classTitle(r.grade)}
                      <small>{r.year}</small>
                    </td>
                    <td data-label="Guardian">{r.guardian}</td>
                    <td data-label="Stage">
                      <StateBadge row={r} />
                      {r.error && <small className="error-text">{r.error}</small>}
                      {r.linkPending && !r.error && <small>Link not sent yet</small>}
                      {r.openTasks > 0 && !r.error && (
                        <small>
                          {r.openTasks} open task{r.openTasks > 1 ? 's' : ''}
                        </small>
                      )}
                    </td>
                    <td data-label="Fee">{r.feeNet === null ? '–' : money(r.feeNet)}</td>
                    <td data-label="Updated">{pretty(r.updated, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-empty">
            {term ? 'No cases match this search.' : `No cases in ${view.toLowerCase()}.`}
          </p>
        )}
      </section>
      {open && (
        <CaseDialog
          id={open}
          close={() => setOpen(undefined)}
          changed={(message) => {
            setNotice(message)
            void reload()
          }}
        />
      )}
      {settings && (
        <OnboardingSettingsDialog
          close={() => setSettings(false)}
          saved={(message) => {
            setNotice(message)
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}
