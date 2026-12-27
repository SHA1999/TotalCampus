'use client'
import { useRef, useState } from 'react'
import Link from 'next/link'
import {
  CalendarCheck,
  CalendarClock,
  CheckCheck,
  ChevronRight,
  ClockAlert,
  LifeBuoy,
  ListChecks,
  MessagesSquare,
  UserPlus,
  type LucideIcon,
} from 'lucide-react'
import {
  classTitle,
  toQuery,
  dueKinds,
  type CrmToday,
  type WorkItem,
  type DueKind,
  type WorkScope,
} from '@campus/contracts'
import { DueBadge } from '@campus/workspace/features/messages/DueBadge'
import { NoticeBoard } from '@campus/workspace/features/notices/NoticeBoard'
import { LoadingPanel } from '@campus/workspace/layouts/Loading'
import { useWorkspace } from '@campus/workspace/layouts/workspace'
import { time } from '@campus/workspace/lib/format'
import { useFollow } from '@campus/workspace/lib/useFollow'
import { useQuery } from '@campus/workspace/lib/useQuery'
import { ScopeTabs } from './ScopeTabs'
import './home.css'

type Show = 'all' | 'late' | 'today'
const names: Record<DueKind, [string, string]> = {
  Request: ['request', 'requests'],
  'First reply': ['first reply', 'first replies'],
  'Follow-up': ['follow-up', 'follow-ups'],
  Task: ['task', 'tasks'],
}
const icons: Record<DueKind, LucideIcon> = {
  Request: LifeBuoy,
  'First reply': UserPlus,
  'Follow-up': CalendarCheck,
  Task: ListChecks,
}
const kindNames: Record<DueKind, string> = {
  Request: 'Support',
  'First reply': 'New lead',
  'Follow-up': 'Follow-up',
  Task: 'Task',
}
const first = 6
const sum = (counts: CrmToday['due']) => dueKinds.reduce((n, kind) => n + counts[kind], 0)
const spelled = (counts: CrmToday['due']) =>
  dueKinds
    .filter((kind) => counts[kind])
    .map((kind) => `${counts[kind]} ${names[kind][counts[kind] === 1 ? 0 : 1]}`)
    .join(', ')
const joined = (parts: (string | number | false | null | undefined)[]) =>
  parts.filter(Boolean).join(' · ')

function greeting() {
  const hour = Number(
    new Date().toLocaleString('en-GB', {
      hour: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata',
    }),
  )
  return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'
}
const longDay = (date: string) =>
  new Date(date).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'Asia/Kolkata',
  })
function wording(item: WorkItem) {
  const title =
    item.kind === 'First reply'
      ? 'First reply to ' + item.title
      : item.kind === 'Follow-up'
        ? 'Follow up with ' + item.title
        : item.title
  return {
    title,
    about: [item.about, item.grade !== null && classTitle(item.grade)].filter(Boolean).join(', '),
  }
}
const target = (item: WorkItem) =>
  item.kind === 'Request'
    ? '/crm/support?request=' + item.id
    : item.lead
      ? '/admissions?lead=' + item.lead
      : '/crm/tasks'

// The CRM home: what is new, what is due and what is late for this person today.
export function Home() {
  const { data: workspace, version } = useWorkspace()
  const [scope, setScope] = useState<WorkScope>('mine')
  const { data, error, reload } = useQuery<CrmToday>('crm/today' + toQuery({ scope }), version)
  useFollow(false, reload, 60_000)
  const [show, setShow] = useState<Show>('all')
  const [full, setFull] = useState(false)
  const list = useRef<HTMLElement>(null)
  const late = data ? sum(data.late) : 0
  const due = data ? sum(data.due) : 0
  // A tile opens its own part of the list, which on a phone is further down.
  const filter = (wanted: Show) => {
    const next = show === wanted ? 'all' : wanted
    setShow(next)
    setFull(next !== 'all')
    if (next !== 'all') list.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }
  const inbox = data ? data.inbox.leads + data.inbox.senders : 0
  const items = data?.first.filter((x) => show === 'all' || x.late === (show === 'late')) ?? []
  const total = show === 'late' ? late : show === 'today' ? due : late + due
  const shown = full ? items : items.slice(0, first)
  const support =
    data?.support &&
    '/crm/support' +
      toQuery({
        tab: data.support.overdue ? 'Overdue' : undefined,
        scope: data.scope === 'all' ? 'all' : undefined,
      })
  return (
    <div className="crm-home">
      <header className="heading">
        <div>
          <h1>
            {greeting()}, {workspace.operator.split(' ')[0]}
          </h1>
          <p>
            {data ? (
              <>
                {longDay(data.today)}.{' '}
                {late > 0 && (
                  <strong className="late">
                    {late === 1 ? '1 thing is overdue' : late + ' things are overdue'}
                  </strong>
                )}
                {late > 0 && (due ? ` and ${due} ${due === 1 ? 'is' : 'are'} due today.` : '.')}
                {!late && (due ? `${due} due today.` : 'Nothing is due.')}
              </>
            ) : (
              workspace.name
            )}
          </p>
        </div>
        {data?.everyone && <ScopeTabs scope={scope} choose={setScope} />}
      </header>
      <NoticeBoard />
      {error && (
        <div role="alert">
          {error} <button onClick={() => void reload()}>Try again</button>
        </div>
      )}
      {!data && !error && <LoadingPanel label="your day" />}
      {data && (
        <>
          <div className="home-tiles">
            <Link className="home-tile" href="/crm/inbox">
              <Tile
                Icon={MessagesSquare}
                label="New in inbox"
                value={inbox}
                note={
                  inbox
                    ? [
                        data.inbox.leads && `${data.inbox.leads} from leads`,
                        data.inbox.senders &&
                          `${data.inbox.senders} from new sender${data.inbox.senders === 1 ? '' : 's'}`,
                      ]
                        .filter(Boolean)
                        .join(', ')
                    : 'Every email has been opened'
                }
              />
            </Link>
            {data.support && (
              <Link className="home-tile" href={support!}>
                <Tile
                  Icon={LifeBuoy}
                  label="Support requests"
                  value={data.support.open}
                  note={
                    [
                      data.support.overdue && `${data.support.overdue} overdue`,
                      data.support.today && `${data.support.today} due today`,
                    ]
                      .filter(Boolean)
                      .join(', ') || (data.support.open ? 'None due today' : 'None open')
                  }
                />
              </Link>
            )}
            <button
              className="home-tile"
              aria-pressed={show === 'today'}
              disabled={!due}
              onClick={() => filter('today')}
            >
              <Tile
                Icon={CalendarCheck}
                label="Due today"
                value={due}
                note={spelled(data.due) || 'Nothing more today'}
              />
            </button>
            <button
              className={'home-tile' + (late ? ' alarm' : '')}
              aria-pressed={show === 'late'}
              disabled={!late}
              onClick={() => filter('late')}
            >
              <Tile
                Icon={ClockAlert}
                label="Overdue"
                value={late}
                note={spelled(data.late) || 'You are up to date'}
              />
            </button>
          </div>
          <div className="home-panels">
            <section className="panel home-list" ref={list} aria-labelledby="home-work">
              <header>
                <h2 id="home-work">
                  {show === 'late' ? 'Overdue' : show === 'today' ? 'Due today' : 'Do these first'}
                </h2>
                {show !== 'all' ? (
                  <button className="text-action" onClick={() => filter(show)}>
                    Show everything
                  </button>
                ) : (
                  late > 0 && due > 0 && <small>{late} overdue, then due today</small>
                )}
              </header>
              {shown.map((item) => {
                const Icon = icons[item.kind]
                const { title, about } = wording(item)
                return (
                  <Link key={item.kind + item.id} href={target(item)}>
                    <Icon size={17} aria-hidden />
                    <span>
                      <b>{title}</b>
                      <small>
                        {joined([
                          kindNames[item.kind],
                          about,
                          data.scope === 'all' && (item.owner ?? 'any manager'),
                        ])}
                      </small>
                    </span>
                    <DueBadge at={item.at} day={item.day} />
                    <ChevronRight size={16} aria-hidden />
                  </Link>
                )
              })}
              {!items.length && (
                <p>
                  <CheckCheck size={17} /> Nothing is waiting for you.
                </p>
              )}
              {!full && total > first && (
                <button className="home-more" onClick={() => setFull(true)}>
                  See all {total}
                </button>
              )}
              {full && total > items.length && (
                <p>
                  The {items.length} most pressing of {total}. The rest are in Follow-ups, Tasks and
                  Support.
                </p>
              )}
            </section>
            <section className="panel home-list" aria-labelledby="home-visits">
              <header>
                <h2 id="home-visits">Today’s schedule</h2>
                {data.schedule.length > 0 && (
                  <small>
                    {data.schedule.length} {data.schedule.length === 1 ? 'visit' : 'visits'}
                  </small>
                )}
              </header>
              {data.schedule.map((visit) => (
                <Link
                  key={visit.id}
                  className={visit.done ? 'done' : undefined}
                  href={visit.lead ? '/admissions?lead=' + visit.lead : '/admissions/applications'}
                >
                  <time dateTime={visit.starts}>{time(visit.starts)}</time>
                  <span>
                    <b>{visit.kind}</b>
                    <small>
                      {joined([
                        visit.about,
                        visit.grade !== null && classTitle(visit.grade),
                        (data.scope === 'all' || !visit.lead) && visit.who,
                        visit.done && 'done',
                      ])}
                    </small>
                  </span>
                  <ChevronRight size={16} aria-hidden />
                </Link>
              ))}
              {!data.schedule.length && (
                <p>
                  <CalendarClock size={17} /> No visits or tests today.
                </p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

function Tile({
  Icon,
  label,
  value,
  note,
}: {
  Icon: LucideIcon
  label: string
  value: number
  note: string
}) {
  return (
    <>
      <span className="home-label">
        <i aria-hidden>
          <Icon size={17} />
        </i>
        {label}
      </span>
      <b>{value}</b>
      <small>{note}</small>
    </>
  )
}
