'use client'
import dynamic from 'next/dynamic'
import { Person } from '@campus/workspace/features/photos/Photos'
import { useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { Play, Search, Settings2, UserPlus, X } from 'lucide-react'
import {
  classTitle,
  classLabel,
  type OnboardingDashboard,
  type OnboardingRow,
  type OnboardingState,
} from '@campus/contracts'
import { Button, Tabs, Working } from '@campus/ui'
import { request } from '@campus/api-client'
import {
  allBranches,
  BranchFilter,
  useBranches,
} from '@campus/workspace/features/branches/Branches'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { money, pretty } from '@campus/workspace/lib/format'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { nextStep } from './nextStep'
import { StateBadge } from './StateBadge'
import '../applications/applications.css'
import './onboarding.css'

const CaseDialog = dynamic(() => import('./CaseDialog').then((m) => m.CaseDialog), {
  loading: () => <LoadingOverlay />,
})
const WalkInDialog = dynamic(() => import('./WalkInDialog').then((m) => m.WalkInDialog), {
  loading: () => <LoadingOverlay />,
})
const OnboardingSettingsDialog = dynamic(
  () => import('./OnboardingSettingsDialog').then((m) => m.OnboardingSettingsDialog),
  { loading: () => <LoadingOverlay /> },
)

const empty: Record<string, string> = {
  'Needs action': 'Nothing is waiting for the school. New cases open when a lead is won.',
  'Pending documents': 'No family is still filling in the form or sending documents.',
  'Payment due': 'No admission fee is waiting to be paid.',
  Admitted: 'No admissions are finished yet.',
  Closed: 'No cases were cancelled or rejected.',
  All: 'No admission cases yet. Open a lead and choose Win, or admit a walk-in family.',
}
const views: Record<string, (r: OnboardingRow) => boolean> = {
  'Needs action': (r) =>
    r.openTasks > 0 ||
    r.status === 'Failed' ||
    r.escalated ||
    r.state === 'Review' ||
    r.linkPending ||
    r.unplaced ||
    r.studentMissing,
  'Pending documents': (r) =>
    (['Invited', 'Collecting', 'Corrections'] as OnboardingState[]).includes(r.state),
  'Payment due': (r) => r.state === 'AwaitingPayment',
  Admitted: (r) => r.state === 'Completed',
  Closed: (r) => r.state === 'Cancelled' || r.state === 'Rejected',
  All: () => true,
}

// The states that pass by themselves, without staff or the family.
const automatic: OnboardingState[] = ['Verifying', 'CreatingStudent', 'Activating']

export function OnboardingPage() {
  const { token } = useWorkspace()
  const { data, error, reload } = useReport<OnboardingDashboard>('onboarding')
  const [picked, setView] = useState<string>()
  const [q, setQ] = useState('')
  const { several, name: branchName } = useBranches()
  const [branch, setBranch] = useState(allBranches)
  // The address names the open case, so a reload, Back and a copied link lead to the same child.
  const open = useSearchParams().get('case')
  const setOpen = (id: string) => window.history.pushState(null, '', '?case=' + id)
  const [settings, setSettings] = useState(false)
  const [walkIn, setWalkIn] = useState(false)
  const [starting, setStarting] = useState('')
  const [problem, setProblem] = useState('')
  const { setNotice, toast } = useNotice()
  // Cases that were asked for and that the automation has not opened yet.
  const [opening, setOpening] = useState<string[]>([])
  const waiting = opening.filter(
    (id) =>
      !data?.rows.some((r) => r.id === id) &&
      !data?.wonWithoutCase.some((w) => w.lead === id && w.error),
  )
  // The automation moves cases in the background, so the desk looks often while one is moving.
  const moving =
    waiting.length > 0 ||
    !!data?.rows.some((r) => automatic.includes(r.state) && r.status === 'Running')
  useFollow(moving && !settings, reload, settings ? undefined : 10_000)
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="onboarding" />
    )
  const m = data.metrics
  const won = data.wonWithoutCase.filter((w) => !waiting.includes(w.lead))
  const atBranch = (r: OnboardingRow) => branch === allBranches || (r.branch ?? 'none') === branch
  const counts = Object.fromEntries(
    ['Needs action', 'Pending documents', 'Payment due'].map((name) => [
      name,
      data.rows.filter((r) => views[name](r) && atBranch(r)).length,
    ]),
  )
  const due = data.rows.filter(views['Payment due']).reduce((sum, r) => sum + (r.feeNet ?? 0), 0)
  // Opens on the first list with work in it.
  const view = picked ?? Object.keys(counts).find((name) => counts[name]) ?? 'Needs action'
  const term = q.trim().toLowerCase()
  const shown = data.rows.filter(
    (r) =>
      views[view](r) &&
      atBranch(r) &&
      (!term ||
        [r.student, r.guardian, r.reference, r.studentNumber ?? ''].some((v) =>
          v.toLowerCase().includes(term),
        )),
  )
  const tiles: [string, number | string, string?][] = [
    [
      'In progress',
      data.rows.filter((r) => !['Completed', 'Cancelled', 'Rejected'].includes(r.state)).length,
      m.failed ? `${m.failed} with a failed step` : undefined,
    ],
    ['Fees to collect', money(due)],
    [
      'Admitted',
      m.admitted,
      m.conversionRate === null ? undefined : `${m.conversionRate}% of won leads`,
    ],
    [
      'Average time to admit',
      m.averageHours === null
        ? '–'
        : m.averageHours < 48
          ? `${m.averageHours} h`
          : `${Math.round(m.averageHours / 24)} days`,
    ],
  ]
  const start = async (lead: string) => {
    if (starting) return
    setStarting(lead)
    setProblem('')
    try {
      await request('onboarding/start', token, { lead })
      setOpening((ids) => [...ids, lead])
      // By then it is open, or listed here with the reason.
      setTimeout(() => setOpening((ids) => ids.filter((id) => id !== lead)), 30_000)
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
            From won lead to student: the family sends the form and documents, the school checks
            them, the fee is paid, and the student record is created.
          </p>
        </div>
        {(data.canWrite || data.canConfigure) && (
          <div className="finance-actions">
            {data.canWrite && (
              <Button onClick={() => setWalkIn(true)}>
                <UserPlus size={16} /> Admit a walk-in
              </Button>
            )}
            {data.canConfigure && (
              <Button variant="secondary" onClick={() => setSettings(true)}>
                <Settings2 size={16} /> Onboarding settings
              </Button>
            )}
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
      {!data.asksDocuments && data.canConfigure && (
        <p role="status" className="onboarding-warning onboarding-banner">
          Families are not asked for any documents yet. Add the ones the school needs, such as a
          birth certificate, in Onboarding settings.
        </p>
      )}
      {won.length > 0 && (
        <section className="panel onboarding-waiting" aria-label="Won deals without onboarding">
          <strong>Won deals without onboarding</strong>
          {won.map((w) => (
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
                  {starting === w.lead ? (
                    <Working>Starting…</Working>
                  ) : (
                    <>
                      <Play size={15} /> {w.error ? 'Retry onboarding' : 'Start onboarding'}
                    </>
                  )}
                </Button>
              )}
            </p>
          ))}
          {problem && <div role="alert">{problem}</div>}
        </section>
      )}
      {waiting.length > 0 && (
        <p className="onboarding-banner">
          <Working live>Opening the admission case…</Working>
        </p>
      )}
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={Object.keys(views)} value={view} select={setView} counts={counts} />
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
          <BranchFilter undecided value={branch} onChange={setBranch} />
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
                  <th>What’s next</th>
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
                      <small>
                        {r.year}
                        {several && ` · ${branchName(r.branch)}`}
                      </small>
                    </td>
                    <td data-label="Guardian">{r.guardian}</td>
                    <td data-label="Stage">
                      <StateBadge row={r} />
                      {r.error && <small className="error-text">{r.error}</small>}
                      {r.linkPending && r.state !== 'Invited' && !r.error && (
                        <small>Link not sent yet</small>
                      )}
                    </td>
                    <td data-label="What’s next" className="wrap">
                      {nextStep(r)}
                    </td>
                    <td data-label="Updated">{pretty(r.updated, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-empty">
            {term || branch !== allBranches ? 'No cases match this search.' : empty[view]}
          </p>
        )}
      </section>
      {open && (
        <CaseDialog
          key={open}
          id={open}
          close={() => window.history.replaceState(null, '', window.location.pathname)}
          changed={(message) => {
            setNotice(message)
            void reload()
          }}
        />
      )}
      {walkIn && (
        <WalkInDialog
          years={data.years}
          year={data.year}
          close={() => setWalkIn(false)}
          opened={(id, existing) => {
            setWalkIn(false)
            setNotice(
              existing
                ? 'This family already enquired, so their admission case is opened.'
                : 'Admission case opened. Fill in the form with the family.',
            )
            setOpen(id)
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
