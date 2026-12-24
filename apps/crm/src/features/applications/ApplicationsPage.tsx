'use client'
import dynamic from 'next/dynamic'
import { Person } from '@campus/workspace/features/photos/Photos'
import { useState } from 'react'
import { CalendarClock, Copy, Search, Settings2, Upload, X } from 'lucide-react'
import {
  classList,
  classTitle,
  type Application,
  type ApplicationDesk,
  type ApplicationStatus,
} from '@campus/contracts'
import { Button, Tabs } from '@campus/ui'
import { useBranches } from '@campus/workspace/features/branches/Branches'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { LoadingOverlay, LoadingPanel } from '@campus/workspace/layouts/Loading'
import { pretty, money } from '@campus/workspace/lib/format'
import { useNotice, useReport } from '@campus/workspace/features/forms/shared'
import { ApplicationBadge } from './ApplicationBadge'
import './applications.css'

const ApplicationDialog = dynamic(
  () => import('./ApplicationDialog').then((m) => m.ApplicationDialog),
  { loading: () => <LoadingOverlay /> },
)
const SettingsDialog = dynamic(() => import('./SettingsDialog').then((m) => m.SettingsDialog), {
  loading: () => <LoadingOverlay />,
})
const SlotsDialog = dynamic(() => import('./SlotsDialog').then((m) => m.SlotsDialog), {
  loading: () => <LoadingOverlay />,
})
const ImportDialog = dynamic(
  () => import('@campus/workspace/features/forms/ImportDialog').then((m) => m.ImportDialog),
  { loading: () => <LoadingOverlay /> },
)

const views: Record<string, ApplicationStatus[]> = {
  'To review': ['Submitted', 'Interview'],
  Waitlist: ['Waitlisted'],
  Offers: ['Offered', 'Accepted'],
  Admitted: ['Admitted'],
  Closed: ['Declined', 'Rejected', 'Withdrawn'],
}

export function ApplicationsPage() {
  const { school } = useWorkspace().data
  const { several, name: branchName } = useBranches()
  const { data, error, reload } = useReport<ApplicationDesk>('applications')
  const [view, setView] = useState('To review')
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string>()
  const [dialog, setDialog] = useState<'settings' | 'slots' | 'import'>()
  const { setNotice, toast } = useNotice()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="applications" />
    )
  const link = `/apply/${school}`
  const term = q.trim().toLowerCase()
  const matches = (a: Application) =>
    !term ||
    [a.student, a.guardian, a.reference, a.phone].some((v) => v.toLowerCase().includes(term))
  const shown = data.applications.filter((a) => views[view].includes(a.status) && matches(a))
  const counts = Object.fromEntries(
    ['To review', 'Waitlist', 'Offers'].map((name) => [
      name,
      data.applications.filter((a) => views[name].includes(a.status)).length,
    ]),
  )
  return (
    <div className="finance-page applications">
      <header className="heading">
        <div>
          <h1>Applications</h1>
          <p>
            {data.settings.open
              ? `Open for ${classList(data.settings.grades)} in ${data.settings.year}.`
              : 'Online applications are closed.'}{' '}
            Families apply at{' '}
            <a href={link} target="_blank" rel="noreferrer">
              {link}
            </a>
            <button
              className="icon"
              aria-label="Copy application form link"
              onClick={() => {
                void navigator.clipboard
                  ?.writeText(window.location.origin + link)
                  .then(() => setNotice('Link copied'))
              }}
            >
              <Copy size={15} />
            </button>
          </p>
        </div>
        {data.canWrite && (
          <div className="finance-actions">
            <Button variant="secondary" onClick={() => setDialog('import')}>
              <Upload size={16} /> Import students
            </Button>
            <Button variant="secondary" onClick={() => setDialog('slots')}>
              <CalendarClock size={16} /> Interview slots
            </Button>
            <Button onClick={() => setDialog('settings')}>
              <Settings2 size={16} /> Admission settings
            </Button>
          </div>
        )}
      </header>
      {!data.settings.open && (
        <div role="status" className="applications-closed">
          <span>
            <b>Families cannot apply online yet.</b> Open applications and share the link. Each one
            then appears here for you to interview, offer a place or put on the waitlist, and is
            added to Leads. Leads you win yourself do not need this page.
          </span>
          {data.canWrite && (
            <Button onClick={() => setDialog('settings')}>Open applications</Button>
          )}
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      <section className="panel" aria-label={view}>
        <div className="toolbar">
          <Tabs values={Object.keys(views)} value={view} select={setView} counts={counts} />
          <label className="search">
            <Search size={17} />
            <input
              aria-label="Search applications"
              placeholder="Search child, guardian, phone or reference…"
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
                  <th>Applicant</th>
                  <th>Class</th>
                  <th>Guardian</th>
                  <th>Status</th>
                  <th>Fee</th>
                  <th>Received</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((a) => (
                  <tr key={a.id}>
                    <td className="wrap">
                      <Person name={a.student} who={'lead:' + a.id}>
                        <button
                          className="text-action"
                          aria-label={`Open application of ${a.student}`}
                          onClick={() => setOpen(a.id)}
                        >
                          {a.student}
                        </button>
                        <small>{a.reference}</small>
                      </Person>
                    </td>
                    <td data-label="Class">
                      {classTitle(a.grade)}
                      {several && <small>{branchName(a.branchId)}</small>}
                    </td>
                    <td data-label="Guardian">
                      <span>
                        {a.guardian}
                        <small>{a.phone}</small>
                      </span>
                    </td>
                    <td data-label="Status">
                      <ApplicationBadge status={a.status} />
                      {a.waitlist && <small>Position {a.waitlist}</small>}
                    </td>
                    <td data-label="Fee">
                      {a.feeStatus}
                      {a.feeStatus === 'Due' && data.settings.fee > 0 && (
                        <small>{money(data.settings.fee)}</small>
                      )}
                    </td>
                    <td data-label="Received">{pretty(a.created, true)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="finance-empty">
            {term
              ? 'No applications match this search.'
              : data.applications.length
                ? `No applications under ${view}.`
                : 'No family has applied online yet.'}
          </p>
        )}
      </section>
      {open && (
        <ApplicationDialog
          id={open}
          desk={data}
          close={() => setOpen(undefined)}
          changed={(message) => {
            setNotice(message)
            void reload()
          }}
        />
      )}
      {dialog === 'settings' && (
        <SettingsDialog
          settings={data.settings}
          close={() => setDialog(undefined)}
          done={() => {
            setDialog(undefined)
            setNotice('Admission settings saved')
            void reload()
          }}
        />
      )}
      {dialog === 'slots' && (
        <SlotsDialog
          slots={data.slots}
          today={data.today}
          close={() => setDialog(undefined)}
          changed={() => void reload()}
        />
      )}
      {dialog === 'import' && (
        <ImportDialog
          kind="students"
          close={() => setDialog(undefined)}
          done={(saved) => {
            setDialog(undefined)
            setNotice(saved === 1 ? '1 student imported' : `${saved} students imported`)
            void reload()
          }}
        />
      )}
      {toast}
    </div>
  )
}
