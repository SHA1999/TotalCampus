'use client'
import { EditablePhoto } from '@campus/workspace/features/photos/Photos'
import { useState } from 'react'
import {
  classTitle,
  type Family,
  type FamilyChild,
  type FamilyInbox,
  type FamilyRecord,
  type Messages,
} from '@campus/contracts'
import { Select, Tabs } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'
import { AlertsView } from './AlertsView'
import { AttendanceView } from './AttendanceView'
import { ExamsView } from './ExamsView'
import { FeesView } from './FeesView'
import { MessagesView } from './MessagesView'
import { OverviewView } from './OverviewView'
import { TimetableView } from './TimetableView'
import './portal.css'

const views = [
  'Overview',
  'Attendance',
  'Timetable',
  'Exams',
  'Fees',
  'Messages',
  'Alerts',
] as const

export function PortalPage() {
  const { data, error, reload } = useReport<Family>('portal')
  const [chosen, setChosen] = useState<string>()
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="the portal" />
    )
  const child = data.children.find((x) => x.id === chosen) ?? data.children[0]
  return (
    <div className="finance-page">
      <header className="heading">
        <div className="portal-person">
          {child && <EditablePhoto name={child.name} who={'student:' + child.id} edit />}
          <div>
            <h1>Portal</h1>
            <p className="portal-child">
              {child ? describe(child) : 'Attendance, timetable, results and fees.'}
            </p>
          </div>
        </div>
        <a className="portal-phone" href="/m">
          Open the phone app
        </a>
        {data.children.length > 1 && (
          <Select
            label="Student"
            value={child.id}
            onChange={setChosen}
            options={data.children.map((x) => ({ value: x.id, label: x.name }))}
          />
        )}
      </header>
      {child ? (
        <ChildRecord key={child.id} family={data} child={child} />
      ) : (
        <section className="panel">
          <p className="finance-empty">
            No student is linked to your sign-in yet. Ask the school office to verify and link it.
          </p>
        </section>
      )}
    </div>
  )
}

function describe(child: FamilyChild) {
  return [
    child.name,
    `${classTitle(child.grade)}${child.section ? ' ' + child.section : ''}`,
    child.roll && `Roll ${child.roll}`,
    child.admissionNo,
    !child.active && 'Left the school',
  ]
    .filter(Boolean)
    .join(' · ')
}

function ChildRecord({ family, child }: { family: Family; child: FamilyChild }) {
  const { data, error, reload } = useReport<FamilyRecord>('portal/students/' + child.id)
  const [view, setView] = useState<string>('Overview')
  // Unread counts on the tab labels. Each view reloads them after a change.
  const alerts = useReport<FamilyInbox>('portal/notifications')
  const messages = useReport<Messages>('messages')
  const unreadAlerts = alerts.data?.unread ?? 0
  const unreadMessages =
    messages.data?.threads.filter((t) => t.unread && t.studentId === child.id).length ?? 0
  const labels = views.map((v) =>
    v === 'Alerts' && unreadAlerts
      ? `Alerts (${unreadAlerts})`
      : v === 'Messages' && unreadMessages
        ? `Messages (${unreadMessages})`
        : v,
  )
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="the student’s record" />
    )
  const shared = { record: data, child, today: family.today }
  return (
    <>
      {error && <div role="alert">{error}</div>}
      <Tabs
        values={labels}
        value={labels[views.indexOf(view as (typeof views)[number])]}
        select={(label) => setView(views[labels.indexOf(label)])}
      />
      {view === 'Overview' && <OverviewView {...shared} notices={family.notices} />}
      {view === 'Attendance' && <AttendanceView {...shared} reload={reload} />}
      {view === 'Timetable' && <TimetableView record={data} today={family.today} />}
      {view === 'Exams' && <ExamsView record={data} />}
      {view === 'Fees' && (
        <FeesView record={data} child={child} today={family.today} reload={reload} />
      )}
      {view === 'Messages' && <MessagesView child={child} changed={() => void messages.reload()} />}
      {view === 'Alerts' && <AlertsView changed={() => void alerts.reload()} />}
    </>
  )
}
