import { useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Video } from 'lucide-react'
import type { Learning, Lecture } from '@campus/contracts'
import {
  addDays,
  count,
  dayName,
  joinable,
  lectureState,
  minutesBetween,
  useNow,
} from '@campus/workspace/lib/lectures'
import { firstName, longDay, shortDay, time, usePhone } from './phone'
import { useData } from './store'
import { Card, Empty, FileList, OutsideLink, Pending, Pill, Screen } from './ui'

export function TimetableScreen() {
  const { child, parent, record } = usePhone()
  const now = useNow()
  const [week, setWeek] = useState<string>()
  const [picked, setPicked] = useState<string>()
  const { data, error, reload } = useData<Learning>(
    `learning/students/${child.id}${week ? '?week=' + week : ''}`,
  )
  const monday = data?.week.monday ?? week
  const days = monday ? [...record.days].sort().map((x) => addDays(monday, x - 1)) : []
  const shown = days.find((x) => x === picked) ?? days.find((x) => x === now.day) ?? days[0]
  const turn = (by: number) => {
    setPicked(undefined)
    setWeek(addDays(monday!, by * 7))
  }
  return (
    <Screen
      title="Timetable"
      sub={(parent ? firstName(child.name) + ', ' : '') + longDay(shown ?? now.day)}
    >
      {!monday ? (
        <Pending error={error} reload={reload} />
      ) : (
        <>
          <Card label="Choose a day" className="m-week">
            <div className="m-week-top">
              <button className="m-round soft" aria-label="Previous week" onClick={() => turn(-1)}>
                <ChevronLeft size={19} aria-hidden />
              </button>
              <strong>Week of {shortDay(monday)}</strong>
              <button className="m-round soft" aria-label="Next week" onClick={() => turn(1)}>
                <ChevronRight size={19} aria-hidden />
              </button>
            </div>
            <div className="m-days">
              {days.map((x) => (
                <button
                  key={x}
                  aria-pressed={x === shown}
                  aria-label={longDay(x)}
                  data-today={x === now.day}
                  onClick={() => setPicked(x)}
                >
                  <small>{dayName(x).slice(0, 3)}</small>
                  {Number(x.slice(8))}
                </button>
              ))}
            </div>
          </Card>
          {!data ? (
            <Pending error={error} reload={reload} />
          ) : (
            <Day
              lectures={data.week.lectures.filter((x) => x.day === shown)}
              closed={data.week.closed.find((x) => x.day === shown)?.name}
              now={now}
            />
          )}
        </>
      )}
    </Screen>
  )
}

function Day({
  lectures,
  closed,
  now,
}: {
  lectures: Lecture[]
  closed?: string
  now: { day: string; time: string }
}) {
  if (!lectures.length)
    return <Empty icon="timetable">{closed ? `School is closed: ${closed}.` : 'No classes.'}</Empty>
  const current = lectures.some((x) => x.day === now.day && lectureState(x, now) === 'Now')
  const next = lectures.find((x) => x.day === now.day && lectureState(x, now) === 'Later')
  return (
    <Card label="Classes">
      <ul className="m-lectures">
        {lectures.map((x) => {
          const state = lectureState(x, now)
          const today = x.day === now.day
          const on = today && state === 'Now'
          return (
            <li key={x.period} data-on={on || (x === next && !current)}>
              <time>{x.starts ? time(x.starts).replace(/ [ap]m$/, '') : 'P' + x.period}</time>
              <div>
                <strong>{x.subject}</strong>
                <small>{[x.teacher, x.room].filter(Boolean).join(', ') || 'Room not set'}</small>
                {x.topic && x.topic !== x.subject && <p>{x.topic}</p>}
                {x.note && <p>{x.note}</p>}
                {on && <small>{count(minutesBetween(now.time, x.ends!), 'minute')} left</small>}
                {joinable(x, now) && (
                  <a
                    className="m-button small"
                    href={x.join}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Join ${x.subject}, period ${x.period}`}
                  >
                    <Video size={16} aria-hidden /> Join class
                  </a>
                )}
                {x.recording && <OutsideLink href={x.recording}>Watch the recording</OutsideLink>}
                <FileList files={x.files} />
              </div>
              {on ? (
                <Pill tone="solid">Now</Pill>
              ) : x === next ? (
                <Pill tone="solid">Next</Pill>
              ) : (
                today && state === 'Finished' && <Check size={19} aria-label="Finished" />
              )}
            </li>
          )
        })}
      </ul>
    </Card>
  )
}
