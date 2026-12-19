import type { ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { Lecture, LectureWeek } from '@campus/contracts'
import { Button } from '@campus/ui'
import { pretty } from '@campus/workspace/lib/format'
import { DayList, type learnerLabels } from './Lectures'
import { addDays, dayName, type Now } from './time'

export function Week({
  week,
  now,
  labels,
  choose,
  action,
}: {
  week: LectureWeek
  now: Now
  labels: typeof learnerLabels
  choose: (day?: string) => void
  action: (x: Lecture) => ReactNode
}) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(week.monday, i))
  const shown = days.filter(
    (day) =>
      week.lectures.some((x) => x.day === day) || week.closed.some((closed) => closed.day === day),
  )
  const current = week.today >= week.monday && week.today <= days[6]
  return (
    <section className="panel" aria-label="Lectures">
      <div className="finance-heading">
        <div>
          <h2>Lectures</h2>
          <p>
            {pretty(week.monday)} to {pretty(days[6], true)}
          </p>
        </div>
        <div className="finance-actions">
          <button
            className="icon"
            aria-label="Previous week"
            onClick={() => choose(addDays(week.monday, -7))}
          >
            <ChevronLeft size={18} />
          </button>
          <Button variant="secondary" disabled={current} onClick={() => choose()}>
            This week
          </Button>
          <button
            className="icon"
            aria-label="Next week"
            onClick={() => choose(addDays(week.monday, 7))}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      </div>
      {!shown.length && (
        <p className="finance-empty">The timetable has no lectures in this week.</p>
      )}
      {shown.map((day) => (
        <div className="lms-week-day" key={day}>
          <h3>
            {dayName(day)}, {pretty(day)}
            {day === week.today && ' (today)'}
          </h3>
          <DayList
            lectures={week.lectures.filter((x) => x.day === day)}
            now={now}
            labels={labels}
            empty={'Holiday: ' + week.closed.find((x) => x.day === day)?.name}
            action={action}
          />
        </div>
      ))}
    </section>
  )
}
