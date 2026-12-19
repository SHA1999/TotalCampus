import type { ReactNode } from 'react'
import NextLink from 'next/link'
import { DoorOpen, Radio, UserRound, Video } from 'lucide-react'
import type { Lecture, NextLecture } from '@campus/contracts'
import { Join, LectureMedia } from './Join'
import {
  className,
  lectureState,
  minutesBetween,
  nextLabel,
  type LectureState,
  type Now,
} from './time'

type Labels = { title: (x: Lecture) => string; detail: (x: Lecture) => string | null }
export const teacherLabels: Labels = {
  title: (x) => `${className(x)}, ${x.subject}`,
  detail: (x) => x.teacher,
}
export const learnerLabels: Labels = { title: (x) => x.subject, detail: (x) => x.teacher }

const badges: Record<LectureState, string> = { Now: 's4', Later: 's0', Finished: 's1' }
export function StateBadge({ state, next }: { state: LectureState; next?: boolean }) {
  return (
    <span className={'badge ' + (next ? 's2' : badges[state])}>
      <i />
      {next ? 'Next' : state}
    </span>
  )
}

// The lecture that is on, or the one that comes next.
export function NowPanel({
  lectures,
  now,
  closed,
  classes,
  labels,
  href,
}: {
  lectures: Lecture[]
  now: Now
  closed: string | null
  classes: { next: NextLecture }[]
  labels: Labels
  href: (x: Lecture) => string
}) {
  const current = lectures.filter((x) => lectureState(x, now) === 'Now')
  const later = lectures.filter((x) => lectureState(x, now) === 'Later')
  const shown = current.length ? current : later.filter((x) => x.starts === later[0].starts)
  if (!shown.length) {
    const [next] = classes
      .flatMap((x) => x.next ?? [])
      .sort((a, b) => (a.day + a.starts).localeCompare(b.day + b.starts))
    return (
      <section className="panel lms-now" aria-label="Lecture now">
        <span className="metric-icon">
          <Radio size={17} />
        </span>
        <div>
          <h2>{lectures.length ? 'Lectures are over for today' : 'No lectures today'}</h2>
          <p>{[closed, 'Next: ' + nextLabel(next ?? null, now.day)].filter(Boolean).join(' · ')}</p>
        </div>
      </section>
    )
  }
  return (
    <section className="lms-now-grid" aria-label="Lecture now">
      {shown.map((x) => {
        const on = current.length > 0
        const passed = on ? minutesBetween(x.starts!, now.time) : 0
        const length = minutesBetween(x.starts!, x.ends!)
        return (
          <div className="panel lms-now" key={x.sectionId + x.period + x.subjectId}>
            <div>
              <div className="lms-now-top">
                {on ? <StateBadge state="Now" /> : <StateBadge state="Later" next />}
                <span>
                  {x.starts} to {x.ends}
                </span>
              </div>
              <h2>
                <NextLink className="lms-cover" href={href(x)}>
                  {labels.title(x)}
                </NextLink>
              </h2>
              {x.topic && <p className="lms-topic">{x.topic}</p>}
              <p className="lms-facts">
                <span>
                  <UserRound size={14} /> {labels.detail(x) ?? 'Teacher not set'}
                </span>
                <span>
                  <DoorOpen size={14} /> {x.room ?? 'Room not set'}
                </span>
                {x.online && (
                  <span>
                    <Video size={14} /> Online
                  </span>
                )}
              </p>
              {on && (
                <>
                  <progress
                    value={passed}
                    max={length}
                    aria-label={`${labels.title(x)}: time passed`}
                  />
                  <small>{length - passed} min left</small>
                </>
              )}
            </div>
            <Join lecture={x} now={now} />
          </div>
        )
      })}
    </section>
  )
}

export function DayList({
  lectures,
  now,
  labels,
  empty,
  action,
}: {
  lectures: Lecture[]
  now: Now
  labels: Labels
  empty: string
  action: (x: Lecture) => ReactNode
}) {
  if (!lectures.length) return <p className="finance-empty">{empty}</p>
  const next = lectures.find((x) => x.day === now.day && lectureState(x, now) === 'Later')
  return (
    <ul className="lms-day">
      {lectures.map((x) => {
        const state = lectureState(x, now)
        return (
          <li key={x.sectionId + x.period + x.day} data-state={state}>
            <time>
              {x.starts ?? `Period ${x.period}`}
              {x.ends && <small>{x.ends}</small>}
            </time>
            <div>
              <strong>{labels.title(x)}</strong>
              {x.topic && x.topic !== labels.title(x) && <span>{x.topic}</span>}
              {x.note && <span className="lms-note">{x.note}</span>}
              <small>
                {[labels.detail(x), x.room, x.online && 'Online'].filter(Boolean).join(' · ') ||
                  'Room not set'}
              </small>
              <LectureMedia lecture={x} />
            </div>
            <div className="lms-day-end">
              {x.day === now.day && (
                <StateBadge state={state} next={!!next && x.starts === next.starts} />
              )}
              <Join lecture={x} now={now} />
              {action(x)}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
