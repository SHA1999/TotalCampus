'use client'
import { EditablePhoto } from '@campus/workspace/features/photos/Photos'
import { Suspense, useState } from 'react'
import { useRouter } from 'next/navigation'
import type {
  Family,
  FamilyBills,
  FamilyChild,
  FamilyInbox,
  FamilyRecord,
  Messages,
  MessageThread,
} from '@campus/contracts'
import { Select, Tabs } from '@campus/ui'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useReport } from '@campus/workspace/features/forms/shared'
import { firstName, hasSeveral, listed, studying } from '@campus/workspace/lib/child'
import { everyone, useChild } from '@campus/workspace/lib/useChild'
import { AlertsView } from './AlertsView'
import { AttendanceView } from './AttendanceView'
import { ExamsView } from './ExamsView'
import { describe } from './describe'
import { FamilyHomeView } from './FamilyHomeView'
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

const familyViews = ['Home', 'Fees', 'Messages', 'Alerts'] as const

export function PortalPage() {
  return (
    <Suspense fallback={<LoadingPanel label="the portal" />}>
      <Portal />
    </Suspense>
  )
}

function Portal() {
  const router = useRouter()
  const { data, error, reload } = useReport<Family>('portal')
  const { child, all, remember } = useChild(data?.children)
  if (!data)
    return error ? (
      <div role="alert">
        {error} <button onClick={() => void reload()}>Try again</button>
      </div>
    ) : (
      <LoadingPanel label="the portal" />
    )
  const choose = (value: string) => {
    remember(value)
    router.push('/portal?student=' + value)
  }
  return (
    <div className="finance-page">
      <header className="heading">
        <div className="portal-person">
          {child && !all && (
            <EditablePhoto name={child.name} who={'student:' + child.id} edit key={child.id} />
          )}
          <div>
            <h1>Portal</h1>
            <p className="portal-child">
              {all
                ? listed(studying(data.children).map((x) => firstName(x.name)))
                : child
                  ? describe(child)
                  : 'Attendance, timetable, results and fees.'}
            </p>
          </div>
        </div>
        <a className="portal-phone" href="/m">
          Open the phone app
        </a>
        {child && data.children.length > 1 && (
          <Select
            label="Student"
            value={all ? everyone : child.id}
            onChange={choose}
            options={[
              ...(hasSeveral(data.children) ? [{ value: everyone, label: 'All children' }] : []),
              ...data.children.map((x) => ({ value: x.id, label: x.name })),
            ]}
          />
        )}
      </header>
      {all ? (
        <WholeFamily family={data} open={(x) => choose(x.id)} />
      ) : child ? (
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

// The tabs of a page, with how many alerts and messages are unread. Each view loads them again after
// a change.
function useTabs<T extends string>(views: readonly T[], mine: (thread: MessageThread) => boolean) {
  const [view, setView] = useState<T>(views[0])
  const alerts = useReport<FamilyInbox>('portal/notifications')
  const messages = useReport<Messages>('messages')
  const unread: Record<string, number> = {
    Alerts: alerts.data?.unread ?? 0,
    Messages: messages.data?.threads.filter((t) => t.unread && mine(t)).length ?? 0,
  }
  const labels = views.map((v) => (unread[v] ? `${v} (${unread[v]})` : v))
  const tabs = (
    <Tabs
      values={labels}
      value={labels[views.indexOf(view)]}
      select={(label) => setView(views[labels.indexOf(label)])}
    />
  )
  return { view, setView, tabs, alerts, messages }
}

function WholeFamily({ family, open }: { family: Family; open: (child: FamilyChild) => void }) {
  const { view, setView, tabs, alerts, messages } = useTabs(familyViews, () => true)
  const bills = useReport<FamilyBills>('portal/bills')
  return (
    <>
      {tabs}
      {view === 'Home' && (
        <FamilyHomeView
          family={family}
          bills={bills.data}
          open={open}
          pay={() => setView('Fees')}
        />
      )}
      {view === 'Fees' &&
        (bills.data ? (
          <FeesView
            groups={family.children.map((child) => ({
              child,
              bills: bills.data!.find((x) => x.id === child.id)?.bills ?? [],
            }))}
            today={family.today}
            reload={bills.reload}
          />
        ) : bills.error ? (
          <div role="alert">
            {bills.error} <button onClick={() => void bills.reload()}>Try again</button>
          </div>
        ) : (
          <LoadingPanel label="the fees" />
        ))}
      {view === 'Messages' && (
        <MessagesView kids={studying(family.children)} changed={() => void messages.reload()} />
      )}
      {view === 'Alerts' && <AlertsView changed={() => void alerts.reload()} />}
    </>
  )
}

function ChildRecord({ family, child }: { family: Family; child: FamilyChild }) {
  const { data, error, reload } = useReport<FamilyRecord>('portal/students/' + child.id)
  const { view, tabs, alerts, messages } = useTabs(views, (t) => t.studentId === child.id)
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
      {tabs}
      {view === 'Overview' && <OverviewView {...shared} notices={family.notices} />}
      {view === 'Attendance' && (
        <AttendanceView {...shared} kids={family.children} reload={reload} />
      )}
      {view === 'Timetable' && <TimetableView record={data} today={family.today} />}
      {view === 'Exams' && <ExamsView record={data} />}
      {view === 'Fees' && (
        <FeesView groups={[{ child, bills: data.bills }]} today={family.today} reload={reload} />
      )}
      {view === 'Messages' && (
        <MessagesView kids={[child]} changed={() => void messages.reload()} />
      )}
      {view === 'Alerts' && <AlertsView changed={() => void alerts.reload()} />}
    </>
  )
}
